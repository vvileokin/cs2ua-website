import fs from "node:fs";

/**
 * Півфінали мейджора.
 *
 * ---------------------------------------------------------------------------
 * Звідки пари
 * ---------------------------------------------------------------------------
 * Не переписані руками з HLTV, а виведені з нашої ж сітки: `major_stages`
 * стадії 4 тримає `opening` — чотири чвертьфінали в порядку сітки, — а
 * `matches` тримає їхні рахунки. Перші дві пари сходяться в першому
 * півфіналі, другі дві в другому; хто пройшов, видно з рахунку.
 *
 * Пари з HLTV при цьому теж вписані (`SF`), і скрипт падає, якщо вони
 * розійшлися з виведеними. Тобто помилитися можна тільки двічі однаково:
 * і в нашій базі, і на сторінці події.
 *
 * Порядок команд у парі — теж перевірка, а не оформлення: першим стоїть
 * переможець раннішого чвертьфіналу, і саме так їх ставить HLTV. Якщо
 * колись поставить інакше, краще впасти тут і подивитися, ніж мовчки
 * завести матч із переверненими коефіцієнтами.
 *
 * ---------------------------------------------------------------------------
 * Чого скрипт НЕ робить
 * ---------------------------------------------------------------------------
 * Не чіпає `major_stages`. Картка плей-офа замкнулася з початком першого
 * чвертьфіналу, і в ній уже лежать картки живих людей: `opening` — це те, з
 * чого вони складені, і дописувати туди півфінали означало б міняти сітку
 * під уже зробленим вибором. Сторінка і так покаже ці матчі — стрічка
 * розкладу бере найближчий недограний тур із `matches`, а не зі стадії.
 *
 * ---------------------------------------------------------------------------
 * Про суфікс `-sf`
 * ---------------------------------------------------------------------------
 * `onewin-vs-furia` зараз вільний, але вони вже зустрічалися в третій стадії
 * цього ж мейджора (`furia-vs-onewin`), і це саме той випадок, коли
 * природний id — питання порядку команд, а не сутності. Суфікс стоїть на
 * обох, як `-qf` на всіх чотирьох чвертьфіналах.
 *
 * Час, формат і h2h — зі сторінок матчів HLTV 2400793 і 2400794. Час із
 * `data-unix`: напис HLTV малює в поясі того, хто дивиться.
 *
 *   node scripts/major-playoff-semis.mjs          — показати
 *   node scripts/major-playoff-semis.mjs --apply  — залити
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
const QUARTER = "Чвертьфінал";
const STAGE = "Півфінал";
const PICKEM_STAGE = 4;

/** [мітка часу, A, B, формат, власний id] — у порядку сітки. */
const SF = [
  [1797066000000, "g2", "natus", "BO3", "g2-vs-natus-sf"],
  [1797076800000, "onewin", "furia", "BO3", "onewin-vs-furia-sf"],
];

/**
 * Карти очних зустрічей, найновіші перші. `unix` — мітка часу серії на HLTV
 * (по ній карти групуються в зустрічі), `w` — хто взяв карту, з боку A.
 */
const H2H = {
  "g2-vs-natus": [
    { ev: "PGL Masters Bucharest 2026", unix: 1792868734000, w: "b" },
    { ev: "PGL Masters Bucharest 2026", unix: 1792868734000, w: "b" },
    { ev: "ESL Pro League Season 24", unix: 1791051397000, w: "b" },
    { ev: "ESL Pro League Season 24", unix: 1791051397000, w: "b" },
    { ev: "BLAST Open Porto 2026", unix: 1788090161000, w: "a" },
    { ev: "BLAST Open Porto 2026", unix: 1788090161000, w: "a" },
    { ev: "IEM Cologne Major 2026", unix: 1781555963000, w: "a" },
    { ev: "IEM Cologne Major 2026", unix: 1781555963000, w: "a" },
    { ev: "IEM Cologne Major 2026", unix: 1781555963000, w: "b" },
    { ev: "ESL Pro League Season 23 Stage 2", unix: 1772899021000, w: "a" },
    { ev: "ESL Pro League Season 23 Stage 2", unix: 1772899021000, w: "a" },
    { ev: "ESL Pro League Season 23 Stage 2", unix: 1772899021000, w: "b" },
    { ev: "PGL Cluj-Napoca 2026", unix: 1771437479000, w: "b" },
    { ev: "PGL Cluj-Napoca 2026", unix: 1771437479000, w: "b" },
  ],
  /* Єдина зустріч — третя стадія цього ж мейджора, тиждень тому. Там вони
     стояли в іншому порядку (`furia-vs-onewin`), тож із боку 1win це дві
     програні карти. */
  "onewin-vs-furia": [
    { ev: "PGL Major Singapore 2026", unix: 1796383800000, w: "b" },
    { ev: "PGL Major Singapore 2026", unix: 1796383800000, w: "b" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "g2-vs-natus": [6, 8],
  "onewin-vs-furia": [0, 2],
};

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}
const kyiv = (ms) => new Date(ms).toLocaleString("uk-UA", {
  timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

/* ----------------------------------------- пари з нашої ж сітки й рахунків */
const [stage4] = await j(`major_stages?select=*&stage=eq.${PICKEM_STAGE}`);
if (!stage4) throw new Error(`немає рядка major_stages для стадії ${PICKEM_STAGE}`);
const opening = stage4.opening ?? [];
if (opening.length !== 4) throw new Error(`у сітці має бути 4 чвертьфінали, а їх ${opening.length}`);

const quarters = await j(
  `matches?select=id,team_a,team_b,score_a,score_b,status,start_at&tournament_slug=eq.${SLUG}` +
  `&stage=eq.${encodeURIComponent(QUARTER)}&order=start_at`,
);
if (quarters.length !== 4) throw new Error(`чвертьфіналів у базі ${quarters.length}, а має бути 4`);
const open = quarters.filter((m) => m.status !== "finished");
if (open.length) throw new Error(`ще не дограно: ${open.map((m) => m.id).join(", ")}`);

/** Переможець пари сітки — за рахунком матчу, знайденого по складу пари. */
function winnerOf(pair) {
  const m = quarters.find(
    (x) =>
      (x.team_a === pair.a && x.team_b === pair.b) ||
      (x.team_a === pair.b && x.team_b === pair.a),
  );
  if (!m) throw new Error(`немає матчу на пару сітки ${pair.a} — ${pair.b}`);
  if (m.score_a === m.score_b) throw new Error(`${m.id}: нічия ${m.score_a}:${m.score_b}`);
  return { slug: m.score_a > m.score_b ? m.team_a : m.team_b, at: m.start_at, id: m.id };
}

const won = opening.map(winnerOf);
/* Перші дві пари сітки сходяться в першому півфіналі, другі дві — в другому.
   Це той самий порядок, яким малює сітку сторінка пікемів. */
const derived = [
  [won[0], won[1]],
  [won[2], won[3]],
].map(([x, y]) =>
  /* Першим — переможець раннішого чвертьфіналу. */
  new Date(x.at) <= new Date(y.at) ? [x.slug, y.slug] : [y.slug, x.slug],
);

console.log("чвертьфінали дограні:");
for (const [i, p] of opening.entries()) {
  const w = won[i];
  console.log(`  ЧФ${i + 1}  ${NAME[p.a]} — ${NAME[p.b]}  →  ${NAME[w.slug]}`);
}

/* ------------------------------------------------- звірка з парами HLTV */
if (SF.length !== 2) throw new Error("півфіналів має бути два");
for (const [i, [, a, b, format]] of SF.entries()) {
  for (const t of [a, b]) if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
  if (format !== "BO3") throw new Error("півфінали мейджора всі BO3");
  const [da, db] = derived[i];
  if (a !== da || b !== db) {
    throw new Error(
      `ПФ${i + 1}: з наших результатів виходить ${NAME[da]} — ${NAME[db]}, ` +
      `а в скрипті стоїть ${NAME[a]} — ${NAME[b]}`,
    );
  }
}
if (new Set(SF.flatMap(([, a, b]) => [a, b])).size !== 4) {
  throw new Error("команда зустрічається в півфіналах двічі");
}
if (SF[1][0] < SF[0][0]) throw new Error("півфінали стоять не за часом");
console.log("\nпари з HLTV збіглися з нашими результатами");

/* --------------------------------------- зустрічі з карт, звірка з HLTV */
function buildH2h(id) {
  const maps = H2H[id];
  if (!maps) throw new Error(`немає h2h для ${id}`);
  const mapWins = [maps.filter((x) => x.w === "a").length, maps.filter((x) => x.w === "b").length];
  const want = TALLY[id];
  if (mapWins[0] !== want[0] || mapWins[1] !== want[1]) {
    throw new Error(`${id}: карт порахувалося ${mapWins[0]}:${mapWins[1]}, а HLTV каже ${want[0]}:${want[1]}`);
  }
  const order = [];
  const byMatch = new Map();
  for (const x of maps) {
    if (!byMatch.has(x.unix)) { byMatch.set(x.unix, { ev: x.ev, unix: x.unix, a: 0, b: 0 }); order.push(x.unix); }
    byMatch.get(x.unix)[x.w] += 1;
  }
  const series = order.map((mid) => {
    const s = byMatch.get(mid);
    if (s.a === s.b) throw new Error(`${id}: серія ${mid} без переможця (${s.a}:${s.b})`);
    return {
      event: s.ev,
      score: `${s.a} - ${s.b}`,
      winner: s.a > s.b ? "a" : "b",
      /* Дата в київському поясі, а не в UTC: вечірній матч в UTC нерідко
         припадає на попередню добу, і підпис розходився б із HLTV. */
      date: new Date(s.unix).toLocaleDateString("en-CA", { timeZone: "Europe/Kyiv" }),
    };
  });
  for (let i = 1; i < series.length; i++) {
    if (series[i].date > series[i - 1].date) {
      throw new Error(`${id}: зустрічі не за спаданням дати (${series[i - 1].date} → ${series[i].date})`);
    }
  }
  return {
    a: series.filter((s) => s.winner === "a").length,
    b: series.filter((s) => s.winner === "b").length,
    series,
    _maps: mapWins,
  };
}

console.log("\nпівфінали:");
const rows = [];
const now = new Date().toISOString();
for (const [i, [ms, a, b, format, id]] of SF.entries()) {
  const h2h = buildH2h(`${a}-vs-${b}`);
  const { _maps, ...clean } = h2h;
  console.log(
    `  ПФ${i + 1}  ${kyiv(ms)}  ${(NAME[a] + " — " + NAME[b]).padEnd(28)} ` +
    `h2h ${String(clean.a + ":" + clean.b).padStart(5)} (${clean.series.length})  карти ${_maps[0]}:${_maps[1]}`,
  );
  rows.push({
    id,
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
    h2h: clean,
    updated_at: now,
  });
}

console.log("\nзустрічі по матчах:");
for (const r of rows) {
  console.log(`  ${NAME[r.team_a]} — ${NAME[r.team_b]}  ${r.h2h.a}:${r.h2h.b}`);
  for (const s of r.h2h.series) {
    console.log(`     ${s.date}  ${s.score}  ${(s.winner === "a" ? NAME[r.team_a] : NAME[r.team_b]).padEnd(16)}  ·  ${s.event}`);
  }
}

/* ------------------------------------------------- чужі id не переписуємо */
const clash = await j(`matches?select=id,tournament_slug,stage,status,score_a,score_b&id=in.(${rows.map((r) => r.id).join(",")})`);
for (const c of clash) {
  if (c.tournament_slug !== SLUG || (c.score_a ?? 0) || (c.score_b ?? 0)) {
    throw new Error(
      `id ${c.id} уже зайнятий: турнір ${c.tournament_slug}, стадія «${c.stage}», ` +
      `${c.status} ${c.score_a}:${c.score_b}. Потрібен власний id.`,
    );
  }
}
console.log(`\nid вільні: ${rows.length - clash.length} нових, ${clash.length} уже наші`);

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
} else {
  const r = await fetch(API + "matches", {
    method: "POST",
    headers: { ...H, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`matches → ${r.status} ${await r.text()}`);
  const back = await j(`matches?select=id&tournament_slug=eq.${SLUG}&stage=eq.${encodeURIComponent(STAGE)}`);
  console.log(`\nзалито матчів: ${rows.length} (у стадії «${STAGE}» тепер ${back.length})`);
}
