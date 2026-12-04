import fs from "node:fs";

/**
 * Шанси кожної команди пройти в третю стадію або вилетіти — за версією
 * спільноти.
 *
 * Чому це окремий скрипт, а не `major-sim.mjs`. Той грає швейцарку з першого
 * туру й сам тягне жереб усіх п'яти: він відповідає на питання «як воно могло
 * скластися взагалі». Сьогодні це вже не потрібно — три тури зіграно, пари
 * четвертого розведені й відомі поіменно. Лишилося дерево з двох рівнів, і
 * воно рахується майже точно.
 *
 * Де саме «майже»: пари П'ЯТОГО туру ще не існують, бо залежать від того, хто
 * завтра виграє. Тому п'ятий тур і тільки він тягнеться жеребом — випадкова
 * пара всередині пулу 2-2 з обходом повторів, так само як це робить швейцарка
 * насправді. Усе інше детерміноване.
 *
 * ---------------------------------------------------------------------------
 * Структура того, що лишилося
 * ---------------------------------------------------------------------------
 *   2-1 (шестеро): виграв — 3-1 і прохід, програв — 2-2 і останній шанс;
 *   1-2 (шестеро): програв — 1-3 і виліт, виграв — 2-2 і останній шанс;
 *   2-2 (шестеро після четвертого туру): виграв — 3-2 і прохід, програв — виліт.
 *
 * Тобто в кожної живої команди рівно два матчі до розв'язки, і жодного
 * прохідного. Усі вони BO3.
 *
 * ---------------------------------------------------------------------------
 * Звідки беруться ймовірності
 * ---------------------------------------------------------------------------
 * Сьогоднішні шість матчів — З ГРОШЕЙ СПІЛЬНОТИ. `live_odds` рухає коефіцієнт
 * за ставками (0064): що більше поставили на команду, то коротша її ціна. Зняти
 * з пари коефіцієнтів маржу — і лишається рівно те, що про матч думають
 * гравці сайту, а не ми.
 *
 * П'ятий тур інакше: тих матчів ще не існує, ставити на них нема де, і думки
 * спільноти про них не існує теж. Там і тільки там працює модель — сили,
 * відновлені з ліній BetKing, як у `major-line.mjs`. Притягання взяте готовим,
 * 0.03: його щойно обрала перехресна перевірка там, і ганяти її тут удруге —
 * п'ять хвилин заради того самого числа.
 *
 * Тому в підсумку два числа. «Сьогодні» — чиста спільнота, без жодної моделі:
 * команда з 2-1 сьогодні може тільки пройти, команда з 1-2 — тільки вилетіти.
 * «До кінця стадії» — спільнота на сьогодні плюс модель на п'ятий тур, і це
 * сказано прямо, бо змішувати два джерела мовчки не можна.
 *
 *   node scripts/major-chances.mjs [прогонів]
 */
const RUNS = Number(process.argv[2] ?? 200000);
const RIDGE = 0.03;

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
};
const j = async (q) => (await fetch(API + q, { headers: H })).json();

/* --------------------------------------------------------------- стан поля */
/** Уже все вирішено: двоє пройшли з 3-0, двоє поїхали з 0-3. */
const THROUGH = ["g2", "fut"];
const OUT = ["lynn", "imperial"];
/** Пари четвертого туру — відомі поіменно, жеребу тут немає. */
const R4 = [
  ["onewin", "nemiga"], ["liquid", "mibr"],
  ["astralis", "mongolz"], ["flyquest", "eternalfire"],
  ["nip", "natus"], ["hundredthieves", "parivision"],
];
/** Хто з них за якого рахунку. Визначає, що означає перемога. */
const POOL21 = ["onewin", "nemiga", "astralis", "mongolz", "nip", "natus"];
/** Усе зігране — щоб жереб п'ятого туру не звів тих, хто вже грав. */
const PLAYED = [
  ["fut", "flyquest"], ["mongolz", "lynn"], ["astralis", "imperial"], ["nemiga", "nip"],
  ["g2", "liquid"], ["onewin", "eternalfire"], ["natus", "parivision"], ["mibr", "hundredthieves"],
  ["g2", "nip"], ["nemiga", "lynn"], ["onewin", "mongolz"], ["liquid", "eternalfire"],
  ["fut", "hundredthieves"], ["mibr", "imperial"], ["natus", "astralis"], ["flyquest", "parivision"],
  ["hundredthieves", "nemiga"], ["nip", "mibr"], ["natus", "liquid"], ["mongolz", "flyquest"],
  ["g2", "onewin"], ["eternalfire", "lynn"], ["fut", "astralis"], ["imperial", "parivision"],
  ...R4,
];

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}

/* ------------------------------------------------- сили з ліній букмекера */
const proj = await j("major_projection?select=slug,vrs");
const PTS = new Map(proj.filter((r) => r.slug).map((r) => [r.slug, r.vrs]));

/** Тури, чию ціну порахували ми самі, — у калібрування не йдуть. */
const MODEL_PRICED = ["q-major-s2r3-", "q-major-s2r4-"];
const qs = await j("questions?select=id,match_id,options&id=like.q-major-*");
const ms = await j("matches?select=id,team_a,team_b,format&tournament_slug=eq.pgl-major-singapore-2026");
const BY = new Map(ms.map((m) => [m.id, m]));

const key = (a, b) => [a, b].sort().join("|");

const Q = Math.log(10) / 400, RD = 75, D = 817.4;
const gl = 1 / Math.sqrt(1 + (3 * Q * Q * RD * RD) / (Math.PI * Math.PI));
const devig = ([oa, ob]) => (1 / oa) / (1 / oa + 1 / ob);
const bo3 = (p) => p * p * (3 - 2 * p);
const unBo3 = (p) => {
  let lo = 0, hi = 1;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (bo3(m) < p) lo = m; else hi = m; }
  return (lo + hi) / 2;
};

const obs = [];
for (const q of qs) {
  if (MODEL_PRICED.some((p) => q.id.startsWith(p))) continue;
  const m = BY.get(q.match_id);
  if (!m || !PTS.has(m.team_a) || !PTS.has(m.team_b)) continue;
  const oa = q.options?.find((o) => o.id === "oa")?.open;
  const ob = q.options?.find((o) => o.id === "ob")?.open;
  if (!oa || !ob) continue;
  const series = devig([oa, ob]);
  obs.push({ a: m.team_a, b: m.team_b, p: m.format === "BO3" ? unBo3(series) : series });
}
if (obs.length < 4) throw new Error(`замало ліній для калібрування: ${obs.length}`);

const universe = [...new Set([...PTS.keys(), ...obs.flatMap((o) => [o.a, o.b])])];
const mean = universe.reduce((s, t) => s + (PTS.get(t) ?? 0), 0) / universe.length;
const prior = new Map(universe.map((t) => [t, (gl * ((PTS.get(t) ?? mean) - mean)) / D * Math.log(10)]));
const str = new Map(prior);
for (let it = 0; it < 20000; it++) {
  const g = new Map(universe.map((t) => [t, 0]));
  for (const o of obs) {
    const e = 1 / (1 + Math.exp(-(str.get(o.a) - str.get(o.b)))) - o.p;
    g.set(o.a, g.get(o.a) + e);
    g.set(o.b, g.get(o.b) - e);
  }
  for (const t of universe) {
    g.set(t, g.get(t) + RIDGE * (str.get(t) - prior.get(t)));
    str.set(t, str.get(t) - 0.08 * g.get(t));
  }
}
console.log(`сили відновлено з ${obs.length} ліній BetKing (притягання ${RIDGE})\n`);

/** Ймовірність, що A виграє серію з трьох карт, за моделлю. */
const E1 = (a, b) => 1 / (1 + Math.exp(-(str.get(a) - str.get(b))));
const P3model = (a, b) => bo3(E1(a, b));

/* Думка спільноти про сьогоднішні пари: поточний коефіцієнт без маржі.
   Саме поточний, а не `open`: `open` — це ціна, з якою питання відкрилося, і
   в ній якраз нашої моделі більше, ніж спільноти. */
const live = await j("questions?select=id,match_id,options&id=like.q-major-s2r4-*");
const CROWD = new Map();
for (const q of live) {
  const m = BY.get(q.match_id);
  const oa = q.options?.find((o) => o.id === "oa")?.odds;
  const ob = q.options?.find((o) => o.id === "ob")?.odds;
  if (!m || !oa || !ob) continue;
  CROWD.set(key(m.team_a, m.team_b), { a: m.team_a, p: devig([oa, ob]) });
}

/** Ймовірність для пари: спільнота, якщо вона про цю пару висловилась. */
function P3(a, b) {
  const c = CROWD.get(key(a, b));
  if (!c) return P3model(a, b);
  return c.a === a ? c.p : 1 - c.p;
}

/* ------------------------------------------------------------- прогін дерева */
const field = R4.flat();
const met0 = new Set(PLAYED.map(([a, b]) => key(a, b)));

const tally = new Map(field.map((t) => [t, { adv: 0, out: 0 }]));
for (let i = 0; i < RUNS; i++) {
  const pool22 = [];
  for (const [a, b] of R4) {
    const aWins = Math.random() < P3(a, b);
    const w = aWins ? a : b, l = aWins ? b : a;
    if (POOL21.includes(a)) {
      /* Пара 2-1: переможець одразу в третю стадію, той, хто програв, — у 2-2. */
      tally.get(w).adv++;
      pool22.push(l);
    } else {
      /* Пара 1-2: той, хто програв, вилітає; переможець — у 2-2. */
      tally.get(l).out++;
      pool22.push(w);
    }
  }

  /* П'ятий тур: єдине місце, де лишився жереб. */
  const met = new Set(met0);
  const left = pool22.slice().sort(() => Math.random() - 0.5);
  while (left.length > 1) {
    const a = left.shift();
    let x = left.findIndex((b) => !met.has(key(a, b)));
    if (x < 0) x = 0;
    const b = left.splice(x, 1)[0];
    met.add(key(a, b));
    const aWins = Math.random() < P3(a, b);
    tally.get(aWins ? a : b).adv++;
    tally.get(aWins ? b : a).out++;
  }
}

/* ------------------------------------------------------------------- вивід */
const rows = field.map((t) => {
  const o = tally.get(t);
  return { t, adv: o.adv / RUNS, out: o.out / RUNS, pool: POOL21.includes(t) ? "2-1" : "1-2" };
}).sort((a, b) => b.adv - a.adv);

const pad = (s2, n) => String(s2).padEnd(n);
const pc = (x) => (x * 100).toFixed(1).padStart(5) + "%";

/* --- Сьогодні: чиста спільнота ------------------------------------------ */
console.log("СЬОГОДНІ · думка спільноти, без моделі");
console.log();
console.log(pad("команда", 20), pad("рахунок", 8), "пройде   вилетить   сьогодні грає з");
for (const [a, b] of R4) {
  const p = P3(a, b);
  for (const [t, q] of [[a, p], [b, 1 - p]]) {
    const other = t === a ? b : a;
    const is21 = POOL21.includes(t);
    console.log(
      pad(NAME[t] ?? t, 20), pad(is21 ? "2-1" : "1-2", 8),
      is21 ? pc(q) : pc(0), " ", is21 ? pc(0) : pc(1 - q),
      "  " + (NAME[other] ?? other),
    );
  }
}

console.log();
console.log("ДО КІНЦЯ СТАДІЇ · спільнота на сьогодні + модель на п'ятий тур");
console.log();
console.log(pad("команда", 20), pad("рахунок", 8), "прохід    виліт");
for (const t of THROUGH) {
  console.log(pad(NAME[t] ?? t, 20), pad("3-0", 8), pc(1), " ", pc(0), " — уже в третій стадії");
}
for (const r of rows) {
  console.log(pad(NAME[r.t] ?? r.t, 20), pad(r.pool, 8), pc(r.adv), " ", pc(r.out));
}
for (const t of OUT) {
  console.log(pad(NAME[t] ?? t, 20), pad("0-3", 8), pc(0), " ", pc(1), " — вилетіли");
}

/* Перевірка, яка ловить помилку в дереві: у кожної живої команди прохід і
   виліт мають давати одиницю. Якщо не дають — хтось «загубився» між турами. */
const bad = rows.filter((r) => Math.abs(r.adv + r.out - 1) > 1e-9);
console.log();
console.log(bad.length
  ? `УВАГА: у ${bad.length} команд прохід і виліт не дають 100%`
  : "перевірка: у кожної живої команди прохід і виліт дають рівно 100%");

/* --- Де спільнота розходиться з моделлю --------------------------------- */
console.log();
console.log("сьогоднішні пари · спільнота проти моделі:");
for (const [a, b] of R4) {
  const c = P3(a, b), m = P3model(a, b);
  const d = (c - m) * 100;
  const stake = POOL21.includes(a) ? "переможець у стадію 3" : "хто програв — виліт";
  console.log(
    `  ${pad(NAME[a] ?? a, 18)} ${pc(c)} проти ${pc(m)} у моделі` +
    `  (${d >= 0 ? "+" : ""}${d.toFixed(1)} в.п.)  ${pad("— " + (NAME[b] ?? b), 20)} ${stake}`,
  );
}
