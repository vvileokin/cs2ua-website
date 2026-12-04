import fs from "node:fs";

/**
 * Перший тур стадії 3 — вісім матчів, усі BO3, і вперше за весь мейджор з
 * історією зустрічей.
 *
 * ---------------------------------------------------------------------------
 * Чому тут узагалі є h2h
 * ---------------------------------------------------------------------------
 * У стадію 3 приїхали вісім посіяних — ті, що не грали ні першої, ні другої
 * стадії. Це команди, які між собою зустрічалися десятками разів, і для
 * половини пар туру очна історія — найцікавіше, що про матч можна сказати до
 * його початку. Vitality — G2 це шість серій за рік; MOUZ — FUT шість; а
 * FURIA з NiP не грали жодного разу, і це саме по собі факт.
 *
 * Схема поля в базі (0003): `{ a, b, series:[{ event, score, winner, date }] }`.
 * Сторінка матчу малює велике `a : b` між гербами, а під ним — рядки серій.
 *
 * ---------------------------------------------------------------------------
 * Серії, а не карти
 * ---------------------------------------------------------------------------
 * HLTV у блоці h2h рахує КАРТИ: «Legacy 6 — 3 Natus Vincere» це шість виграних
 * карт проти трьох, хоч серій там чотири. Нам потрібні серії, бо під великим
 * рахунком стоїть список зустрічей, і якби число над ним рахувало карти, воно
 * не збігалося б із тим, що можна перелічити очима. Число, яке суперечить
 * списку під собою, читається як помилка навіть тоді, коли воно правильне.
 *
 * Тому нижче лежать САМІ КАРТИ, як їх віддає HLTV, а серії скрипт збирає сам,
 * групуючи по `m` — id матчу-серії на HLTV. Так зроблено навмисно: якби я
 * вписав готові рахунки серій руками, помилку в них не зловив би ніхто. А так
 * скрипт звіряє власну арифметику з опублікованим підсумком HLTV по картах
 * (`TALLY`) і падає, якщо вони розходяться.
 *
 * `score` пишеться з боку команди A цього матчу — так само, як наш фронт
 * розставляє дві команди в шапці.
 *
 * ---------------------------------------------------------------------------
 * Звідки все
 * ---------------------------------------------------------------------------
 * Сторінки матчів HLTV 2400756–2400763. Час — із `data-unix`, а не з напису:
 * напис HLTV малює в поясі того, хто дивиться. Формат у всіх вісьмох —
 * «Best of 3 (LAN) * Swiss round 1».
 *
 *   node scripts/major-stage3-round1.mjs          — показати
 *   node scripts/major-stage3-round1.mjs --apply  — залити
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
const STAGE = "Стадія 3";

/** [мітка часу, A, B, формат]. Порядок команд — як на сторінці матчу HLTV. */
const R1 = [
  [1796184000000, "falcons", "hundredthieves", "BO3"],
  [1796184000000, "betboom", "nemiga", "BO3"],
  [1796193000000, "spirit", "astralis", "BO3"],
  [1796193000000, "mouz", "fut", "BO3"],
  [1796202000000, "vitality", "g2", "BO3"],
  [1796202000000, "legacy", "natus", "BO3"],
  [1796211000000, "furia", "nip", "BO3"],
  [1796211000000, "aurora", "onewin", "BO3"],
];

/** Склад стадії: вісім посіяних + вісім зі стадії 2. Рівно шістнадцять. */
const POOL = [
  "mouz", "vitality", "aurora", "spirit", "betboom", "falcons", "furia", "legacy",
  "g2", "fut", "onewin", "astralis", "nip", "nemiga", "hundredthieves", "natus",
];

/**
 * Карти очних зустрічей, як їх віддає блок h2h на HLTV, найновіші перші.
 *
 * `m`    — id серії на HLTV: по ньому карти групуються в зустрічі;
 * `w`    — хто взяв карту, з боку команди A цього матчу;
 * `ev`   — турнір;
 * `unix` — час серії; дата рядка береться з нього.
 *
 * Самого рахунку карти (13-9 і таке інше) тут немає: на сторінці він не
 * показується, а для рахунку серії потрібен лише переможець.
 */
const H2H = {
  "falcons-vs-hundredthieves": [
    { m: 2396005, ev: "BLAST Bounty 2026 Season 2", unix: 1784752139000, w: "b" },
    { m: 2396005, ev: "BLAST Bounty 2026 Season 2", unix: 1784752139000, w: "b" },
    { m: 2396005, ev: "BLAST Bounty 2026 Season 2", unix: 1784752139000, w: "a" },
  ],
  "betboom-vs-nemiga": [
    { m: 2399730, ev: "PGL Masters Bucharest 2026", unix: 1792928877000, w: "a" },
    { m: 2399730, ev: "PGL Masters Bucharest 2026", unix: 1792928877000, w: "a" },
  ],
  "spirit-vs-astralis": [
    { m: 2391137, ev: "ESL Pro League Season 23 Finals", unix: 1773440512000, w: "b" },
    { m: 2391137, ev: "ESL Pro League Season 23 Finals", unix: 1773440512000, w: "b" },
    { m: 2389640, ev: "IEM Kraków 2026", unix: 1769886189000, w: "a" },
    { m: 2389640, ev: "IEM Kraków 2026", unix: 1769886189000, w: "a" },
  ],
  "mouz-vs-fut": [
    { m: 2400202, ev: "BLAST Rivals 2026 Season 2", unix: 1794479543000, w: "a" },
    { m: 2400202, ev: "BLAST Rivals 2026 Season 2", unix: 1794479543000, w: "a" },
    { m: 2400202, ev: "BLAST Rivals 2026 Season 2", unix: 1794479543000, w: "b" },
    { m: 2396608, ev: "Esports World Cup 2026", unix: 1787317281000, w: "b" },
    { m: 2396608, ev: "Esports World Cup 2026", unix: 1787317281000, w: "b" },
    { m: 2396584, ev: "Esports World Cup 2026", unix: 1786724998000, w: "b" },
    { m: 2396584, ev: "Esports World Cup 2026", unix: 1786724998000, w: "a" },
    { m: 2396584, ev: "Esports World Cup 2026", unix: 1786724998000, w: "b" },
    { m: 2394987, ev: "IEM Cologne Major 2026", unix: 1781449307000, w: "b" },
    { m: 2394987, ev: "IEM Cologne Major 2026", unix: 1781449307000, w: "a" },
    { m: 2394987, ev: "IEM Cologne Major 2026", unix: 1781449307000, w: "b" },
    { m: 2391136, ev: "ESL Pro League Season 23 Finals", unix: 1773429843000, w: "b" },
    { m: 2391136, ev: "ESL Pro League Season 23 Finals", unix: 1773429843000, w: "a" },
    { m: 2391136, ev: "ESL Pro League Season 23 Finals", unix: 1773429843000, w: "b" },
    { m: 2389971, ev: "PGL Cluj-Napoca 2026", unix: 1771330376000, w: "a" },
    { m: 2389971, ev: "PGL Cluj-Napoca 2026", unix: 1771330376000, w: "a" },
  ],
  "vitality-vs-g2": [
    { m: 2393334, ev: "BLAST Rivals 2026 Season 1", unix: 1777579845000, w: "a" },
    { m: 2393334, ev: "BLAST Rivals 2026 Season 1", unix: 1777579845000, w: "b" },
    { m: 2393334, ev: "BLAST Rivals 2026 Season 1", unix: 1777579845000, w: "a" },
    { m: 2393224, ev: "IEM Rio 2026", unix: 1776183992000, w: "a" },
    { m: 2393224, ev: "IEM Rio 2026", unix: 1776183992000, w: "a" },
    { m: 2393224, ev: "IEM Rio 2026", unix: 1776183992000, w: "b" },
    { m: 2389951, ev: "PGL Cluj-Napoca 2026", unix: 1771091709000, w: "a" },
    { m: 2389951, ev: "PGL Cluj-Napoca 2026", unix: 1771091709000, w: "b" },
    { m: 2389951, ev: "PGL Cluj-Napoca 2026", unix: 1771091709000, w: "a" },
    { m: 2385958, ev: "ESL Pro League Season 22", unix: 1759863424000, w: "a" },
    { m: 2385958, ev: "ESL Pro League Season 22", unix: 1759863424000, w: "a" },
    /* П'ять карт: фінал BLAST Open London грався до трьох перемог. */
    { m: 2384856, ev: "BLAST Open London 2025 Finals", unix: 1757273816000, w: "b" },
    { m: 2384856, ev: "BLAST Open London 2025 Finals", unix: 1757273816000, w: "b" },
    { m: 2384856, ev: "BLAST Open London 2025 Finals", unix: 1757273816000, w: "a" },
    { m: 2384856, ev: "BLAST Open London 2025 Finals", unix: 1757273816000, w: "a" },
    { m: 2384856, ev: "BLAST Open London 2025 Finals", unix: 1757273816000, w: "b" },
    { m: 2383824, ev: "IEM Cologne 2025", unix: 1753640323000, w: "a" },
    { m: 2383824, ev: "IEM Cologne 2025", unix: 1753640323000, w: "a" },
  ],
  "legacy-vs-natus": [
    { m: 2396603, ev: "Esports World Cup 2026", unix: 1787229907000, w: "a" },
    { m: 2396603, ev: "Esports World Cup 2026", unix: 1787229907000, w: "a" },
    { m: 2394976, ev: "IEM Cologne Major 2026", unix: 1781281643000, w: "b" },
    { m: 2394976, ev: "IEM Cologne Major 2026", unix: 1781281643000, w: "b" },
    { m: 2394171, ev: "IEM Atlanta 2026", unix: 1778726124000, w: "a" },
    { m: 2394171, ev: "IEM Atlanta 2026", unix: 1778726124000, w: "b" },
    { m: 2394171, ev: "IEM Atlanta 2026", unix: 1778726124000, w: "a" },
    { m: 2391128, ev: "ESL Pro League Season 23 Stage 2", unix: 1773075102000, w: "a" },
    { m: 2391128, ev: "ESL Pro League Season 23 Stage 2", unix: 1773075102000, w: "a" },
  ],
  /* FURIA і NiP не грали між собою ні разу. Порожній список — не прогалина в
     даних, а відповідь: фронт на ньому малює «Команди не грали між собою
     раніше», і це правда, яку варто сказати. */
  "furia-vs-nip": [],
  "aurora-vs-onewin": [
    { m: 2398750, ev: "ESL Pro League Season 24", unix: 1791542053000, w: "a" },
    { m: 2398750, ev: "ESL Pro League Season 24", unix: 1791542053000, w: "a" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "falcons-vs-hundredthieves": [1, 2],
  "betboom-vs-nemiga": [2, 0],
  "spirit-vs-astralis": [2, 2],
  "mouz-vs-fut": [7, 9],
  "vitality-vs-g2": [12, 6],
  "legacy-vs-natus": [6, 3],
  "furia-vs-nip": [0, 0],
  "aurora-vs-onewin": [2, 0],
};

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}
const kyiv = (ms) => new Date(ms).toLocaleString("uk-UA", {
  timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

/* --------------------------------------------------------- склад і формат */
const used = [];
for (const [, a, b, format] of R1) {
  for (const t of [a, b]) {
    if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
    if (!POOL.includes(t)) throw new Error(`${NAME[t]} не зі складу стадії 3`);
  }
  if (format !== "BO3") throw new Error(`${NAME[a]} — ${NAME[b]}: перший тур стадії 3 весь BO3`);
  used.push(a, b);
}
if (used.length !== 16 || new Set(used).size !== 16) {
  throw new Error(`команда грає двічі або не грає зовсім: ${new Set(used).size} різних із 16`);
}
for (const t of POOL) if (!used.includes(t)) throw new Error(`${NAME[t]} лишився без матчу`);

/* --------------------------------------------- серії з карт, і звірка з HLTV */
/** Збирає карти в зустрічі. Повертає схему поля `h2h`. */
function buildH2h(id, a, b) {
  const maps = H2H[id];
  if (!maps) throw new Error(`немає h2h для ${id}`);

  const mapWins = [maps.filter((x) => x.w === "a").length, maps.filter((x) => x.w === "b").length];
  const want = TALLY[id];
  if (mapWins[0] !== want[0] || mapWins[1] !== want[1]) {
    throw new Error(
      `${id}: карт порахувалося ${mapWins[0]}:${mapWins[1]}, а HLTV каже ${want[0]}:${want[1]}`,
    );
  }

  /* Групування по серії. Порядок зустрічей — той, у якому вони вперше
     трапилися в списку, тобто від найновішої: фронт так і підписує. */
  const order = [];
  const byMatch = new Map();
  for (const x of maps) {
    if (!byMatch.has(x.m)) { byMatch.set(x.m, { ev: x.ev, unix: x.unix, a: 0, b: 0 }); order.push(x.m); }
    const s = byMatch.get(x.m);
    s[x.w] += 1;
  }

  const series = order.map((mid) => {
    const s = byMatch.get(mid);
    if (s.a === s.b) throw new Error(`${id}: серія ${mid} без переможця (${s.a}:${s.b})`);
    return {
      event: s.ev,
      score: `${s.a} - ${s.b}`,
      winner: s.a > s.b ? "a" : "b",
      date: new Date(s.unix).toISOString().slice(0, 10),
    };
  });

  /* Хронологія: кожна наступна зустріч мусить бути не новішою за попередню. */
  for (let i = 1; i < series.length; i++) {
    if (series[i].date > series[i - 1].date) {
      throw new Error(`${id}: зустрічі не за спаданням дати (${series[i - 1].date} → ${series[i].date})`);
    }
  }

  const wins = [series.filter((s) => s.winner === "a").length, series.filter((s) => s.winner === "b").length];
  if (wins[0] + wins[1] !== series.length) throw new Error(`${id}: серії не сходяться`);
  return { a: wins[0], b: wins[1], series, _maps: mapWins };
}

console.log("Київ            формат  матч                                   h2h (серії)   карти");
const rows = [];
const now = new Date().toISOString();
for (const [ms, a, b, format] of R1) {
  const id = `${a}-vs-${b}`;
  const h2h = buildH2h(id, a, b);
  const { _maps, ...clean } = h2h;
  console.log(
    `  ${kyiv(ms)}   ${format}   ${(NAME[a] + " — " + NAME[b]).padEnd(36)} ` +
    `${String(clean.a + ":" + clean.b).padStart(5)} (${clean.series.length})` +
    `      ${_maps[0]}:${_maps[1]}`,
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
  if (!r.h2h.series.length) {
    console.log(`  ${NAME[r.team_a]} — ${NAME[r.team_b]}: не грали ні разу`);
    continue;
  }
  console.log(`  ${NAME[r.team_a]} — ${NAME[r.team_b]}  ${r.h2h.a}:${r.h2h.b}`);
  for (const s of r.h2h.series) {
    console.log(`     ${s.date}  ${s.score}  ${s.winner === "a" ? NAME[r.team_a] : NAME[r.team_b]}` +
      `  ·  ${s.event}`);
  }
}

/* ------------------------------------------------- чужі id не переписуємо */
/* Урок `mongolz-vs-natus`: апсерт із `merge-duplicates` переписує тільки ті
   колонки, що є в запиті, тож збіг id не падає з помилкою — він мовчки
   краде чужий матч разом із прогнозами на ньому. */
const clash = await j(`matches?select=id,tournament_slug,stage,status,score_a,score_b&id=in.(${rows.map((r) => r.id).join(",")})`);
for (const c of clash) {
  if (c.tournament_slug !== SLUG || (c.score_a ?? 0) || (c.score_b ?? 0)) {
    throw new Error(
      `id ${c.id} уже зайнятий: турнір ${c.tournament_slug}, стадія «${c.stage}», ` +
      `${c.status} ${c.score_a}:${c.score_b}. Потрібен власний id, як у mongolz-vs-natus-s2r5.`,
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
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  const back = await j(`matches?select=id&tournament_slug=eq.${SLUG}&stage=eq.${encodeURIComponent(STAGE)}`);
  console.log(`\nзалито: ${rows.length}. Матчів стадії 3 у базі: ${back.length}`);
}
