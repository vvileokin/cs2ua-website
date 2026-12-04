import fs from "node:fs";

/**
 * Третій тур стадії 3 — вісім матчів, усі BO3, з історією зустрічей.
 *
 * ---------------------------------------------------------------------------
 * Тур, де вперше є що втрачати
 * ---------------------------------------------------------------------------
 * Поле розійшлося на три групи, і дві з них вирішальні:
 *
 *   2-0 (четверо) — хто виграє, той у плей-оф з 3-0;
 *   1-1 (восьмеро) — ще нічого не вирішується;
 *   0-2 (четверо) — хто програє, той їде з 0-3.
 *
 * HLTV пише це просто у форматі матчу («Swiss round 3 (teams with a 2-0
 * record). Winner advances…»), і група взята сюди в `R3` п'ятим полем. Але
 * звіряється вона не зі списком, переписаним руками, а з РЕЗУЛЬТАТАМИ двох
 * попередніх турів у нашій базі: скрипт сам рахує запис кожної команди й
 * падає, якщо пара не з тієї групи. Щоб помилка пройшла, треба однаково
 * помилитися і тут, і на HLTV, і в наших же рахунках.
 *
 * Заразом перевіряється, що групи правильного розміру (їх розмір теж
 * береться з бази, а не з голови), що жодна пара не повторює вже зіграного
 * і що кожна з шістнадцяти команд грає рівно раз.
 *
 * ---------------------------------------------------------------------------
 * Історія зустрічей
 * ---------------------------------------------------------------------------
 * Як і в попередніх турах: нижче лежать САМІ КАРТИ, як їх віддає блок h2h на
 * HLTV, а зустрічі скрипт збирає сам, групуючи по id серії. Велике число на
 * картці рахує ЗУСТРІЧІ, бо під ним стоїть їх список. Контрольна сума —
 * опублікований підсумок HLTV по картах (`TALLY`).
 *
 * NAVI — Vitality тут окремий випадок: тринадцять зустрічей за три роки і
 * 1:12 по серіях, 5:28 по картах. Список довгий і невеселий, але коротшати
 * йому нема куди — інакше велике число перестане сходитися з рядками.
 *
 * Пари, час, формат і h2h — зі сторінок матчів HLTV 2400772–2400779. Час із
 * `data-unix`: напис HLTV малює в поясі того, хто дивиться.
 *
 *   node scripts/major-stage3-round3.mjs          — показати
 *   node scripts/major-stage3-round3.mjs --apply  — залити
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
const R3 = [
  [1796356800000, "mouz", "nemiga", "BO3", "1-1"],
  [1796356800000, "g2", "legacy", "BO3", "1-1"],
  [1796365800000, "natus", "vitality", "BO3", "1-1"],
  [1796365800000, "falcons", "nip", "BO3", "1-1"],
  /* Власний id: `fut-vs-spirit` зайнятий гранд-фіналом EWC 2026 від 23
     серпня між цими ж командами (FUT 1:3). Апсерт із `merge-duplicates`
     переписав би в ньому турнір, стадію, час і статус, а рахунок із картами
     лишив би серпневі — тобто завтрашній матч виглядав би вже зіграним, а
     фінал EWC переїхав би в мейджор. Рівно це сталося з `mongolz-vs-natus`,
     і вдруге наступати на це не треба.

     Той самий матч, до речі, стоїть і в історії зустрічей нижче: «2026-08-23,
     1 - 3, Spirit, Esports World Cup 2026». */
  [1796374800000, "fut", "spirit", "BO3", "2-0", "fut-vs-spirit-s3r3"],
  [1796374800000, "astralis", "betboom", "BO3", "0-2"],
  [1796383800000, "furia", "onewin", "BO3", "2-0"],
  [1796383800000, "aurora", "hundredthieves", "BO3", "0-2"],
];

/** Що на кону в групі — тільки для друку, в базу не їде. */
const STAKE = {
  "2-0": "переможець у плей-оф з 3-0",
  "1-1": "ще нічого не вирішується",
  "0-2": "хто програє — їде з 0-3",
};

/**
 * Карти очних зустрічей, найновіші перші. `m` — id серії на HLTV (по ньому
 * карти групуються в зустрічі), `w` — хто взяв карту, з боку команди A.
 */
const H2H = {
  /* Три пари цього туру не грали між собою ніколи. */
  "mouz-vs-nemiga": [],
  "furia-vs-onewin": [],
  "aurora-vs-hundredthieves": [],

  "g2-vs-legacy": [
    { m: 2397623, ev: "FISSURE Playground 3", unix: 1789302485000, w: "b" },
    { m: 2397623, ev: "FISSURE Playground 3", unix: 1789302485000, w: "b" },
    { m: 2397623, ev: "FISSURE Playground 3", unix: 1789302485000, w: "b" },
    { m: 2394992, ev: "IEM Cologne Major 2026", unix: 1781462258000, w: "a" },
    { m: 2394992, ev: "IEM Cologne Major 2026", unix: 1781462258000, w: "a" },
    { m: 2391025, ev: "ESL Pro League Season 23 Stage 1", unix: 1772490310000, w: "b" },
    { m: 2391025, ev: "ESL Pro League Season 23 Stage 1", unix: 1772490310000, w: "b" },
  ],
  "natus-vs-vitality": [
    { m: 2399753, ev: "PGL Masters Bucharest 2026", unix: 1793279049000, w: "b" },
    { m: 2399753, ev: "PGL Masters Bucharest 2026", unix: 1793279049000, w: "b" },
    { m: 2399753, ev: "PGL Masters Bucharest 2026", unix: 1793279049000, w: "a" },
    { m: 2399747, ev: "PGL Masters Bucharest 2026", unix: 1793129738000, w: "b" },
    { m: 2399747, ev: "PGL Masters Bucharest 2026", unix: 1793129738000, w: "b" },
    { m: 2398731, ev: "ESL Pro League Season 24", unix: 1791140526000, w: "b" },
    { m: 2398731, ev: "ESL Pro League Season 24", unix: 1791140526000, w: "a" },
    { m: 2398731, ev: "ESL Pro League Season 24", unix: 1791140526000, w: "b" },
    { m: 2394174, ev: "IEM Atlanta 2026", unix: 1778891942000, w: "a" },
    { m: 2394174, ev: "IEM Atlanta 2026", unix: 1778891942000, w: "a" },
    { m: 2394174, ev: "IEM Atlanta 2026", unix: 1778891942000, w: "b" },
    { m: 2393350, ev: "BLAST Rivals 2026 Season 1", unix: 1777841185000, w: "b" },
    { m: 2393350, ev: "BLAST Rivals 2026 Season 1", unix: 1777841185000, w: "b" },
    { m: 2393350, ev: "BLAST Rivals 2026 Season 1", unix: 1777841185000, w: "b" },
    { m: 2393241, ev: "IEM Rio 2026", unix: 1776455941000, w: "b" },
    { m: 2393241, ev: "IEM Rio 2026", unix: 1776455941000, w: "b" },
    { m: 2391775, ev: "BLAST Open Rotterdam 2026", unix: 1774792315000, w: "b" },
    { m: 2391775, ev: "BLAST Open Rotterdam 2026", unix: 1774792315000, w: "b" },
    { m: 2391775, ev: "BLAST Open Rotterdam 2026", unix: 1774792315000, w: "b" },
    { m: 2388115, ev: "StarLadder Budapest Major 2025", unix: 1765037441000, w: "b" },
    { m: 2388115, ev: "StarLadder Budapest Major 2025", unix: 1765037441000, w: "b" },
    { m: 2382616, ev: "BLAST.tv Austin Major 2025", unix: 1750450584000, w: "b" },
    { m: 2382616, ev: "BLAST.tv Austin Major 2025", unix: 1750450584000, w: "b" },
    { m: 2374326, ev: "IEM Cologne 2024", unix: 1724012978000, w: "b" },
    { m: 2374326, ev: "IEM Cologne 2024", unix: 1724012978000, w: "b" },
    { m: 2374326, ev: "IEM Cologne 2024", unix: 1724012978000, w: "a" },
    { m: 2374326, ev: "IEM Cologne 2024", unix: 1724012978000, w: "b" },
    { m: 2368526, ev: "BLAST Premier World Final 2023", unix: 1702743708000, w: "b" },
    { m: 2368526, ev: "BLAST Premier World Final 2023", unix: 1702743708000, w: "b" },
    { m: 2368516, ev: "BLAST Premier World Final 2023", unix: 1702462969000, w: "b" },
    { m: 2368516, ev: "BLAST Premier World Final 2023", unix: 1702462969000, w: "b" },
    { m: 2365793, ev: "Gamers8 2023", unix: 1692311351000, w: "b" },
    { m: 2365793, ev: "Gamers8 2023", unix: 1692311351000, w: "b" },
  ],
  "falcons-vs-nip": [
    { m: 2399385, ev: "Thunderpick World Championship 2026", unix: 1791988661000, w: "a" },
    { m: 2399385, ev: "Thunderpick World Championship 2026", unix: 1791988661000, w: "a" },
  ],
  "fut-vs-spirit": [
    { m: 2399853, ev: "BLAST Rivals 2026 Season 2", unix: 1794388572000, w: "b" },
    { m: 2399853, ev: "BLAST Rivals 2026 Season 2", unix: 1794388572000, w: "a" },
    { m: 2399853, ev: "BLAST Rivals 2026 Season 2", unix: 1794388572000, w: "b" },
    { m: 2396614, ev: "Esports World Cup 2026", unix: 1787503804000, w: "b" },
    { m: 2396614, ev: "Esports World Cup 2026", unix: 1787503804000, w: "b" },
    { m: 2396614, ev: "Esports World Cup 2026", unix: 1787503804000, w: "b" },
    { m: 2396614, ev: "Esports World Cup 2026", unix: 1787503804000, w: "a" },
  ],
  "astralis-vs-betboom": [
    { m: 2397606, ev: "FISSURE Playground 3", unix: 1788963385000, w: "b" },
    { m: 2397606, ev: "FISSURE Playground 3", unix: 1788963385000, w: "b" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "mouz-vs-nemiga": [0, 0],
  "g2-vs-legacy": [2, 5],
  "natus-vs-vitality": [5, 28],
  "falcons-vs-nip": [2, 0],
  "fut-vs-spirit": [2, 5],
  "astralis-vs-betboom": [0, 2],
  "furia-vs-onewin": [0, 0],
  "aurora-vs-hundredthieves": [0, 0],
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
if (played.length !== 16) {
  throw new Error(`завершених матчів стадії має бути 16 (два тури), а їх ${played.length} — тур 2 ще не дорахований?`);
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
for (const [, a, b, format, pool] of R3) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!rec(t)) throw new Error(`${NAME[t]} не грав попередніх турів — звідки він у третьому?`);
    if (rec(t) !== pool) {
      throw new Error(`${NAME[t]} має запис ${rec(t)}, а HLTV ставить його в групу ${pool}`);
    }
  }
  if (format !== "BO3") throw new Error(`${NAME[a]} — ${NAME[b]}: третій тур стадії 3 весь BO3`);
  if (PAIRED.has([a, b].sort().join("|"))) {
    throw new Error(`${NAME[a]} — ${NAME[b]} уже грали в цій стадії`);
  }
  used.push(a, b);
  pools[pool] = (pools[pool] ?? 0) + 1;
}
if (used.length !== 16 || new Set(used).size !== 16) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 16`);
}
for (const t of REC.keys()) if (!used.includes(t)) throw new Error(`${NAME[t]} лишився без матчу`);
/* Матчів у групі рівно вдвічі менше, ніж команд із таким записом. */
for (const [p, n] of Object.entries(pools)) {
  if (SIZE[p] !== n * 2) {
    throw new Error(`група ${p}: ${n} матчів на ${SIZE[p]} команд — не сходиться`);
  }
}
for (const p of Object.keys(SIZE)) {
  if (!pools[p]) throw new Error(`група ${p} (${SIZE[p]} команд) лишилася без матчів`);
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
    if (!byMatch.has(x.m)) { byMatch.set(x.m, { ev: x.ev, unix: x.unix, a: 0, b: 0 }); order.push(x.m); }
    byMatch.get(x.m)[x.w] += 1;
  }
  const series = order.map((mid) => {
    const s = byMatch.get(mid);
    if (s.a === s.b) throw new Error(`${id}: серія ${mid} без переможця (${s.a}:${s.b})`);
    return {
      event: s.ev,
      score: `${s.a} - ${s.b}`,
      winner: s.a > s.b ? "a" : "b",
      date: new Date(s.unix).toISOString().slice(0, 10),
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

console.log("після двох турів:");
for (const g of ["2-0", "1-1", "0-2"]) {
  console.log(`  ${g} (${SIZE[g] ?? 0}):  ${[...REC].filter(([, r]) => `${r.w}-${r.l}` === g).map(([t]) => NAME[t]).join(", ")}`);
  console.log(`         ${STAKE[g]}`);
}

console.log("\nКиїв            гр.   матч                                    h2h (зустрічі)  карти");
const rows = [];
const now = new Date().toISOString();
for (const [ms, a, b, format, pool, own] of R3) {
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
