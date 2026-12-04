import fs from "node:fs";

/**
 * Розчепити завтрашній MongolZ — NAVI і серпневий матч EWC.
 *
 * Що сталося. Матчі заливаються з id виду `команда-vs-команда`, і для п'ятого
 * туру це дало `mongolz-vs-natus`. Рядок із таким id уже існував з 14 серпня:
 * ті самі дві команди грали в групі D на EWC 2026. Апсерт із
 * `resolution=merge-duplicates` переписує тільки ті колонки, що є в запиті, —
 * тож `status`, `start_at`, `stage` і `tournament_slug` стали мейджорськими, а
 * `score_a`, `score_b`, `maps` і `veto` лишилися серпневими.
 *
 * Назовні це виглядало так, що завтрашній матч уже зіграний з рахунком 1:2 і
 * трьома картами. А заразом серпневий матч EWC переїхав у мейджор разом із
 * сімдесятьма сімома прогнозами, які на ньому висять.
 *
 * Що робимо:
 *   1. завтрашній матч отримує власний id `mongolz-vs-natus-s2r5`, чистий;
 *   2. питання п'ятого туру переїжджає на нього;
 *   3. старий рядок повертається в EWC таким, яким був.
 *
 * Звідки відомо, яким він був. Турнір — з пакета, залитого тієї ж хвилини:
 * 14 серпня о 20:32 заводили групові матчі EWC. Група — D: обидві команди
 * грали там (`magic-vs-mongolz`, `natus-vs-threedmax`). Дата — з питання:
 * створене 14 серпня о 20:38, розраховане 15-го о 13:46 UTC, а сусідні матчі
 * того дня починалися об 11:00 UTC, що для BO3 сходиться з часом розрахунку.
 * Формат BO3 — бо в рядку лежать три зіграні карти.
 *
 * Єдине, чого не відновити точно, — хвилина початку. 11:00 це реконструкція
 * за сусідами, а не збережене значення: його стер мій же апсерт.
 *
 *   node scripts/major-fix-mongolz-natus.mjs          — показати
 *   node scripts/major-fix-mongolz-natus.mjs --apply  — виправити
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
const send = async (method, path, body) => {
  const r = await fetch(API + path, { method, headers: H, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${await r.text()}`);
};

const OLD = "mongolz-vs-natus";
const NEW = "mongolz-vs-natus-s2r5";
const QUESTION = "q-major-s2r5-mongolz";

const [row] = await j(`matches?select=*&id=eq.${OLD}`);
if (!row) throw new Error(`рядка ${OLD} немає`);

const [already] = await j(`matches?select=id&id=eq.${NEW}`);
const [q] = await j(`questions?select=id,match_id,options&id=eq.${QUESTION}`);

console.log("зараз у базі:");
console.log(`  ${OLD}: турнір ${row.tournament_slug}, ${row.status}, ${row.start_at},`
  + ` стадія «${row.stage}», рахунок ${row.score_a}:${row.score_b}, карт ${row.maps?.length ?? 0}`);
console.log(`  питання ${QUESTION}: ${q ? "вказує на " + q.match_id : "НЕМАЄ"}`);
console.log(`  ${NEW}: ${already ? "уже існує" : "ще немає"}`);

/* Завтрашній матч — чистий рядок, без жодного поля зі старого. */
const fresh = {
  id: NEW,
  tournament_slug: "pgl-major-singapore-2026",
  is_event: false,
  team_a: "mongolz",
  team_b: "natus",
  status: "upcoming",
  format: "BO3",
  stage: "Стадія 2",
  start_at: "2026-12-01T11:00:00+00:00",
  open_questions: 1,
  max_reward: 50,
  /* Очний рахунок — єдине, що з того рядка лишається правдою і для завтра:
     це історія зустрічей цих самих двох команд. */
  h2h: row.h2h ?? null,
  updated_at: new Date().toISOString(),
};

/* Серпневий рядок — назад в EWC. Рахунок, карти й вето не чіпаємо: вони й
   належали цьому матчу, їх ніхто не псував. */
const restored = {
  tournament_slug: "ewc-2026",
  is_event: true,
  status: "finished",
  format: "BO3",
  stage: "Group D",
  start_at: "2026-08-15T11:00:00+00:00",
  open_questions: 0,
  max_reward: 0,
  updated_at: new Date().toISOString(),
};

console.log("\nстане:");
console.log(`  ${NEW}: мейджор, upcoming, 01.12 13:00 за Києвом, без рахунку`);
console.log(`  ${QUESTION} → ${NEW}`);
console.log(`  ${OLD}: ewc-2026, finished, 15.08 14:00 за Києвом, Group D,`
  + ` рахунок ${row.score_a}:${row.score_b} лишається`);

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб виправити");
  process.exit(0);
}

/* Порядок важить: спершу новий матч, потім питання на нього, і лише потім
   старий рядок назад в EWC. Якщо впаде посередині, питання ніколи не висить
   у повітрі — воно або на старому матчі, або на новому. */
await send("POST", "matches", [fresh]);
console.log(`створено ${NEW}`);

await send("PATCH", `questions?id=eq.${QUESTION}`, { match_id: NEW, updated_at: new Date().toISOString() });
console.log(`питання переведено на ${NEW}`);

await send("PATCH", `matches?id=eq.${OLD}`, restored);
console.log(`${OLD} повернуто в EWC`);

const [check] = await j(`matches?select=id,tournament_slug,status,score_a,score_b,start_at&id=eq.${NEW}`);
const [back] = await j(`matches?select=id,tournament_slug,status,score_a,score_b,stage&id=eq.${OLD}`);
console.log("\nперевірка:");
console.log(" ", JSON.stringify(check));
console.log(" ", JSON.stringify(back));
