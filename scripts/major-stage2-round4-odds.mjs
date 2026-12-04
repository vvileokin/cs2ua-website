import fs from "node:fs";

/**
 * Питання «Хто переможе?» на матчі четвертого туру стадії 2.
 *
 * Тур розвели одразу після третього, і на момент відкриття питань лінії не
 * було ні в кого — ні BetKing, ні ggua. Тому всі шість цін порахував
 * `major-line.mjs`:
 * сили команд, підігнані під уже відомі лінії BetKing цієї ж події, і їхня ж
 * маржа. Це не «наша думка про матч», а реконструкція тієї ціни, яку поставив
 * би той самий букмекер, що поставив решту туру.
 *
 * Кожен варіант позначений `src: "model"`. Мітка потрібна не для краси:
 * `major-line.mjs` калібрується на цінах відкриття з бази, і без неї наступний
 * тур калібрувався б на власному виході цього — модель із кожним туром усе
 * впевненіше повторювала б саму себе. Позначені питання вона пропускає.
 *
 * Коли BetKing виставить свою лінію, вона поїде сама: `live_odds` рухає
 * поточний коефіцієнт, а `open` лишається тим, за яким питання відкрилося.
 * Переписувати відкриті питання скрипт не вміє свідомо.
 *
 * Усі шість — BO3, і прохідних матчів у турі немає: у пулі 2-1 переможець
 * іде в третю стадію, у пулі 1-2 той, хто програв, їде додому. Модель це
 * враховує — та сама перевага по карті дає більшу перевагу в серії, і ціна
 * BO3 рахується через p²(3−2p), тож фаворити тут коротші, ніж були б у BO1.
 *
 *   node scripts/major-stage2-round4-odds.mjs          — показати
 *   node scripts/major-stage2-round4-odds.mjs --apply  — залити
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

/** Ціни з `major-line.mjs`, у порядку команд матчу. */
const ODDS = {
  "onewin-vs-nemiga": [2.28, 1.62],
  "liquid-vs-mibr": [1.72, 2.11],
  "astralis-vs-mongolz": [3.03, 1.38],
  "flyquest-vs-eternalfire": [2.36, 1.58],
  "nip-vs-natus": [4.56, 1.19],
  "hundredthieves-vs-parivision": [2.09, 1.73],
};
/** Звідки ціна. `model` — порахована; мітка лягає в питання. */
const SRC = "model";

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}

const missing = Object.entries(ODDS).filter(([, v]) => !v).map(([k]) => k);
if (missing.length) throw new Error(`немає ціни на: ${missing.join(", ")}`);

const j = async (q) => (await fetch(API + q, { headers: H })).json();
const ids = Object.keys(ODDS);
const matches = await j(`matches?select=id,team_a,team_b,format,start_at&id=in.(${ids.join(",")})`);
const have = new Set((await j("questions?select=id&id=like.q-major-s2r4-*")).map((q) => q.id));

const gone = ids.filter((id) => !matches.some((m) => m.id === id));
if (gone.length) throw new Error(`немає таких матчів: ${gone.join(", ")} — спершу major-stage2-round4.mjs`);

const now = new Date().toISOString();
const rows = [];
const kept = [];
for (const m of matches) {
  const [oa, ob] = ODDS[m.id];
  const id = `q-major-s2r4-${m.team_a}`;
  if (have.has(id)) { kept.push(m.id); continue; }
  const opt = (k, slug, odds) => ({
    id: k, label: NAME[slug] ?? slug, reward: 50, odds,
    /* `open` — ціна, за якою питання відкрилося. Ставиться тут і більше
       ніколи: різниця між нею і поточною показує, куди поїхала лінія. */
    open: odds,
    src: SRC,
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

console.log("матч                            формат  лінія                              маржа");
for (const r of rows) {
  const [a, b] = r.options;
  const m = matches.find((x) => x.id === r.match_id);
  const over = 1 / a.odds + 1 / b.odds;
  console.log(
    `  ${r.match_id.padEnd(28)} ${String(m.format).padEnd(5)}  ` +
    `${a.label} ${a.odds}  /  ${b.label} ${b.odds}`.padEnd(42) +
    ` ${((over - 1) * 100).toFixed(1)}%`,
  );
}
if (kept.length) console.log(`уже відкриті, не чіпаю: ${kept.join(", ")}`);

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
     нього. PATCH, а не upsert: POST із `merge-duplicates` підставив би рядок
     цілком, і решта колонок стала б `null`. */
  for (const m of matches.filter((x) => rows.some((r2) => r2.match_id === x.id))) {
    const p = await fetch(API + `matches?id=eq.${m.id}`, {
      method: "PATCH", headers: H,
      body: JSON.stringify({ open_questions: 1, max_reward: 50, updated_at: now }),
    });
    if (!p.ok) throw new Error(`matches ${m.id} → ${p.status} ${await p.text()}`);
  }
  console.log(`\nзалито питань: ${rows.length}`);
}
