import fs from "node:fs";

/**
 * Третій тур стадії 2 — перший, у якому щось вирішується.
 *
 * Тут швейцарка вперше розходиться на три пули замість двох, і формат у них
 * різний. 1-1 грають BO1: програш там ще нічого не закриває. А 2-0 і 0-2 — BO3,
 * бо переможець пари 2-0 виходить у третю стадію, а той, хто програє в парі
 * 0-2, їде додому. Матч, який щось закриває назавжди, не грають в одну карту.
 *
 * Жереб звірено двома незалежними шляхами, і обидва зійшлися: пули третього
 * туру (2-0, 1-1, 0-2) проти рахунків другого зі сторінки результатів події.
 * Це не зайва обережність — рівно на цьому місці помилка коштує перерахунку
 * ставок.
 *
 * Пари, час і формат — зі сторінок матчів 2400598–2400605. Час із `data-unix`,
 * а не з напису: напис HLTV малює в часовому поясі того, хто дивиться.
 *
 *   node scripts/major-stage2-round3.mjs          — показати
 *   node scripts/major-stage2-round3.mjs --apply  — залити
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
const R3 = [
  [1795932000000, "hundredthieves", "nemiga", "BO1", "1-1"],
  [1795932000000, "nip", "mibr", "BO1", "1-1"],
  [1795935600000, "natus", "liquid", "BO1", "1-1"],
  [1795935600000, "mongolz", "flyquest", "BO1", "1-1"],
  [1795939200000, "g2", "onewin", "BO3", "2-0"],
  [1795939200000, "eternalfire", "lynn", "BO3", "0-2"],
  [1795948200000, "fut", "astralis", "BO3", "2-0"],
  [1795948200000, "imperial", "parivision", "BO3", "0-2"],
];

/** Пули після двох турів. Виведені з результатів, а не переписані з сітки. */
const POOL = {
  "2-0": ["g2", "onewin", "fut", "astralis"],
  "1-1": ["hundredthieves", "nemiga", "nip", "mibr", "natus", "liquid", "mongolz", "flyquest"],
  "0-2": ["eternalfire", "lynn", "imperial", "parivision"],
};
/** Усе, що вже зіграно, — щоб жодна пара не повторилася. */
const PLAYED = [
  ["fut", "flyquest"], ["mongolz", "lynn"], ["astralis", "imperial"], ["nemiga", "nip"],
  ["g2", "liquid"], ["onewin", "eternalfire"], ["natus", "parivision"], ["mibr", "hundredthieves"],
  ["g2", "nip"], ["nemiga", "lynn"], ["onewin", "mongolz"], ["liquid", "eternalfire"],
  ["fut", "hundredthieves"], ["mibr", "imperial"], ["natus", "astralis"], ["flyquest", "parivision"],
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
for (const [, a, b, format, pool] of R3) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!POOL[pool].includes(t)) throw new Error(`${NAME[t]} не з пулу ${pool}`);
  }
  if (seen.has([a, b].sort().join("|"))) {
    throw new Error(`${NAME[a]} — ${NAME[b]} уже грали раніше`);
  }
  /* Формат іде за пулом, а не за настроєм: у 1-1 нічого не закривається, у
     крайніх пулах — вихід або виліт. */
  const want = pool === "1-1" ? "BO1" : "BO3";
  if (format !== want) throw new Error(`${NAME[a]} — ${NAME[b]}: пул ${pool} має грати ${want}`);
  used.push(a, b);
}
if (used.length !== 16 || new Set(used).size !== 16) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 16`);
}
for (const [pool, teams] of Object.entries(POOL)) {
  const here = teams.filter((t) => used.includes(t));
  if (here.length !== teams.length) throw new Error(`пул ${pool} зіграє не в повному складі`);
}

console.log("Київ            формат  пул    матч");
for (const [ms, a, b, format, pool] of R3) {
  console.log(`  ${kyiv(ms)}   ${format}   ${pool}    ${NAME[a]} — ${NAME[b]}`);
}
console.log("\nпули сходяться, повторів немає, формат відповідає пулу, всі 16 команд на місці");

const now = new Date().toISOString();
const rows = R3.map(([ms, a, b, format]) => ({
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
