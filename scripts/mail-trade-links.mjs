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
 * Лист іде у двох виглядах одразу: HTML — із лоґотипом і картинкою самого
 * скіна, щоб людина впізнала приз, не читаючи назви, — і той самий текст
 * без розмітки, для тих поштовиків, які HTML не показують. Картинки
 * тягнуться з cs2ua.com: у лист їх не вкласти так, щоб вони лишилися
 * легкими, а сайт усе одно має віддавати їх цілодобово.
 *
 *   node scripts/mail-trade-links.mjs            — показати, кому й що піде
 *   node scripts/mail-trade-links.mjs --write D  — скласти листи у теку D
 *   node scripts/mail-trade-links.mjs --apply    — відправити
 *   node scripts/mail-trade-links.mjs --all      — узяти й тих, хто є в телеграмі
 */

const APPLY = process.argv.includes("--apply");
const ALL = process.argv.includes("--all");
const WRITE = (() => {
  const i = process.argv.indexOf("--write");
  return i >= 0 ? process.argv[i + 1] : null;
})();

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

/* Звідки лист тягне картинки.
   Не з NEXT_PUBLIC_SITE_URL: у .env.local розробника там стоїть
   http://localhost:3000, і лист із такими адресами приїхав би до людини
   порожніми прямокутниками — а помітили б це вже після відправки. Адреса
   для пошти мусить бути публічною завжди, тож вона тут написана, а не
   взята зі змінної, що на кожній машині своя. */
const SITE = "https://cs2ua.com";
const GIVEAWAYS = ["mega-major-singapore-2026", "betking-major-2026"];
const TOP = 10;
const SKIN = {
  1: "AWP | Duality (MW)",
  2: "Glock-18 | Vogue (MW)",
  3: "Desert Eagle | Trigger Discipline (FN)",
  4: "USP-S | Cortex (MW)",
  final: "AK-47 | Midnight Laminate (MW)",
};
/* Картинки призів — ті самі файли, що й на сторінці призів. */
const SKIN_IMG = {
  1: "/skins/awp-duality.png",
  2: "/skins/glock-vogue.webp",
  3: "/skins/deagle-trigger-discipline.webp",
  4: "/skins/usp-cortex.webp",
  final: "/skins/ak-midnight-laminate.webp",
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
      img: slot?.img ?? null,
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
    add(row.user_id, row.handle, {
      what: SKIN[st.stage],
      img: SKIN_IMG[st.stage],
      where: `пікеми, ${st.title.toLowerCase()}`,
      kind: "skin",
    });
  }
}
const final = await all("major_pickem_board?select=rank,user_id,handle&rank=lte.40&order=rank");
for (const row of final.filter((r) => !staff.has(r.user_id)).slice(0, TOP)) {
  add(row.user_id, row.handle, {
    what: SKIN.final,
    img: SKIN_IMG.final,
    where: "пікеми, підсумкова таблиця",
    kind: "skin",
  });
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

/* Лист навмисне простий.
   Це повідомлення в пошту, а не сторінка: лоґотип зверху, кілька рядків
   тексту, посилання. Жодних карток, кнопок і картинок призів — у чужій
   скриньці вони або не покажуться, або виглядатимуть як реклама, а тут
   треба, щоб людина за десять секунд зрозуміла, що від неї хочуть.
   Через це ж тло світле: лист відкриють у звичайному Gmail, а не на нашому
   темному сайті. */
const FONT = `-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;

const esc = (x) => String(x ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function letter(l) {
  const skins = l.prizes.filter((p) => p.kind === "skin");
  const bets = l.prizes.filter((p) => p.kind === "freebet");
  const account = bets.find((b) => b.account)?.account ?? null;

  const subject = skins.length
    ? "Твій приз за мейджор — потрібен трейдлінк"
    : "Твій фрібет за мейджор";

  const lines = [
    `Привіт, ${l.handle}!`,
    `Мейджор закінчився, і ти в призах на cs2ua.com:`,
    l.prizes.map((p) => `${p.what} — ${p.where}`).join("\n"),
    skins.length
      ? `Щоб ${skins.length > 1 ? "забрати скіни" : "забрати скін"}, надішли свій трейдлінк — просто відповідай на цей лист.`
        + `\nВзяти його тут: ${TRADE}`
      : account
        ? `Фрібет нарахуємо на акаунт BETKING ${account}. Якщо акаунт не твій — відповідай на цей лист.`
        : `Напиши у відповідь айді свого акаунта BETKING — на нього нарахуємо фрібет.`,
    `Пишемо на пошту, бо в профілі на сайті не прив'язаний телеграм.`,
    `CS2 UA`,
  ];

  const text = lines.join("\n\n");

  const para = (t) => `<p style="margin:0 0 14px;">${esc(t).replace(/\n/g, "<br>")
    .replace(/(https?:\/\/\S+)/g, '<a href="$1" style="color:#1a5fb4;">$1</a>')}</p>`;

  const html = `<!doctype html>
<html lang="uk">
<head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
<div style="font:400 15px/1.6 ${FONT};color:#1b1b1f;max-width:560px;padding:18px;">
<img src="${SITE}/brand/logo-cs2.png" width="88" alt="CS2 UA" style="display:block;width:88px;height:auto;border:0;margin:0 0 18px;">
${lines.map(para).join("\n")}
</div>
</body>
</html>`;

  return { subject, text, html };
}

console.log(`Листів: ${letters.length}${ALL ? " (режим --all: разом із тими, хто є в телеграмі)" : ""}`);
console.log(`Не пишемо: ${skipped.length}`);
for (const s of skipped) console.log(`  · ${s}`);

for (const l of letters) {
  const { subject, text } = letter(l);
  console.log(`\n${"=".repeat(70)}\nКому: ${l.handle} <${l.to}>\nТема: ${subject}\n${"-".repeat(70)}\n${text}`);
}

/* Теку називає той, хто запускає: у листах стоять чужі адреси, і класти їх
   кудись за замовчуванням — а тим паче в репозиторій — не можна. */
if (WRITE) {
  fs.mkdirSync(WRITE, { recursive: true });
  letters.forEach((l, i) => {
    const { subject, html } = letter(l);
    const safe = l.to.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const name = `${String(i + 1).padStart(2, "0")}-${safe}.html`;
    fs.writeFileSync(`${WRITE}/${name}`, html, "utf8");
    console.log(`\n${name} · ${l.to} · ${subject}`);
  });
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
  const { subject, text, html } = letter(l);
  const r = await net("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND}`, "content-type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [l.to], reply_to: REPLY_TO, subject, text, html }),
  });
  const d = await r.json().catch(() => ({}));
  console.log(`${r.ok ? "надіслано" : `НЕ НАДІСЛАНО (${r.status} ${JSON.stringify(d)})`} → ${l.handle} <${l.to}>`);
  /* Resend на безплатному тарифі приймає два листи на секунду. */
  await new Promise((res) => setTimeout(res, 600));
}
