import fs from "node:fs";

/**
 * Кому їдуть скіни за стадію — з перевіркою всього ланцюжка.
 *
 * Список переможців це не запит «візьми перші десять рядків». Між результатом
 * матчу й рядком «цьому @ніку їде AWP» лежить чотири кроки, і кожен із них
 * колись уже помилявся:
 *
 *   1. підсумок стадії (`major_stages.actual`) проти самих матчів;
 *   2. очки й влучання в картці проти правила влучання (0105/0108);
 *   3. місце в дошці проти тайбрейка (0096);
 *   4. межа десятки, коли на ній нічия.
 *
 * Тому скрипт не вірить жодному збереженому числу: він перераховує все заново
 * зі своїх джерел і друкує розбіжності. Нуль у всіх чотирьох рядках — це і є
 * «усе сходиться»; будь-що інше означає, що список видавати не можна.
 *
 * Юзернейм беремо живим через `getChat`, як і в розіграшах: у профілі лежить
 * тільки числовий `telegram_id`, бо @нік людина може змінити будь-коли, і
 * збережена копія швидко стає брехнею.
 *
 *   node scripts/major-stage-winners.mjs            — усі зіграні стадії
 *   node scripts/major-stage-winners.mjs 3          — одна стадія
 *   node scripts/major-stage-winners.mjs --final    — підсумкова таблиця
 */

const ARGS = process.argv.slice(2);
const FINAL = ARGS.includes("--final");
const ONLY = ARGS.map(Number).find((n) => Number.isInteger(n) && n > 0) ?? null;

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

/** Скільки місць нагороджується. Дзеркалить `PRIZE_TOP`. */
const TOP = 10;
/** Призи — дзеркалять `PRIZES` у `src/lib/major-pickem.ts`. */
const SKIN = {
  1: "AWP | Duality (MW)",
  2: "Glock-18 | Vogue (MW)",
  3: "Desert Eagle | Trigger Discipline (FN)",
  4: "USP-S | Cortex (MW)",
  final: "AK-47 | Midnight Laminate (MW)",
};
/* Ціни й бонус — дзеркалять `major_pick_price` і `major_perfect_bonus`. */
const PRICE = { "3-0": 150, adv: 50, "0-3": 150, champ: 400, final: 300, semi: 200 };
const PERFECT = { swiss: 500, playoff: 300 };
const PICKS = { swiss: 10, playoff: 4 };

const q = async (path) => {
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};

/* PostgREST віддає щонайбільше тисячу рядків і не каже про це жодним словом.
   Карток у стадії поки двісті, але «поки» — не властивість запиту. */
const all = async (path) => {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const page = await q(`${path}&offset=${from}&limit=1000`);
    out.push(...page);
    if (page.length < 1000) return out;
  }
};

/** Влучання — те саме правило, що в `major_pick_hit` після 0108. */
const isHit = (role, outcome) =>
  !outcome ? false : role === "adv" ? outcome === "3-1" || outcome === "3-2" : role === outcome;

function scoreCard(picks, actual, kind) {
  let points = 0;
  let hits = 0;
  for (const [team, role] of Object.entries(picks ?? {})) {
    if (isHit(role, actual?.[team])) {
      points += PRICE[role] ?? 0;
      hits += 1;
    }
  }
  if (hits === PICKS[kind]) points += PERFECT[kind];
  return { points, hits };
}

/**
 * Пошта акаунта.
 *
 * Потрібна тільки тим, у кого телеграма немає: написати їм інакше нема як.
 * Лежить вона в `auth.users`, куди PostgREST не ходить, тож береться
 * адмінським API. У тих, хто заходив через Telegram, пошта синтетична
 * (`tg-…@users.cs2ua.com`) — вона нічого не варта, і скрипт каже це прямо,
 * замість видати адресу, яка нікуди не доставить.
 */
async function email(userId) {
  const r = await fetch(`${SB}/auth/v1/admin/users/${userId}`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  if (!r.ok) return null;
  const u = await r.json().catch(() => ({}));
  const at = u.email ?? null;
  if (!at) return null;
  return /@users\.cs2ua\.com$/.test(at) ? `${at} — службова, не справжня` : at;
}

/** Поточний @нік за числовим id. Бот бачить усіх, хто прив'язав телеграм. */
async function telegram(tgId) {
  if (!tgId) return { state: "немає прив'язки" };
  if (!BOT) return { state: "немає токена бота" };
  const r = await fetch(`https://api.telegram.org/bot${BOT}/getChat?chat_id=${tgId}`);
  const d = await r.json().catch(() => ({}));
  if (!d.ok) return { state: `Telegram: ${d.description ?? r.status}` };
  const c = d.result ?? {};
  return {
    at: c.username ? `@${c.username}` : null,
    name: [c.first_name, c.last_name].filter(Boolean).join(" ") || null,
    /* Telegram відповів, але ні ніка, ні імені не дав — буває на акаунтах,
       які все приховали. Писати такому можна тільки за числовим id, і стан
       має це сказати, а не лишитися порожнім: `undefined` у списку
       переможців читається як «скрипт зламався». */
    state: `без ніка й імені, писати за id ${tgId}`,
  };
}

const stages = await q("major_stages?select=stage,kind,title,teams,actual,scored_at&order=stage");
/* Персонал грає нарівні з усіма, але скіна не забирає: роздачу веде він сам.
   Та сама множина, що й на сторінці (`getStaffIds`), і виключається вона тут,
   а не очима — інакше список рано чи пізно розійдеться з таблицею. */
/* Адміністрація каналу, якої немає в `admin_users`: доступу до панелі в них
   нема, а до роздачі — так само нема. Дзеркалить `EXTRA_STAFF` у
   `src/lib/db/pickem.ts` — міняються разом. */
const EXTRA_STAFF = [
  "a3dd56f7-8f14-4208-8c73-430da97e4441", // Олег
];
const staff = new Set([
  ...(await q("admin_users?select=user_id")).map((g) => g.user_id),
  ...EXTRA_STAFF,
]);
const matches = await all(
  "matches?select=stage,team_a,team_b,status,score_a,score_b" +
    "&tournament_slug=eq.pgl-major-singapore-2026",
);

/* --- Перевірка 1: підсумок стадії проти матчів ---------------------------- */
function outcomesFromMatches(stage) {
  const rec = new Map();
  const seen = (t) => {
    if (!rec.has(t)) rec.set(t, { w: 0, l: 0 });
    return rec.get(t);
  };
  /* Тільки матчі цієї стадії. Записи в мейджорі не переносяться: команда, що
     вийшла зі стадії 1 з 3-1, починає стадію 2 з нуля, і сума по всьому
     турніру дала б їй 6-1. */
  for (const m of matches) {
    if (m.stage !== stage.title || m.status !== "finished") continue;
    const a = seen(m.team_a);
    const b = seen(m.team_b);
    const aWon = m.score_a > m.score_b;
    (aWon ? a : b).w += 1;
    (aWon ? b : a).l += 1;
  }
  const out = {};
  for (const t of stage.teams) {
    const r = rec.get(t);
    out[t] = r ? `${r.w}-${r.l}` : null;
  }
  return out;
}

async function stageReport(stage) {
  const cards = await all(
    `major_pickem?select=user_id,picks,points,hits,updated_at` +
      `&stage=eq.${stage.stage}&scored_at=not.is.null`,
  );
  const board = await all(
    `major_stage_board?select=rank,user_id,handle,points,hits,saved_at` +
      `&stage=eq.${stage.stage}&order=rank`,
  );

  const derived = outcomesFromMatches(stage);
  const badOutcome = stage.teams.filter((t) => derived[t] !== stage.actual?.[t]);

  let badScore = 0;
  let badShape = 0;
  for (const c of cards) {
    if (Object.keys(c.picks ?? {}).length !== PICKS[stage.kind]) badShape += 1;
    const mine = scoreCard(c.picks, stage.actual, stage.kind);
    if (mine.points !== c.points || mine.hits !== c.hits) badScore += 1;
  }

  /* Свій тайбрейк проти в'юшного: очки → влучання → час збереження → id. */
  const sorted = cards.slice().sort((a, b) =>
    b.points - a.points ||
    b.hits - a.hits ||
    a.updated_at.localeCompare(b.updated_at) ||
    a.user_id.localeCompare(b.user_id));
  let badRank = 0;
  for (let i = 0; i < sorted.length; i += 1) {
    if (board[i]?.user_id !== sorted[i].user_id || board[i]?.rank !== i + 1) badRank += 1;
  }

  return { cards, board, badOutcome, badScore, badShape, badRank };
}

function checks(label, r) {
  const lines = [
    `  підсумок проти матчів:    ${r.badOutcome.length} розбіжностей` +
      (r.badOutcome.length ? ` → ${r.badOutcome.join(", ")}` : ""),
    `  форма карток:             ${r.badShape} розбіжностей`,
    `  очки й влучання:          ${r.badScore} розбіжностей`,
    `  місця проти тайбрейка:    ${r.badRank} розбіжностей`,
  ];
  const ok = !r.badOutcome.length && !r.badShape && !r.badScore && !r.badRank;
  console.log(`\n${label} · карток ${r.cards.length}`);
  for (const l of lines) console.log(l);
  console.log(`  ${ok ? "усе сходиться" : "Є РОЗБІЖНОСТІ — список видавати не можна"}`);
  return ok;
}

/** Межа десятки: чи вирішує її нічия, і якою різницею в часі. */
function edge(all) {
  const board = all.filter((r) => !staff.has(r.user_id));
  const tenth = board[TOP - 1];
  const next = board[TOP];
  if (!tenth || !next) return;
  if (tenth.points !== next.points || tenth.hits !== next.hits) {
    console.log(
      `\n  межа: 10-е ${tenth.points}/${tenth.hits} проти 11-го ${next.points}/${next.hits}` +
        ` — різниця в очках, нічиєї немає`,
    );
    return;
  }
  const gap = (new Date(next.saved_at) - new Date(tenth.saved_at)) / 3600e3;
  console.log(
    `\n  межа: нічия ${tenth.points}/${tenth.hits} — вирішує час збереження картки.` +
      ` ${tenth.handle} зберіг на ${gap.toFixed(1)} год раніше за ${next.handle}`,
  );
}

async function printTop(board, prize) {
  const queue = board.filter((r) => !staff.has(r.user_id)).slice(0, TOP);
  const skipped = board.slice(0, queue.length).filter((r) => staff.has(r.user_id));
  const ids = queue.map((r) => r.user_id);
  const profiles = ids.length
    ? await q(`profiles?select=id,handle,telegram_id&id=in.(${ids.join(",")})`)
    : [];
  const byId = new Map(profiles.map((p) => [p.id, p]));

  console.log(`\n  приз: ${prize}\n`);
  for (const r of skipped) {
    console.log(`   —  ${(r.handle ?? "?").padEnd(22)} ${String(r.rank).padStart(4)} місце — персонал, поза призами`);
  }
  let place = 0;
  for (const row of queue) {
    place += 1;
    const p = byId.get(row.user_id) ?? {};
    const u = await telegram(p.telegram_id);
    const tail = u.at
      ? `${u.at}${u.name && u.name !== row.handle ? ` (${u.name})` : ""}`
      : u.name
        ? `${u.name} — юзернейма немає, писати за id ${p.telegram_id}`
        : /* Без телеграма лишається пошта — єдиний спосіб достукатись. */
          `${u.state} · ${(await email(row.user_id)) ?? "пошти теж немає"}`;
    console.log(
      `  ${String(place).padStart(2)}. ${(row.handle ?? "Без імені").padEnd(22)}` +
        ` ${String(row.points).padStart(4)} очок ${String(row.hits).padStart(2)}/${PICKS.swiss}  ${tail}`,
    );
  }
}

let allOk = true;

for (const stage of stages) {
  if (!stage.scored_at) continue;
  if (ONLY && stage.stage !== ONLY) continue;
  if (FINAL && !ONLY) continue;
  const r = await stageReport(stage);
  allOk = checks(`=== ${stage.title}`, r) && allOk;
  edge(r.board);
  await printTop(r.board, SKIN[stage.stage] ?? "—");
}

if (FINAL) {
  const board = await all("major_pickem_board?select=rank,user_id,handle,points,hits,stages&order=rank");
  console.log(`\n=== Підсумкова таблиця · рядків ${board.length}`);
  console.log("  (перевірки стадій — вище; підсумок це їхня сума)");
  await printTop(board, SKIN.final);
}

console.log(`\n${allOk ? "Перевірки пройдено." : "УВАГА: є розбіжності."}`);
