import fs from "node:fs";

/**
 * Плей-оф мейджора: чотири чвертьфінали і склад четвертої стадії.
 *
 * ---------------------------------------------------------------------------
 * Що саме заливається
 * ---------------------------------------------------------------------------
 * 1. Чотири матчі чвертьфіналу в `matches` — з історією зустрічей, як у кожному
 *    турі швейцарки.
 * 2. Рядок `major_stages` для стадії 4: вісім команд, розклад чвертьфіналів у
 *    `opening` і час замка картки.
 *
 * Друге важить не менше за перше. Поки `teams` порожній, картка плей-офа не
 * відкривається взагалі (`isReady` рахує склад), а сторінка мейджора показує
 * третю стадію — і показувала б її до кінця турніру.
 *
 * ---------------------------------------------------------------------------
 * Звідки вісімка
 * ---------------------------------------------------------------------------
 * Не зі списку, переписаного руками, а з РЕЗУЛЬТАТІВ усіх тридцяти трьох
 * матчів третьої стадії в нашій базі: проходять ті, у кого три перемоги.
 * Потім ця вісімка звіряється з парами, які поставив HLTV, — якщо хоч одна
 * команда не збіглася, скрипт падає. Щоб помилка пройшла, треба однаково
 * помилитися і тут, і на HLTV, і в наших же рахунках.
 *
 * ---------------------------------------------------------------------------
 * Форма сітки
 * ---------------------------------------------------------------------------
 * Порядок пар у `QF` — це і є сітка: перші дві сходяться в одному півфіналі,
 * другі дві в іншому. Так їх малює HLTV, і перевірено це не за підписами
 * (їх там немає), а за геометрією самої сітки: півфінал стоїть рівно
 * посередині між двома чвертьфіналами, які в нього ведуть.
 *
 * Сторінка пікемів читає ту саму послідовність із `opening` і будує по ній
 * сітку — тобто порядок тут не оформлення, а дані. Переставити пари місцями
 * означає переписати, хто з ким може зустрітися в півфіналі.
 *
 * ---------------------------------------------------------------------------
 * Про суфікс `-qf` в id
 * ---------------------------------------------------------------------------
 * Природний id `g2-vs-nip` уже зайнятий BO1 другої стадії цього ж мейджора —
 * тим самим, що стоїть у їхній історії зустрічей. Апсерт із
 * `merge-duplicates` переписав би в ньому стадію, час і статус, а рахунок
 * лишив би листопадовий: чвертьфінал виглядав би вже зіграним. Рівно це
 * сталося з `mongolz-vs-natus`.
 *
 * Суфікс стоїть на всіх чотирьох, а не лише на тій парі, якій він потрібен:
 * у плей-офі команди зустрічаються повторно постійно, і id, що каже, з якого
 * він раунду, дешевший за чотири різні правила іменування.
 *
 * Пари, час, формат і h2h — зі сторінок матчів HLTV 2400789–2400792. Час із
 * `data-unix`: напис HLTV малює в поясі того, хто дивиться.
 *
 *   node scripts/major-playoff-quarters.mjs          — показати
 *   node scripts/major-playoff-quarters.mjs --apply  — залити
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
const SWISS = "Стадія 3";
const STAGE = "Чвертьфінал";
/** Номер стадії в пікемах. */
const PICKEM_STAGE = 4;

/**
 * [мітка часу, A, B, формат, власний id?] — у порядку сітки.
 * Перші дві пари ведуть у перший півфінал, другі дві — у другий.
 */
const QF = [
  [1796893200000, "g2", "nip", "BO3", "g2-vs-nip-qf"],
  [1796904000000, "fut", "natus", "BO3", "fut-vs-natus-qf"],
  [1796979600000, "vitality", "onewin", "BO3", "vitality-vs-onewin-qf"],
  [1796990400000, "furia", "spirit", "BO3", "furia-vs-spirit-qf"],
];

/**
 * Карти очних зустрічей, найновіші перші. `unix` — мітка часу серії на HLTV
 * (по ній карти групуються в зустрічі), `w` — хто взяв карту, з боку команди A.
 */
const H2H = {
  /* Єдина зустріч — BO1 другої стадії цього ж мейджора, дев'ять днів тому. */
  "g2-vs-nip": [
    { ev: "PGL Major Singapore 2026 Stage 2", unix: 1795861196000, w: "a" },
  ],
  "fut-vs-natus": [
    { ev: "ESL Pro League Season 23 Finals", unix: 1773509613000, w: "b" },
    { ev: "ESL Pro League Season 23 Finals", unix: 1773509613000, w: "a" },
    { ev: "ESL Pro League Season 23 Finals", unix: 1773509613000, w: "b" },
  ],
  "vitality-vs-onewin": [
    { ev: "ESL Pro League Season 24", unix: 1791032393000, w: "a" },
    { ev: "ESL Pro League Season 24", unix: 1791032393000, w: "a" },
  ],
  "furia-vs-spirit": [
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794740379000, w: "a" },
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794740379000, w: "a" },
    { ev: "BLAST Rivals 2026 Season 2", unix: 1794740379000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793033125000, w: "b" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793033125000, w: "a" },
    { ev: "PGL Masters Bucharest 2026", unix: 1793033125000, w: "b" },
    { ev: "BLAST Open Porto 2026", unix: 1788173136000, w: "b" },
    { ev: "BLAST Open Porto 2026", unix: 1788173136000, w: "b" },
    { ev: "PGL Astana 2026", unix: 1778516848000, w: "b" },
    { ev: "PGL Astana 2026", unix: 1778516848000, w: "a" },
    { ev: "PGL Astana 2026", unix: 1778516848000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1770487813000, w: "a" },
    { ev: "IEM Kraków 2026", unix: 1770487813000, w: "b" },
    { ev: "IEM Kraków 2026", unix: 1770487813000, w: "a" },
    { ev: "BLAST Open London 2025", unix: 1756586138000, w: "a" },
    { ev: "BLAST Open London 2025", unix: 1756586138000, w: "a" },
    { ev: "PGL Astana 2025", unix: 1747500873000, w: "b" },
    { ev: "PGL Astana 2025", unix: 1747500873000, w: "b" },
    { ev: "PGL Astana 2025", unix: 1747500873000, w: "a" },
    { ev: "Perfect World Shanghai Major 2024", unix: 1733374386000, w: "a" },
    { ev: "ESL Pro League Season 20", unix: 1726590434000, w: "b" },
    { ev: "ESL Pro League Season 20", unix: 1726590434000, w: "b" },
    { ev: "BetBoom Dacha Belgrade Season 2", unix: 1724951303000, w: "b" },
    { ev: "BetBoom Dacha Belgrade Season 2", unix: 1724951303000, w: "b" },
    { ev: "BetBoom Dacha 2023", unix: 1702048862000, w: "b" },
    { ev: "BetBoom Dacha 2023", unix: 1702048862000, w: "b" },
    { ev: "BetBoom Dacha 2023", unix: 1701878842000, w: "b" },
    { ev: "BetBoom Dacha 2023", unix: 1701878842000, w: "b" },
  ],
};

/** Підсумок HLTV по КАРТАХ [A, B] — контрольна сума до списку вище. */
const TALLY = {
  "g2-vs-nip": [1, 0],
  "fut-vs-natus": [1, 2],
  "vitality-vs-onewin": [2, 0],
  "furia-vs-spirit": [11, 17],
};

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}
const kyiv = (ms) => new Date(ms).toLocaleString("uk-UA", {
  timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

/* ------------------------------------ вісімка з результатів третьої стадії */
const played = await j(
  `matches?select=id,team_a,team_b,score_a,score_b,status&tournament_slug=eq.${SLUG}` +
  `&stage=eq.${encodeURIComponent(SWISS)}`,
);
if (played.length !== 33) throw new Error(`матчів третьої стадії має бути 33, а їх ${played.length}`);
const unfinished = played.filter((m) => m.status !== "finished");
if (unfinished.length) {
  throw new Error(`третя стадія ще не дограна: ${unfinished.map((m) => m.id).join(", ")}`);
}

const REC = new Map();
for (const m of played) {
  if (m.score_a === m.score_b) throw new Error(`${m.id}: нічия ${m.score_a}:${m.score_b}`);
  for (const [t, win] of [[m.team_a, m.score_a > m.score_b], [m.team_b, m.score_b > m.score_a]]) {
    const r = REC.get(t) ?? { w: 0, l: 0 };
    if (win) r.w += 1; else r.l += 1;
    REC.set(t, r);
  }
}
if (REC.size !== 16) throw new Error(`у третій стадії має бути 16 команд, а їх ${REC.size}`);

/** Проходять ті, хто взяв три перемоги. Інших критеріїв у шейцарці немає. */
const THROUGH = [...REC].filter(([, r]) => r.w === 3).map(([t]) => t);
if (THROUGH.length !== 8) {
  throw new Error(`з трьома перемогами ${THROUGH.length} команд, а має бути 8`);
}
const OUT = [...REC].filter(([, r]) => r.l === 3).map(([t]) => t);
if (OUT.length !== 8) throw new Error(`з трьома поразками ${OUT.length} команд, а має бути 8`);

/* -------------------------------------------------------- перевірки сітки */
const inBracket = QF.flatMap(([, a, b]) => [a, b]);
for (const t of inBracket) {
  if (!NAME[t]) throw new Error(`немає такого слага: ${t}`);
  if (!THROUGH.includes(t)) {
    const r = REC.get(t);
    throw new Error(
      `${NAME[t]} стоїть у сітці, але в третій стадії має ${r ? `${r.w}-${r.l}` : "нічого"}`,
    );
  }
}
if (new Set(inBracket).size !== 8) throw new Error("команда зустрічається в сітці двічі");
for (const t of THROUGH) {
  if (!inBracket.includes(t)) throw new Error(`${NAME[t]} пройшов, але в сітці його немає`);
}
for (const [, , , format] of QF) {
  if (format !== "BO3") throw new Error("чвертьфінали мейджора всі BO3");
}
/* Пари половин сітки мусять іти по дві: перші дві в один півфінал, другі
   дві — в інший. Якщо хтось перемішає рядки, порядок часу це помітить. */
for (let i = 1; i < QF.length; i++) {
  if (QF[i][0] < QF[i - 1][0]) throw new Error("чвертьфінали стоять не за часом — сітка переплутана");
}

/* --------------------------------------------- зустрічі з карт, звірка з HLTV */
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

console.log("третя стадія дограна:");
console.log(`  проходять (3 перемоги): ${THROUGH.map((t) => `${NAME[t]} ${REC.get(t).w}-${REC.get(t).l}`).join(", ")}`);
console.log(`  вилетіли:               ${OUT.map((t) => NAME[t]).join(", ")}`);

console.log("\nсітка:");
const rows = [];
const opening = [];
const now = new Date().toISOString();
for (const [i, [ms, a, b, format, own]] of QF.entries()) {
  const key = `${a}-vs-${b}`;
  const id = own ?? key;
  const h2h = buildH2h(key);
  const { _maps, ...clean } = h2h;
  console.log(
    `  ЧФ${i + 1}  ${kyiv(ms)}  ${(NAME[a] + " — " + NAME[b]).padEnd(32)} ` +
    `h2h ${String(clean.a + ":" + clean.b).padStart(5)} (${clean.series.length})  карти ${_maps[0]}:${_maps[1]}` +
    `   →  півфінал ${Math.floor(i / 2) + 1}`,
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
  opening.push({ a, b, at: new Date(ms).toISOString() });
}

console.log("\nзустрічі по матчах:");
for (const r of rows) {
  if (!r.h2h.series.length) {
    console.log(`  ${NAME[r.team_a]} — ${NAME[r.team_b]}: не грали ні разу`);
    continue;
  }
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
      `${c.status} ${c.score_a}:${c.score_b}. Потрібен власний id, як у g2-vs-spirit-s3r4.`,
    );
  }
}
console.log(`\nid вільні: ${rows.length - clash.length} нових, ${clash.length} уже наші`);

/* ------------------------------------------------- стадія 4 в пікемах */
const [stage4] = await j(`major_stages?select=*&stage=eq.${PICKEM_STAGE}`);
if (!stage4) throw new Error(`немає рядка major_stages для стадії ${PICKEM_STAGE}`);
if (stage4.kind !== "playoff") throw new Error(`стадія ${PICKEM_STAGE} має вид «${stage4.kind}», а не playoff`);
/* Картку, яку вже хтось заповнив, складом не чіпаємо: склад — це те, з чого
   вона зібрана, і міняти його під уже збереженими картками не можна. */
if ((stage4.teams ?? []).length) {
  const same = JSON.stringify(stage4.teams) === JSON.stringify(inBracket);
  if (!same) {
    throw new Error(`у стадії ${PICKEM_STAGE} вже стоїть інший склад: ${stage4.teams.join(", ")}`);
  }
}
if (stage4.scored_at) throw new Error(`стадія ${PICKEM_STAGE} уже зарахована — склад чіпати не можна`);

const startsAt = new Date(QF[0][0]).toISOString();
const stagePatch = { teams: inBracket, opening, starts_at: startsAt, updated_at: now };

console.log(`\nстадія ${PICKEM_STAGE} «${stage4.title}»:`);
console.log(`  склад:  ${inBracket.map((t) => NAME[t]).join(", ")}`);
console.log(`  замок:  ${kyiv(QF[0][0])} (старт першого чвертьфіналу)`);
console.log(`  було:   склад ${(stage4.teams ?? []).length}, замок ${stage4.starts_at}`);

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб залити");
} else {
  const r = await fetch(API + "matches", {
    method: "POST",
    headers: { ...H, Prefer: "resolution=merge-duplicates" },
    body: JSON.stringify(rows),
  });
  if (!r.ok) throw new Error(`matches → ${r.status} ${await r.text()}`);

  const p = await fetch(API + `major_stages?stage=eq.${PICKEM_STAGE}`, {
    method: "PATCH", headers: H, body: JSON.stringify(stagePatch),
  });
  if (!p.ok) throw new Error(`major_stages → ${p.status} ${await p.text()}`);

  const back = await j(`matches?select=id&tournament_slug=eq.${SLUG}&stage=eq.${encodeURIComponent(STAGE)}`);
  console.log(`\nзалито матчів: ${rows.length} (у стадії «${STAGE}» тепер ${back.length})`);
  console.log(`стадія ${PICKEM_STAGE}: склад ${inBracket.length}, розклад ${opening.length} пар`);
}
