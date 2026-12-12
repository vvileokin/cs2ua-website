import fs from "node:fs";

/**
 * Сповіщення переможцям стадій: «твій скін такий-то».
 *
 * Нарахування за стадію (0101) каже людині, скільки вона набрала, — і мовчить
 * про головне. Скіни їдуть десятці, десятка зафіксована тайбрейком, і той, хто
 * в ній опинився, дізнавався про це, тільки якщо сам зайшов у таблицю й
 * долічив згори. Тому окремий рядок, який називає стадію, місце й сам скін.
 *
 * `kind = 'major'` — той самий вид, що й у нарахування: панель малює такі
 * рядки багряним із кубком, тобто сповіщення одразу виглядає як мейджорське.
 *
 * Персонал пропускається. Він стоїть у таблиці нарівні з усіма, але роздачу
 * веде сам, тож і черга за скінами рахується без нього — рівно так, як на
 * сторінці (`getStagePrizes`).
 *
 * Скрипт не надсилає, а зводить: рахує, як має бути, читає, як є, і робить
 * різницю. Кого немає — тому йде рядок; у кого місце з'їхало (бо хтось вище
 * виявився персоналом) — тому рядок виправляється на місці; хто вибув із
 * десятки — той друкується окремо й прибирається тільки з `--prune`, бо
 * видалення чужого сповіщення це не те, що роблять мовчки.
 *
 * Свої рядки впізнаються за «скін твій:» — нарахування за стадію (0101) теж
 * починається з назви стадії, і сплутати їх не можна.
 *
 *   node scripts/major-prize-notify.mjs            — показати різницю
 *   node scripts/major-prize-notify.mjs --apply    — звести
 *   node scripts/major-prize-notify.mjs --apply --prune  — і прибрати зайві
 */

const APPLY = process.argv.includes("--apply");
const PRUNE = process.argv.includes("--prune");
/** Позначка, за якою впізнаються саме призові рядки серед мейджорських. */
const MARK = "скін твій:";

const ENV = Object.fromEntries(
  fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/).filter((l) => l.includes("=")).map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);
const SB = ENV.NEXT_PUBLIC_SUPABASE_URL;
const KEY = ENV.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "content-type": "application/json" };

/** Дзеркалить `PRIZE_TOP` і `PRIZES` у `src/lib/major-pickem.ts`. */
const TOP = 10;
const SKIN = {
  1: "AWP | Duality",
  2: "Glock-18 | Vogue",
  3: "Desert Eagle | Trigger Discipline",
  4: "USP-S | Cortex",
};

/* Порядкові в тій формі, в якій їх читають уголос. Десять чисел — це список,
   а не правило: правило в українській має винятки саме на цьому відрізку. */
const ORD = ["", "1-ше", "2-ге", "3-тє", "4-те", "5-те", "6-те", "7-ме", "8-ме", "9-те", "10-те"];

const q = async (path) => {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: H });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
};

const stages = await q("major_stages?select=stage,title,scored_at&order=stage");
/* Адміністрація каналу, якої немає в `admin_users`: доступу до панелі в них
   нема, а до роздачі — так само нема. Дзеркалить `EXTRA_STAFF` у
   `src/lib/db/pickem.ts` — міняються разом. */
const EXTRA_STAFF = [
  "a3dd56f7-8f14-4208-8c73-430da97e4441", // Олег
];
const staff = new Set([
  ...(await q("admin_users?select=user_id")).map((g) => g.user_id),
  ...EXTRA_STAFF,
]);

/* Що має піти. */
const plan = [];
for (const st of stages) {
  if (!st.scored_at || !SKIN[st.stage]) continue;
  const board = await q(
    `major_stage_board?select=rank,user_id,handle,points,hits` +
      `&stage=eq.${st.stage}&rank=lte.${TOP + staff.size}&order=rank`,
  );
  let place = 0;
  for (const row of board) {
    if (staff.has(row.user_id)) continue;
    place += 1;
    if (place > TOP) break;
    plan.push({
      stage: st.stage,
      user_id: row.user_id,
      handle: row.handle,
      place,
      /* До «·» те, про що рядок, після — подробиця: панель виділяє першу
         частину напівжирним (0101). Рід скіна в тексті не згадується
         навмисне — AWP жіночого роду, Glock чоловічого, і фраза, яка
         підходить обом, коротша за дві. */
      title: `${st.title} · ${ORD[place]} місце, скін твій: ${SKIN[st.stage]}`,
    });
  }
}

/* Що вже пішло. Беремо всі мейджорські рядки тих, кого це стосується, і
   лишаємо самі призові — за позначкою. */
const ids = [...new Set(plan.map((p) => p.user_id))];
const have = [];
for (let i = 0; i < ids.length; i += 100) {
  const slice = ids.slice(i, i + 100);
  const rows = await q(
    `notifications?select=id,user_id,title,created_at&kind=eq.major&user_id=in.(${slice.join(",")})`,
  );
  for (const r of rows) if (r.title.includes(MARK)) have.push(r);
}
/* Плюс ті, кого в плані вже немає зовсім: їхні рядки теж призові й теж наші.
   Шукаємо за самою позначкою, бо id такої людини в `ids` не потрапив. */
for (const r of await q(
  `notifications?select=id,user_id,title,created_at&kind=eq.major&title=ilike.*${encodeURIComponent(MARK)}*`,
)) {
  if (!have.some((x) => x.id === r.id)) have.push(r);
}

/** Якій стадії належить рядок — за назвою стадії до «·». */
const stageOf = (title) =>
  stages.find((st) => title.startsWith(`${st.title} · `))?.stage ?? null;

const key = (userId, stage) => `${userId}\u0000${stage}`;
const mine = new Map();
for (const r of have) {
  const st = stageOf(r.title);
  if (st) mine.set(key(r.user_id, st), r);
}

const add = [];
const fix = [];
for (const p of plan) {
  const row = mine.get(key(p.user_id, p.stage));
  if (!row) add.push(p);
  else if (row.title !== p.title) fix.push({ ...p, id: row.id, was: row.title });
}
const wanted = new Set(plan.map((p) => key(p.user_id, p.stage)));
const extra = [...mine.entries()].filter(([k]) => !wanted.has(k)).map(([, r]) => r);

const nameOf = new Map(plan.map((p) => [p.user_id, p.handle]));
console.log(`план на ${plan.length} рядків · уже є ${mine.size}\n`);
for (const p of add) console.log(`  + ${(p.handle ?? "?").padEnd(22)} ${p.title}`);
for (const p of fix) console.log(`  ~ ${(p.handle ?? "?").padEnd(22)} ${p.was}\n    → ${p.title}`);
for (const r of extra) console.log(`  - ${(nameOf.get(r.user_id) ?? r.user_id.slice(0, 8)).padEnd(22)} ${r.title}`);
console.log(`\nдодати ${add.length}, виправити ${fix.length}, зайвих ${extra.length}`);

if (!APPLY) {
  console.log("\nпробний прогін. --apply щоб звести, --prune щоб і прибрати зайві");
  process.exit(0);
}

if (add.length) {
  const r = await fetch(`${SB}/rest/v1/notifications`, {
    method: "POST",
    headers: { ...H, Prefer: "return=representation" },
    body: JSON.stringify(
      add.map((p) => ({ user_id: p.user_id, kind: "major", title: p.title })),
    ),
  });
  if (!r.ok) throw new Error(`вставка: ${r.status} ${await r.text()}`);
  console.log(`надіслано: ${(await r.json()).length}`);
}

for (const p of fix) {
  const r = await fetch(`${SB}/rest/v1/notifications?id=eq.${p.id}`, {
    method: "PATCH",
    headers: H,
    body: JSON.stringify({ title: p.title }),
  });
  if (!r.ok) throw new Error(`правка ${p.id}: ${r.status} ${await r.text()}`);
}
if (fix.length) console.log(`виправлено: ${fix.length}`);

if (extra.length && !PRUNE) {
  console.log(`\nзайвих ${extra.length} — лишаються. --prune щоб прибрати`);
}
if (extra.length && PRUNE) {
  for (const r of extra) {
    const res = await fetch(`${SB}/rest/v1/notifications?id=eq.${r.id}`, { method: "DELETE", headers: H });
    if (!res.ok) throw new Error(`видалення ${r.id}: ${res.status} ${await res.text()}`);
  }
  console.log(`прибрано: ${extra.length}`);
}
