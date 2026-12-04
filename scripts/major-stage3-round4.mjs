import fs from "node:fs";

/**
 * Четвертий тур стадії 3 — шість матчів, усі BO3, з історією зустрічей.
 *
 * ---------------------------------------------------------------------------
 * Чому шість, а не вісім
 * ---------------------------------------------------------------------------
 * Три тури позаду, і поле вперше розійшлося не навпіл:
 *
 *   3-0 (двоє)  — уже в плей-оф, більше не грають;
 *   2-1 (шестеро) — хто виграє, той у плей-оф;
 *   1-2 (шестеро) — хто програє, той їде;
 *   0-3 (двоє)  — уже поїхали.
 *
 * Тобто грають дванадцять команд із шістнадцяти, і кожен матч туру щось
 * вирішує: у групі 2-1 переможець проходить, у групі 1-2 переможений їде.
 * Нейтральної групи, як у третьому турі, цього разу немає.
 *
 * Групи не переписані руками: скрипт рахує запис кожної команди з
 * РЕЗУЛЬТАТІВ трьох попередніх турів у нашій базі й падає, якщо пара не з
 * тієї групи, яку ставить HLTV. Заразом перевіряється, що в турі рівно
 * дванадцять різних команд, що без матчу лишилися саме 3-0 і 0-3 і що жодна
 * пара не повторює вже зіграного у стадії.
 *
 * ---------------------------------------------------------------------------
 * Історія зустрічей
 * ---------------------------------------------------------------------------
 * Як і в попередніх турах: нижче лежать САМІ КАРТИ, як їх віддає блок h2h на
 * HLTV, а зустрічі скрипт збирає сам, групуючи карти по мітці часу серії
 * (`unix` однаковий у всіх карт однієї серії — це і є її ключ). Велике число
 * на картці рахує ЗУСТРІЧІ, бо під ним стоїть їх список. Контрольна сума —
 * опублікований підсумок HLTV по картах (`TALLY`).
 *
 * Про шапку h2h на HLTV, щоб не наступити ще раз: там три числа —
 * «N Wins · M Overtimes · K Wins». Середнє — це НЕ нічиї і не карти суперника,
 * а скільки з тих карт пішло в овертайм; карти діляться між крайніми двома.
 * Nemiga — Legacy читається як 2:0 по картах (одна з них 25-23), а не 2:1.
 *
 * G2 — Spirit тут найдовша пара туру: десять зустрічей, 1:9 по серіях і 6:19
 * по картах. Коротшати списку нема куди — інакше велике число перестане
 * сходитися з рядками.
 *
 * Пари, час, формат і h2h — зі сторінок матчів HLTV 2400780–2400785. Час із
 * `data-unix`: напис HLTV малює в поясі того, хто дивиться.
 *
 *   node scripts/major-stage3-round4.mjs          — показати
 *   node scripts/major-stage3-round4.mjs --apply  — залити
 */
const APPLY = process.argv.includes("--apply");

const ENV = Object.fromEntries(
  fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/).filter((l) => l.includes("=")).map((l) => {
      const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);
const API = ENV.NEXT_PUBLIC_SUPABASE_URL + "/rest/v1/";
const H = {
  apikey: ENV.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: "Bearer " + ENV.SUPABASE_SERVICE_ROLE_KEY,
  "content-type": "application/json",
};
const j = async (q) => {
  const r = await fetch(API + q, { headers: H });
  const t = await r.text();
  if (!r.ok) throw new Error(`${q}: ${r.status} ${t.slice(0, 200)}`);
  return JSON.parse(t);
};

const SLUG = "pgl-major-singapore-2026";
const STAGE = "Стадія 3";

/**
 * [мітка часу, A, B, формат, група, власний id?].
 * Порядок команд — як на сторінці HLTV.
 */
const R4 = [
  [1796450400000, "nip", "vitality", "BO3", "2-1"],
  [1796450400000, "nemiga", "legacy", "BO3", "1-2"],
  [1796459400000, "onewin", "mouz", "BO3", "2-1"],
  [1796459400000, "natus", "betboom", "BO3", "1-2"],
  /* Власний id: `g2-vs-spirit` зайнятий груповим матчем BLAST Open Porto
     2026 між цими ж командами (G2 0:2). Апсерт із `merge-duplicates`
     переписав би в ньому турнір, стадію, час і статус, а рахунок лишив би
     серпневий — тобто завтрашній матч виглядав би вже зіграним. Рівно це
     сталося з `mongolz-vs-natus`, і вдруге наступати на це не треба.

     Той самий матч стоїть і в історії зустрічей нижче: «2026-08-28, 0 - 2,
     Spirit, BLAST Open Porto 2026». */
  [1796468400000, "g2", "spirit", "BO3", "2-1", "g2-vs-spirit-s3r4"],
  [1796468400000, "aurora", "falcons", "BO3", "1-2"],
];

/** Що на кону в групі — тільки для друку, в базу не їде. */
const STAKE = {
  "3-0": "уже в плей-оф, цей тур пропускають",
  "2-1": "переможець у плей-оф",
  "1-2": "хто програє — їде",
  "0-3": "уже поїхали",
};
/** Групи, які цього туру не грають. Теж звіряється з базою. */
const IDLE = ["3-0", "0-3"];

/**
 * Карти очних зустрічей, найновіші перші. `unix` — мітка часу серії на HLTV
 * (по ній карти групуються в зустрічі), `w` — хто взяв карту, з боку команди A.
 */
const H2H = {
  /* Дві пари цього туру не грали між собою ніколи. */
  "nip-vs-vitality": [],
  "onewin-vs-mouz": [],

  "nemiga-vs-legacy": [
    { ev: "PGL Masters Bucharest 2026", unix: 1792857386000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1792857386000, w: "a" },
  ],
  "natus-vs-betboom": [
    { ev: "IEM Beijing 2026", unix: 1794117194000, w: "a" },
    { ev: "IEM Beijing 2026", unix: 1794117194000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793041326000, w: "b" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793041326000, w: "b" },
    { ev: "IEM Atlanta 2026", unix: 1778972199000, w: "a" },
    { ev: "IEM Atlanta 2026", unix: 1778972199000, w: "a" },
  ],
  "g2-vs-spirit": [
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794491110000, w: "b" },
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794491110000, w: "b" },
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794491110000, w: "a" },
    { ev: "BLAST Open Porto 2026", unix: 1787925148000, w: "b" },
    { ev: "BLAST Open Porto 2026", unix: 1787925148000, w: "b" },
    { ev: "IEM Cologne Major 2026", unix: 1781893932000, w: "b" },
    { ev: "IEM Cologne Major 2026", unix: 1781893932000, w: "b" },
    { ev: "IEM Cologne Major 2026", unix: 1781893932000, w: "a" },
    { ev: "PGL Astana 2026", unix: 1778840352000, w: "b" },
    { ev: "PGL Astana 2026", unix: 1778840352000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776282937000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776282937000, w: "b" },
    { ev: "ESL Pro League Season 23 Stage 2", unix: 1773002864000, w: "b" },
    { ev: "ESL Pro League Season 23 Stage 2", unix: 1773002864000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1770144944000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1770144944000, w: "a" },
    { ev: "IEM Kraków 2026", unix: 1770144944000, w: "b" },
    { ev: "ESL Pro League Season 22", unix: 1759773597000, w: "b" },
    { ev: "ESL Pro League Season 22", unix: 1759773597000, w: "b" },
    { ev: "BLAST Open London 2025", unix: 1756764547000, w: "a" },
    { ev: "BLAST Open London 2025", unix: 1756764547000, w: "a" },
    { ev: "BLAST Open London 2025", unix: 1756764547000, w: "b" },
    { ev: "BLAST Bounty 2025 Season 2", unix: 1754768838000, w: "b" },
    { ev: "BLAST Bounty 2025 Season 2", unix: 1754768838000, w: "a" },
    { ev: "BLAST Bounty 2025 Season 2", unix: 1754768838000, w: "b" },
  ],
  "aurora-vs-falcons": [
    { ev: "Thunderpick World Championship 2026", unix: 1792335608000, w: "a" },
    { ev: "Thunderpick World Championship 2026", unix: 1792335608000, w: "a" },
    { ev: "Thunderpick World Championship 2026", unix: 1792335608000, w: "b" },
    { ev: "ESL Pro League Season 24", unix: 1791122513000, w: "b" },
    { ev: "ESL Pro League Season 24", unix: 1791122513000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1769961831000, w: "a" },
    { ev: "IEM Kraków 2026", unix: 1769961831000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1769961831000, w: "a" },
    { ev: "Esports World Cup 2025", unix: 1755980428000, w: "a" },
    { ev: "Esports World Cup 2025", unix: 1755980428000, w: "a" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "nip-vs-vitality": [0, 0],
  "nemiga-vs-legacy": [2, 0],
  "onewin-vs-mouz": [0, 0],
  "natus-vs-betboom": [4, 2],
  "g2-vs-spirit": [6, 19],
  "aurora-vs-falcons": [6, 4],
};

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}
const kyiv = (ms) => new Date(ms).toLocaleString("uk-UA", {
  timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

/* ------------------------------------- запис кожної команди з нашої ж бази */
const played = await j(
  `matches?select=id,team_a,team_b,score_a,score_b&tournament_slug=eq.${SLUG}` +
  `&stage=eq.${encodeURIComponent(STAGE)}&status=eq.finished`,
);
if (played.length !== 24) {
  throw new Error(`завершених матчів стадії має бути 24 (три тури), а їх ${played.length} — тур 3 ще не дорахований?`);
}
const REC = new Map();
const PAIRED = new Set();
for (const m of played) {
  if (m.score_a === m.score_b) throw new Error(`${m.id}: нічия ${m.score_a}:${m.score_b}`);
  for (const [t, win] of [[m.team_a, m.score_a > m.score_b], [m.team_b, m.score_b > m.score_a]]) {
    const r = REC.get(t) ?? { w: 0, l: 0 };
    if (win) r.w += 1; else r.l += 1;
    REC.set(t, r);
  }
  PAIRED.add([m.team_a, m.team_b].sort().join("|"));
}
const rec = (t) => { const r = REC.get(t); return r ? `${r.w}-${r.l}` : null; };

/** Скільки команд у кожній групі — за базою, а не за пам'яттю. */
const SIZE = {};
for (const t of REC.keys()) SIZE[rec(t)] = (SIZE[rec(t)] ?? 0) + 1;

/* ----------------------------------------------------------- перевірки туру */
const used = [];
const pools = {};
for (const [, a, b, format, pool] of R4) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!rec(t)) throw new Error(`${NAME[t]} не грав попередніх турів — звідки він у четвертому?`);
    if (rec(t) !== pool) {
      throw new Error(`${NAME[t]} має запис ${rec(t)}, а HLTV ставить його в групу ${pool}`);
    }
  }
  if (format !== "BO3") throw new Error(`${NAME[a]} — ${NAME[b]}: четвертий тур стадії 3 весь BO3`);
  if (PAIRED.has([a, b].sort().join("|"))) {
    throw new Error(`${NAME[a]} — ${NAME[b]} уже грали в цій стадії`);
  }
  used.push(a, b);
  pools[pool] = (pools[pool] ?? 0) + 1;
}
if (used.length !== 12 || new Set(used).size !== 12) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 12`);
}
/* Без матчу лишаються рівно ті, кому він уже не потрібен. Якби без матчу
   лишилася команда з 2-1 або 1-2, це означало б, що пару пропустили. */
for (const t of REC.keys()) {
  if (used.includes(t)) continue;
  if (!IDLE.includes(rec(t))) throw new Error(`${NAME[t]} (${rec(t)}) лишився без матчу`);
}
/* Матчів у групі рівно вдвічі менше, ніж команд із таким записом. */
for (const [p, n] of Object.entries(pools)) {
  if (SIZE[p] !== n * 2) {
    throw new Error(`група ${p}: ${n} матчів на ${SIZE[p]} команд — не сходиться`);
  }
}
for (const p of Object.keys(SIZE)) {
  if (!pools[p] && !IDLE.includes(p)) throw new Error(`група ${p} (${SIZE[p]} команд) лишилася без матчів`);
}

/* --------------------------------------------- зустрічі з карт, звірка з HLTV */
function buildH2h(id) {
  const maps = H2H[id];
  if (!maps) throw new Error(`немає h2h для ${id}`);
  const mapWins = [maps.filter((x) => x.w === "a").length, maps.filter((x) => x.w === "b").length];
  const want = TALLY[id];
  if (mapWins[0] !== want[0] || mapWins[1] !== want[1]) {
    throw new Error(`${id}: карт порахувалося ${mapWins[0]}:${mapWins[1]}, а HLTV каже ${want[0]}:${want[1]}`);
  }
  const order = [];
  const byMatch = new Map();
  for (const x of maps) {
    if (!byMatch.has(x.unix)) { byMatch.set(x.unix, { ev: x.ev, unix: x.unix, a: 0, b: 0 }); order.push(x.unix); }
    byMatch.get(x.unix)[x.w] += 1;
  }
  const series = order.map((mid) => {
    const s = byMatch.get(mid);
    if (s.a === s.b) throw new Error(`${id}: серія ${mid} без переможця (${s.a}:${s.b})`);
    return {
      event: s.ev,
      score: `${s.a} - ${s.b}`,
      winner: s.a > s.b ? "a" : "b",
      /* Дата в київському поясі, а не в UTC: матч, що починався ввечері за
         Києвом, в UTC нерідко припадає на попередню добу, і підпис розходився
         з тим, що пише HLTV і що пам'ятає глядач. Пояс тут той самий, у якому
         сайт показує решту часу. */
      date: new Date(s.unix).toLocaleDateString("en-CA", { timeZone: "Europe/Kyiv" }),
    };
  });
  for (let i = 1; i < series.length; i++) {
    if (series[i].date > series[i - 1].date) {
      throw new Error(`${id}: зустрічі не за спаданням дати (${series[i - 1].date} → ${series[i].date})`);
    }
  }
  return {
    a: series.filter((s) => s.winner === "a").length,
    b: series.filter((s) => s.winner === "b").length,
    series,
    _maps: mapWins,
  };
}

console.log("після трьох турів:");
for (const g of ["3-0", "2-1", "1-2", "0-3"]) {
  console.log(`  ${g} (${SIZE[g] ?? 0}):  ${[...REC].filter(([, r]) => `${r.w}-${r.l}` === g).map(([t]) => NAME[t]).join(", ")}`);
  console.log(`         ${STAKE[g]}`);
}

console.log("\nКиїв            гр.   матч                                    h2h (зустрічі)  карти");
const rows = [];
const now = new Date().toISOString();
for (const [ms, a, b, format, pool, own] of R4) {
  /* `key` — природний ключ пари, по ньому лежать H2H і TALLY; `id` — те, під
     чим матч ляже в базу. Збігаються скрізь, окрім пар із власним id. */
  const key = `${a}-vs-${b}`;
  const id = own ?? key;
  const h2h = buildH2h(key);
  const { _maps, ...clean } = h2h;
  console.log(
    `  ${kyiv(ms)}   ${pool}   ${(NAME[a] + " — " + NAME[b]).padEnd(37)} ` +
    `${String(clean.a + ":" + clean.b).padStart(6)} (${clean.series.length})` +
    `      ${_maps[0]}:${_maps[1]}`,
  );
  rows.push({
    id,
    tournament_slug: SLUG,
    is_event: false,
    team_a: a,
    team_b: b,
    status: "upcoming",
    format,
    stage: STAGE,
    start_at: new Date(ms).toISOString(),
    open_questions: 0,
    max_reward: 0,
    h2h: clean,
    updated_at: now,
  });
}

console.log("\nзустрічі по матчах:");
for (const r of rows) {
  if (!r.h2h.series.length) {
    console.log(`  ${NAME[r.team_a]} — ${NAME[r.team_b]}: не грали ні разу`);
    continue;
  }
  console.log(`  ${NAME[r.team_a]} — ${NAME[r.team_b]}  ${r.h2h.a}:${r.h2h.b}`);
  for (const s of r.h2h.series) {
    console.log(`     ${s.date}  ${s.score}  ${(s.winner === "a" ? NAME[r.team_a] : NAME[r.team_b]).padEnd(16)}  ·  ${s.event}`);
  }
}

/* ------------------------------------------------- чужі id не переписуємо */
/* Урок `mongolz-vs-natus`: апсерт із `merge-duplicates` переписує лише ті
   колонки, що є в запиті, тож збіг id не падає — він мовчки краде чужий
   матч разом із прогнозами на ньому. */
const clash = await j(`matches?select=id,tournament_slug,stage,status,score_a,score_b&id=in.(${rows.map((r) => r.id).join(",")})`);
for (const c of clash) {
  if (c.tournament_slug !== SLUG || (c.score_a ?? 0) || (c.score_b ?? 0)) {
    throw new Error(
      `id ${c.id} уже зайнятий: турнір ${c.tournament_slug}, стадія «${c.stage}», ` +
      `${c.status} ${c.score_a}:${c.score_b}. Потрібен власний id, як у mongolz-vs-natus-s2r5.`,
    );
  }
}
console.log(`\nid вільні: ${rows.length - clash.length} нових, ${clash.length} уже наші`);

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
} else {
  const r = await fetch(API + "matches", {
    method: "POST",
    headers: { ...H, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  const back = await j(`matches?select=id&tournament_slug=eq.${SLUG}&stage=eq.${encodeURIComponent(STAGE)}`);
  console.log(`\nзалито: ${rows.length}. Матчів стадії 3 у базі: ${back.length}`);
}
