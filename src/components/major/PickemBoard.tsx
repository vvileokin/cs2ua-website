"use client";

import * as React from "react";
import Image from "next/image";
import { Link } from "@/i18n/navigation";
import { Avatar } from "@/components/ui/Avatar";
import { BrandIcon } from "@/components/ui/BrandIcon";
import { eventGem } from "@/lib/data";
import {
  PRIZE_TOP, prizeFor, tierOf,
  type CardShape, type PickemTier, type Prize, type PrizeKey,
} from "@/lib/major-pickem";
import type { BoardRow } from "@/lib/db/pickem";
import { cn } from "@/lib/utils";

/**
 * Дошка пікемів.
 *
 * Сезонний лідерборд рахує все, що людина робила на сайті за пів року, і
 * пікеми в ньому розчиняються: прийти на мейджор уперше й опинитися на
 * сімдесятому місці за чужі літні ставки — так собі запрошення грати. Тут
 * рахуються тільки картки, і відлік почався в усіх одночасно.
 *
 * Дошка порожня, поки жодна стадія не дограна, і це правильна порожнеча:
 * очки існують тільки після того, як стадія розклалася. Показувати «лідерів»
 * за поданими картками означало б рейтингувати нездійснене.
 *
 * Місце береться з бази, а не з порядку в масиві. Десятка, якій їдуть скіни,
 * визначається тайбрейком (0096), і номер має бути той самий у будь-якому
 * запиті — а не той, у якому рядки випадково приїхали.
 *
 * Межа призів намальована. Без неї таблиця каже, хто попереду, але не каже
 * головного — де та лінія, заради якої все це складали.
 *
 * Рядок веде на картку людини. Таблиця каже, хто попереду, і зупиняється
 * рівно там, де виникає питання «а що він навибирав»; відповідь лежить
 * поруч, і після замка стадії вона нікому не шкодить. Кому саме видно чужу
 * картку, вирішує політика в базі (0094), а не ця розмітка.
 *
 * Показується десятка, решта — за трьома крапками. Сто вісімдесят рядків
 * нижче десятого місця нічого не додають тому, хто дивиться, хто попереду, а
 * сторінку розтягують на три екрани. Крапки — той самий знак, що й у
 * сезонному лідерборді: одне місце в продукті, один спосіб сказати «далі є
 * ще».
 */
export function PickemBoard({
  rows,
  title,
  caption,
  empty,
  shape,
  prizes,
  topN = 10,
}: {
  rows: BoardRow[];
  title: string;
  /** Коротке пояснення під заголовком: за що саме ця таблиця. */
  caption?: string;
  empty: string;
  /** Виграні скіни: стадії, в десятці яких людина опинилася, за її id. */
  prizes?: Record<string, PrizeKey[]>;
  /** Форма картки — щоб показати рівень. Для підсумкової таблиці її немає:
   *  сума влучань за стадії різної форми в одну шкалу не зводиться. */
  shape?: CardShape;
  /** Скільки рядків видно до розгортання. 0 — показати всіх одразу. */
  topN?: number;
}) {
  const [open, setOpen] = React.useState(false);
  /* Ріжемо за місцем, а не за позицією в масиві: при рівних очках місця
     повторюються, і зріз по індексу розірвав би таких людей навпіл. */
  /* Разом із десяткою показуємо всю чергу за скінами. Коли в перших рядках
     стоїть адміністрація, десятий скін їде одинадцятому — і він має бути
     видно разом із межею, а не за трьома крапками. */
  const shown =
    !topN || open
      ? rows
      : rows.filter((r) => r.rank <= topN || (r.prizeRank ?? Infinity) <= PRIZE_TOP);
  const hidden = rows.length - shown.length;

  return (
    <section>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-2 px-1 text-base font-extrabold text-ink">
        {title}
        {caption && <span className="text-[0.75rem] font-bold text-ink-dim">{caption}</span>}
      </h2>

      {rows.length === 0 ? (
        <p className="rounded-[4px] surface-1 px-4 py-8 text-center text-sm text-ink-subtle">
          {empty}
        </p>
      ) : (
        <ol className="major-plate major-divide overflow-hidden rounded-[4px]">
          {shown.map((r, i) => {
            const tier = shape ? tierOf(r.hits, shape) : null;
            /* Не місце в таблиці, а місце в черзі за скіном: адміністрація
               стоїть у таблиці нарівні з усіма, але роздачу веде сама, тож
               скіна не забирає й нікого вниз не зсуває. */
            const paid = (r.prizeRank ?? Infinity) <= PRIZE_TOP;
            /* Скіни, які ця людина вже забрала. Порядок стадій — як вони
               грались: `getStagePrizes` читає в'ю з `order=stage`. */
            const won = (prizes?.[r.userId] ?? [])
              .map((stage) => prizeFor(stage))
              .filter((p): p is Prize => !!p);
            /* Межу малюємо лише тоді, коли по той бік від неї справді хтось
               стоїть: лінія «нижче призів» під останнім рядком обіцяє
               продовження, якого немає. */
            const edge = r.prizeRank === PRIZE_TOP && !!shown[i + 1];

            return (
              <React.Fragment key={r.userId}>
                <li>
                  <Link
                    href={`/major/card/${r.userId}`}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-white/[0.04] sm:px-4",
                      /* Хто вже щось виграв — тому рядок підсвічений. Самі
                         стволи праворуч помітні лише тоді, коли дивишся
                         саме на них; заливка каже те саме здалеку, і
                         читається вона однаково на будь-якому місці в
                         таблиці, а не тільки в десятці. */
                      won.length && "bg-[color-mix(in_oklch,var(--major-hot)_8%,transparent)]",
                    )}
                  >
                  <span
                    className={cn(
                      "tnum w-6 shrink-0 text-right text-sm font-extrabold",
                      paid ? "text-[var(--major-hot)]" : "text-ink-dim",
                    )}
                  >
                    {r.rank}
                  </span>
                  <Avatar name={r.handle ?? "?"} src={r.avatarUrl} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">
                    {r.handle ?? "Без імені"}
                  </span>

                  {/* Персонал іде рядком як усі, без підпису: те, що він
                      поза призами, видно з самого рядка — у ньому немає
                      скінів і номер не підсвічений, — а слова про це
                      перетворювали таблицю на пояснення правил. */}
                  {!r.staff && won.length > 0 && <WonSkins prizes={won} />}

                  {tier && <TierChip tier={tier} />}

                  {/* Камінь біля числа, бо це не абстрактний рахунок: ці
                      очки лягають на мейджорський гаманець, тим самим, яким
                      тут платять за ставки. Голе число не казало, що саме
                      нараховано, і скільки на нього можна поставити. */}
                  <span
                    className={cn(
                      "tnum flex w-20 shrink-0 items-center justify-end gap-1 text-sm font-extrabold",
                      paid ? "text-[var(--major-hot)]" : "text-ink-muted",
                    )}
                  >
                    {r.points}
                    <BrandIcon name={eventGem("major")} className="size-3.5" />
                  </span>
                  </Link>
                </li>

                {edge && (
                  <li
                    aria-hidden
                    className="flex items-center gap-2 bg-black/20 px-3 py-1 sm:px-4"
                  >
                    <span className="h-px flex-1 bg-[var(--major-hot)]/40" />
                    <span className="text-[0.625rem] font-bold uppercase tracking-[0.14em] text-[var(--major-hot)]">
                      межа скінів
                    </span>
                    <span className="h-px flex-1 bg-[var(--major-hot)]/40" />
                  </li>
                )}
              </React.Fragment>
            );
          })}

          {hidden > 0 && (
            <li>
              <button
                onClick={() => setOpen(true)}
                aria-label={`Показати решту: ${hidden}`}
                className="flex w-full items-center justify-center py-2 text-ink-faint transition-colors hover:bg-white/[0.04] hover:text-ink-muted"
              >
                <span className="text-xs tracking-widest">· · ·</span>
              </button>
            </li>
          )}

          {open && topN > 0 && rows.length > topN && (
            <li>
              <button
                onClick={() => setOpen(false)}
                className="flex w-full items-center justify-center py-2 text-[0.6875rem] font-bold text-ink-dim transition-colors hover:bg-white/[0.04] hover:text-ink-muted"
              >
                Згорнути
              </button>
            </li>
          )}
        </ol>
      )}
    </section>
  );
}

/**
 * Що людина вже забрала — самими стволами.
 *
 * Назва скіна тут не поміститься й не потрібна: у таблиці на двісті рядків
 * важить не «Glock-18 | Vogue», а те, що в цього щось є, а в сусіда немає.
 * Хто саме що виграв, видно в «Призах» над таблицею — там стадія, назва,
 * знос і ціна стоять поруч; підпис лишається в `title` для того, хто
 * затримає курсор, і в `alt` для озвучування.
 *
 * Ствол займає стільки, скільки `scale`, — та сама частка довжини
 * справжньої зброї, що і в таблиці призів. Інакше пістолет, вписаний у свою
 * коробку, виглядав би більшим за AWP.
 *
 * А от коробка під ним однаковою бути НЕ може, хоч у таблиці призів вона
 * саме така. Там рядки стоять один під одним, і спільна коробка тримає всі
 * стволи на одній осі. Тут вони стоять в один рядок, і спільна коробка
 * означає, що порожнє місце всередині неї додається до проміжку: у Glock
 * вільних сорок відсотків ширини, у AWP — нуль, тож між стволами виходили
 * зовсім різні щілини, і три призи читалися не як ряд, а як три випадкові
 * плями. Тому ширину коробки задає той самий `scale`: картинка в ній та
 * сама, що й була, але проміжок між сусідами лишається тільки той, який ми
 * справді поставили.
 */
function WonSkins({ prizes }: { prizes: Prize[] }) {
  return (
    /* Вузько на телефоні навмисне: чотири стадії — це чотири ствола в рядку,
       і кожні зайві десять пікселів тут з'їдаються з імені поруч. Повна
       ширина коробки (`--won-w`) — це ширина найдовшої зброї, AWP; усі
       інші беруть від неї свою частку. */
    <span className="flex shrink-0 items-center gap-1.5 [--won-w:3.5rem] sm:gap-3 sm:[--won-w:6rem]">
      {prizes.map((p) => (
        <span
          key={String(p.key)}
          title={`${p.label}: ${p.skin}`}
          className="relative h-9 shrink-0 sm:h-11"
          style={{ width: `calc(var(--won-w) * ${p.scale})` }}
        >
          <Image
            src={p.img}
            alt={`${p.label}: ${p.skin}`}
            fill
            sizes="96px"
            className="object-contain object-center"
            style={{ filter: "saturate(1.35) brightness(1.12)" }}
          />
        </span>
      ))}
    </span>
  );
}

function TierChip({ tier }: { tier: PickemTier }) {
  return (
    <span
      className="hidden shrink-0 rounded-[3px] px-2 py-0.5 text-[0.6875rem] font-extrabold sm:inline"
      style={{
        color: tier.tone,
        backgroundColor: `color-mix(in oklch, ${tier.tone} 16%, transparent)`,
      }}
    >
      {tier.name}
    </span>
  );
}
