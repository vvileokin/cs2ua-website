import fs from "node:fs";

/**
 * Поставити замок пікемів стадії рівно на початок її першого матчу.
 *
 * ---------------------------------------------------------------------------
 * Навіщо
 * ---------------------------------------------------------------------------
 * `major_stages.starts_at` — це і початок стадії, і замок картки: `isOpen` у
 * `lib/db/pickem.ts` це «склад зібрано і стадія ще не почалася». Поки замок
 * не настав, картку можна подати або переписати.
 *
 * Якщо замок стоїть ПІЗНІШЕ за перший матч, між ними відкривається вікно, у
 * якому картку заповнюють, уже знаючи частину результатів. Це не теоретична
 * вада: у стадії 3 так утворилося дві години — перші два матчі о 06:00, а
 * замок о 08:00.
 *
 * На стадії 2 замок стояв рівно на першому матчі (06:00 і 06:00), і це
 * правильний взірець. На стадії 1 він спізнився на чотирнадцять хвилин — так
 * і лишилося, бо її вже зараховано, і рухати замок заднім числом означало б
 * переписувати умови після роздачі.
 *
 * ---------------------------------------------------------------------------
 * Що робить
 * ---------------------------------------------------------------------------
 * Бере найраніший матч стадії з таблиці `matches` і переносить `starts_at` на
 * його час. Тільки назад у часі: якщо замок уже не пізніше за перший матч,
 * скрипт нічого не чіпає. Вперед він не посуне ніколи — це подовжило б вікно,
 * а не закрило його.
 *
 * Уже подані картки не чіпаються й не втрачаються: замок вирішує, чи МОЖНА
 * подати нову, а не що робити з поданими.
 *
 *   node scripts/major-lock-to-first-match.mjs 3          — показати
 *   node scripts/major-lock-to-first-match.mjs 3 --apply  — перенести
 */
const APPLY = process.argv.includes("--apply");
const STAGE = Number(process.argv.find((a) => /^\d+$/.test(a)));
if (!STAGE) throw new Error("не вказано номер стадії: node scripts/major-lock-to-first-match.mjs 3");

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
const kyiv = (s) => new Date(s).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" });

const SLUG = "pgl-major-singapore-2026";

const [stage] = await j(`major_stages?select=stage,title,starts_at,teams,scored_at&stage=eq.${STAGE}`);
if (!stage) throw new Error(`стадії ${STAGE} немає`);
/* Зараховану стадію не чіпаємо: умови після роздачі не переписують. */
if (stage.scored_at) throw new Error(`стадію ${STAGE} вже зараховано ${kyiv(stage.scored_at)} — замок не рухаю`);

const ms = await j(
  `matches?select=id,start_at&tournament_slug=eq.${SLUG}` +
  `&stage=eq.${encodeURIComponent(stage.title)}&order=start_at`,
);
if (!ms.length) throw new Error(`матчів стадії «${stage.title}» у базі немає — спершу залий тур`);

const first = ms[0];
const cards = await j(`major_pickem?select=user_id&stage=eq.${STAGE}`);

console.log(`стадія ${STAGE} «${stage.title}», команд ${stage.teams?.length ?? 0}, карток ${cards.length}`);
console.log(`  замок зараз   ${kyiv(stage.starts_at)}`);
console.log(`  перший матч   ${kyiv(first.start_at)}   (${first.id}, усього матчів ${ms.length})`);

const late = (new Date(stage.starts_at) - new Date(first.start_at)) / 60000;
if (late <= 0) {
  console.log(`\nзамок не пізніше за перший матч (${late} хв) — нічого робити не треба`);
  process.exit(0);
}
console.log(`\nзамок спізнюється на ${late} хв: стільки часу картку можна подавати,`);
console.log(`вже знаючи результати матчів, що почалися раніше за нього`);
console.log(`\nстане: ${kyiv(first.start_at)}`);

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб перенести");
  process.exit(0);
}

const r = await fetch(API + `major_stages?stage=eq.${STAGE}`, {
  method: "PATCH", headers: H,
  body: JSON.stringify({ starts_at: first.start_at, updated_at: new Date().toISOString() }),
});
if (!r.ok) throw new Error(`major_stages → ${r.status} ${await r.text()}`);

const [back] = await j(`major_stages?select=starts_at,teams&stage=eq.${STAGE}`);
const open = (back.teams?.length ?? 0) === 16 && Date.now() < new Date(back.starts_at).getTime();
console.log(`\nзамок ${kyiv(back.starts_at)}`);
console.log(`картка ${open ? "відкрита — подавати ще можна" : "ЗАКРИТА"}`);
