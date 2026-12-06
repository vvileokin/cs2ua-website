"use client";

import * as React from "react";
import { MajorCrest } from "./MajorCrest";
import { TrophyGlyph } from "@/components/layout/NavGlyphs";
import { findTeam } from "@/lib/data";
import {
  isComplete,
  type CardShape,
  type PickRole,
  type PickemPicks,
} from "@/lib/major-pickem";
import { cn } from "@/lib/utils";

/**
 * Картка плей-офа — сіткою.
 *
 * ---------------------------------------------------------------------------
 * Чому не кошики
 * ---------------------------------------------------------------------------
 * Швейцарка — задача про розподіл: шістнадцять команд треба розкласти по
 * кошиках, і кошики там справді є, бо порядок усередині них нічого не
 * означає. Плей-оф влаштований інакше: там немає кошиків, там є сітка, і
 * питання в ній завжди одне — хто з цих двох пройде далі.
 *
 * Кошики на плей-офі вимагали від людини зробити подумки те, що сітка
 * показує сама: тримати в голові, хто з ким грає, і стежити, щоб «фіналіст»
 * не опинився в одній половині з «чемпіоном». Помилитися так неможливо було
 * помітити — картка складалася, а зустрітися ці двоє не могли ніде.
 *
 * ---------------------------------------------------------------------------
 * Що лягає в базу
 * ---------------------------------------------------------------------------
 * Та сама картка ролей, що й раніше: `champ`, `final`, `semi`, `semi`.
 * Сітка — це спосіб її ввести, а не нова сутність, і в базі від цього не
 * змінюється нічого: ні форма (0094, 0096), ні нарахування, ні максимум за
 * стадію.
 *
 * Перехід між ними взаємно однозначний, і це не збіг, а те, чому все
 * будується саме так:
 *
 *   виграв усе            → champ
 *   виграв півфінал, програв фінал → final
 *   виграв чвертьфінал, програв півфінал → semi
 *   програв чвертьфінал   → без ролі
 *
 * Сім дотиків — чотири чвертьфінали, два півфінали, фінал — дають рівно
 * одного чемпіона, одного фіналіста й двох півфіналістів. Тобто повна сітка
 * це завжди повна картка, і навпаки: з ролей однозначно читається, хто кого
 * переміг у кожному матчі.
 *
 * ---------------------------------------------------------------------------
 * Звідки сітка знає пари
 * ---------------------------------------------------------------------------
 * З `opening` стадії — того самого поля, у якому лежить розклад першого туру
 * будь-якої стадії. Для плей-офа перший тур це і є чвертьфінали, а їхній
 * ПОРЯДОК задає форму сітки: перші дві пари сходяться в одному півфіналі,
 * другі дві — в іншому. Так їх ставить HLTV, і так їх заливає
 * `major-playoff-quarters.mjs`.
 *
 * Тому компонент не має власного уявлення про те, хто з ким може зустрітися.
 * Якщо сітка колись стане іншою — скажімо, шестеро з двома, що проходять
 * одразу в півфінал, — міняти доведеться дані, а не це місце.
 */

/** Пара плей-офа: або справжні команди, або ті, хто ще не визначений. */
type Pair = { a: string | null; b: string | null };

/** Слот сітки: матч, у якому треба обрати переможця. */
type Slot = {
  id: string;
  /** Звідки приходять суперники: пара зі складу або два попередні слоти. */
  from: [string, string] | null;
  seed?: Pair;
};

const ROUNDS = [
  { key: "qf", title: "Чвертьфінали" },
  { key: "sf", title: "Півфінали" },
  { key: "gf", title: "Фінал" },
] as const;

/**
 * Ролі, які означають «виграв цей матч».
 *
 * Потрібні лише для відсотка під командою: скільки карток веде її далі з
 * цього раунду. Чвертьфінал виграє той, хто отримав будь-яку з трьох ролей,
 * фінал — лише чемпіон.
 */
const WIN_ROLES: Record<string, PickRole[]> = {
  qf: ["champ", "final", "semi"],
  sf: ["champ", "final"],
  gf: ["champ"],
};

export function PickemBracket({
  stage,
  shape,
  opening,
  initial,
  canSave,
  spread = { total: 0, byTeam: {} },
}: {
  stage: number;
  shape: CardShape;
  /** Чвертьфінали по порядку сітки. Рівно чотири пари. */
  opening: { a: string; b: string; at: string }[];
  initial: PickemPicks;
  canSave: boolean;
  spread?: { total: number; byTeam: Record<string, Record<string, number>> };
}) {
  /** Слоти сітки. Будуються з розкладу, а не вписані списком. */
  const slots = React.useMemo<Slot[]>(() => {
    const qf: Slot[] = opening.map((m, i) => ({
      id: `qf${i}`,
      from: null,
      seed: { a: m.a, b: m.b },
    }));
    const sf: Slot[] = [];
    for (let i = 0; i < qf.length; i += 2) {
      sf.push({ id: `sf${i / 2}`, from: [qf[i].id, qf[i + 1].id] });
    }
    const gf: Slot[] = [{ id: "gf", from: [sf[0].id, sf[1].id] }];
    return [...qf, ...sf, ...gf];
  }, [opening]);

  const byId = React.useMemo(
    () => Object.fromEntries(slots.map((s) => [s.id, s])),
    [slots],
  );

  /** Переможець кожного матчу. Порожньо — ще не обрано. */
  const [won, setWon] = React.useState<Record<string, string>>(() =>
    hydrate(initial, slots),
  );
  const [saving, setSaving] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [savedPicks, setSavedPicks] = React.useState<PickemPicks>(initial);

  /** Хто грає в цьому матчі: зі складу або переможці двох попередніх. */
  const sidesOf = React.useCallback(
    (id: string, w: Record<string, string> = won): Pair => {
      const s = byId[id];
      if (!s) return { a: null, b: null };
      if (s.seed) return s.seed;
      const [x, y] = s.from as [string, string];
      return { a: w[x] ?? null, b: w[y] ?? null };
    },
    [byId, won],
  );

  const picks = React.useMemo(() => toPicks(won, slots), [won, slots]);
  const complete = isComplete(picks, shape);
  const dirty = JSON.stringify(picks) !== JSON.stringify(savedPicks);

  /**
   * Обрати переможця матчу.
   *
   * Разом із ним перераховується вся сітка праворуч: якщо передумати в
   * чвертьфіналі, команда, яку звідти прибрали, не може лишитися у фіналі.
   * Чистка йде зліва направо один раз — порядок слотів це гарантує, бо
   * кожен слот залежить тільки від тих, що стоять перед ним.
   */
  const choose = React.useCallback(
    (id: string, team: string) => {
      setWon((prev) => {
        if (prev[id] === team) return prev;
        const next = { ...prev, [id]: team };
        for (const s of slots) {
          if (!s.from) continue;
          const [x, y] = s.from;
          const here = next[s.id];
          if (here && here !== next[x] && here !== next[y]) delete next[s.id];
        }
        return next;
      });
    },
    [slots],
  );

  /* --- Збереження ------------------------------------------------------- *
   * Один в один як у картці швейцарки: кнопки немає, повна картка їде сама
   * через сімсот мілісекунд. Два різні способи зберегти ту саму річ колись
   * розійшлися б. */
  const failedRef = React.useRef<string | null>(null);

  const save = React.useCallback(
    async (next: PickemPicks) => {
      setSaving(true);
      setNote(null);
      try {
        const r = await fetch("/api/major/pickem", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage, picks: next }),
        });
        const j = await r.json();
        if (!r.ok) {
          failedRef.current = JSON.stringify(next);
          setNote(j.error ?? "Не вдалося зберегти.");
        } else {
          failedRef.current = null;
          setSavedPicks(next);
        }
      } catch {
        failedRef.current = JSON.stringify(next);
        setNote("Мережа не відповіла. Спробуй ще раз.");
      } finally {
        setSaving(false);
      }
    },
    [stage],
  );

  React.useEffect(() => {
    if (!canSave || !complete || !dirty || saving) return;
    if (failedRef.current === JSON.stringify(picks)) return;
    const t = setTimeout(() => {
      void save(picks);
    }, 700);
    return () => clearTimeout(t);
  }, [canSave, complete, dirty, saving, picks, save]);

  /** Скільки карток веде цю команду далі з цього раунду. */
  const pctFor = React.useCallback(
    (slotId: string, slug: string): number | null => {
      if (!spread.total) return null;
      const roles = WIN_ROLES[slotId.replace(/\d+$/, "")] ?? [];
      const row = spread.byTeam[slug] ?? {};
      const n = roles.reduce((sum, r) => sum + (row[r] ?? 0), 0);
      return Math.round((n / spread.total) * 100);
    },
    [spread],
  );

  const champ = won.gf ?? null;
  /* Скільки матчів сітки ще без переможця. Рахується від самої сітки, а не
     від сімки: слотів стільки, скільки пар у розкладі, і вписане число
     розійшлося б із ними при першій же зміні формату. */
  const leftMatches = slots.length - Object.keys(won).length;

  const status: { text: string; tone: "ok" | "bad" | "quiet" } | null = note
    ? { text: note, tone: "bad" }
    : !canSave
      ? { text: "Увійди, щоб зберегти картку", tone: "quiet" }
      : saving || (complete && dirty)
        ? { text: "Зберігаю…", tone: "quiet" }
        : complete
          ? { text: "Збережено", tone: "ok" }
          : null;

  return (
    <div className="flex flex-col gap-3">
      <div
        className={cn(
          "major-plate rounded-[4px] p-3 sm:p-4",
          /* Колонки раундів. На телефоні вони стають рядками один під одним:
             сітка в чотири колонки на 375px дала б картку завширшки з герб і
             назву з переносом посеред слова. */
          "grid gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,0.8fr)] lg:items-stretch lg:gap-2",
        )}
      >
        {ROUNDS.map((r) => {
          const here = slots.filter((s) => s.id.startsWith(r.key));
          return (
            <section key={r.key} className="flex flex-col">
              <h3 className="mb-2 text-center text-[0.625rem] font-black uppercase tracking-[0.12em] text-ink-dim">
                {r.title}
              </h3>
              {/* Матчі розходяться по висоті колонки рівномірно — і саме
                  через це півфінал опиняється рівно між двома своїми
                  чвертьфіналами, а фінал — посередині всього. Жодних
                  порахованих відступів: вони розійшлися б із сіткою, щойно
                  в ній зміниться кількість пар. */}
              <div className="flex flex-1 flex-col justify-around gap-2">
                {here.map((s) => (
                  <Match
                    key={s.id}
                    pair={sidesOf(s.id)}
                    winner={won[s.id] ?? null}
                    onPick={(team) => choose(s.id, team)}
                    pct={(slug) => pctFor(s.id, slug)}
                  />
                ))}
              </div>
            </section>
          );
        })}

        {/* Чемпіон — окрема колонка, а не підпис під фіналом.
            Це єдиний вибір у картці, що коштує 400, і в сітці він має
            виглядати як те, заради чого решта шість і робилися. */}
        <section className="flex flex-col">
          <h3 className="mb-2 text-center text-[0.625rem] font-black uppercase tracking-[0.12em] text-ink-dim">
            Чемпіон
          </h3>
          <div className="flex flex-1 items-center justify-center">
            <div
              className={cn(
                /* Висота задана, бо стани різні за вмістом: порожня рамка
                   це сам кубок, обрана — герб і назва. Без мінімуму рамка
                   підстрибувала б удвічі на кожному виборі чемпіона. */
                "flex min-h-[6.5rem] w-full flex-col items-center justify-center gap-2 rounded-[4px] px-3 py-4 transition-colors",
                champ
                  ? "bg-[color-mix(in_oklch,var(--major-hot)_18%,transparent)] shadow-[inset_0_0_0_1px_var(--major-hot)]"
                  : "border border-dashed border-white/15",
              )}
            >
              {champ ? (
                <>
                  <MajorCrest
                    team={findTeam(champ)}
                    slug={champ}
                    size={44}
                    state="active"
                    tone="win"
                  />
                  <p className="text-center text-[0.8125rem] font-black leading-tight text-ink">
                    {findTeam(champ)?.name ?? champ}
                  </p>
                </>
              ) : (
                /* Сам кубок, без підпису. Рядок «обери переможця фіналу»
                   переказував заголовок колонки, під яким і стояв, а тут
                   кожна порожня рамка в сітці означає рівно те саме —
                   і жодна інша підпису не має.

                   Кубок той самий, що й у «Турнірах» у нижньому меню
                   (`TrophyGlyph`), а не чужий із набору іконок: той стояв
                   на іншій сітці й мав власну товщину ліній. */
                <TrophyGlyph className="size-8 text-ink-faint" />
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Рядок стану: скільки лишилося або що з карткою зараз. Той самий
          порядок, що й у швейцарці, — спершу робота, потім звіт. */}
      <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 px-1">
        {!complete && (
          <p className="text-[0.8125rem] text-ink-muted">
            {leftMatches === slots.length
              ? "Обери переможця в кожному матчі — від чвертьфіналів до фіналу"
              : `Лишилося матчів: ${leftMatches}`}
          </p>
        )}
        {status && (
          <p
            className={cn(
              "text-[0.8125rem] font-semibold",
              status.tone === "ok" && "text-success",
              status.tone === "bad" && "text-danger",
              status.tone === "quiet" && "text-ink-subtle",
            )}
          >
            {status.text}
          </p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */

/** Один матч сітки: двоє, з яких треба обрати одного. */
function Match({
  pair,
  winner,
  onPick,
  pct,
}: {
  pair: Pair;
  winner: string | null;
  onPick: (team: string) => void;
  pct: (slug: string) => number | null;
}) {
  return (
    <div className="overflow-hidden rounded-[4px] bg-black/20 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)]">
      <Side slug={pair.a} winner={winner} onPick={onPick} pct={pct} />
      <div className="h-px bg-white/[0.07]" />
      <Side slug={pair.b} winner={winner} onPick={onPick} pct={pct} />
    </div>
  );
}

function Side({
  slug,
  winner,
  onPick,
  pct,
}: {
  slug: string | null;
  winner: string | null;
  onPick: (team: string) => void;
  pct: (slug: string) => number | null;
}) {
  if (!slug) {
    /* Порожня сторона — не кнопка: натискати нема на що, доки попередній
       матч не зіграний у голові того, хто складає картку. */
    return (
      <div className="flex h-11 items-center gap-2 px-2">
        <span className="size-6 shrink-0 rounded-[3px] border border-dashed border-white/15" />
        <span className="text-[0.75rem] font-semibold text-ink-faint">—</span>
      </div>
    );
  }

  const team = findTeam(slug);
  const mine = winner === slug;
  /* Та сторона, що програла, гасне, але лишається кнопкою: передумати треба
     одним дотиком, а не двома. */
  const dim = !!winner && !mine;
  const share = pct(slug);

  return (
    <button
      type="button"
      onClick={() => onPick(slug)}
      aria-pressed={mine}
      className={cn(
        "flex h-11 w-full items-center gap-2 px-2 text-left transition-colors",
        mine
          ? "bg-[color-mix(in_oklch,var(--major-hot)_22%,transparent)]"
          : "hover:bg-white/[0.05]",
      )}
    >
      <MajorCrest
        team={team}
        slug={slug}
        size={24}
        state={mine ? "active" : dim ? "dim" : "idle"}
        tone={mine ? "win" : "held"}
      />
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-[0.8125rem] font-bold",
          mine ? "text-ink" : dim ? "text-ink-faint" : "text-ink-muted",
        )}
      >
        {team?.name ?? slug}
      </span>
      {share !== null && (
        <span
          className={cn(
            "tnum shrink-0 text-[0.6875rem] font-semibold",
            mine ? "text-ink-muted" : "text-ink-faint",
          )}
        >
          {share}%
        </span>
      )}
    </button>
  );
}

/* --- Сітка ↔ картка ------------------------------------------------------ */

/**
 * Ролі з переможців.
 *
 * Півфіналістами стають ті, хто виграв чвертьфінал і не пройшов далі, —
 * саме так, а не «ті, кого обрали в кошик»: роль тут не вводиться, а
 * випливає з того, де команда зупинилася.
 */
function toPicks(won: Record<string, string>, slots: Slot[]): PickemPicks {
  const picks: PickemPicks = {};
  const champ = won.gf;
  const sf = slots.filter((s) => s.id.startsWith("sf")).map((s) => won[s.id]);
  const qf = slots.filter((s) => s.id.startsWith("qf")).map((s) => won[s.id]);

  for (const t of qf) if (t && !sf.includes(t)) picks[t] = "semi";
  for (const t of sf) if (t && t !== champ) picks[t] = "final";
  if (champ) picks[champ] = "champ";
  return picks;
}

/**
 * Переможці з ролей — щоб збережена картка відкрилася сіткою, а не порожньою.
 *
 * Обережно до неповного й до чужого: роль ставиться в слот лише тоді, коли
 * рівно одна сторона цього матчу її має. Картку, складену колись кошиками
 * без оглядки на половини сітки, це просто не підхопить цілком — і краще
 * так, ніж намалювати сітку, якої людина не вибирала.
 */
function hydrate(picks: PickemPicks, slots: Slot[]): Record<string, string> {
  const through = new Set(Object.keys(picks));
  const far = new Set(
    Object.entries(picks)
      .filter(([, r]) => r === "champ" || r === "final")
      .map(([t]) => t),
  );
  const champ = Object.entries(picks).find(([, r]) => r === "champ")?.[0];

  const won: Record<string, string> = {};
  const sideOf = (id: string): Pair => {
    const s = slots.find((x) => x.id === id);
    if (!s) return { a: null, b: null };
    if (s.seed) return s.seed;
    const [x, y] = s.from as [string, string];
    return { a: won[x] ?? null, b: won[y] ?? null };
  };

  for (const s of slots) {
    const { a, b } = sideOf(s.id);
    const pool = s.id === "gf" ? (champ ? new Set([champ]) : new Set<string>())
      : s.id.startsWith("sf") ? far
        : through;
    const hits = [a, b].filter((t): t is string => !!t && pool.has(t));
    if (hits.length === 1) won[s.id] = hits[0];
  }
  return won;
}
