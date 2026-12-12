import fs from "node:fs";

/**
 * Ринки на останній день мейджора: хто переможе і з яким рахунком.
 *
 * ---------------------------------------------------------------------------
 * Звідки ціни на перемогу
 * ---------------------------------------------------------------------------
 * Фінал виставив BetKing: 2.45 на Natus Vincere, 1.55 на FURIA. Беремо як є.
 *
 * Матч за третє місце не котирує ніхто — HLTV на його сторінці пише «no odds
 * for this match», і це звично: на такі матчі ринок часто не відкривають
 * зовсім. Його порахував `major-line.mjs` із відновлених сил самого BetKing.
 *
 * ---------------------------------------------------------------------------
 * Звідки ціни на рахунок
 * ---------------------------------------------------------------------------
 * Не з окремої моделі, а з тієї самої лінії на перемогу. З пари коефіцієнтів
 * знімається маржа — лишається ймовірність серії; з неї дістається сила на
 * одній карті (BO5: p³(1+3q+6q²), BO3: p²(3−2p)); а далі рахунки рахуються
 * як розклад тієї самої сили:
 *
 *   BO5   3:0 = p³      3:1 = 3p³q      3:2 = 6p³q²
 *   BO3   2:0 = p²      2:1 = 2p²q
 *
 * і симетрично з іншого боку. Сума всіх шести (чотирьох) рівна одиниці — це
 * перевірка, яку скрипт робить явно.
 *
 * Припущення тут одне: карти незалежні й однакові. Воно не зовсім правдиве —
 * серія має пік-бан, і третя карта завжди чиясь менш улюблена, — але це та
 * сама модель, на якій стоїть будь-який перехід «карта ↔ серія» в цьому
 * проєкті, включно з калібруванням лінії. Другої, кращої, у нас немає, і
 * вигадувати її для одного ринку означало б мати два різні погляди на той
 * самий матч.
 *
 * Маржа — та сама, що в лінії на перемогу, а не більша. У справжніх книгах
 * на точний рахунок її закладають помітно вищу; нам немає з чого її брати,
 * і несправедливіший ринок заради цього робити нема сенсу.
 *
 *   node scripts/major-final-odds.mjs          — показати
 *   node scripts/major-final-odds.mjs --apply  — залити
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

/** Лінія на перемогу, у порядку команд матчу. */
const ODDS = {
  /* BetKing, зі сторінки матчу HLTV. */
  "natus-vs-furia-gf": [2.45, 1.55],
  /* Із сил BetKing — див. major-line.mjs. Ліній на цей матч немає ні в кого. */
  "g2-vs-onewin-3rd": [1.52, 2.52],
};
/** Пари, чию ціну порахували ми. Рівно вони мусять бути в MODEL_PRICED. */
const MODEL = new Set(["g2-vs-onewin-3rd"]);
/** Скільки платить вгаданий варіант, коли питання не ставочне. */
const REWARD = 50;

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
const TAG = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)", tag: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
  TAG[m[2]] = m[4];
}

const j = async (q) => {
  const r = await fetch(API + q, { headers: H });
  const t = await r.text();
  if (!r.ok) throw new Error(`${q}: ${r.status} ${t.slice(0, 200)}`);
  return JSON.parse(t);
};

const ids = Object.keys(ODDS);
const matches = await j(`matches?select=id,team_a,team_b,start_at,format,stage&id=in.(${ids.join(",")})`);
const missing = ids.filter((id) => !matches.some((m) => m.id === id));
if (missing.length) {
  throw new Error(`немає таких матчів: ${missing.join(", ")} — спершу major-final.mjs`);
}
/* Матч, що вже почався, питанням не відкривають: ставка на нього була б
   ставкою на те, що вже видно. */
const started = matches.filter((m) => new Date(m.start_at) <= new Date());
if (started.length) throw new Error(`уже почалися: ${started.map((m) => m.id).join(", ")}`);

const have = new Set((await j("questions?select=id&or=(id.like.q-major-gf-*,id.like.q-major-3rd-*)")).map((q) => q.id));

/* --- математика серії ---------------------------------------------------- */
const bo3 = (p) => p * p * (3 - 2 * p);
const bo5 = (p) => p ** 3 * (1 + 3 * (1 - p) + 6 * (1 - p) ** 2);
const unSeries = (target, f) => {
  let lo = 0, hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
};
/** Розклад серії на рахунки, з боку A. */
function scores(p, bo) {
  const q = 1 - p;
  return bo === 5
    ? [
        ["3 : 0", p ** 3, "a"],
        ["3 : 1", 3 * p ** 3 * q, "a"],
        ["3 : 2", 6 * p ** 3 * q * q, "a"],
        ["2 : 3", 6 * q ** 3 * p * p, "b"],
        ["1 : 3", 3 * q ** 3 * p, "b"],
        ["0 : 3", q ** 3, "b"],
      ]
    : [
        ["2 : 0", p * p, "a"],
        ["2 : 1", 2 * p * p * q, "a"],
        ["1 : 2", 2 * q * q * p, "b"],
        ["0 : 2", q * q, "b"],
      ];
}

const round2 = (x) => Math.round(x * 100) / 100;
const now = new Date().toISOString();
const rows = [];
const kept = [];

for (const m of matches) {
  const [oa, ob] = ODDS[m.id];
  if (!oa || !ob) throw new Error(`${m.id}: лінія не заповнена`);
  const bo = m.format === "BO5" ? 5 : 3;
  if (m.format !== "BO5" && m.format !== "BO3") throw new Error(`${m.id}: формат ${m.format}`);
  const tail = m.id.endsWith("-gf") ? "gf" : "3rd";

  /* Маржа самої лінії — нею ж оцінюються рахунки. */
  const book = 1 / oa + 1 / ob;
  if (book <= 1 || book > 1.15) throw new Error(`${m.id}: маржа ${((book - 1) * 100).toFixed(1)}% — перевір лінію`);
  const pSeries = (1 / oa) / book;
  const pMap = unSeries(pSeries, bo === 5 ? bo5 : bo3);

  console.log(
    `\n${m.stage} · ${NAME[m.team_a]} — ${NAME[m.team_b]} · ${m.format}` +
    `   маржа ${((book - 1) * 100).toFixed(2)}%`,
  );
  console.log(
    `  серія ${(pSeries * 100).toFixed(1)}% / ${((1 - pSeries) * 100).toFixed(1)}%` +
    `   по карті ${(pMap * 100).toFixed(1)}% / ${((1 - pMap) * 100).toFixed(1)}%` +
    `   ${oa.toFixed(2)} ${ob.toFixed(2)}`,
  );

  const line = scores(pMap, bo);
  const sum = line.reduce((s, [, p]) => s + p, 0);
  if (Math.abs(sum - 1) > 1e-9) throw new Error(`${m.id}: рахунки дають ${sum}, а не одиницю`);
  /* Рахунки одного боку мають складатися в його ж ймовірність серії —
     інакше два ринки на одному матчі суперечили б один одному. */
  const sideA = line.filter(([, , w]) => w === "a").reduce((s, [, p]) => s + p, 0);
  if (Math.abs(sideA - pSeries) > 1e-9) {
    throw new Error(`${m.id}: рахунки з боку A дають ${sideA}, а лінія ${pSeries}`);
  }

  const idWin = `q-major-${tail}-${m.team_a}`;
  const idScore = `q-major-${tail}-score`;

  const opt = (k, slug, odds) => ({
    id: k, label: NAME[slug] ?? slug, reward: REWARD, odds,
    /* `open` — ціна, за якою питання відкрилося. Ставиться тут і більше
       ніколи: різниця між нею і поточною показує, куди поїхала лінія. */
    open: odds,
  });

  if (have.has(idWin)) kept.push(idWin);
  else rows.push({
    id: idWin,
    match_id: m.id,
    kind: "match_winner",
    title: "Хто переможе?",
    difficulty: "easy",
    status: "open",
    deadline_label: "до старту матчу",
    options: [opt("oa", m.team_a, oa), opt("ob", m.team_b, ob)],
    betting: true,
    live_odds: true,
    updated_at: now,
  });

  const scoreOpts = line.map(([label, p, side], i) => ({
    id: `s${i}`,
    label,
    /* Тег команди під рахунком: «3 : 1» саме по собі не каже, чий це
       рахунок, а в шість рядків підряд вчитуватися ніхто не буде. */
    sublabel: TAG[side === "a" ? m.team_a : m.team_b] ?? (side === "a" ? m.team_a : m.team_b),
    reward: REWARD,
    odds: round2(1 / (p * book)),
    open: round2(1 / (p * book)),
  }));
  for (const o of scoreOpts) {
    console.log(`    ${o.label}  ${String(o.sublabel).padEnd(5)} ${(100 / (o.odds * book)).toFixed(1).padStart(5)}%  ${o.odds.toFixed(2)}`);
  }

  if (have.has(idScore)) kept.push(idScore);
  else rows.push({
    id: idScore,
    match_id: m.id,
    kind: "exact_score",
    title: "Який буде рахунок?",
    difficulty: "hard",
    status: "open",
    deadline_label: "до старту матчу",
    options: scoreOpts,
    betting: true,
    /* Тоталізатор, як і скрізь на сайті: ставочне питання вмикає його саме
       — тригер 0069 ставить `live_odds` при вставці й не питає. Пораховані
       вище ціни тут не остаточні, а стартові: вони лягають в `open`, а далі
       ціну веде те, як розклалися гроші. Вимикати це заради одного ринку
       означало б завести на тій самій сторінці дві різні механіки ставки. */
    live_odds: true,
    updated_at: now,
  });
}

if (kept.length) console.log(`\n  (уже відкриті, не чіпаю: ${kept.join(", ")})`);

/* Ціни, які порахували ми, мусять бути перелічені в major-line.mjs — інакше
   наступне калібрування прийме наш же вихід за спостереження ринку. */
const lineSrc = fs.readFileSync(new URL("./major-line.mjs", import.meta.url), "utf8");
for (const id of MODEL) {
  const m = matches.find((x) => x.id === id);
  const tail = id.endsWith("-gf") ? "gf" : "3rd";
  const q = `q-major-${tail}-${m.team_a}`;
  if (!lineSrc.includes(`"${q}"`)) {
    throw new Error(`${q} не вписаний у MODEL_PRICED у major-line.mjs`);
  }
}

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
  process.exit(0);
}

if (rows.length) {
  const r = await fetch(API + "questions", {
    method: "POST",
    headers: { ...H, Prefer: "return=representation" },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  console.log(`\nвідкрито питань: ${(await r.json()).length}`);
} else {
  console.log("\nвідкривати нічого");
}

/* Лічильник на картці матчу — інакше матч із двома ринками виглядає як матч
   без жодного. Живі числа сторінка все одно рахує сама з `questions`
   (`withQuestionStats`), і там у ставочного питання `max_reward` нульовий:
   його цінність — коефіцієнт, а не фіксована виплата. Тому тут те саме, щоб
   збережене й пораховане не розходились. */
for (const m of matches) {
  const n = await j(`questions?select=id&match_id=eq.${m.id}&status=in.(open,upcoming)`);
  const p = await fetch(API + `matches?id=eq.${m.id}`, {
    method: "PATCH",
    headers: H,
    body: JSON.stringify({ open_questions: n.length, max_reward: 0, updated_at: now }),
  });
  if (!p.ok) throw new Error(`matches ${m.id} → ${p.status} ${await p.text()}`);
  console.log(`  ${m.id}: питань ${n.length}`);
}
