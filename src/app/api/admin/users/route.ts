import { NextResponse } from "next/server";
import { isFullAdmin } from "@/lib/admin-auth";
import { logAdmin } from "@/lib/admin-audit";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

type Role = "admin" | "editor";

/**
 * Accounts and who among them holds admin access. Full admins only.
 *
 * Сторінками по двісті, і з точним підсумком. Доти тут стояло `limit(100)` без
 * жодного числа поруч — на двох із половиною тисячах акаунтів це означало, що
 * панель показувала перші сто за поінтами й виглядала при цьому повним
 * списком. Ні «ще двадцять три сторінки», ні навіть «усього 2430» ніде не
 * писалося, тож сказати, що решти немає, було нізвідки.
 *
 * `total` рахується тим самим фільтром, що й сторінка: при пошуку це
 * кількість збігів, а не кількість акаунтів на сайті.
 */
const PAGE = 200;

export async function GET(request: Request) {
  if (!(await isFullAdmin())) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const page = Math.max(0, Number(url.searchParams.get("page") ?? 0) || 0);
  const admin = createAdminClient();

  let query = admin
    .from("profiles")
    .select("id, handle, avatar_url, points, created_at", { count: "exact" })
    /* Другий ключ сортування обов'язковий: поінти в більшості акаунтів
       однакові (нуль), а порядок рівних рядків Postgres не обіцяє — без
       нього одна й та сама людина могла б приїхати і на першій сторінці, і
       на третій, а хтось інший не приїхати взагалі. */
    .order("points", { ascending: false })
    .order("id", { ascending: true })
    .range(page * PAGE, page * PAGE + PAGE - 1);
  if (q) query = query.ilike("handle", `%${q}%`);

  const [{ data: profiles, error, count }, { data: grants }] = await Promise.all([
    query,
    admin.from("admin_users").select("user_id, role, created_at"),
  ]);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const roleById = new Map((grants ?? []).map((g) => [g.user_id, g.role as Role]));
  // Everyone holding access is listed first, even if they're outside the search
  // page — otherwise revoking someone means hunting for them. Тільки на першій
  // сторінці: на другій вони вже показані вище й не мають їхати ще раз.
  const staff = (grants ?? []).map((g) => g.user_id);
  const missing =
    page === 0 ? staff.filter((id) => !(profiles ?? []).some((p) => p.id === id)) : [];
  const extra = missing.length
    ? (
        await admin
          .from("profiles")
          .select("id, handle, avatar_url, points, created_at")
          .in("id", missing)
      ).data ?? []
    : [];

  const users = [...extra, ...(profiles ?? [])].map((p) => ({
    id: p.id,
    handle: p.handle,
    avatarUrl: p.avatar_url,
    points: p.points,
    joined: p.created_at,
    role: roleById.get(p.id) ?? null,
  }));

  return NextResponse.json({
    ok: true,
    users,
    total: count ?? users.length,
    page,
    pageSize: PAGE,
    /* Чи є куди гортати — рахує сервер, бо тільки він знає, скільки рядків
       справді лягло в сторінку після фільтра. */
    more: (profiles ?? []).length === PAGE,
  });
}

/** Grant or revoke access for one account. Full admins only. */
export async function POST(request: Request) {
  if (!(await isFullAdmin())) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  const userId = typeof body?.user_id === "string" ? body.user_id : "";
  const role = body?.role;
  if (!userId || (role !== null && role !== "admin" && role !== "editor")) {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  // Don't let someone drop their own access — that's how a panel ends up with
  // no one holding the keys.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user?.id === userId) {
    return NextResponse.json(
      { ok: false, error: "Не можна змінити власний доступ — попроси іншого адміністратора." },
      { status: 400 },
    );
  }

  const admin = createAdminClient();
  const { error } =
    role === null
      ? await admin.from("admin_users").delete().eq("user_id", userId)
      : await admin
          .from("admin_users")
          .upsert({ user_id: userId, role }, { onConflict: "user_id" });
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  const { data: target } = await admin
    .from("profiles")
    .select("handle")
    .eq("id", userId)
    .maybeSingle();
  const who = target?.handle ?? userId;
  await logAdmin("users", role === null ? `Забрав доступ у ${who}` : `Надав ${who} роль «${role}»`);
  return NextResponse.json({ ok: true });
}
