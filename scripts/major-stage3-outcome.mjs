import fs from "node:fs";

/**
 * Підсумок третьої стадії для пікемів.
 *
 * ---------------------------------------------------------------------------
 * Що робить і чого НЕ робить
 * ---------------------------------------------------------------------------
 * Пише `major_stages.actual` — тобто з яким рахунком кожна з шістнадцяти
 * команд закінчила швейцарку. Після цього закрита картка стадії перестає
 * бути просто закритою: у ній проявляються влучання й промахи.
 *
 * Очки НЕ нараховує, і це навмисно. Нарахування незворотне — воно пише бали
 * живим людям у профілі, і повторний виклик уже нічого не виправить. Такі дії
 * не мають запускатися скриптом між іншим: кнопка «Нарахувати очки» живе в
 * адмінці, на сторінці «Пікеми на мейджор», і натиснути її має людина, яка
 * бачить підсумок на екрані.
 *
 * ---------------------------------------------------------------------------
 * Звідки береться підсумок
 * ---------------------------------------------------------------------------
 * З результатів самих матчів, а не зі списку, переписаного руками. Кожній
 * команді рахується, скільки вона виграла й програла в тридцяти трьох матчах
 * стадії, і це й є її кошик: «3-1», «2-3» і так далі — рівно ті ключі, яких
 * чекає `score_major_stage` і які перелічені в `outcomes` форми швейцарки.
 *
 * Перевіряється при цьому більше, ніж записується: що матчів саме 33, що всі
 * дограні, що команд шістнадцять, що в кожної рівно три перемоги або рівно
 * три поразки (у швейцарці інакше не буває) і що склад стадії в пікемах — той
 * самий, що й у матчах. Якщо хоч одне не сходиться, нічого не пишеться.
 *
 *   node scripts/major-stage3-outcome.mjs          — показати
 *   node scripts/major-stage3-outcome.mjs --apply  — залити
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
const STAGE_NAME = "Стадія 3";
const PICKEM_STAGE = 3;
/** Кошики швейцарки — рівно ті, що в `outcomes` форми в major-pickem.ts. */
const BUCKETS = ["3-0", "3-1", "3-2", "2-3", "1-3", "0-3"];

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}

const played = await j(
  `matches?select=id,team_a,team_b,score_a,score_b,status&tournament_slug=eq.${SLUG}` +
  `&stage=eq.${encodeURIComponent(STAGE_NAME)}`,
);
if (played.length !== 33) throw new Error(`матчів стадії має бути 33, а їх ${played.length}`);
const open = played.filter((m) => m.status !== "finished");
if (open.length) throw new Error(`ще не дограно: ${open.map((m) => m.id).join(", ")}`);

const REC = new Map();
for (const m of played) {
  if (m.score_a === m.score_b) throw new Error(`${m.id}: нічия ${m.score_a}:${m.score_b}`);
  for (const [t, win] of [[m.team_a, m.score_a > m.score_b], [m.team_b, m.score_b > m.score_a]]) {
    const r = REC.get(t) ?? { w: 0, l: 0 };
    if (win) r.w += 1; else r.l += 1;
    REC.set(t, r);
  }
}
if (REC.size !== 16) throw new Error(`команд має бути 16, а їх ${REC.size}`);

const actual = {};
for (const [t, r] of REC) {
  /* Швейцарка закінчується для команди або третьою перемогою, або третьою
     поразкою. Усе інше означає, що якийсь матч лишився поза стадією. */
  if (r.w !== 3 && r.l !== 3) {
    throw new Error(`${NAME[t] ?? t}: ${r.w}-${r.l} — стадія для неї не закінчилася`);
  }
  const key = `${r.w}-${r.l}`;
  if (!BUCKETS.includes(key)) throw new Error(`${NAME[t] ?? t}: кошика «${key}» не буває`);
  actual[t] = key;
}

const [row] = await j(`major_stages?select=*&stage=eq.${PICKEM_STAGE}`);
if (!row) throw new Error(`немає рядка major_stages для стадії ${PICKEM_STAGE}`);
if (row.scored_at) throw new Error(`стадія ${PICKEM_STAGE} уже зарахована ${row.scored_at} — підсумок чіпати пізно`);

/* Склад стадії в пікемах і склад у матчах — це два різні списки, заведені в
   різний час. Якщо вони розійшлися, картки складали не з тих команд, і
   нарахування просто не знайде пари. */
const roster = row.teams ?? [];
const missing = roster.filter((t) => !(t in actual));
const extra = Object.keys(actual).filter((t) => !roster.includes(t));
if (missing.length || extra.length) {
  throw new Error(
    `склад стадії в пікемах не збігається з матчами` +
    (missing.length ? `; у картці є, а в матчах немає: ${missing.join(", ")}` : "") +
    (extra.length ? `; у матчах є, а в картці немає: ${extra.join(", ")}` : ""),
  );
}

console.log(`підсумок «${row.title}» з ${played.length} матчів:\n`);
for (const b of BUCKETS) {
  const here = Object.entries(actual).filter(([, v]) => v === b).map(([t]) => NAME[t] ?? t);
  console.log(`  ${b.replace("-", ":")}  ${here.join(", ")}`);
}
const through = Object.values(actual).filter((v) => v.startsWith("3")).length;
console.log(`\nпроходять ${through}, вилітають ${16 - through}`);

if (row.actual) {
  const same = JSON.stringify(row.actual) === JSON.stringify(actual);
  console.log(same ? "\nпідсумок уже стоїть і збігається" : "\nпідсумок уже стоїть, але ІНШИЙ — перезапишеться");
}

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
} else {
  const p = await fetch(API + `major_stages?stage=eq.${PICKEM_STAGE}`, {
    method: "PATCH", headers: H,
    body: JSON.stringify({ actual, updated_at: new Date().toISOString() }),
  });
  if (!p.ok) throw new Error(`major_stages → ${p.status} ${await p.text()}`);
  console.log(`\nпідсумок записано: ${Object.keys(actual).length} команд.`);
  console.log("Очки НЕ нараховані. Кнопка «Нарахувати очки» — в адмінці, «Пікеми на мейджор».");
}
