import fs from "node:fs";

/**
 * Усе, що треба для роздачі призів, одним списком — і з перевіркою кожного.
 *
 * Призи роздає людина, руками, у приватних переписках. Помилка тут не
 * виправляється кодом: скін, відданий не тому, назад не повертається, а
 * тому, кому він справді належав, доводиться пояснювати, чому його немає.
 * Тому цей скрипт не збирає список — він його перевіряє, а друкує вже
 * наслідок перевірки.
 *
 * Три джерела, три різні способи помилитися:
 *
 *   1. РОЗІГРАШІ. Переможця тягне жеребкування (`/api/admin/giveaways/draw`),
 *      і воно бере в мішок тільки підтверджені заявки. Перевіряємо, що
 *      кожен, хто в переможцях, справді має підтверджену заявку саме цього
 *      розіграшу; що місця йдуть 1..N без дірок і повторів; що N дорівнює і
 *      `winners_count`, і кількості призів у `prizes` — бо саме за номером
 *      місця сторінка видає людині приз, і зсув на одиницю віддає рукавиці
 *      не тому.
 *
 *   2. ПІКЕМИ. Тут усе перевіряє `major-stage-winners.mjs`, і повторювати
 *      його тут немає сенсу. Беремо те саме, що й сторінка: дошку стадії та
 *      підсумкову в'юшку, у тому ж порядку, з тим же тайбрейком, і з тим же
 *      виключенням персоналу.
 *
 *   3. КОНТАКТИ. @нік не зберігається ніде: у профілі лежить числовий
 *      `telegram_id`, і поточний нік дає `getChat`. Пошта лежить в
 *      `auth.users`, куди PostgREST не ходить. У того, хто заходив через
 *      телеграм, пошта синтетична — писати на неї нікуди, і список каже це
 *      прямо, замість видати адресу, яка виглядає як справжня.
 *
 * Звіт містить телеграми й пошти живих людей — у репозиторій він не лягає.
 * Скрипт друкує в stdout; куди це покласти, вирішує той, хто запускає.
 *
 *   node scripts/handover.mjs > десь-не-в-репозиторії.md
 */

const ENV = Object.fromEntries(
  fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/).filter((l) => l.includes("=")).map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);
const SB = ENV.NEXT_PUBLIC_SUPABASE_URL;
const KEY = ENV.SUPABASE_SERVICE_ROLE_KEY;
const BOT = ENV.TELEGRAM_BOT_TOKEN ?? ENV.BOT_TOKEN ?? ENV.NEXT_PUBLIC_TELEGRAM_BOT_TOKEN;
/* Канал потрібен не для розсилки, а як другий спосіб спитати Telegram про
   нік — див. `telegram()`. */
const CHANNEL = ENV.TELEGRAM_CHANNEL_ID;

const GIVEAWAYS = ["mega-major-singapore-2026", "betking-major-2026"];
/** Скільки місць нагороджується в пікемах. Дзеркалить `PRIZE_TOP`. */
const TOP = 10;
/** Дзеркалить `PRIZES` у `src/lib/major-pickem.ts`. */
const SKIN = {
  1: "AWP | Duality (MW)",
  2: "Glock-18 | Vogue (MW)",
  3: "Desert Eagle | Trigger Discipline (FN)",
  4: "USP-S | Cortex (MW)",
  final: "AK-47 | Midnight Laminate (MW)",
};
const PICKS = { swiss: 10, playoff: 4 };
/** Дзеркалить `EXTRA_STAFF` у `src/lib/db/pickem.ts`. */
const EXTRA_STAFF = ["a3dd56f7-8f14-4208-8c73-430da97e4441"];

/**
 * Запит, який переживає обрив.
 *
 * Список складається з сотень дрібних запитів до двох чужих серверів, і
 * один таймаут посеред нього вбивав увесь прогін — а оскільки звіт
 * пишеться в stdout, на диску лишався обрізаний список, що виглядає як
 * цілий. Три спроби з паузою коштують нічого й знімають саме цей клас
 * помилок; те, що не минає за три спроби, має впасти голосно.
 */
async function net(url, init) {
  let last;
  for (let i = 0; i < 3; i += 1) {
    try {
      return await fetch(url, init);
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw last;
}

const q = async (path) => {
  const r = await net(`${SB}/rest/v1/${path}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};

/* PostgREST віддає щонайбільше тисячу рядків і мовчить про решту. У
   МЕГА-розіграші заявок більше тисячі — без цього список обривався б рівно
   там, де починаються найновіші. */
const all = async (path) => {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const page = await q(`${path}&offset=${from}&limit=1000`);
    out.push(...page);
    if (page.length < 1000) return out;
  }
};

/* Список із тисячі id не влазить у заголовок запиту — fetch падає на
   HeadersOverflowError. Сотня влазить завжди. */
async function byIds(table, columns, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 100) {
    out.push(...(await q(`${table}?select=${columns}&id=in.(${ids.slice(i, i + 100).join(",")})`)));
  }
  return out;
}

async function email(userId) {
  const r = await net(`${SB}/auth/v1/admin/users/${userId}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!r.ok) return "пошту прочитати не вдалося";
  const u = await r.json().catch(() => ({}));
  const at = u.email ?? null;
  if (!at) return "пошти немає";
  return /@users\.cs2ua\.com$/.test(at) ? `${at} (службова, не справжня)` : at;
}

/**
 * Поточний @нік за числовим id — трьома шляхами, бо один не бере всіх.
 *
 * 1. `getChat`. Працює для того, хто хоч раз написав боту. Хто прив'язав
 *    телеграм кнопкою на сайті, але боту не писав, для `getChat` не існує
 *    зовсім — відповідь «chat not found», ніби акаунта немає.
 *
 * 2. `getChatMember` на каналі. Той самий Telegram, але питання інше: не
 *    «відкрий мені чат», а «це наш підписник?». На нього він відповідає
 *    повним об'єктом користувача з поточним ніком — і для підписників
 *    каналу це спрацьовує там, де перший шлях мовчить. Саме так знайшовся
 *    переможець МЕГА-розіграшу, якого інакше не було як знайти.
 *
 * 3. Те, що лежить у нас. При вході через телеграм нік потрапляє в
 *    `user_metadata.user_name` акаунта. Це знімок на мить входу: людина
 *    могла змінити нік відтоді, тому він останній у черзі й позначається
 *    як збережений, а не живий.
 */
async function telegram(tgId, userId) {
  if (!tgId) return "телеграма немає";
  if (!BOT) return "немає токена бота";

  const call = async (m, params) => {
    const r = await net(`https://api.telegram.org/bot${BOT}/${m}?${new URLSearchParams(params)}`);
    return r.json().catch(() => ({}));
  };

  const chat = await call("getChat", { chat_id: tgId });
  if (chat.ok && chat.result?.username) return `@${chat.result.username}`;

  if (CHANNEL) {
    const member = await call("getChatMember", { chat_id: CHANNEL, user_id: tgId });
    const u = member.ok ? member.result?.user : null;
    if (u?.username) {
      return `@${u.username}` + (chat.ok ? "" : " (бот його чат не бачить — тільки написати першим)");
    }
  }

  if (userId) {
    const r = await net(`${SB}/auth/v1/admin/users/${userId}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
    });
    const saved = r.ok ? (await r.json().catch(() => ({}))).user_metadata?.user_name : null;
    if (saved) return `@${saved} (нік збережений при вході, не живий)`;
  }

  const name = [chat.result?.first_name, chat.result?.last_name].filter(Boolean).join(" ");
  if (chat.ok) {
    return name
      ? `${name} — ніка немає, писати ботом за id ${tgId}`
      : `ніка й імені немає, id ${tgId}`;
  }
  return `ніка немає й чат закритий — id ${tgId}`;
}

const staff = new Set([
  ...(await q("admin_users?select=user_id")).map((g) => g.user_id),
  ...EXTRA_STAFF,
]);

/** Один рядок списку: хто це й як із ним зв'язатися. */
async function contact(userId, profile) {
  return {
    handle: profile?.handle ?? null,
    tg: await telegram(profile?.telegram_id, userId),
    mail: await email(userId),
  };
}

const problems = [];
const note = (s) => { problems.push(s); return s; };

console.log(`# Кому що віддавати\n`);
console.log(`Зібрано ${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC.`);
console.log(`Ніки живі — @нік береться з Telegram у мить складання списку, не з бази.\n`);

/* ========================= РОЗІГРАШІ ===================================== */

for (const slug of GIVEAWAYS) {
  const [g] = await q(`giveaways?select=*&slug=eq.${slug}`);
  if (!g) { note(`розіграшу ${slug} немає в базі`); continue; }

  const winners = await q(`giveaway_winners?select=user_id,place&giveaway_slug=eq.${slug}&order=place`);
  const entries = await all(
    `giveaway_entries?select=user_id,confirmed,tickets,created_at,proof_account,proof_at` +
      `&giveaway_slug=eq.${slug}&order=created_at`);

  /* Приз за місцем — рівно так, як його показує сторінка: порядок масиву
     `prizes`, кожен елемент займає стільки місць, скільки каже `qty`. */
  const slots = [];
  for (const p of g.prizes ?? []) {
    const n = Math.max(1, Math.round(p.qty ?? 1));
    for (let i = 0; i < n; i += 1) slots.push(`${p.title}${p.sub ? ` · ${p.sub}` : ""}`);
  }

  const byUser = new Map(entries.map((e) => [e.user_id, e]));
  const confirmed = entries.filter((e) => e.confirmed);

  const bad = [];
  if (winners.length !== (g.winners_count ?? 0))
    bad.push(`переможців ${winners.length}, а winners_count ${g.winners_count}`);
  if (slots.length !== winners.length)
    bad.push(`призів ${slots.length}, а переможців ${winners.length} — місця й призи не збігаються`);
  const places = winners.map((w) => w.place).sort((a, b) => a - b);
  if (places.some((p, i) => p !== i + 1))
    bad.push(`місця йдуть не 1..${winners.length}: ${places.join(", ")}`);
  if (new Set(winners.map((w) => w.user_id)).size !== winners.length)
    bad.push("той самий гравець виграв двічі");
  for (const w of winners) {
    const e = byUser.get(w.user_id);
    if (!e) bad.push(`місце ${w.place}: заявки в цьому розіграші немає взагалі`);
    else if (!e.confirmed) bad.push(`місце ${w.place}: заявка не підтверджена`);
    else if (g.require_proof && !e.proof_account)
      bad.push(`місце ${w.place}: розіграш вимагає доказу, а доказу в заявці немає`);
    if (staff.has(w.user_id)) bad.push(`місце ${w.place}: це персонал`);
  }

  const ids = winners.map((w) => w.user_id);
  const profiles = await byIds("profiles", "id,handle,telegram_id", ids);
  const byId = new Map(profiles.map((p) => [p.id, p]));
  for (const w of winners) {
    if (!byId.has(w.user_id)) bad.push(`місце ${w.place}: профілю в базі немає (${w.user_id})`);
  }

  console.log(`\n## ${g.prize}`);
  console.log(`\n\`${slug}\` · розіграно ${String(g.drawn_at).replace("T", " ").slice(0, 16)} UTC\n`);
  console.log(`- заявок: **${entries.length}**, із них підтверджених **${confirmed.length}**` +
    (entries.length !== confirmed.length ? ` (знято ${entries.length - confirmed.length})` : "") +
    `; на картці сайту стоїть ${g.entrants}`);
  console.log(`- призів: **${slots.length}**, переможців: **${winners.length}**`);
  console.log(`- перевірка: ${bad.length === 0 ? "**усе сходиться**" : "**Є ПРОБЛЕМИ**"}`);
  for (const b of bad) console.log(`  - ${note(`${slug}: ${b}`)}`);
  if (entries.length !== g.entrants)
    console.log(`  - ⚠ ${note(`${slug}: заявок ${entries.length}, а на картці ${g.entrants}`)}`);

  console.log(`\n| # | Приз | Нік на сайті | Телеграм | Пошта |`);
  console.log(`|---|---|---|---|---|`);
  for (const w of winners) {
    const c = await contact(w.user_id, byId.get(w.user_id));
    const e = byUser.get(w.user_id);
    const extra = g.require_proof && e?.proof_account ? ` <br>акаунт: \`${e.proof_account}\`` : "";
    console.log(`| ${w.place} | ${slots[w.place - 1] ?? "—"} | ${c.handle ?? "—"}${extra} | ${c.tg} | ${c.mail} |`);
  }
}

/* ========================== ПІКЕМИ ======================================= */

const stages = await q("major_stages?select=stage,kind,title,scored_at&order=stage");

async function pickemTop(board, prize, picks, label) {
  const queue = board.filter((r) => !staff.has(r.user_id)).slice(0, TOP);
  const skipped = board.slice(0, queue.length + 5).filter((r) => staff.has(r.user_id) && r.rank <= queue.at(-1)?.rank);
  const ids = queue.map((r) => r.user_id);
  const profiles = await byIds("profiles", "id,handle,telegram_id", ids);
  const byId = new Map(profiles.map((p) => [p.id, p]));

  console.log(`\n## ${label}`);
  console.log(`\nПриз: **${prize}** · гравців у таблиці: ${board.length}\n`);
  for (const s of skipped) {
    console.log(`> ${s.handle} стоїть ${s.rank}-м, але це персонал — приз іде далі вниз.\n`);
  }
  const tenth = queue.at(-1);
  const next = board.filter((r) => !staff.has(r.user_id))[TOP];
  if (tenth && next) {
    console.log(next.points === tenth.points && next.hits === tenth.hits
      ? `> На межі десятки нічия ${tenth.points}/${tenth.hits} — її вирішує час збереження картки.\n`
      : `> Межа чиста: 10-е ${tenth.points}/${tenth.hits}, 11-е ${next.points}/${next.hits}.\n`);
  }
  console.log(`| # | Нік на сайті | Очки | Влучань | Телеграм | Пошта |`);
  console.log(`|---|---|---|---|---|---|`);
  let place = 0;
  for (const row of queue) {
    place += 1;
    const c = await contact(row.user_id, byId.get(row.user_id));
    console.log(`| ${place} | ${row.handle ?? "Без імені"} | ${row.points} | ${row.hits}/${picks} | ${c.tg} | ${c.mail} |`);
    if (!byId.has(row.user_id)) note(`пікеми ${label}: у ${row.handle} немає профілю`);
  }
  if (queue.length < TOP) note(`пікеми ${label}: у черзі лише ${queue.length} гравців із ${TOP}`);
}

console.log(`\n\n# Пікеми`);

for (const stage of stages) {
  if (!stage.scored_at) continue;
  const board = await all(
    `major_stage_board?select=rank,user_id,handle,points,hits,saved_at&stage=eq.${stage.stage}&order=rank`);
  await pickemTop(board, SKIN[stage.stage] ?? "—", PICKS[stage.kind], `${stage.title} — топ-10`);
}

const final = await all("major_pickem_board?select=rank,user_id,handle,points,hits,stages&order=rank");
const picks = stages.filter((s) => s.scored_at).reduce((n, s) => n + PICKS[s.kind], 0);
await pickemTop(final, SKIN.final, picks, "Підсумок — топ-10");

console.log(`\n\n# Підсумок перевірки\n`);
console.log(problems.length === 0
  ? `Проблем не знайдено: кожен переможець розіграшу має підтверджену заявку саме того розіграшу, місця й призи збігаються один в один, персоналу серед переможців немає.`
  : `**Знайдено ${problems.length}:**\n` + problems.map((p) => `- ${p}`).join("\n"));
