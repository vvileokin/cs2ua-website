import fs from "node:fs";

/**
 * Дочекатися кінця матчу MongolZ — NAVI і відкрити пікеми на стадію 3.
 *
 * Навіщо вартовий, а не руками: стадія 3 відкривається рівно тоді, коли стає
 * відомий її шістнадцятий учасник, тобто переможець останнього матчу стадії 2.
 * Між цим моментом і замком (2 грудня о 08:00 за Києвом) люди мають встигнути
 * заповнити картку, і кожна година очікування — це година, якої в них не буде.
 *
 * ---------------------------------------------------------------------------
 * Звідки результат
 * ---------------------------------------------------------------------------
 * З PandaScore, а не з HLTV: HLTV віддає 403 будь-чому, що не браузер, і
 * вартовий, який мовчки впирається в заборону, гірший за відсутність
 * вартового. PandaScore уже налаштований у проєкті (0026), токен лежить у
 * `.env.local`, і він бачить цю подію живою.
 *
 * І не з нашої ж таблиці матчів: її заповнює адмін руками, а весь сенс цього
 * скрипта в тому, що адміна зараз немає.
 *
 * ---------------------------------------------------------------------------
 * Що саме пишеться
 * ---------------------------------------------------------------------------
 * Тільки склад стадії 3: вісім посіяних прямо туди плюс вісім, що пройшли
 * стадію 2. Більше нічого — ні рахунків у матчах, ні розрахунку ставок.
 * Розрахунок рухає чужі гроші, і робити це без людини я не стану навіть за
 * правильним результатом.
 *
 * Замок стадії вже стоїть у базі (2 грудня, 06:00 UTC) і не чіпається:
 * картка відкривається самим фактом повного складу — `isOpen` у
 * `lib/db/pickem.ts` це «склад зібрано і стадія ще не почалася».
 *
 * Порядок команд має значення — у цьому порядку їх малює картка. Спершу
 * посіяні, далі ті, хто пробився, від найкращого запису до найгіршого.
 *
 *   node scripts/major-watch-open-stage3.mjs          — показати стан і вийти
 *   node scripts/major-watch-open-stage3.mjs --watch  — чекати й відкрити
 */
const WATCH = process.argv.includes("--watch");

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

const STAGE = 3;
/** Матч стадії 2, після якого склад стадії 3 стає повним. */
const PS_MATCH = 1817129;
const EVERY_MS = 2 * 60_000;
/** Запобіжник: якщо за чотири години нічого не сталося, щось не так. */
const GIVE_UP_MS = 4 * 3600_000;

/** Ті, хто вже пройшов, у порядку запису. Восьмий додасться з результату. */
const QUALIFIED = ["g2", "fut", "onewin", "astralis", "nip", "nemiga", "hundredthieves"];
/** Імена PandaScore → наші слаґи. Тільки ті двоє, що можуть виграти цей матч:
 *  словник на всі команди тут був би запрошенням помилитися мовчки. */
const SLUG = { "TheMongolz": "mongolz", "Natus Vincere": "natus" };

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}

const now = () => new Date().toLocaleTimeString("uk-UA", { timeZone: "Europe/Kyiv" });
const log = (...a) => console.log(now(), ...a);

/** Стан матчу в PandaScore. */
async function probe() {
  const r = await fetch(`https://api.pandascore.co/matches/${PS_MATCH}`, {
    headers: { Authorization: "Bearer " + ENV.PANDASCORE_TOKEN },
  });
  if (!r.ok) throw new Error(`pandascore ${r.status}: ${(await r.text()).slice(0, 150)}`);
  const m = await r.json();
  const sides = (m.opponents ?? []).map((o) => o.opponent?.name);
  const score = (m.results ?? []).map((x) => x.score).join(":");
  const winner = m.winner?.name ?? null;
  return { status: m.status, sides, score, winner };
}

/** Записати склад. Повертає те, що насправді лягло в базу. */
async function openStage(eighth) {
  const [stage] = await j(`major_stages?select=stage,title,teams,starts_at&stage=eq.${STAGE}`);
  if (!stage) throw new Error(`стадії ${STAGE} немає`);

  const seeded = stage.teams.filter((t) => !QUALIFIED.includes(t) && t !== eighth);
  const teams = [...seeded, ...QUALIFIED, eighth];

  if (teams.length !== 16) {
    throw new Error(`склад не сходиться: ${seeded.length} посіяних + 8 = ${teams.length}`);
  }
  if (new Set(teams).size !== 16) {
    throw new Error("у складі є повтор");
  }
  for (const t of teams) {
    if (!NAME[t]) throw new Error(`невідомий слаґ у складі: ${t}`);
  }
  /* Якщо склад уже повний — значить хтось устиг раніше, і переписувати його
     поверх чужої роботи не можна. */
  if (stage.teams.length === 16) {
    log("склад стадії 3 уже повний — нічого не роблю");
    return stage.teams;
  }

  const r = await fetch(API + `major_stages?stage=eq.${STAGE}`, {
    method: "PATCH", headers: H,
    body: JSON.stringify({ teams, updated_at: new Date().toISOString() }),
  });
  if (!r.ok) throw new Error(`major_stages → ${r.status} ${await r.text()}`);

  const [back] = await j(`major_stages?select=teams,starts_at&stage=eq.${STAGE}`);
  return back.teams;
}

/* ------------------------------------------------------------------ прогін */
const first = await probe();
log(`матч ${first.sides.join(" — ")}: ${first.status}, рахунок ${first.score || "0:0"}`);

const [st3] = await j(`major_stages?select=teams,starts_at&stage=eq.${STAGE}`);
log(`стадія 3: ${st3.teams.length} з 16 команд, замок ${new Date(st3.starts_at).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" })}`);

if (!WATCH) {
  log("показ без дії. --watch щоб чекати й відкрити");
  process.exit(0);
}

const started = Date.now();
let state = first;
while (state.status !== "finished") {
  if (Date.now() - started > GIVE_UP_MS) {
    log("чотири години без результату — здаюся, відкривати доведеться руками");
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, EVERY_MS));
  try {
    state = await probe();
    log(`${state.status}, ${state.score || "0:0"}`);
  } catch (e) {
    /* Мережа моргнула — це не причина кидати вартування. */
    log("не достукався:", String(e.message).slice(0, 80));
  }
}

const eighth = SLUG[state.winner];
if (!eighth) {
  throw new Error(`не знаю, чий це слаґ: «${state.winner}». Склад НЕ відкрито.`);
}
log(`матч завершено ${state.score}, виграв ${NAME[eighth]}`);

const teams = await openStage(eighth);
log(`стадію 3 відкрито, команд ${teams.length}:`);
console.log("   " + teams.map((t) => NAME[t] ?? t).join(", "));
log("пікеми на стадію 3 тепер приймаються до замка");
