import fs from "node:fs";

/**
 * Лист переможцю, якого немає в телеграмі: «надішли трейдлінк».
 *
 * Більшість переможців видно в телеграмі, і там з ними говорить людина. Але
 * частина заходила на сайт не через телеграм, і для них пошта — єдиний
 * канал, який у нас узагалі є. Писати дев'ять листів руками — це дев'ять
 * шансів переплутати, кому який скін, тож текст складається з тих самих
 * даних, із яких складається список призів.
 *
 * Дві речі, через які цей скрипт не просто `for` по адресах:
 *
 *   1. ОДНА ЛЮДИНА — ОДИН ЛИСТ. Хто виграв і стадію 2, і стадію 3, дістає
 *      один лист із двома призами, а не два однакових листи з різними
 *      рядками. Тому переможці спершу групуються по людині.
 *
 *   2. ФРІБЕТ — НЕ СКІН. Просити трейдлінк у того, хто виграв безкоштовну
 *      ставку, безглуздо: його приз нараховують на акаунт букмекера, який
 *      він сам указав у заявці. У нього свій текст і своє питання.
 *
 * Пошта виду `tg-…@users.cs2ua.com` вигадана сайтом для входу через
 * телеграм. Листи туди нікуди не йдуть, і такі адреси в розсилку не
 * потрапляють ніколи — ні в якому режимі.
 *
 *   node scripts/mail-trade-links.mjs           — показати, кому й що піде
 *   node scripts/mail-trade-links.mjs --apply   — відправити
 *   node scripts/mail-trade-links.mjs --all     — узяти й тих, хто є в телеграмі
 */

const APPLY = process.argv.includes("--apply");
const ALL = process.argv.includes("--all");

const ENV = Object.fromEntries(
  fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/).filter((l) => l.includes("=")).map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);
const SB = ENV.NEXT_PUBLIC_SUPABASE_URL;
const KEY = ENV.SUPABASE_SERVICE_ROLE_KEY;
const BOT = ENV.TELEGRAM_BOT_TOKEN;
const CHANNEL = ENV.TELEGRAM_CHANNEL_ID;
/* Відправник. RESEND_API_KEY і MAIL_FROM з'являються в .env.local тоді,
   коли буде що ними відправляти; без них скрипт показує листи й мовчить. */
const RESEND = ENV.RESEND_API_KEY;
const FROM = ENV.MAIL_FROM;
const REPLY_TO = ENV.MAIL_REPLY_TO ?? FROM;

const GIVEAWAYS = ["mega-major-singapore-2026", "betking-major-2026"];
const TOP = 10;
const SKIN = {
  1: "AWP | Duality (MW)",
  2: "Glock-18 | Vogue (MW)",
  3: "Desert Eagle | Trigger Discipline (FN)",
  4: "USP-S | Cortex (MW)",
  final: "AK-47 | Midnight Laminate (MW)",
};
const EXTRA_STAFF = ["a3dd56f7-8f14-4208-8c73-430da97e4441"];

async function net(url, init) {
  let last;
  for (let i = 0; i < 3; i += 1) {
    try { return await fetch(url, init); } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw last;
}
const q = async (path) => {
  const r = await net(`${SB}/rest/v1/${path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};
const all = async (path) => {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const page = await q(`${path}&offset=${from}&limit=1000`);
    out.push(...page);
    if (page.length < 1000) return out;
  }
};

/** Чи є в людини живий @нік — тими ж трьома шляхами, що й у handover.mjs. */
async function nick(tgId, userId) {
  if (!tgId || !BOT) return null;
  const call = async (m, params) =>
    (await net(`https://api.telegram.org/bot${BOT}/${m}?${new URLSearchParams(params)}`)).json().catch(() => ({}));
  const chat = await call("getChat", { chat_id: tgId });
  if (chat.ok && chat.result?.username) return `@${chat.result.username}`;
  if (CHANNEL) {
    const m = await call("getChatMember", { chat_id: CHANNEL, user_id: tgId });
    if (m.ok && m.result?.user?.username) return `@${m.result.user.username}`;
  }
  const r = await net(`${SB}/auth/v1/admin/users/${userId}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  const saved = r.ok ? (await r.json().catch(() => ({}))).user_metadata?.user_name : null;
  return saved ? `@${saved}` : null;
}

async function mailbox(userId) {
  const r = await net(`${SB}/auth/v1/admin/users/${userId}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!r.ok) return null;
  const at = (await r.json().catch(() => ({}))).email ?? null;
  /* Синтетична адреса входу через телеграм — лист туди не доїде нікуди. */
  return at && !/@users\.cs2ua\.com$/.test(at) ? at : null;
}

/* ---------- хто що виграв ------------------------------------------------ */

const staff = new Set([
  ...(await q("admin_users?select=user_id")).map((g) => g.user_id),
  ...EXTRA_STAFF,
]);

/** userId → { handle, prizes: [{ what, where, kind }] } */
const won = new Map();
const add = (userId, handle, prize) => {
  const v = won.get(userId) ?? { handle, prizes: [] };
  v.handle = v.handle ?? handle;
  v.prizes.push(prize);
  won.set(userId, v);
};

for (const slug of GIVEAWAYS) {
  const [g] = await q(`giveaways?select=prize,prizes&slug=eq.${slug}`);
  const winners = await q(`giveaway_winners?select=user_id,place&giveaway_slug=eq.${slug}&order=place`);
  const entries = await all(`giveaway_entries?select=user_id,proof_account&giveaway_slug=eq.${slug}&order=created_at`);
  const proof = new Map(entries.map((e) => [e.user_id, e.proof_account]));
  const slots = [];
  for (const p of g.prizes ?? []) {
    const n = Math.max(1, Math.round(p.qty ?? 1));
    for (let i = 0; i < n; i += 1) slots.push(p);
  }
  const ids = winners.map((w) => w.user_id);
  const profiles = [];
  for (let i = 0; i < ids.length; i += 100) {
    profiles.push(...(await q(`profiles?select=id,handle,telegram_id&id=in.(${ids.slice(i, i + 100).join(",")})`)));
  }
  const byId = new Map(profiles.map((p) => [p.id, p]));
  for (const w of winners) {
    const slot = slots[w.place - 1];
    const what = `${slot?.title ?? "приз"}${slot?.sub ? ` · ${slot.sub}` : ""}`;
    /* Фрібет пізнається з назви призу, а не з розіграшу: у тому ж розіграші
       поруч із ним їдуть ножі, і для них питання інше. */
    const freebet = /фрібет/i.test(slot?.title ?? "");
    add(w.user_id, byId.get(w.user_id)?.handle, {
      what,
      where: g.prize,
      kind: freebet ? "freebet" : "skin",
      account: freebet ? proof.get(w.user_id) : null,
      profile: byId.get(w.user_id),
    });
  }
}

const stages = await q("major_stages?select=stage,title,scored_at&order=stage");
for (const st of stages) {
  if (!st.scored_at) continue;
  const board = await all(`major_stage_board?select=rank,user_id,handle&stage=eq.${st.stage}&order=rank`);
  for (const row of board.filter((r) => !staff.has(r.user_id)).slice(0, TOP)) {
    add(row.user_id, row.handle, { what: SKIN[st.stage], where: `пікеми, ${st.title.toLowerCase()}`, kind: "skin" });
  }
}
const final = await all("major_pickem_board?select=rank,user_id,handle&rank=lte.40&order=rank");
for (const row of final.filter((r) => !staff.has(r.user_id)).slice(0, TOP)) {
  add(row.user_id, row.handle, { what: SKIN.final, where: "пікеми, підсумкова таблиця", kind: "skin" });
}

/* ---------- кому пишемо -------------------------------------------------- */

const ids = [...won.keys()];
const profiles = [];
for (let i = 0; i < ids.length; i += 100) {
  profiles.push(...(await q(`profiles?select=id,handle,telegram_id&id=in.(${ids.slice(i, i + 100).join(",")})`)));
}
const prof = new Map(profiles.map((p) => [p.id, p]));

const letters = [];
const skipped = [];
for (const [userId, v] of won) {
  const at = await nick(prof.get(userId)?.telegram_id, userId);
  const box = await mailbox(userId);
  if (at && !ALL) { skipped.push(`${v.handle} — є в телеграмі (${at})`); continue; }
  if (!box) { skipped.push(`${v.handle} — пошти немає, тільки телеграм${at ? ` (${at})` : ""}`); continue; }
  letters.push({ userId, handle: v.handle ?? "гравець", to: box, at, prizes: v.prizes });
}

/* ---------- самі листи --------------------------------------------------- */

const TRADE = "https://steamcommunity.com/id/me/tradeoffers/privacy#trade_offer_access_url";

function letter(l) {
  const skins = l.prizes.filter((p) => p.kind === "skin");
  const bets = l.prizes.filter((p) => p.kind === "freebet");
  const list = l.prizes.map((p) => `· ${p.what} — ${p.where}`).join("\n");

  const subject = skins.length
    ? `CS2 UA — твій приз за мейджор. Потрібен трейдлінк`
    : `CS2 UA — твій фрібет за мейджор`;

  const parts = [
    `Привіт, ${l.handle}!`,
    `Мейджор у Сінгапурі закінчився, і ти серед переможців на cs2ua.com:`,
    list,
  ];
  if (skins.length) {
    parts.push(
      `Щоб віддати ${skins.length > 1 ? "скіни" : "скін"}, потрібне твоє посилання на обмін у Steam.`
      + ` Взяти його можна тут:\n${TRADE}`,
      `Просто відповідай на цей лист — воно має вигляд:\nhttps://steamcommunity.com/tradeoffer/new/?partner=…&token=…`,
    );
  }
  if (bets.length) {
    const acc = bets.find((b) => b.account)?.account;
    parts.push(
      acc
        ? `Фрібет нарахують на акаунт BETKING, який ти вказав у заявці: ${acc}.`
          + ` Якщо акаунт інший — напиши у відповідь правильний.`
        : `Напиши у відповідь айді свого акаунта BETKING — на нього нарахують фрібет.`,
    );
  }
  parts.push(
    `Пишемо на пошту, бо в профілі на сайті в тебе не прив'язаний телеграм — інакше написали б туди.`,
    `CS2 UA\nhttps://cs2ua.com`,
  );
  return { subject, text: parts.join("\n\n") };
}

console.log(`Листів: ${letters.length}${ALL ? " (режим --all: разом із тими, хто є в телеграмі)" : ""}`);
console.log(`Не пишемо: ${skipped.length}`);
for (const s of skipped) console.log(`  · ${s}`);

for (const l of letters) {
  const { subject, text } = letter(l);
  console.log(`\n${"=".repeat(70)}\nКому: ${l.handle} <${l.to}>\nТема: ${subject}\n${"-".repeat(70)}\n${text}`);
}

if (!APPLY) {
  console.log(`\n\nНічого не відправлено. Щоб відправити: --apply`);
  process.exit(0);
}
if (!RESEND || !FROM) {
  console.error(`\nВідправити нема чим: у .env.local немає RESEND_API_KEY і MAIL_FROM.`);
  process.exit(1);
}

for (const l of letters) {
  const { subject, text } = letter(l);
  const r = await net("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND}`, "content-type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [l.to], reply_to: REPLY_TO, subject, text }),
  });
  const d = await r.json().catch(() => ({}));
  console.log(`${r.ok ? "надіслано" : `НЕ НАДІСЛАНО (${r.status} ${JSON.stringify(d)})`} → ${l.handle} <${l.to}>`);
  /* Resend на безплатному тарифі приймає два листи на секунду. */
  await new Promise((res) => setTimeout(res, 600));
}
