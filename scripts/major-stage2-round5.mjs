import fs from "node:fs";

/**
 * П'ятий тур стадії 2 — останній. Після нього стадія закінчена.
 *
 * Поле зійшлося до трьох матчів. П'ятеро вже в третій стадії (G2 і FUT з 3-0,
 * 1win, Astralis і NiP з 3-1), п'ятеро поїхали (Lynn Vision та Imperial з 0-3,
 * Liquid, Eternal Fire і PARIVISION з 1-3). Лишилося шестеро з 2-2, і завтра
 * троє з них стануть восьмою, сьомою й шостою командами третьої стадії, а
 * троє — поїдуть.
 *
 * Тобто кожен із трьох матчів — одночасно матч на вихід і матч на виліт.
 * Прохідних тут бути не може за побудовою, тому всі три BO3.
 *
 * Пари, час і формат — зі сторінок матчів 2400612–2400614. Час із `data-unix`:
 * напис HLTV малює в часовому поясі того, хто дивиться.
 *
 *   node scripts/major-stage2-round5.mjs          — показати
 *   node scripts/major-stage2-round5.mjs --apply  — залити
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

const SLUG = "pgl-major-singapore-2026";
const STAGE = "Стадія 2";

/** [мітка часу, A, B, формат]. Порядок команд — як на сторінці матчу. */
const R5 = [
  [1796104800000, "nemiga", "mibr", "BO3"],
  [1796113800000, "hundredthieves", "flyquest", "BO3"],
  /* Власний id: `mongolz-vs-natus` зайнятий матчем EWC від 15 серпня між
     цими ж командами, і апсерт у нього затер би завтрашній матч чужим
     рахунком. Див. major-fix-mongolz-natus.mjs. */
  [1796122800000, "mongolz", "natus", "BO3", "mongolz-vs-natus-s2r5"],
];

/** Хто ще грає. Рівно шестеро, усі з 2-2. */
const POOL = ["nemiga", "mongolz", "natus", "mibr", "flyquest", "hundredthieves"];
/** Хто вже закінчив — ні ті, ні ті не можуть з'явитися в турі. */
const THROUGH = ["g2", "fut", "onewin", "astralis", "nip"];
const OUT = ["lynn", "imperial", "liquid", "eternalfire", "parivision"];

/** Усе зігране за чотири тури — щоб жодна пара не повторилася. */
const PLAYED = [
  ["fut", "flyquest"], ["mongolz", "lynn"], ["astralis", "imperial"], ["nemiga", "nip"],
  ["g2", "liquid"], ["onewin", "eternalfire"], ["natus", "parivision"], ["mibr", "hundredthieves"],
  ["g2", "nip"], ["nemiga", "lynn"], ["onewin", "mongolz"], ["liquid", "eternalfire"],
  ["fut", "hundredthieves"], ["mibr", "imperial"], ["natus", "astralis"], ["flyquest", "parivision"],
  ["hundredthieves", "nemiga"], ["nip", "mibr"], ["natus", "liquid"], ["mongolz", "flyquest"],
  ["g2", "onewin"], ["eternalfire", "lynn"], ["fut", "astralis"], ["imperial", "parivision"],
  ["onewin", "nemiga"], ["liquid", "mibr"], ["astralis", "mongolz"],
  ["flyquest", "eternalfire"], ["nip", "natus"], ["hundredthieves", "parivision"],
];

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}
const kyiv = (ms) => new Date(ms).toLocaleString("uk-UA", {
  timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

/* --------------------------------------------------------------- перевірки */
const seen = new Set(PLAYED.map(([a, b]) => [a, b].sort().join("|")));
const used = [];
for (const [, a, b, format] of R5) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!POOL.includes(t)) throw new Error(`${NAME[t]} не з пулу 2-2`);
  }
  if (seen.has([a, b].sort().join("|"))) {
    throw new Error(`${NAME[a]} — ${NAME[b]} уже грали раніше`);
  }
  if (format !== "BO3") throw new Error(`${NAME[a]} — ${NAME[b]}: має бути BO3`);
  used.push(a, b);
}
if (used.length !== 6 || new Set(used).size !== 6) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 6`);
}
for (const t of POOL) {
  if (!used.includes(t)) throw new Error(`${NAME[t]} лишився без матчу`);
}
for (const t of [...THROUGH, ...OUT]) {
  if (used.includes(t)) throw new Error(`${NAME[t]} уже завершив стадію, а стоїть у турі`);
}
/* Арифметика стадії: п'ятеро пройшли, п'ятеро поїхали, шестеро грають. */
if (THROUGH.length + OUT.length + POOL.length !== 16) {
  throw new Error(`склад стадії не сходиться: ${THROUGH.length}+${OUT.length}+${POOL.length}`);
}

console.log("Київ            формат  матч                                  на кону");
for (const [ms, a, b, format] of R5) {
  console.log(
    `  ${kyiv(ms)}   ${format}   ` +
    `${(NAME[a] + " — " + NAME[b]).padEnd(36)} переможець у стадію 3, хто програв — виліт`,
  );
}
console.log("\nусі шестеро з 2-2 грають по разу, повторів немає, формат BO3");
console.log(`стадія сходиться: ${THROUGH.length} пройшли + ${OUT.length} вилетіли + ${POOL.length} грають = 16`);

const now = new Date().toISOString();
const rows = R5.map(([ms, a, b, format, id]) => ({
  id: id ?? `${a}-vs-${b}`,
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
  updated_at: now,
}));

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
} else {
  const r = await fetch(API + "matches", {
    method: "POST",
    headers: { ...H, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  const back = await (await fetch(
    API + `matches?select=id&tournament_slug=eq.${SLUG}`, { headers: H },
  )).json();
  console.log(`\nзалито: ${rows.length}. Усього матчів події: ${back.length}`);
}
