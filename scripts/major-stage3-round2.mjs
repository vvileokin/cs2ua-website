import fs from "node:fs";

/**
 * Другий тур стадії 3 — вісім матчів, усі BO3, з історією зустрічей.
 *
 * ---------------------------------------------------------------------------
 * Як перевіряється сітка
 * ---------------------------------------------------------------------------
 * У швейцарці другий тур зводить тих, хто має однаковий запис: чотири матчі
 * серед 1-0 і чотири серед 0-1. HLTV пише це просто в форматі матчу —
 * «Swiss round 2 (teams with a 1-0 record)», — і цей рядок узятий сюди в
 * `R2` п'ятим полем.
 *
 * Але звіряється він не зі списком, переписаним руками, а з РЕЗУЛЬТАТАМИ
 * першого туру, які вже лежать у нашій базі. Скрипт сам рахує запис кожної
 * команди з завершених матчів стадії і падає, якщо пара не з тієї групи або
 * якщо запис не сходиться з тим, що каже HLTV. Так помилка в наборі пар не
 * може пройти мовчки: щоб вона пройшла, треба однаково помилитися і тут, і
 * на HLTV, і в наших же рахунках.
 *
 * Заразом перевіряється, що жодна пара не повторює першого туру, що кожна з
 * шістнадцяти команд грає рівно раз і що формат усюди BO3.
 *
 * ---------------------------------------------------------------------------
 * Історія зустрічей
 * ---------------------------------------------------------------------------
 * Так само, як у першому турі: нижче лежать САМІ КАРТИ, як їх віддає блок
 * h2h на HLTV, а зустрічі скрипт збирає сам, групуючи по id серії. Великий
 * рахунок на картці рахує ЗУСТРІЧІ, а не карти, бо під ним стоїть їх список,
 * і число, яке не сходиться зі списком під собою, читається як помилка.
 * Контрольна сума — опублікований підсумок HLTV по картах (`TALLY`).
 *
 * FURIA — NAVI тут окремий випадок: дванадцять зустрічей за три роки і рівно
 * 6:6. Список довгий, і це правильно — коротшати йому нема куди, бо тоді
 * велике число перестане сходитися з рядками під ним.
 *
 * Пари, час, формат і h2h — зі сторінок матчів HLTV 2400764–2400771. Час із
 * `data-unix`: напис HLTV малює в поясі того, хто дивиться.
 *
 *   node scripts/major-stage3-round2.mjs          — показати
 *   node scripts/major-stage3-round2.mjs --apply  — залити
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

/** [мітка часу, A, B, формат, група]. Порядок команд — як на сторінці HLTV. */
const R2 = [
  [1796270400000, "spirit", "nemiga", "BO3", "1-0"],
  [1796270400000, "mouz", "hundredthieves", "BO3", "0-1"],
  [1796279400000, "fut", "g2", "BO3", "1-0"],
  [1796279400000, "betboom", "legacy", "BO3", "0-1"],
  [1796288400000, "falcons", "onewin", "BO3", "1-0"],
  [1796288400000, "vitality", "astralis", "BO3", "0-1"],
  [1796297400000, "furia", "natus", "BO3", "1-0"],
  [1796297400000, "aurora", "nip", "BO3", "0-1"],
];

/**
 * Карти очних зустрічей, найновіші перші. `m` — id серії на HLTV (по ньому
 * карти групуються в зустрічі), `w` — хто взяв карту, з боку команди A.
 */
const H2H = {
  /* Чотири пари цього туру не грали між собою ніколи. Порожній список — не
     прогалина, а відповідь: фронт малює «Команди не грали між собою раніше». */
  "spirit-vs-nemiga": [],
  "mouz-vs-hundredthieves": [],
  "falcons-vs-onewin": [],
  "vitality-vs-astralis": [],

  "fut-vs-g2": [
    { m: 2394973, ev: "IEM Cologne Major 2026", unix: 1781275741000, w: "b" },
    { m: 2394973, ev: "IEM Cologne Major 2026", unix: 1781275741000, w: "a" },
    { m: 2394973, ev: "IEM Cologne Major 2026", unix: 1781275741000, w: "b" },
    { m: 2394887, ev: "IEM Cologne Major 2026 Stage 2", unix: 1780868445000, w: "a" },
    { m: 2394887, ev: "IEM Cologne Major 2026 Stage 2", unix: 1780868445000, w: "b" },
    { m: 2394887, ev: "IEM Cologne Major 2026 Stage 2", unix: 1780868445000, w: "a" },
    { m: 2391132, ev: "ESL Pro League Season 23 Stage 2", unix: 1773168119000, w: "a" },
    { m: 2391132, ev: "ESL Pro League Season 23 Stage 2", unix: 1773168119000, w: "a" },
    { m: 2391132, ev: "ESL Pro League Season 23 Stage 2", unix: 1773168119000, w: "b" },
    { m: 2389645, ev: "IEM Kraków 2026", unix: 1769970798000, w: "b" },
    { m: 2389645, ev: "IEM Kraków 2026", unix: 1769970798000, w: "b" },
    { m: 2389645, ev: "IEM Kraków 2026", unix: 1769970798000, w: "a" },
  ],
  "betboom-vs-legacy": [
    { m: 2399413, ev: "Thunderpick World Championship 2026", unix: 1792182516000, w: "a" },
    { m: 2399413, ev: "Thunderpick World Championship 2026", unix: 1792182516000, w: "b" },
    { m: 2399413, ev: "Thunderpick World Championship 2026", unix: 1792182516000, w: "a" },
    { m: 2394177, ev: "IEM Atlanta 2026", unix: 1779035118000, w: "b" },
    { m: 2394177, ev: "IEM Atlanta 2026", unix: 1779035118000, w: "b" },
  ],
  "furia-vs-natus": [
    { m: 2399996, ev: "IEM Beijing 2026", unix: 1793713199000, w: "a" },
    { m: 2399996, ev: "IEM Beijing 2026", unix: 1793713199000, w: "a" },
    { m: 2399996, ev: "IEM Beijing 2026", unix: 1793713199000, w: "b" },
    { m: 2399733, ev: "PGL Masters Bucharest 2026", unix: 1792949842000, w: "b" },
    { m: 2399733, ev: "PGL Masters Bucharest 2026", unix: 1792949842000, w: "b" },
    { m: 2393228, ev: "IEM Rio 2026", unix: 1776201515000, w: "a" },
    { m: 2393228, ev: "IEM Rio 2026", unix: 1776201515000, w: "a" },
    { m: 2393228, ev: "IEM Rio 2026", unix: 1776201515000, w: "b" },
    { m: 2389653, ev: "IEM Kraków 2026", unix: 1770067116000, w: "a" },
    { m: 2389653, ev: "IEM Kraków 2026", unix: 1770067116000, w: "b" },
    { m: 2389653, ev: "IEM Kraków 2026", unix: 1770067116000, w: "a" },
    { m: 2388127, ev: "StarLadder Budapest Major 2025", unix: 1765578493000, w: "b" },
    { m: 2388127, ev: "StarLadder Budapest Major 2025", unix: 1765578493000, w: "a" },
    { m: 2388127, ev: "StarLadder Budapest Major 2025", unix: 1765578493000, w: "b" },
    /* Одна карта — це BO1 групового етапу, а не обрізана серія. */
    { m: 2388097, ev: "StarLadder Budapest Major 2025", unix: 1764865782000, w: "a" },
    { m: 2386809, ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "a" },
    { m: 2386809, ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "a" },
    { m: 2386809, ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "a" },
    { m: 2386809, ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "b" },
    { m: 2386809, ev: "Thunderpick World Championship 2025", unix: 1760906551000, w: "b" },
    { m: 2380007, ev: "BLAST Open Lisbon 2025", unix: 1742508088000, w: "b" },
    { m: 2380007, ev: "BLAST Open Lisbon 2025", unix: 1742508088000, w: "b" },
    { m: 2378785, ev: "IEM Katowice 2025", unix: 1738438783000, w: "b" },
    { m: 2378785, ev: "IEM Katowice 2025", unix: 1738438783000, w: "b" },
    { m: 2376503, ev: "IEM Rio 2024", unix: 1728499041000, w: "a" },
    { m: 2376503, ev: "IEM Rio 2024", unix: 1728499041000, w: "a" },
    { m: 2373271, ev: "Esports World Cup 2024", unix: 1721236934000, w: "b" },
    { m: 2373271, ev: "Esports World Cup 2024", unix: 1721236934000, w: "b" },
    { m: 2365790, ev: "Gamers8 2023", unix: 1692223280000, w: "b" },
    { m: 2365790, ev: "Gamers8 2023", unix: 1692223280000, w: "b" },
    { m: 2365790, ev: "Gamers8 2023", unix: 1692223280000, w: "a" },
  ],
  "aurora-vs-nip": [
    { m: 2399408, ev: "Thunderpick World Championship 2026", unix: 1792061242000, w: "a" },
    { m: 2399408, ev: "Thunderpick World Championship 2026", unix: 1792061242000, w: "a" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "spirit-vs-nemiga": [0, 0],
  "mouz-vs-hundredthieves": [0, 0],
  "fut-vs-g2": [6, 6],
  "betboom-vs-legacy": [2, 3],
  "falcons-vs-onewin": [0, 0],
  "vitality-vs-astralis": [0, 0],
  "furia-vs-natus": [14, 17],
  "aurora-vs-nip": [2, 0],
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
  `matches?select=id,team_a,team_b,status,score_a,score_b&tournament_slug=eq.${SLUG}` +
  `&stage=eq.${encodeURIComponent(STAGE)}&status=eq.finished`,
);
const REC = new Map();
const bump = (t, win) => {
  const r = REC.get(t) ?? { w: 0, l: 0 };
  if (win) r.w += 1; else r.l += 1;
  REC.set(t, r);
};
const PAIRED = new Set();
for (const m of played) {
  if (m.score_a === m.score_b) throw new Error(`${m.id}: нічия ${m.score_a}:${m.score_b}`);
  bump(m.team_a, m.score_a > m.score_b);
  bump(m.team_b, m.score_b > m.score_a);
  PAIRED.add([m.team_a, m.team_b].sort().join("|"));
}
const rec = (t) => { const r = REC.get(t); return r ? `${r.w}-${r.l}` : null; };

if (played.length !== 8) {
  throw new Error(`завершених матчів стадії має бути 8 (перший тур), а їх ${played.length} — тур 1 ще не дорахований?`);
}

/* ----------------------------------------------------------- перевірки туру */
const used = [];
for (const [, a, b, format, pool] of R2) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!rec(t)) throw new Error(`${NAME[t]} не грав першого туру — звідки він у другому?`);
    if (rec(t) !== pool) {
      throw new Error(`${NAME[t]} має запис ${rec(t)}, а HLTV ставить його в групу ${pool}`);
    }
  }
  if (format !== "BO3") throw new Error(`${NAME[a]} — ${NAME[b]}: другий тур стадії 3 весь BO3`);
  if (PAIRED.has([a, b].sort().join("|"))) {
    throw new Error(`${NAME[a]} — ${NAME[b]} уже грали в першому турі`);
  }
  used.push(a, b);
}
if (used.length !== 16 || new Set(used).size !== 16) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 16`);
}
for (const t of REC.keys()) if (!used.includes(t)) throw new Error(`${NAME[t]} лишився без матчу`);

/* Групи мусять бути по четверо: вісім команд з 1-0 і вісім з 0-1 дали б не
   швейцарку, а щось інше. */
const pools = {};
for (const [, , , , p] of R2) pools[p] = (pools[p] ?? 0) + 1;
if (pools["1-0"] !== 4 || pools["0-1"] !== 4) {
  throw new Error(`групи не по чотири: ${JSON.stringify(pools)}`);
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

console.log("підсумок першого туру:");
for (const g of ["1-0", "0-1"]) {
  console.log(`  ${g}:  ${[...REC].filter(([, r]) => `${r.w}-${r.l}` === g).map(([t]) => NAME[t]).join(", ")}`);
}

console.log("\nКиїв            група  матч                                   h2h (зустрічі)  карти");
const rows = [];
const now = new Date().toISOString();
for (const [ms, a, b, format, pool] of R2) {
  const id = `${a}-vs-${b}`;
  const h2h = buildH2h(id);
  const { _maps, ...clean } = h2h;
  console.log(
    `  ${kyiv(ms)}   ${pool}   ${(NAME[a] + " — " + NAME[b]).padEnd(36)} ` +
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
