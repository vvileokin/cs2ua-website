import fs from "node:fs";

/**
 * Останній день мейджора: матч за третє місце й гранд-фінал.
 *
 * ---------------------------------------------------------------------------
 * Звідки пари
 * ---------------------------------------------------------------------------
 * З наших же півфіналів. Переможці йдуть у фінал, ті, хто програв, — у матч
 * за третє; першим у парі стоїть той, хто грав у раннішому півфіналі, і саме
 * так їх ставить HLTV. Пари з HLTV теж вписані (`FINAL`), і скрипт падає,
 * якщо вони розійшлися з виведеними: помилитися можна тільки двічі однаково.
 *
 * ---------------------------------------------------------------------------
 * Формати різні, і це не дрібниця
 * ---------------------------------------------------------------------------
 * Фінал — BO5, матч за третє — BO3. Від формату залежить і ціна на перемогу
 * (та сама перевага по карті дає більшу перевагу в довшій серії), і сам набір
 * рахунків, на які можна ставити. Тому формат тут — поле, яке перевіряється,
 * а не підпис.
 *
 * ---------------------------------------------------------------------------
 * Чого скрипт НЕ робить
 * ---------------------------------------------------------------------------
 * Не чіпає `major_stages`. Картка плей-офа замкнулася з першим чвертьфіналом
 * і тримає картки живих людей; `opening` — це те, з чого вони складені.
 *
 * Час, формат і h2h — зі сторінок HLTV 2400795 і 2400796, час із `data-unix`.
 *
 *   node scripts/major-final.mjs          — показати
 *   node scripts/major-final.mjs --apply  — залити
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
const SEMI = "Півфінал";

/** [мітка часу, A, B, формат, стадія, власний id]. Раніший матч першим. */
const FINAL = [
  [1797143400000, "g2", "onewin", "BO3", "За 3-тє місце", "g2-vs-onewin-3rd"],
  [1797156000000, "natus", "furia", "BO5", "Фінал", "natus-vs-furia-gf"],
];

/**
 * Карти очних зустрічей, найновіші перші. `unix` — мітка часу серії на HLTV
 * (по ній карти групуються в зустрічі), `w` — хто взяв карту, з боку A.
 */
const H2H = {
  /* Двічі за цей сезон, і рівно навпіл: на цьому ж мейджорі, у другій
     стадії, G2 взяла 2:0, а місяцем раніше в EPL програла 1:2. */
  "g2-vs-onewin": [
    { ev: "PGL Major Singapore 2026 Stage 2", unix: 1795946656000, w: "a" },
    { ev: "PGL Major Singapore 2026 Stage 2", unix: 1795946656000, w: "a" },
    { ev: "ESL Pro League Season 24", unix: 1791132627000, w: "b" },
    { ev: "ESL Pro League Season 24", unix: 1791132627000, w: "a" },
    { ev: "ESL Pro League Season 24", unix: 1791132627000, w: "b" },
  ],
  /* Тринадцять зустрічей за три роки — найдовша історія з усіх пар цього
     плей-офа. Остання була десять днів тому, в третій стадії цього ж
     мейджора: FURIA 2:1. */
  "natus-vs-furia": [
    { ev: "PGL Major Singapore 2026", unix: 1796307803000, w: "b" },
    { ev: "PGL Major Singapore 2026", unix: 1796307803000, w: "b" },
    { ev: "PGL Major Singapore 2026", unix: 1796307803000, w: "a" },
    { ev: "IEM Beijing 2026", unix: 1793713199000, w: "b" },
    { ev: "IEM Beijing 2026", unix: 1793713199000, w: "b" },
    { ev: "IEM Beijing 2026", unix: 1793713199000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1792949842000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1792949842000, w: "a" },
    { ev: "IEM Rio 2026", unix: 1776201515000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776201515000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776201515000, w: "a" },
    { ev: "IEM Kraków 2026", unix: 1770067116000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1770067116000, w: "a" },
    { ev: "IEM Kraków 2026", unix: 1770067116000, w: "b" },
    { ev: "StarLadder Budapest Major 2025", unix: 1765578493000, w: "a" },
    { ev: "StarLadder Budapest Major 2025", unix: 1765578493000, w: "b" },
    { ev: "StarLadder Budapest Major 2025", unix: 1765578493000, w: "a" },
    { ev: "StarLadder Budapest Major 2025", unix: 1764865782000, w: "b" },
    { ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "b" },
    { ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "b" },
    { ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "b" },
    { ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "a" },
    { ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "a" },
    { ev: "BLAST Open Lisbon 2025", unix: 1742508088000, w: "a" },
    { ev: "BLAST Open Lisbon 2025", unix: 1742508088000, w: "a" },
    { ev: "IEM Katowice 2025", unix: 1738438783000, w: "a" },
    { ev: "IEM Katowice 2025", unix: 1738438783000, w: "a" },
    { ev: "IEM Rio 2024", unix: 1728499041000, w: "b" },
    { ev: "IEM Rio 2024", unix: 1728499041000, w: "b" },
    { ev: "Esports World Cup 2024", unix: 1721236934000, w: "a" },
    { ev: "Esports World Cup 2024", unix: 1721236934000, w: "a" },
    { ev: "Gamers8 2023", unix: 1692223280000, w: "a" },
    { ev: "Gamers8 2023", unix: 1692223280000, w: "a" },
    { ev: "Gamers8 2023", unix: 1692223280000, w: "b" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "g2-vs-onewin": [3, 2],
  "natus-vs-furia": [18, 16],
};

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}
const kyiv = (ms) => new Date(ms).toLocaleString("uk-UA", {
  timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

/* ------------------------------------------- пари з наших же півфіналів */
const semis = await j(
  `matches?select=id,team_a,team_b,score_a,score_b,status,start_at&tournament_slug=eq.${SLUG}` +
  `&stage=eq.${encodeURIComponent(SEMI)}&order=start_at`,
);
if (semis.length !== 2) throw new Error(`півфіналів у базі ${semis.length}, а має бути 2`);
const unplayed = semis.filter((m) => m.status !== "finished");
if (unplayed.length) throw new Error(`ще не дограно: ${unplayed.map((m) => m.id).join(", ")}`);

const sides = semis.map((m) => {
  if (m.score_a === m.score_b) throw new Error(`${m.id}: нічия ${m.score_a}:${m.score_b}`);
  const aWon = m.score_a > m.score_b;
  return { won: aWon ? m.team_a : m.team_b, lost: aWon ? m.team_b : m.team_a, id: m.id };
});

console.log("півфінали дограні:");
for (const s of sides) console.log(`  ${s.id.padEnd(20)} → ${NAME[s.won]} (програла ${NAME[s.lost]})`);

/* Порядок пар — за часом півфіналів: `semis` уже відсортовані. */
const derived = {
  "За 3-тє місце": [sides[0].lost, sides[1].lost],
  "Фінал": [sides[0].won, sides[1].won],
};

/* ------------------------------------------------- звірка з парами HLTV */
for (const [i, [, a, b, format, stage]] of FINAL.entries()) {
  for (const t of [a, b]) if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
  const [da, db] = derived[stage] ?? [];
  if (a !== da || b !== db) {
    throw new Error(
      `${stage}: з наших півфіналів виходить ${NAME[da]} — ${NAME[db]}, ` +
      `а в скрипті стоїть ${NAME[a]} — ${NAME[b]}`,
    );
  }
  if (i === 1 && format !== "BO5") throw new Error("гранд-фінал мейджора — BO5");
  if (i === 0 && format !== "BO3") throw new Error("матч за третє місце — BO3");
}
if (new Set(FINAL.flatMap(([, a, b]) => [a, b])).size !== 4) {
  throw new Error("команда зустрічається в обох матчах");
}
if (FINAL[1][0] < FINAL[0][0]) throw new Error("матчі стоять не за часом");
console.log("\nпари з HLTV збіглися з нашими результатами");

/* --------------------------------------- зустрічі з карт, звірка з HLTV */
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
      /* Дата в київському поясі, а не в UTC. */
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

console.log("\nостанній день:");
const rows = [];
const now = new Date().toISOString();
for (const [ms, a, b, format, stage, id] of FINAL) {
  const h2h = buildH2h(`${a}-vs-${b}`);
  const { _maps, ...clean } = h2h;
  console.log(
    `  ${stage.padEnd(14)} ${kyiv(ms)}  ${(NAME[a] + " — " + NAME[b]).padEnd(30)} ${format}  ` +
    `h2h ${clean.a}:${clean.b} (${clean.series.length} зустрічей)  карти ${_maps[0]}:${_maps[1]}`,
  );
  rows.push({
    id,
    tournament_slug: SLUG,
    is_event: false,
    team_a: a,
    team_b: b,
    status: "upcoming",
    format,
    stage,
    start_at: new Date(ms).toISOString(),
    open_questions: 0,
    max_reward: 0,
    h2h: clean,
    updated_at: now,
  });
}

console.log("\nзустрічі по матчах:");
for (const r of rows) {
  console.log(`  ${NAME[r.team_a]} — ${NAME[r.team_b]}  ${r.h2h.a}:${r.h2h.b}`);
  for (const s of r.h2h.series) {
    console.log(`     ${s.date}  ${s.score}  ${(s.winner === "a" ? NAME[r.team_a] : NAME[r.team_b]).padEnd(16)}  ·  ${s.event}`);
  }
}

/* ------------------------------------------------- чужі id не переписуємо */
const ids = rows.map((r) => r.id);
const existing = await j(`matches?select=id,stage,team_a,team_b&id=in.(${ids.join(",")})`);
for (const e of existing) {
  const mine = rows.find((r) => r.id === e.id);
  if (e.team_a !== mine.team_a || e.team_b !== mine.team_b) {
    throw new Error(`${e.id} уже зайнятий іншим матчем: ${e.team_a} — ${e.team_b}`);
  }
  console.log(`\n  (${e.id} уже є — оновлю)`);
}

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
  process.exit(0);
}

const r = await fetch(API + "matches", {
  method: "POST",
  headers: { ...H, Prefer: "resolution=merge-duplicates,return=representation" },
  body: JSON.stringify(rows),
});
if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
console.log(`\nзалито: ${(await r.json()).length}`);
