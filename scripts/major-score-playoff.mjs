import fs from "node:fs";

/**
 * Підсумок плей-офа й нарахування за нього.
 *
 * ---------------------------------------------------------------------------
 * Чому окремий скрипт, а не `major-score-stage.mjs`
 * ---------------------------------------------------------------------------
 * Той рахує підсумок як запис команди в швейцарці: 3-1, 2-3 і так далі. У
 * плей-офі запису немає — є місце в сітці: champ, final, semi, qf. Це різні
 * словники, і підставляти один замість одного означало б отримати підсумок,
 * у якому жодна картка не влучила б навіть випадково.
 *
 * ---------------------------------------------------------------------------
 * Звідки береться підсумок
 * ---------------------------------------------------------------------------
 * З самої сітки, а не з рук:
 *
 *   champ  — хто виграв фінал
 *   final  — хто програв фінал
 *   semi   — хто програв півфінали (двоє)
 *   qf     — хто програв чвертьфінали (четверо)
 *
 * Матч за третє місце на підсумок НЕ впливає: обидва його учасники вибули в
 * півфіналі, і в картці для них є рівно одна роль — `semi`. Третє місце це
 * вже про турнірну сітку, а не про картку.
 *
 * Скрипт перевіряє сітку на зв'язність: учасники півфіналів мусять бути
 * переможцями чвертьфіналів, учасники фіналу — переможцями півфіналів, а
 * вісімка загалом — збігтися з тією, що записана в стадії. Розійшлося
 * будь-що — падає, бо далі йде нарахування живим людям.
 *
 *   node scripts/major-score-playoff.mjs          — показати
 *   node scripts/major-score-playoff.mjs --apply  — внести підсумок і нарахувати
 */
const APPLY = process.argv.includes("--apply");
const STAGE = 4;
const SLUG = "pgl-major-singapore-2026";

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

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) NAME[m[2]] = m[3];
const nm = (t) => NAME[t] ?? t;

const [stage] = await j(`major_stages?select=stage,title,kind,teams,actual,scored_at&stage=eq.${STAGE}`);
if (!stage) throw new Error(`немає стадії ${STAGE}`);
if (stage.kind !== "playoff") throw new Error(`стадія ${STAGE} це ${stage.kind}, а не плей-оф`);
if (stage.scored_at) throw new Error(`стадію вже зараховано ${stage.scored_at}`);

const all = await j(`matches?select=id,stage,team_a,team_b,score_a,score_b,status,start_at&tournament_slug=eq.${SLUG}&order=start_at`);
const of = (re) => all.filter((m) => re.test((m.stage ?? "").trim()));
const won = (m) => (m.score_a > m.score_b ? m.team_a : m.team_b);
const lost = (m) => (m.score_a > m.score_b ? m.team_b : m.team_a);

const qf = of(/чверть/i);
const sf = of(/^пів/i);
const gf = of(/^фінал$/i);
if (qf.length !== 4) throw new Error(`чвертьфіналів ${qf.length}, а має бути 4`);
if (sf.length !== 2) throw new Error(`півфіналів ${sf.length}, а має бути 2`);
if (gf.length !== 1) throw new Error(`фіналів ${gf.length}, а має бути 1`);

for (const m of [...qf, ...sf, ...gf]) {
  if (m.status !== "finished") throw new Error(`${m.id} ще не дограний (${m.status})`);
  if (m.score_a === m.score_b) throw new Error(`${m.id}: нічия ${m.score_a}:${m.score_b}`);
}

/* Сітка мусить триматися купи: хто вийшов — той і грає далі. */
const sfTeams = new Set(sf.flatMap((m) => [m.team_a, m.team_b]));
const qfWinners = new Set(qf.map(won));
if (sfTeams.size !== 4 || [...sfTeams].some((t) => !qfWinners.has(t))) {
  throw new Error(`у півфіналах грали не переможці чвертьфіналів: ${[...sfTeams].join(", ")}`);
}
const gfTeams = new Set([gf[0].team_a, gf[0].team_b]);
const sfWinners = new Set(sf.map(won));
if (gfTeams.size !== 2 || [...gfTeams].some((t) => !sfWinners.has(t))) {
  throw new Error(`у фіналі грали не переможці півфіналів: ${[...gfTeams].join(", ")}`);
}

const actual = {};
const put = (team, role) => {
  if (actual[team]) throw new Error(`${team} двічі: ${actual[team]} і ${role}`);
  actual[team] = role;
};
put(won(gf[0]), "champ");
put(lost(gf[0]), "final");
for (const m of sf) put(lost(m), "semi");
for (const m of qf) put(lost(m), "qf");

const count = (role) => Object.values(actual).filter((r) => r === role).length;
for (const [role, want] of [["champ", 1], ["final", 1], ["semi", 2], ["qf", 4]]) {
  if (count(role) !== want) throw new Error(`${role}: ${count(role)} команд, а має бути ${want}`);
}
const missing = stage.teams.filter((t) => !actual[t]);
const extra = Object.keys(actual).filter((t) => !stage.teams.includes(t));
if (missing.length || extra.length) {
  throw new Error(`вісімка не збіглася: немає ${missing.join(", ") || "—"}; зайві ${extra.join(", ") || "—"}`);
}

const third = of(/трет|3-?тє|бронз/i)[0];
console.log(`${stage.title}: підсумок на ${Object.keys(actual).length} команд\n`);
console.log(`  чемпіон     ${nm(won(gf[0]))}  (фінал ${gf[0].score_a}:${gf[0].score_b} проти ${nm(lost(gf[0]))})`);
console.log(`  фіналіст    ${nm(lost(gf[0]))}`);
console.log(`  півфінал    ${sf.map(lost).map(nm).join(", ")}`);
console.log(`  чвертьфінал ${qf.map(lost).map(nm).join(", ")}`);
if (third) {
  console.log(
    `\n  (матч за третє: ${nm(third.team_a)} ${third.score_a}:${third.score_b} ${nm(third.team_b)}` +
    ` — на картки не впливає, обидва вибули в півфіналі)`,
  );
}

const cards = await j(`major_pickem?select=user_id,picks,points,hits,scored_at&stage=eq.${STAGE}`);
const unscored = cards.filter((c) => !c.scored_at);
console.log(`\nкарток: ${cards.length}, із них незарахованих ${unscored.length}`);

/* Скільки влучань дасть цей підсумок — рахуємо до нарахування, щоб було з
   чим звірити те, що поверне база. */
const PRICE = { champ: 400, final: 300, semi: 200 };
const mine = new Map();
for (const c of cards) {
  let p = 0, h = 0;
  for (const [team, role] of Object.entries(c.picks ?? {})) {
    if (actual[team] === role) { p += PRICE[role] ?? 0; h += 1; }
  }
  if (h === 4) p += 300;
  mine.set(c.user_id, { p, h });
}
const dist = {};
for (const v of mine.values()) dist[v.h] = (dist[v.h] ?? 0) + 1;
console.log("мій розрахунок, влучань:", Object.entries(dist).sort((a, b) => b[0] - a[0]).map(([h, n]) => `${h}/4 — ${n}`).join(", "));

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб внести підсумок і нарахувати");
  process.exit(0);
}

const r1 = await fetch(API + `major_stages?stage=eq.${STAGE}`, {
  method: "PATCH", headers: H,
  body: JSON.stringify({ actual, updated_at: new Date().toISOString() }),
});
if (!r1.ok) throw new Error(`підсумок: ${r1.status} ${await r1.text()}`);
console.log("\nпідсумок внесено");

const r2 = await fetch(API + "rpc/score_major_stage", {
  method: "POST", headers: H, body: JSON.stringify({ p_stage: STAGE }),
});
const out = await r2.json();
if (!r2.ok) throw new Error(`нарахування: ${r2.status} ${JSON.stringify(out).slice(0, 300)}`);

/* База порахувала своє — звіряю з тим, що порахував я. Розбіжність тут
   означає, що правило влучання в базі й у скрипті розійшлися, і далі
   довіряти жодному з них не можна. */
let bad = 0;
for (const x of out) {
  const m = mine.get(x.user_id);
  if (!m || m.p !== x.points || m.h !== x.hits) bad += 1;
}
console.log(`нараховано карток: ${out.length}, розбіжностей із моїм розрахунком: ${bad}`);
if (bad) throw new Error("база і скрипт порахували по-різному — розбиратися до роздачі скінів");
console.log(`очок за стадію: ${out.reduce((s, x) => s + (x.points ?? 0), 0)}`);
