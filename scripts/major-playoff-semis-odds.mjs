import fs from "node:fs";

/**
 * Питання «Хто переможе?» на півфінали мейджора.
 *
 * ---------------------------------------------------------------------------
 * Звідки ціни
 * ---------------------------------------------------------------------------
 * G2 — Natus Vincere виставив BetKing: лінія стояла на сторінці матчу HLTV
 * ще до того, як ми відкрили питання. Беремо як є.
 *
 * 1win — FURIA не котирує ніхто: HLTV на цій сторінці прямо пише, що ліній
 * на матч немає. Її порахував `major-line.mjs` із відновлених сил самого
 * BetKing — обидві команди в цій події вже котирувалися справжньою лінією,
 * тож є з чого ті сили відновити. Перевірка там же: на першому півфіналі
 * модель дала 2.63/1.48 проти справжніх 2.67/1.47.
 *
 * Ціна на FURIA коротка, і це свідомо. Рівно таку — 1.18 — BetKing тримав на
 * Vitality проти 1win добу тому, і Vitality програла 0:2. Але модель рахує з
 * того, як ринок оцінював СИЛИ до матчів, а не з того, чим ті матчі
 * скінчилися: інакше кожен результат переписував би шкалу під себе. FURIA
 * тут не тому фаворит, що так склалося вчора, а тому що вона перша у VRS, на
 * восьми перемогах поспіль і тиждень тому взяла в 1win 2:0.
 *
 * `q-major-sf-onewin` дописано в `MODEL_PRICED` у `major-line.mjs`: інакше
 * наступне калібрування — а воно знадобиться вже на фіналі — прийняло б нашу
 * ж оцінку за спостереження ринку.
 *
 *   node scripts/major-playoff-semis-odds.mjs          — показати
 *   node scripts/major-playoff-semis-odds.mjs --apply  — залити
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

const STAGE = "Півфінал";

/** Лінія, у порядку команд матчу. */
const ODDS = {
  "g2-vs-natus-sf": [2.67, 1.47],
  /* Із сил BetKing: 1win 19.9% у серії (28.6% по карті). Голий рейтинг дав
     би 36.8% по карті — ринок тримає 1win помітно нижче, ніж VRS, і це
     видно з його ж ліній на них по всьому турніру. Див. major-line.mjs. */
  "onewin-vs-furia-sf": [4.76, 1.18],
};
/** Пари, чию ціну порахували ми. Рівно вони мусять бути в MODEL_PRICED. */
const MODEL = new Set(["onewin-vs-furia-sf"]);

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}

const j = async (q) => {
  const r = await fetch(API + q, { headers: H });
  const t = await r.text();
  if (!r.ok) throw new Error(`${q}: ${r.status} ${t.slice(0, 200)}`);
  return JSON.parse(t);
};

const ids = Object.keys(ODDS);
const matches = await j(`matches?select=id,team_a,team_b,start_at,format,stage&id=in.(${ids.join(",")})`);
const have = new Set((await j("questions?select=id&id=like.q-major-sf-*")).map((q) => q.id));

const missing = ids.filter((id) => !matches.some((m) => m.id === id));
if (missing.length) {
  throw new Error(`немає таких матчів: ${missing.join(", ")} — спершу major-playoff-semis.mjs`);
}
for (const m of matches) {
  if (m.stage !== STAGE) throw new Error(`${m.id} стоїть у стадії «${m.stage}», а не в півфіналі`);
}
/* Матч, що вже почався, питанням не відкривають: ставка на нього була б
   ставкою на те, що вже видно. */
const started = matches.filter((m) => new Date(m.start_at) <= new Date());
if (started.length) throw new Error(`уже почалися: ${started.map((m) => m.id).join(", ")}`);

const now = new Date().toISOString();
const rows = [];
const kept = [];
for (const m of matches) {
  const [oa, ob] = ODDS[m.id];
  const id = `q-major-sf-${m.team_a}`;
  if (have.has(id)) { kept.push(m.id); continue; }
  const opt = (k, slug, odds) => ({
    id: k, label: NAME[slug] ?? slug, reward: 50, odds,
    /* `open` — ціна, за якою питання відкрилося. Ставиться тут і більше
       ніколи: різниця між нею і поточною показує, куди поїхала лінія. */
    open: odds,
  });
  rows.push({
    id,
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
}
/* Два питання на одну команду в одному раунді означали б, що щось поїхало з
   id матчу: назва питання береться з команди A, і вона в раунді унікальна. */
if (new Set(rows.map((r) => r.id)).size !== rows.length) {
  throw new Error("два питання з однаковим id — перевір пари раунду");
}

console.log("матч                             лінія                                маржа   звідки");
for (const id of ids.filter((x) => rows.some((r) => r.match_id === x))) {
  const r = rows.find((x) => x.match_id === id);
  const [a, b] = r.options;
  const over = 1 / a.odds + 1 / b.odds;
  console.log(
    `  ${id.padEnd(30)} ${a.label} ${a.odds}  /  ${b.label} ${b.odds}`.padEnd(78) +
    `  ${((over - 1) * 100).toFixed(1)}%   ${MODEL.has(id) ? "НАША ОЦІНКА" : "букмекер"}`,
  );
}
if (kept.length) console.log(`уже відкриті, не чіпаю: ${kept.join(", ")}`);

/* Маржа мусить бути схожа на решту турніру: ціна, на якій книга віддає
   більше, ніж бере, — це або помилка в наборі, або помилка в моделі, і
   дешевше впасти тут, ніж дізнатися про це з виплат. */
for (const r of rows) {
  const [a, b] = r.options;
  const over = 1 / a.odds + 1 / b.odds;
  if (over <= 1.0) throw new Error(`${r.match_id}: маржа ${((over - 1) * 100).toFixed(1)}% — книга в збитку`);
  if (over > 1.12) throw new Error(`${r.match_id}: маржа ${((over - 1) * 100).toFixed(1)}% — задерто`);
}

/* Якщо наша ціна відкривається, а в major-line.mjs її id не вписаний,
   наступне калібрування прийме її за ринок. */
const line = fs.readFileSync(new URL("./major-line.mjs", import.meta.url), "utf8");
for (const pair of MODEL) {
  const m = matches.find((x) => x.id === pair);
  const q = `q-major-sf-${m.team_a}`;
  if (!line.includes(q)) {
    throw new Error(`${q} не вписаний у MODEL_PRICED у major-line.mjs — модель калібруватиметься на собі`);
  }
}

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
} else {
  if (!rows.length) { console.log("нема чого відкривати"); process.exit(0); }
  const r = await fetch(API + "questions", {
    method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`questions → ${r.status} ${await r.text()}`);
  /* Лічильник на картці матчу — інакше матч із питанням виглядає як матч без
     нього. PATCH, а не upsert: той підставив би рядок цілком. */
  for (const m of matches.filter((x) => rows.some((r2) => r2.match_id === x.id))) {
    const p = await fetch(API + `matches?id=eq.${m.id}`, {
      method: "PATCH", headers: H,
      body: JSON.stringify({ open_questions: 1, max_reward: 50, updated_at: now }),
    });
    if (!p.ok) throw new Error(`matches ${m.id} → ${p.status} ${await p.text()}`);
  }
  console.log(`\nзалито питань: ${rows.length}`);
}
