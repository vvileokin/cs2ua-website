import fs from "node:fs";
import { execFileSync } from "node:child_process";

/**
 * Дочекатися останнього матчу стадії 2 і закрити її всю, без людини.
 *
 * Робить по черзі:
 *   1. чекає, поки PandaScore скаже, що MongolZ — NAVI завершено;
 *   2. вносить рахунок у наш матч;
 *   3. розраховує ставки на нього — виплати, сповіщення, результат питання;
 *   4. переобчислює серії по всій базі;
 *   5. вносить підсумок стадії 2 — усі шістнадцять записів — і нараховує
 *      пікеми;
 *   6. дописує восьмого учасника стадії 3, чим відкриває картку на неї.
 *
 * ---------------------------------------------------------------------------
 * Звідки результат і чому саме звідти
 * ---------------------------------------------------------------------------
 * PandaScore. HLTV віддає 403 будь-чому, що не браузер, а наша власна таблиця
 * матчів заповнюється адміном руками — тобто саме тим, кого зараз немає.
 *
 * ---------------------------------------------------------------------------
 * Де тут небезпечно
 * ---------------------------------------------------------------------------
 * Кроки 3 і 5 рухають чужі очки, і помилка в них коштує перерахунку — ми це
 * вже проходили. Тому перед кожним записом стоїть перевірка, і будь-яка з них
 * зупиняє скрипт, не лишаючи половини роботи:
 *
 *   • переможець мусить бути однією з двох команд матчу;
 *   • підсумок стадії — рівно 16 команд із розподілом 2/3/3/3/3/2, бо
 *     швейцарка на шістнадцять інакшого дати не може;
 *   • склад стадії 3 — рівно 16 різних відомих слаґів;
 *   • усе, що вже зроблено, пропускається: питання з результатом не
 *     перераховується, повний склад не переписується.
 *
 * Серії переобчислюються ПІСЛЯ запису результату й окремим скриптом по всій
 * базі, а не тільки по тих, кого зачепило. Так дешевше думати: повний
 * перерахунок дає ту саму відповідь незалежно від того, що було до нього.
 *
 *   node scripts/major-close-stage2.mjs          — показати стан
 *   node scripts/major-close-stage2.mjs --watch  — чекати й зробити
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
const send = async (method, path, body, extra = {}) => {
  const r = await fetch(API + path, {
    method, headers: { ...H, ...extra }, body: JSON.stringify(body),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : null;
};

/* --------------------------------------------------------------- константи */
const PS_MATCH = 1817129;              // MongolZ — NAVI у PandaScore
const OUR_MATCH = "mongolz-vs-natus-s2r5";
const QUESTION = "q-major-s2r5-mongolz";
const STAGE2 = 2, STAGE3 = 3;
const EVERY_MS = 90_000;
const GIVE_UP_MS = 5 * 3600_000;

/** Імена PandaScore → наші слаґи. Тільки учасники цього матчу: ширший
 *  словник тут був би запрошенням помилитися мовчки. */
const SLUG = { "TheMongolz": "mongolz", "Natus Vincere": "natus" };

/** Підсумок стадії 2. Усе, крім останньої пари, уже визначено п'ятьма турами;
 *  `WIN`/`LOSE` — місця переможця й того, хто програє сьогодні. */
const WIN = "__WINNER__", LOSE = "__LOSER__";
const OUTCOME = {
  g2: "3-0", fut: "3-0",
  onewin: "3-1", astralis: "3-1", nip: "3-1",
  nemiga: "3-2", hundredthieves: "3-2", [WIN]: "3-2",
  mibr: "2-3", flyquest: "2-3", [LOSE]: "2-3",
  liquid: "1-3", eternalfire: "1-3", parivision: "1-3",
  lynn: "0-3", imperial: "0-3",
};
/** Скільки команд має бути в кожному кошику. Швейцарка на 16 інакшого не дає. */
const SHAPE = { "3-0": 2, "3-1": 3, "3-2": 3, "2-3": 3, "1-3": 3, "0-3": 2 };
/** Хто проходить у стадію 3, у порядку запису. */
const ADVANCING = ["g2", "fut", "onewin", "astralis", "nip", "nemiga", "hundredthieves", WIN];

const src = fs.readFileSync(new URL("../src/lib/data.ts", import.meta.url), "utf8");
const NAME = {};
for (const m of src.matchAll(/^\s{2}(\w[\w-]*): \{ slug: "([^"]+)", name: "([^"]+)"/gm)) {
  NAME[m[2]] = m[3];
}

const now = () => new Date().toLocaleTimeString("uk-UA", { timeZone: "Europe/Kyiv" });
const log = (...a) => console.log(now(), ...a);

/* ------------------------------------------------------------- PandaScore */
async function probe() {
  const r = await fetch(`https://api.pandascore.co/matches/${PS_MATCH}`, {
    headers: { Authorization: "Bearer " + ENV.PANDASCORE_TOKEN },
  });
  if (!r.ok) throw new Error(`pandascore ${r.status}: ${(await r.text()).slice(0, 150)}`);
  const m = await r.json();
  const byId = new Map((m.opponents ?? []).map((o) => [o.opponent?.id, o.opponent?.name]));
  const score = new Map((m.results ?? []).map((x) => [x.team_id, x.score]));
  return {
    status: m.status,
    winner: m.winner?.name ?? null,
    /** слаґ → карти, щоб покласти рахунок у правильному порядку. */
    score: Object.fromEntries(
      [...byId].map(([id, nm]) => [SLUG[nm] ?? nm, score.get(id) ?? 0]),
    ),
    sides: [...byId.values()],
  };
}

/* ------------------------------------------------------------------ кроки */
async function writeScore(state, match) {
  const a = state.score[match.team_a], b = state.score[match.team_b];
  if (a == null || b == null) throw new Error(`немає рахунку для ${match.team_a}/${match.team_b}`);
  await send("PATCH", `matches?id=eq.${OUR_MATCH}`, {
    score_a: a, score_b: b, status: "finished", updated_at: new Date().toISOString(),
  });
  log(`рахунок внесено: ${NAME[match.team_a]} ${a}:${b} ${NAME[match.team_b]}`);
  return { a, b };
}

async function settle(match, winnerSlug) {
  const [q] = await j(`questions?select=id,status,options&id=eq.${QUESTION}`);
  if (!q) throw new Error(`питання ${QUESTION} немає`);
  const [done] = await j(`question_results?select=correct_option_id&question_id=eq.${QUESTION}`);
  if (done) {
    log(`питання вже розраховане на ${done.correct_option_id} — не чіпаю`);
    return 0;
  }
  const correct = winnerSlug === match.team_a ? "oa" : "ob";

  const paid = await send("POST", "rpc/settle_bets",
    { p_question: QUESTION, p_correct: correct });
  log(`ставок розраховано: ${paid}`);

  /* Сповіщення — тим самим текстом, що й адмінка: людина має прочитати, що
     саме сталося з її ставкою, а не здогадуватися по балансу. */
  const bets = await j(`bets?select=user_id,stake,payout,wallet&question_id=eq.${QUESTION}`);
  const head = `${NAME[match.team_a]} — ${NAME[match.team_b]} · `;
  const notes = bets.map((b) => {
    const won = (b.payout ?? 0) > 0;
    const unit = b.wallet === "season" ? "CS2UA Points" : "EWC";
    return {
      user_id: b.user_id, kind: "reward",
      title: won
        ? `${head}ставка ${b.stake} на «Хто переможе?» зіграла — +${b.payout} ${unit}`
        : `${head}ставка ${b.stake} на «Хто переможе?» не зіграла`,
    };
  });
  for (let i = 0; i < notes.length; i += 200) {
    await send("POST", "notifications", notes.slice(i, i + 200));
  }

  await send("POST", "question_results",
    { question_id: QUESTION, correct_option_id: correct, resolved_at: new Date().toISOString() },
    { Prefer: "resolution=merge-duplicates" });
  await send("PATCH", `questions?id=eq.${QUESTION}`, { status: "resolved" });
  log(`результат записано: ${correct}, сповіщень ${notes.length}`);
  return bets.length;
}

function recountStreaks() {
  const out = execFileSync(process.execPath, ["scripts/recount-streaks.mjs", "--apply"], {
    cwd: new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
    encoding: "utf8",
  });
  log("серії: " + out.trim().split("\n").filter((l) => /виправлено|розбіжностей/.test(l)).join(" · "));
}

async function scoreStage2(winnerSlug, loserSlug) {
  const [st] = await j(`major_stages?select=stage,title,actual,scored_at&stage=eq.${STAGE2}`);
  if (st.scored_at) { log("стадія 2 вже зарахована — не чіпаю"); return null; }

  const actual = {};
  for (const [k, v] of Object.entries(OUTCOME)) {
    actual[k === WIN ? winnerSlug : k === LOSE ? loserSlug : k] = v;
  }
  /* Перевірки, без яких записувати це не можна. */
  const keys = Object.keys(actual);
  if (keys.length !== 16) throw new Error(`підсумок: ${keys.length} команд замість 16`);
  for (const t of keys) if (!NAME[t]) throw new Error(`невідомий слаґ у підсумку: ${t}`);
  const count = {};
  for (const v of Object.values(actual)) count[v] = (count[v] ?? 0) + 1;
  for (const [bucket, n] of Object.entries(SHAPE)) {
    if (count[bucket] !== n) {
      throw new Error(`кошик ${bucket}: ${count[bucket] ?? 0} команд замість ${n}`);
    }
  }
  log(`підсумок зійшовся: ${Object.entries(SHAPE).map(([b, n]) => `${b}×${n}`).join(" ")}`);

  await send("PATCH", `major_stages?stage=eq.${STAGE2}`,
    { actual, updated_at: new Date().toISOString() });
  const out = await send("POST", "rpc/score_major_stage", { p_stage: STAGE2 });
  const total = out.reduce((s, x) => s + (x.points ?? 0), 0);
  log(`пікеми стадії 2 нараховано: ${out.length} карток, ${total} очок`);
  return out;
}

async function openStage3(winnerSlug) {
  const [st] = await j(`major_stages?select=teams,starts_at&stage=eq.${STAGE3}`);
  if (st.teams.length >= 16) { log("склад стадії 3 уже повний — не чіпаю"); return st.teams; }

  const qualified = ADVANCING.map((t) => (t === WIN ? winnerSlug : t));
  const seeded = st.teams.filter((t) => !qualified.includes(t));
  const teams = [...seeded, ...qualified];

  if (teams.length !== 16) throw new Error(`склад стадії 3: ${teams.length} замість 16`);
  if (new Set(teams).size !== 16) throw new Error("у складі стадії 3 є повтор");
  for (const t of teams) if (!NAME[t]) throw new Error(`невідомий слаґ: ${t}`);

  await send("PATCH", `major_stages?stage=eq.${STAGE3}`,
    { teams, updated_at: new Date().toISOString() });
  log(`стадію 3 відкрито: ${teams.length} команд, замок ${new Date(st.starts_at).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" })}`);
  console.log("   " + teams.map((t) => NAME[t] ?? t).join(", "));
  return teams;
}

/* ------------------------------------------------------------------ прогін */
const [match] = await j(`matches?select=id,team_a,team_b,status,score_a,score_b&id=eq.${OUR_MATCH}`);
if (!match) throw new Error(`матчу ${OUR_MATCH} немає`);

let state = await probe();
log(`${state.sides.join(" — ")}: ${state.status}, карти ${JSON.stringify(state.score)}`);
log(`у нас: ${match.status} ${match.score_a}:${match.score_b}`);

if (!WATCH) {
  log("показ без дії. --watch щоб чекати й закрити стадію");
  process.exit(0);
}

const started = Date.now();
while (state.status !== "finished") {
  if (Date.now() - started > GIVE_UP_MS) {
    log("п'ять годин без результату — здаюся, доведеться руками");
    process.exit(1);
  }
  await new Promise((r) => setTimeout(r, EVERY_MS));
  try {
    state = await probe();
    log(`${state.status}, ${JSON.stringify(state.score)}`);
  } catch (e) {
    log("не достукався:", String(e.message).slice(0, 80));
  }
}

const winner = SLUG[state.winner];
if (!winner) throw new Error(`не знаю, чий це слаґ: «${state.winner}». Нічого не змінено.`);
if (winner !== match.team_a && winner !== match.team_b) {
  throw new Error(`переможець ${winner} не грав у цьому матчі. Нічого не змінено.`);
}
const loser = winner === match.team_a ? match.team_b : match.team_a;
log(`завершено, виграв ${NAME[winner]}`);

await writeScore(state, match);
await settle(match, winner);
recountStreaks();
await scoreStage2(winner, loser);
await openStage3(winner);

log("стадію 2 закрито повністю, пікеми на стадію 3 відкриті");
