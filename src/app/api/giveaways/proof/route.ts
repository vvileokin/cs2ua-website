import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Участь у розіграші, яку доводять скріншотом.
 *
 * Решта розіграшів перевіряються самою базою: є баланс — є квиток, є підписка
 * — є заявка. Партнерський перевірити так неможливо: ні реєстрації в
 * букмекера, ні ставки в нього ми не бачимо. Єдиний доказ — айді акаунта й
 * скрін ставки, і дивиться на них людина.
 *
 * Звідси три рішення, кожне з яких тут видно:
 *
 *  1. Це єдиний шлях усередину. Політика RLS із 0109 забороняє прямий insert,
 *     поки на розіграші стоїть `require_proof`, тож заявки без доказу просто
 *     не існує.
 *  2. Заявка народжується НЕПІДТВЕРДЖЕНОЮ. `draw` бере тільки
 *     `confirmed = true`, отже доки адмін не подивився на скрін, у розіграші
 *     цієї людини немає. Повторна подача знову знімає підтвердження: новий
 *     скрін — новий перегляд.
 *  3. Файл лягає в закритий бакет `proofs`, а не в публічний `media`. На
 *     скріні ставки видно і суму, і акаунт — це не аватар, щоб лежати за
 *     вгадуваним посиланням. Показуємо його підписаним посиланням на годину:
 *     адмінці в панелі, автору — його власний (GET нижче).
 */

/** 10MB. Скрін із телефона — це 1–3MB; більше означає фото екрана з рук. */
const MAX_BYTES = 10 * 1024 * 1024;

type Gate =
  | { ok: false; res: NextResponse }
  | { ok: true; userId: string; slug: string };

/** Спільне для обох методів: хто це, який розіграш, і чи він узагалі такий. */
async function gate(slug: string, needOpen: boolean): Promise<Gate> {
  const fail = (error: string, status: number): Gate => ({
    ok: false,
    res: NextResponse.json({ ok: false, error }, { status }),
  });

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("unauthorized", 401);
  if (!slug) return fail("invalid", 400);

  const admin = createAdminClient();
  const { data: g } = await admin
    .from("giveaways")
    .select("slug, status, drawn_at, end_iso, require_proof")
    .eq("slug", slug)
    .maybeSingle();
  if (!g) return fail("not_found", 404);
  if (!g.require_proof) return fail("no_proof_needed", 400);

  if (needOpen) {
    if (g.drawn_at || g.status === "finished") return fail("drawn", 409);
    if (g.end_iso && new Date(g.end_iso as string) <= new Date()) return fail("ended", 409);
  }

  return { ok: true, userId: user.id, slug };
}

/** Подати доказ або замінити поданий. */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });

  const slug = String(form.get("slug") ?? "");
  const g = await gate(slug, true);
  if (!g.ok) return g.res;

  /* Айді акаунта. Формат у кожного букмекера свій, тож не вгадуємо його
     регуляркою — лише довжина й відсутність переносів, щоб у колонку не
     поїхав абзац. Усе інше читає людина. */
  const account = String(form.get("account") ?? "").replace(/\s+/g, " ").trim().slice(0, 64);
  if (account.length < 2) {
    return NextResponse.json({ ok: false, error: "bad_account" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ ok: false, error: "no_file" }, { status: 400 });
  }
  if (!file.type.startsWith("image/")) {
    return NextResponse.json({ ok: false, error: "not_image" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ ok: false, error: "too_large" }, { status: 400 });
  }

  const admin = createAdminClient();

  /* Що лежить зараз — щоб після заміни прибрати старий файл. Прибираємо
     ПІСЛЯ вдалого завантаження нового: якщо спершу видалити, а завантаження
     впаде, людина лишиться і без старого доказу, і без нового. */
  const { data: prev } = await admin
    .from("giveaway_entries")
    .select("proof_path")
    .eq("giveaway_slug", g.slug)
    .eq("user_id", g.userId)
    .maybeSingle();

  const ext =
    (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) ||
    "png";
  const path = `${g.slug}/${g.userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error: upErr } = await admin.storage
    .from("proofs")
    .upload(path, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type || "image/png",
      upsert: false,
    });
  if (upErr) {
    return NextResponse.json({ ok: false, error: "upload_failed" }, { status: 500 });
  }

  /* `confirmed: false` і на новій заявці, і на заміненій: підтвердження
     належить до конкретного скріна, а не до людини. */
  const { error } = await admin.from("giveaway_entries").upsert(
    {
      giveaway_slug: g.slug,
      user_id: g.userId,
      tickets: 1,
      spent: 0,
      confirmed: false,
      proof_account: account,
      proof_path: path,
      proof_at: new Date().toISOString(),
    },
    { onConflict: "giveaway_slug,user_id" },
  );
  if (error) {
    /* Рядок не записався — файл нікому не належить, прибираємо. */
    await admin.storage.from("proofs").remove([path]);
    return NextResponse.json({ ok: false, error: "save_failed" }, { status: 500 });
  }

  const old = prev?.proof_path as string | undefined;
  if (old && old !== path) await admin.storage.from("proofs").remove([old]);

  return NextResponse.json({ ok: true, account, at: new Date().toISOString() });
}

/** Власний скрін, підписаним посиланням на годину. */
export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("slug") ?? "";
  const g = await gate(slug, false);
  if (!g.ok) return g.res;

  const admin = createAdminClient();
  const { data: entry } = await admin
    .from("giveaway_entries")
    .select("proof_path, proof_account, proof_at, confirmed")
    .eq("giveaway_slug", g.slug)
    .eq("user_id", g.userId)
    .maybeSingle();
  if (!entry?.proof_path) {
    return NextResponse.json({ ok: false, error: "no_proof" }, { status: 404 });
  }

  const { data: signed } = await admin.storage
    .from("proofs")
    .createSignedUrl(entry.proof_path as string, 60 * 60);

  return NextResponse.json({
    ok: true,
    url: signed?.signedUrl ?? null,
    account: entry.proof_account,
    at: entry.proof_at,
    confirmed: entry.confirmed,
  });
}
