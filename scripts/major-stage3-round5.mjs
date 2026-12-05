import fs from "node:fs";

/**
 * П'ятий тур стадії 3 — три матчі, усі BO3, з історією зустрічей.
 *
 * ---------------------------------------------------------------------------
 * Останній тур шейцарки
 * ---------------------------------------------------------------------------
 * Після чотирьох турів поле стоїть так:
 *
 *   3-0 (двоє)    — FURIA і FUT, у плей-оф із третього туру;
 *   3-1 (троє)    — пройшли в четвертому;
 *   2-2 (шестеро) — ОСЬ ВОНИ, останні три матчі турніру до плей-оф;
 *   1-3 (троє)    — поїхали в четвертому;
 *   0-3 (двоє)    — поїхали в третьому.
 *
 * П'ять путівок уже роздано, лишилося три — і рівно три матчі. Кожен із них
 * і є та путівка: переможець у плей-оф, переможений їде додому. Проміжних
 * варіантів цього туру немає взагалі, тому група тут одна — 2-2.
 *
 * Група не переписана руками: скрипт рахує запис кожної команди з
 * РЕЗУЛЬТАТІВ чотирьох попередніх турів у нашій базі й падає, якщо пара не з
 * тієї групи, яку ставить HLTV. Заразом перевіряється, що в турі рівно шість
 * різних команд, що без матчу лишилися саме ті, кому він уже не потрібен
 * (3-0, 3-1, 1-3, 0-3), і що жодна пара не повторює вже зіграного у стадії.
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
 * Нагадування про шапку h2h на HLTV: три числа — «N Wins · M Overtimes ·
 * K Wins». Середнє — це НЕ нічиї і не карти суперника, а скільки з тих карт
 * пішло в овертайм; карти діляться між крайніми двома.
 *
 * Два місця, де ці списки не очевидні:
 *
 * NAVI — Aurora: частина рядків у HLTV підписана «Eternal Fire». Це та сама
 * команда до перейменування — HLTV тримає її під одним id і рахує ті зустрічі
 * в тому самому підсумку (26:11 по картах). Викидати їх не можна: без них
 * велике число перестане сходитися з рядками. У нас вона всюди Aurora, тож
 * список іде під сьогоднішньою назвою.
 *
 * NiP — Legacy: одна карта, і це був BO1 на EWC 2026, а не недограний BO3.
 * Тому зустріч виглядає як «0 - 1» — так воно й було.
 *
 * MOUZ — Spirit — найдовша пара туру: шістнадцять зустрічей, 7:9 по серіях і
 * 18:26 по картах.
 *
 * Усі три пари лежать під власними id із суфіксом `-s3r5`: кожен природний
 * id уже зайнятий матчем цих самих команд з іншого турніру — EWC 2026,
 * гранд-фінал BLAST Bounty 2026 Season 2 і плей-оф `custom`. Третій тур дав
 * один такий збіг, четвертий один, а тут усі три: пари останнього туру — це
 * команди, які між собою грали й так. Деталі в коментарях біля кожної.
 *
 * Пари, час, формат, лінія і h2h — зі сторінок матчів HLTV 2400786–2400788.
 * Час із `data-unix`: напис HLTV малює в поясі того, хто дивиться.
 *
 *   node scripts/major-stage3-round5.mjs          — показати
 *   node scripts/major-stage3-round5.mjs --apply  — залити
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
const R5 = [
  /* Власний id: `nip-vs-legacy` зайнятий груповим BO1 на EWC 2026 між цими
     ж командами (NiP 0:1) — тим самим, що стоїть в історії зустрічей нижче.
     Причина та сама, що й у `mouz-vs-spirit-s3r5`. */
  [1796536800000, "nip", "legacy", "BO3", "2-2", "nip-vs-legacy-s3r5"],
  /* Власний id: `natus-vs-aurora` зайнятий матчем плей-оф із турніру
     `custom` (2:0). Причина та сама. */
  [1796545800000, "natus", "aurora", "BO3", "2-2", "natus-vs-aurora-s3r5"],
  /* Власний id: `mouz-vs-spirit` зайнятий гранд-фіналом BLAST Bounty 2026
     Season 2 між цими ж командами (MOUZ 3:1). Апсерт із `merge-duplicates`
     переписав би в ньому турнір, стадію, час і статус — тобто завтрашній
     матч виглядав би вже зіграним, а фінал BLAST переїхав би в мейджор.
     Рівно це сталося з `mongolz-vs-natus`, і вдруге наступати на це не треба.

     Той самий матч стоїть і в історії зустрічей нижче: «2026-08-02, 3 - 1,
     MOUZ, BLAST Bounty 2026 Season 2 Finals». */
  [1796554800000, "mouz", "spirit", "BO3", "2-2", "mouz-vs-spirit-s3r5"],
];

/** Що на кону в групі — тільки для друку, в базу не їде. */
const STAKE = {
  "3-0": "у плей-оф із третього туру",
  "3-1": "пройшли в четвертому",
  "2-2": "переможець у плей-оф, переможений їде",
  "1-3": "поїхали в четвертому",
  "0-3": "поїхали в третьому",
};
/** Групи, які цього туру не грають. Теж звіряється з базою. */
const IDLE = ["3-0", "3-1", "1-3", "0-3"];

/**
 * Карти очних зустрічей, найновіші перші. `unix` — мітка часу серії на HLTV
 * (по ній карти групуються в зустрічі), `w` — хто взяв карту, з боку команди A.
 */
const H2H = {
  "nip-vs-legacy": [
    { ev: "Esports World Cup 2026", unix: 1786543176000, w: "b" },
  ],
  /* Рядки до березня 2025 HLTV підписує «Eternal Fire» — див. шапку файлу. */
  "natus-vs-aurora": [
    { ev: "StarLadder StarSeries Fall 2026", unix: 1789663949000, w: "b" },
    { ev: "StarLadder StarSeries Fall 2026", unix: 1789663949000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776294834000, w: "a" },
    { ev: "IEM Rio 2026", unix: 1776294834000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776294834000, w: "a" },
    { ev: "BLAST Open Rotterdam 2026", unix: 1774270309000, w: "a" },
    { ev: "BLAST Open Rotterdam 2026", unix: 1774270309000, w: "a" },
    { ev: "ESL Pro League Season 23 Finals", unix: 1773607821000, w: "a" },
    { ev: "ESL Pro League Season 23 Finals", unix: 1773607821000, w: "a" },
    { ev: "ESL Pro League Season 23 Finals", unix: 1773607821000, w: "b" },
    { ev: "ESL Pro League Season 23 Finals", unix: 1773607821000, w: "a" },
    { ev: "PGL Cluj-Napoca 2026", unix: 1771241225000, w: "a" },
    { ev: "PGL Cluj-Napoca 2026", unix: 1771241225000, w: "b" },
    { ev: "PGL Cluj-Napoca 2026", unix: 1771241225000, w: "a" },
    { ev: "Thunderpick World Championship 2025", unix: 1760639577000, w: "a" },
    { ev: "Thunderpick World Championship 2025", unix: 1760639577000, w: "a" },
    { ev: "Thunderpick World Championship 2025", unix: 1760639577000, w: "b" },
    { ev: "ESL Pro League Season 22", unix: 1759592094000, w: "a" },
    { ev: "ESL Pro League Season 22", unix: 1759592094000, w: "a" },
    { ev: "PGL Astana 2025", unix: 1747140748000, w: "a" },
    { ev: "PGL Astana 2025", unix: 1747140748000, w: "a" },
    { ev: "BLAST Open Lisbon 2025", unix: 1742837473000, w: "b" },
    { ev: "BLAST Open Lisbon 2025", unix: 1742837473000, w: "b" },
    { ev: "ESL Pro League Season 20", unix: 1727037930000, w: "a" },
    { ev: "ESL Pro League Season 20", unix: 1727037930000, w: "b" },
    { ev: "ESL Pro League Season 20", unix: 1727037930000, w: "a" },
    { ev: "ESL Pro League Season 20", unix: 1727037930000, w: "a" },
    { ev: "ESL Pro League Season 20", unix: 1727037930000, w: "b" },
    { ev: "ESL Pro League Season 20", unix: 1725741429000, w: "a" },
    { ev: "ESL Pro League Season 20", unix: 1725741429000, w: "a" },
    { ev: "PGL CS2 Major Copenhagen 2024", unix: 1711736778000, w: "a" },
    { ev: "PGL CS2 Major Copenhagen 2024", unix: 1711736778000, w: "a" },
    { ev: "IEM Katowice 2024", unix: 1707170314000, w: "a" },
    { ev: "IEM Katowice 2024", unix: 1707170314000, w: "a" },
    { ev: "IEM Katowice 2024", unix: 1707170314000, w: "b" },
    { ev: "ESL Pro League Season 18", unix: 1695928732000, w: "a" },
    { ev: "ESL Pro League Season 18", unix: 1695928732000, w: "a" },
  ],
  "mouz-vs-spirit": [
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794649962000, w: "b" },
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794649962000, w: "b" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793122329000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793122329000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793122329000, w: "b" },
    { ev: "ESL Pro League Season 24", unix: 1791665190000, w: "a" },
    { ev: "ESL Pro League Season 24", unix: 1791665190000, w: "b" },
    { ev: "ESL Pro League Season 24", unix: 1791665190000, w: "a" },
    { ev: "ESL Pro League Season 24", unix: 1791216649000, w: "a" },
    { ev: "ESL Pro League Season 24", unix: 1791216649000, w: "a" },
    { ev: "BLAST Open Porto 2026", unix: 1788717912000, w: "b" },
    { ev: "BLAST Open Porto 2026", unix: 1788717912000, w: "b" },
    { ev: "BLAST Open Porto 2026", unix: 1788717912000, w: "a" },
    { ev: "BLAST Open Porto 2026", unix: 1788717912000, w: "b" },
    { ev: "BLAST Bounty 2026 Season 2 Finals", unix: 1785681719000, w: "a" },
    { ev: "BLAST Bounty 2026 Season 2 Finals", unix: 1785681719000, w: "b" },
    { ev: "BLAST Bounty 2026 Season 2 Finals", unix: 1785681719000, w: "a" },
    { ev: "BLAST Bounty 2026 Season 2 Finals", unix: 1785681719000, w: "a" },
    { ev: "PGL Astana 2026", unix: 1778930764000, w: "b" },
    { ev: "PGL Astana 2026", unix: 1778930764000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776444449000, w: "b" },
    { ev: "IEM Rio 2026", unix: 1776444449000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1770560084000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1770560084000, w: "b" },
    { ev: "StarLadder Budapest Major 2025", unix: 1764962846000, w: "b" },
    { ev: "StarLadder Budapest Major 2025", unix: 1764962846000, w: "a" },
    { ev: "StarLadder Budapest Major 2025", unix: 1764962846000, w: "b" },
    { ev: "BLAST Bounty 2025 Season 2 Finals", unix: 1755360230000, w: "b" },
    { ev: "BLAST Bounty 2025 Season 2 Finals", unix: 1755360230000, w: "b" },
    { ev: "IEM Cologne 2025", unix: 1754244240000, w: "b" },
    { ev: "IEM Cologne 2025", unix: 1754244240000, w: "b" },
    { ev: "IEM Cologne 2025", unix: 1754244240000, w: "b" },
    { ev: "IEM Cologne 2025", unix: 1753812066000, w: "b" },
    { ev: "IEM Cologne 2025", unix: 1753812066000, w: "a" },
    { ev: "IEM Cologne 2025", unix: 1753812066000, w: "b" },
    { ev: "BLAST.tv Austin Major 2025", unix: 1750375194000, w: "a" },
    { ev: "BLAST.tv Austin Major 2025", unix: 1750375194000, w: "a" },
    { ev: "BLAST.tv Austin Major 2025", unix: 1750375194000, w: "b" },
    { ev: "BLAST Open Lisbon 2025", unix: 1742584553000, w: "a" },
    { ev: "BLAST Open Lisbon 2025", unix: 1742584553000, w: "a" },
    { ev: "BLAST Open Lisbon 2025", unix: 1742584553000, w: "b" },
    { ev: "ESL Pro League Season 21", unix: 1742062649000, w: "a" },
    { ev: "ESL Pro League Season 21", unix: 1742062649000, w: "b" },
    { ev: "ESL Pro League Season 21", unix: 1742062649000, w: "a" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "nip-vs-legacy": [0, 1],
  "natus-vs-aurora": [26, 11],
  "mouz-vs-spirit": [18, 26],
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
if (played.length !== 30) {
  throw new Error(`завершених матчів стадії має бути 30 (чотири тури), а їх ${played.length} — тур 4 ще не дорахований?`);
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
for (const [, a, b, format, pool] of R5) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!rec(t)) throw new Error(`${NAME[t]} не грав попередніх турів — звідки він у п'ятому?`);
    if (rec(t) !== pool) {
      throw new Error(`${NAME[t]} має запис ${rec(t)}, а HLTV ставить його в групу ${pool}`);
    }
  }
  if (format !== "BO3") throw new Error(`${NAME[a]} — ${NAME[b]}: п'ятий тур стадії 3 весь BO3`);
  if (PAIRED.has([a, b].sort().join("|"))) {
    throw new Error(`${NAME[a]} — ${NAME[b]} уже грали в цій стадії`);
  }
  used.push(a, b);
  pools[pool] = (pools[pool] ?? 0) + 1;
}
if (used.length !== 6 || new Set(used).size !== 6) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 6`);
}
/* Без матчу лишаються рівно ті, кому він уже не потрібен. Якби без матчу
   лишилася команда з 2-2, це означало б, що пару пропустили. */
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
/* Путівок у плей-оф вісім. П'ять уже роздано (3-0 і 3-1), і рівно три матчі
   лишилося — якщо це не сходиться, тур набраний не повністю. */
const through = (SIZE["3-0"] ?? 0) + (SIZE["3-1"] ?? 0);
if (through + R5.length !== 8) {
  throw new Error(`у плей-оф уже ${through}, а матчів туру ${R5.length} — разом ${through + R5.length}, а не 8`);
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
      /* Дата в київському поясі, а не в UTC: вечірній матч в UTC нерідко
         припадає на попередню добу, і підпис розходився б із тим, що пише
         HLTV і що пам'ятає глядач. */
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

console.log("після чотирьох турів:");
for (const g of ["3-0", "3-1", "2-2", "1-3", "0-3"]) {
  console.log(`  ${g} (${SIZE[g] ?? 0}):  ${[...REC].filter(([, r]) => `${r.w}-${r.l}` === g).map(([t]) => NAME[t]).join(", ")}`);
  console.log(`         ${STAKE[g]}`);
}
console.log(`\nпутівок у плей-оф роздано ${through} з 8, лишилося рівно ${R5.length} матчі`);

console.log("\nКиїв            гр.   матч                                    h2h (зустрічі)  карти");
const rows = [];
const now = new Date().toISOString();
for (const [ms, a, b, format, pool, own] of R5) {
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
      `${c.status} ${c.score_a}:${c.score_b}. Потрібен власний id, як у g2-vs-spirit-s3r4.`,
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
