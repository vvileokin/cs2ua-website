import fs from "node:fs";

/**
 * Питання «Хто переможе?» на матчі першого туру стадії 3.
 *
 * ---------------------------------------------------------------------------
 * Звідки ціни
 * ---------------------------------------------------------------------------
 * Сім пар із восьми виставив букмекер — лінія стояла на сторінках матчів HLTV
 * ще до того, як ми відкрили питання. Їх беремо як є.
 *
 * Восьма — Aurora — 1win — лінії не має ні в кого: ні в букмекера, ні в
 * власної моделі HLTV. Її ціну порахував `major-line.mjs` на сімох сусідніх
 * парах того ж дня (калібрування сіло на них із похибкою 0.086 логіта, тобто
 * майже точно). Але Aurora в цій події ще жодного разу не котирували — вона
 * посіяна прямо в стадію 3 і не грала ні першої, ні другої, — тож сили з
 * ринку для неї відновити не з чого, і число приїхало з голого рейтингу VRS
 * із каліброваним розтягом. Це помітно слабший шлях: похибка там 0.308
 * логіта проти 0.086, десь ±7 відсоткових пунктів.
 *
 * Тому `q-major-s3r1-aurora` дописано в `MODEL_PRICED` у `major-line.mjs`:
 * інакше наступне калібрування прийняло б нашу ж оцінку за спостереження
 * ринку й почало б дедалі впевненіше повторювати саме себе. Там лежить
 * ПОВНИЙ id, а не префікс туру, — решта сімох питань цього туру несуть
 * справжні ринкові ціни, і їх викидати з калібрування не можна.
 *
 * ---------------------------------------------------------------------------
 * Що скрипт не робить
 * ---------------------------------------------------------------------------
 * Те, що вже відкрите, не чіпає взагалі — ні `odds`, ні `open`: коефіцієнт
 * після відкриття живе своїм життям (`bump_live_odds`, 0064), і скрипт
 * відкриття в це не лізе. Тому його можна ганяти скільки завгодно.
 *
 *   node scripts/major-stage3-round1-odds.mjs          — показати
 *   node scripts/major-stage3-round1-odds.mjs --apply  — залити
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

/** Лінія, у порядку команд матчу. `model: true` — ціна наша, не ринкова. */
const ODDS = {
  "falcons-vs-hundredthieves": [1.42, 2.86],
  "betboom-vs-nemiga": [1.57, 2.40],
  "spirit-vs-astralis": [1.23, 4.20],
  "mouz-vs-fut": [1.53, 2.50],
  "vitality-vs-g2": [1.30, 3.50],
  "legacy-vs-natus": [3.20, 1.35],
  "furia-vs-nip": [1.30, 3.50],
  /* З голого рейтингу: Aurora 68.0% у серії. Див. major-line.mjs. */
  "aurora-vs-onewin": [1.39, 2.96],
};
/** Пари, чию ціну порахували ми. Рівно вони йдуть у MODEL_PRICED. */
const MODEL = new Set(["aurora-vs-onewin"]);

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
const have = new Set((await j("questions?select=id&id=like.q-major-s3r1-*")).map((q) => q.id));

const missing = ids.filter((id) => !matches.some((m) => m.id === id));
if (missing.length) {
  throw new Error(`немає таких матчів: ${missing.join(", ")} — спершу major-stage3-round1.mjs`);
}
/* Матч не з тієї стадії означає, що щось поїхало зі id, і ставити на нього
   питання першого туру стадії 3 не можна. */
for (const m of matches) {
  if (m.stage !== "Стадія 3") throw new Error(`${m.id} стоїть у стадії «${m.stage}», а не в третій`);
}

const now = new Date().toISOString();
const rows = [];
const kept = [];
for (const m of matches) {
  const [oa, ob] = ODDS[m.id];
  const id = `q-major-s3r1-${m.team_a}`;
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

console.log("матч                           лінія                          маржа   звідки");
const order = ids.filter((id) => rows.some((r) => r.match_id === id));
for (const id of order) {
  const r = rows.find((x) => x.match_id === id);
  const [a, b] = r.options;
  const over = 1 / a.odds + 1 / b.odds;
  console.log(
    `  ${id.padEnd(28)} ${a.label} ${a.odds}  /  ${b.label} ${b.odds}`.padEnd(72) +
    `  ${((over - 1) * 100).toFixed(1)}%   ${MODEL.has(id) ? "НАША ОЦІНКА" : "букмекер"}`,
  );
}
if (kept.length) console.log(`уже відкриті, не чіпаю: ${kept.join(", ")}`);

/* Маржа мусить бути схожа на решту туру. Ціна, на якій книга віддає більше,
   ніж бере, — це або помилка в наборі, або помилка в моделі, і дешевше
   впасти тут, ніж дізнатися про це з виплат. */
for (const r of rows) {
  const [a, b] = r.options;
  const over = 1 / a.odds + 1 / b.odds;
  if (over <= 1.0) throw new Error(`${r.match_id}: маржа ${((over - 1) * 100).toFixed(1)}% — книга в збитку`);
  if (over > 1.12) throw new Error(`${r.match_id}: маржа ${((over - 1) * 100).toFixed(1)}% — задерто`);
}

/* Перевірка `MODEL_PRICED`: якщо наша ціна відкривається, а в major-line.mjs
   її id не вписаний, наступне калібрування приймe її за ринок. */
const line = fs.readFileSync(new URL("./major-line.mjs", import.meta.url), "utf8");
for (const id of MODEL) {
  const q = `q-major-s3r1-${id.split("-vs-")[0]}`;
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
     нього, і на нього просто не заходять. PATCH, а не upsert: той підставив
     би рядок цілком, і решта колонок стала б `null`. */
  for (const m of matches.filter((x) => rows.some((r2) => r2.match_id === x.id))) {
    const p = await fetch(API + `matches?id=eq.${m.id}`, {
      method: "PATCH", headers: H,
      body: JSON.stringify({ open_questions: 1, max_reward: 50, updated_at: now }),
    });
    if (!p.ok) throw new Error(`matches ${m.id} → ${p.status} ${await p.text()}`);
  }
  console.log(`\nзалито питань: ${rows.length}`);
}
