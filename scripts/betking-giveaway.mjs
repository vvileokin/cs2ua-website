import fs from "node:fs";

/**
 * Розіграш від BetKing.
 *
 * ---------------------------------------------------------------------------
 * Чим він відрізняється від усіх попередніх
 * ---------------------------------------------------------------------------
 * Тим, що умови участі перевіряє людина. Решта розіграшів спираються на те,
 * що база знає сама: баланс, кількість квитків, підписку на канал. Тут умови
 * — реєстрація в букмекера за нашим посиланням і ставка в нього від 200 ₴, —
 * і жодної з них ми не бачимо. Єдиний доказ, який існує, це айді акаунта й
 * скрін ставки.
 *
 * Тому `require_proof`: заявка приймається тільки через /api/giveaways/proof,
 * приходить НЕПІДТВЕРДЖЕНОЮ і потрапляє в розіграш аж після того, як адмін
 * подивився на скрін. Потрібна міграція 0109 — без неї колонки немає, рядок
 * не вставиться, і скрипт це скаже прямо.
 *
 * ---------------------------------------------------------------------------
 * Чому без дати закриття
 * ---------------------------------------------------------------------------
 * Її не назвали. `end_iso` лишається порожнім, і це не недогляд, а стан:
 * картка тоді не малює годинник і не пише «завершується», а каже «триває».
 * Поставити дату «про всяк випадок» означало б пообіцяти строк, якого ніхто
 * не обіцяв.
 *
 * ---------------------------------------------------------------------------
 * Про «ставки раніше релізу не приймаються»
 * ---------------------------------------------------------------------------
 * Момент релізу — це `created_at` цього рядка, тобто мить, коли скрипт
 * уперше відпрацював із --apply. Дата в умові друкується з нього ж, а не
 * вписується руками: інакше текст і база розійдуться першого ж разу, коли
 * розіграш перезаллють.
 *
 *   node scripts/betking-giveaway.mjs          — показати
 *   node scripts/betking-giveaway.mjs --apply  — створити або оновити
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

const SLUG = "betking-major-2026";

/* Посилання береться з коду, а не переписується сюди: воно вже стоїть у
   `BetkingMark` і звідти йде на кожну картку матчу. Два місця з одним
   реферальним кодом — це один код, який колись оновлять наполовину. */
const mark = fs.readFileSync(new URL("../src/components/ui/BetkingMark.tsx", import.meta.url), "utf8");
const REF = mark.match(/"(https:\/\/betking\.com\.ua\/[^"]+)"/)?.[1];
if (!REF) throw new Error("не знайшов BETKING_URL у src/components/ui/BetkingMark.tsx");

/* Двадцять місць, п'ять рядків. Порядок масиву — це порядок місць: рукавиці
   перші, фрібети замикають. Сім однакових AK і десять однакових фрібетів
   згорнуті в один рядок кожен: `qty` каже скільки, а номер зліва показує
   діапазон місць, тож нічого з цього не зникає — зникають лише шістнадцять
   однакових рядків, крізь які доводилося прокручувати.

   `fit` — найбільша частка висоти коробки. Рукавиці й ножі присадкуваті: без
   нього вони впираються у висоту й виглядають масивнішими за автомат, який
   упирається в ширину. Числа підібрані за тією самою шкалою, що й на
   мейджорському розіграші (ніж Nomad 0.66 при пропорції 1.34). */
const AK = { title: "AK-47", sub: "Point Disarray [MW]", img: "/prizes/ak-point-disarray.webp", qty: 7 };
/* Фрібет — єдиний приз без предмета, тож у коробці стоїть знак партнера.
   Спершу це був самий символ (піки), і десять білих пік поспіль читалися як
   десять корон, а не як BetKing. Повний лоґотип читається однозначно.

   Його картинка — єдина в списку, де навколо вмісту є поле: полотно взято
   пропорцією самої коробки (2.57:1), і знак лежить усередині з запасом. Усі
   інші картинки обрізані впритул, і `fit` там означає рівно частку висоти;
   тут поле і є способом задати розмір, бо лоґотип надто широкий, щоб
   упертися у висоту, — `fit` на нього не впливає взагалі. */
const FREEBET = {
  title: "Фрібет 1000 ₴",
  sub: "Безкоштовна ставка",
  img: "/prizes/betking-freebet.webp",
  qty: 10,
};
const PRIZES = [
  { title: "Driver Gloves", sub: "Imperial Plaid [FT]", img: "/prizes/driver-gloves-imperial-plaid.webp", fit: 0.9 },
  { title: "Stiletto Knife", sub: "Rust Coat", img: "/prizes/stiletto-rust-coat.webp", fit: 0.8 },
  { title: "Ursus Knife", sub: "Blue Steel [FT]", img: "/prizes/ursus-blue-steel.webp", fit: 0.68 },
  AK,
  FREEBET,
];

/** Місць стільки, скільки призів у сумі, а не скільки рядків у списку. */
const PLACES = PRIZES.reduce((n, p) => n + (p.qty ?? 1), 0);

const j = async (q) => {
  const r = await fetch(API + q, { headers: H });
  const t = await r.text();
  if (!r.ok) throw new Error(`${q}: ${r.status} ${t.slice(0, 300)}`);
  return JSON.parse(t);
};

/* ---------------------------------------------------------------- перевірки */

/* Міграція. Без `require_proof` розіграш вставився б звичайним — тобто таким,
   у який заходять однією кнопкою без жодного доказу, — і це найгірший із
   можливих наслідків: умови висять на сторінці, а виконувати їх не треба. */
let hasProofColumn = true;
try {
  await j("giveaways?select=slug,require_proof,proof_label&limit=1");
} catch (e) {
  if (!/require_proof|proof_label/.test(String(e))) throw e;
  hasProofColumn = false;
}

/* Бакет під скріни. Він теж із 0109, і його відсутність видно тільки тоді,
   коли перша людина спробує надіслати скрін — тобто пізно. */
const buckets = await (await fetch(
  ENV.NEXT_PUBLIC_SUPABASE_URL + "/storage/v1/bucket",
  { headers: { apikey: H.apikey, Authorization: H.Authorization } },
)).json();
const proofs = Array.isArray(buckets) ? buckets.find((b) => b.id === "proofs") : null;

/* Момент релізу: у вже створеного розіграшу беремо його `created_at`, у
   нового — зараз. Перезалив не зсуває дату, під якою люди вже ставили. */
const existing = (await j(`giveaways?select=slug,created_at,drawn_at,entrants&slug=eq.${SLUG}`))[0];
const RELEASED = existing?.created_at ?? new Date().toISOString();
const kyivDate = new Date(RELEASED).toLocaleString("uk-UA", {
  timeZone: "Europe/Kyiv", day: "numeric", month: "long",
});
const kyivFull = new Date(RELEASED).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" });

const ROW = {
  slug: SLUG,
  /* Нерозривний пробіл між CS2 і UA: на телефоні заголовок переносився
     як «Розіграш від CS2 / UA × BETKING», розриваючи саму назву сайту. */
  prize: "Розіграш від CS2 UA × BETKING",
  sponsor: "CS2 UA × BETKING",
  value_usd: 0,
  /* Без дати закриття: закриємо рукою. */
  end_iso: null,
  end_label: null,
  min_points: 0,
  status: "open",
  skin: "major",
  cover: "oklch(0.665 0.262 29)",
  /* Банер 1600×740 на картку в стрічці. Коробка картки — 3:1, тож по висоті
     він обрізається приблизно на чверть, по центру; композиція зібрана до
     середини (корона рівно посередині), тож обрізка лишає в кадрі все.
     На самій сторінці розіграшу банер не повторюється — там заголовок. */
  image: "/brand/betking-giveaway-banner.webp",
  /* Коротко: цей абзац стоїть над списком призів і над умовами, і все, що
     він скаже докладно, нижче сказано вдруге. На телефоні довгий він з'їдав
     екран перед призами, заради яких на сторінку й заходять. Вимоги до
     скріна переїхали до самої форми, де вони й потрібні. */
  description:
    "Скіни й фрібети разом із BETKING. Реєструйся за нашим посиланням, став " +
    "на мейджор від 200 ₴ — і прикріпи тут свій ID та скрін ставки.",
  conditions: [
    /* Посилання просто в тексті умови: «за нашим посиланням» без самого
       посилання — це вказівка піти шукати його деінде, і саме на тій умові,
       з якої участь починається. Розмітка `[слова](адреса)` — це все, що
       вміє рядок умови. */
    `Реєстрація в BETKING [за нашим посиланням](${REF})`,
    "Ставка на мейджор від 200 ₴",
    "BETKING ID і скрін ставки — тут, на цій сторінці",
    `Ставка має бути зроблена після старту розіграшу (${kyivDate})`,
  ],
  winners_count: PLACES,
  prizes: PRIZES,
  entry_cost: 0,
  entry_currency: "points",
  max_tickets: 1,
  require_telegram: false,
  require_proof: true,
  proof_label: "BETKING ID",
  updated_at: new Date().toISOString(),
};

/* ---------------------------------------------------------------- показуємо */

console.log(ROW.prize);
console.log(`  слаг        ${ROW.slug}`);
console.log(`  стан        ${existing ? `уже є, учасників ${existing.entrants}` : "нового ще немає"}`);
console.log(`  закриття    ${ROW.end_iso ?? "дати немає — закриваємо рукою"}`);
console.log(`  реліз       ${kyivFull} (у тексті умови: ${kyivDate})`);
console.log(`  участь      безкоштовна, один квиток, доказом`);
console.log(`  посилання   ${REF}`);
console.log("  умови:");
ROW.conditions.forEach((c, i) => console.log(`   ${i + 1}. ${c}`));
console.log(`  переможців  ${ROW.winners_count}`);
console.log("  призи:");
let at = 0;
ROW.prizes.forEach((p) => {
  const n = p.qty ?? 1;
  const span = n > 1 ? `${at + 1}–${at + n}` : String(at + 1);
  at += n;
  const ok = fs.existsSync(new URL(`../public${p.img}`, import.meta.url));
  console.log(`   ${span.padStart(5)}. ${p.title} · ${p.sub}${n > 1 ? `  ×${n}` : ""}${ok ? "" : "  ← НЕМАЄ КАРТИНКИ " + p.img}`);
});

/* Картинка, якої немає, — це порожня коробка в списку призів, і помітно це
   стає вже на сторінці. */
const missing = ROW.prizes.filter((p) => !fs.existsSync(new URL(`../public${p.img}`, import.meta.url)));
if (missing.length) throw new Error(`немає картинок: ${[...new Set(missing.map((p) => p.img))].join(", ")}`);

/* Місць рівно стільки, скільки призів: `winners_count` і довжина масиву —
   два записи одного й того самого числа, і розійтися вони можуть тільки
   через недогляд. */
const total = ROW.prizes.reduce((n, p) => n + (p.qty ?? 1), 0);
if (ROW.winners_count !== total) {
  throw new Error(`переможців ${ROW.winners_count}, а призів у сумі ${total}`);
}

if (!fs.existsSync(new URL(`../public${ROW.image}`, import.meta.url))) {
  throw new Error(`немає банера ${ROW.image}`);
}
console.log(`  банер       ${ROW.image}`);

console.log("\nготовність бази:");
console.log(`  колонки доказу   ${hasProofColumn ? "є" : "НЕМАЄ — виконай 0109_giveaway_proof.sql"}`);
console.log(`  бакет proofs     ${proofs ? (proofs.public ? "Є, АЛЕ ПУБЛІЧНИЙ" : "є, закритий") : "НЕМАЄ — виконай 0109"}`);

if (!hasProofColumn) {
  throw new Error("без міграції 0109 розіграш заллється звичайним — тобто без жодної перевірки умов");
}
if (!proofs) {
  throw new Error("немає бакета `proofs` — скріни нікуди класти");
}
/* Публічний бакет означає, що чужий скрін ставки читається за посиланням, а
   на ньому видно і суму, і акаунт людини в букмекера. */
if (proofs.public) {
  throw new Error("бакет `proofs` публічний — закрий його, інакше скріни читатиме будь-хто");
}
/* Розіграний розіграш не чіпаємо: переможці вже названі, а призи й умови —
   це те, за чим їх називали. */
if (existing?.drawn_at) {
  throw new Error(`розіграш уже проведено ${new Date(existing.drawn_at).toLocaleString("uk-UA", { timeZone: "Europe/Kyiv" })} — не чіпаю`);
}

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб створити");
  process.exit(0);
}

const r = await fetch(API + "giveaways", {
  method: "POST",
  headers: { ...H, Prefer: "resolution=merge-duplicates,return=representation" },
  body: JSON.stringify(ROW),
});
if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 400)}`);
const [saved] = await r.json();
console.log(`\n${existing ? "оновлено" : "створено"}: /giveaways/${saved.slug}`);
console.log(`  require_proof ${saved.require_proof}, proof_label «${saved.proof_label}»`);
console.log(`  призів у базі ${saved.prizes.length}, переможців ${saved.winners_count}`);
