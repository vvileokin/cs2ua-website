import fs from "node:fs";

/**
 * Четвертий тур стадії 2 — тут уже все вирішується.
 *
 * Після трьох турів поле розійшлося: G2 і FUT пішли 3-0 у третю стадію,
 * Lynn Vision та Imperial поїхали додому з 0-3. Лишилося дванадцять команд у
 * двох пулах, і жодного прохідного матчу серед них немає:
 *
 *   2-1 — хто виграє, той у третій стадії;
 *   1-2 — хто програє, той із турніру.
 *
 * Тому всі шість матчів BO3. Пулів «нічого не вирішується», як у першому
 * турі, цього разу просто не існує, і BO1 тут бути не може.
 *
 * Пари, час і формат — зі сторінок матчів 2400606–2400611. Час із `data-unix`,
 * а не з напису: напис HLTV малює в часовому поясі того, хто дивиться.
 *
 *   node scripts/major-stage2-round4.mjs          — показати
 *   node scripts/major-stage2-round4.mjs --apply  — залити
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

/** [мітка часу, A, B, формат, пул]. Порядок команд — як на сторінці матчу. */
const R4 = [
  [1796018400000, "onewin", "nemiga", "BO3", "2-1"],
  [1796018400000, "liquid", "mibr", "BO3", "1-2"],
  [1796027400000, "astralis", "mongolz", "BO3", "2-1"],
  [1796027400000, "flyquest", "eternalfire", "BO3", "1-2"],
  [1796036400000, "nip", "natus", "BO3", "2-1"],
  [1796036400000, "hundredthieves", "parivision", "BO3", "1-2"],
];

/** Пули після трьох турів. Виведені з результатів, а не списані з сітки. */
const POOL = {
  "2-1": ["onewin", "nemiga", "astralis", "mongolz", "nip", "natus"],
  "1-2": ["liquid", "mibr", "flyquest", "eternalfire", "hundredthieves", "parivision"],
};
/** Хто вже не грає: двоє пройшли, двоє вилетіли. */
const DONE = { "3-0": ["g2", "fut"], "0-3": ["lynn", "imperial"] };

/** Усе, що вже зіграно, — щоб жодна пара не повторилася. */
const PLAYED = [
  ["fut", "flyquest"], ["mongolz", "lynn"], ["astralis", "imperial"], ["nemiga", "nip"],
  ["g2", "liquid"], ["onewin", "eternalfire"], ["natus", "parivision"], ["mibr", "hundredthieves"],
  ["g2", "nip"], ["nemiga", "lynn"], ["onewin", "mongolz"], ["liquid", "eternalfire"],
  ["fut", "hundredthieves"], ["mibr", "imperial"], ["natus", "astralis"], ["flyquest", "parivision"],
  ["hundredthieves", "nemiga"], ["nip", "mibr"], ["natus", "liquid"], ["mongolz", "flyquest"],
  ["g2", "onewin"], ["eternalfire", "lynn"], ["fut", "astralis"], ["imperial", "parivision"],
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
for (const [, a, b, format, pool] of R4) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!POOL[pool].includes(t)) throw new Error(`${NAME[t]} не з пулу ${pool}`);
  }
  if (seen.has([a, b].sort().join("|"))) {
    throw new Error(`${NAME[a]} — ${NAME[b]} уже грали раніше`);
  }
  /* У четвертому турі вирішується все, тож BO1 тут бути не може. */
  if (format !== "BO3") throw new Error(`${NAME[a]} — ${NAME[b]}: має бути BO3`);
  used.push(a, b);
}
const field = [...POOL["2-1"], ...POOL["1-2"]];
if (used.length !== 12 || new Set(used).size !== 12) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 12`);
}
for (const t of field) {
  if (!used.includes(t)) throw new Error(`${NAME[t]} лишився без матчу`);
}
/* Ті, хто вже закінчив, не можуть з'явитися в турі. Перевірка дешева, а
   помилка тут означала б матч із командою, якої на турнірі вже немає. */
for (const t of [...DONE["3-0"], ...DONE["0-3"]]) {
  if (used.includes(t)) throw new Error(`${NAME[t]} уже завершив стадію, а стоїть у турі`);
}

console.log("Київ            формат  пул    матч                              на кону");
for (const [ms, a, b, format, pool] of R4) {
  const stake = pool === "2-1" ? "переможець у стадію 3" : "хто програв — виліт";
  console.log(
    `  ${kyiv(ms)}   ${format}   ${pool}    ` +
    `${(NAME[a] + " — " + NAME[b]).padEnd(32)} ${stake}`,
  );
}
console.log("\nпули сходяться, повторів немає, всі 12 команд грають по разу, формат BO3");

const now = new Date().toISOString();
const rows = R4.map(([ms, a, b, format]) => ({
  id: `${a}-vs-${b}`,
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
