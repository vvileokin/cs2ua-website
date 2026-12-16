import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  shapeOf,
  PRIZE_TOP,
  type CardShape,
  type PickRole,
  type PickemPicks,
  type PrizeKey,
  type StageKind,
  type StageOutcome,
} from "@/lib/major-pickem";

/**
 * Пікеми на мейджор — читання.
 *
 * Жодного запису тут немає навмисно. Картка зберігається рівно одним шляхом —
 * через `save_major_pickem` (0094, 0096), бо саме там живуть замок і перевірка,
 * що команда з цієї стадії. Другий шлях усередину — це другий набір перевірок,
 * які рано чи пізно розійдуться.
 */

/**
 * Пара першого туру зі стадії.
 *
 * `oa` / `ob` — коефіцієнти букмекера на перемогу кожної команди. Їх немає в
 * жодному фіді: у BetKing лінія живе всередині їхнього застосунку, без
 * відкритого ендпоінта, тож числа вносить адмін. Вісім матчів — шістнадцять
 * чисел на тур, і зате вони справжні, а не наші, видані за чужі.
 */
export type StageMatch = {
  a: string;
  b: string;
  at: string;
  oa?: number | null;
  ob?: number | null;
};

export type MajorStage = {
  stage: number;
  title: string;
  /** Швейцарка чи плей-оф. Від цього залежить усе: склад, форма, ціни. */
  kind: StageKind;
  /** Слаги. Поки їх менше за склад стадії, вона ще не укомплектована. */
  teams: string[];
  startsAt: string;
  /** Розклад першого туру. Порожньо, доки його не внесли. */
  opening: StageMatch[];
  actual: StageOutcome | null;
  scoredAt: string | null;
};

export type PickemCard = {
  stage: number;
  picks: PickemPicks;
  points: number;
  hits: number;
  scored: boolean;
};

export type BoardRow = {
  /** Місце, яке порахувала база разом із тайбрейком. */
  rank: number;
  /**
   * Місце в черзі за скіном — те саме, тільки персонал пропущено.
   * `null` у самого персоналу: він у таблиці стоїть, а в черзі ні.
   */
  prizeRank: number | null;
  /** Має доступ до адмінки, тобто сам веде цю роздачу. */
  staff: boolean;
  userId: string;
  handle: string | null;
  avatarUrl: string | null;
  points: number;
  hits: number;
  stages: number;
};

/** Скільки людей поставило кожну роль на кожну команду. */
export type Distribution = {
  total: number;
  byTeam: Record<string, Record<string, number>>;
};

export const getStages = cache(async (): Promise<MajorStage[]> => {
  const sb = await createClient();
  const { data } = await sb
    .from("major_stages")
    /* Зірочка, а не перелік колонок. PostgREST відповідає помилкою на
       запит колонки, якої ще немає, і один невиконаний міграційний крок
       клав би всю сторінку в «Стадії ще не заведені». Зі `*` нова колонка
       просто приходить порожньою, доки її не додадуть. */
    .select("*")
    .order("stage");

  return (data ?? []).map((r) => ({
    stage: r.stage as number,
    title: r.title as string,
    kind: ((r.kind as StageKind | null) ?? "swiss") as StageKind,
    teams: (r.teams as string[]) ?? [],
    startsAt: r.starts_at as string,
    opening: (r.opening as StageMatch[]) ?? [],
    actual: (r.actual as StageOutcome | null) ?? null,
    scoredAt: (r.scored_at as string | null) ?? null,
  }));
});

/** Слаг мейджора в каталозі турнірів. Один рядок, бо він потрібен і тут, і
 *  на сторінці: матч шукається за ним, а не за назвою. */
export const MAJOR_SLUG = "pgl-major-singapore-2026";

/** Що сталося з парою першого туру, якщо матч уже заведений у турнір. */
export type OpeningLive = {
  id: string;
  status: string;
  scoreA: number;
  scoreB: number;
  /** Слаг команди, чий рахунок у матчі стоїть першим. Порівнюється з парою
   *  на місці: ключ складено з відсортованих слагів, і сам по собі він про
   *  порядок нічого не каже. */
  teamA: string;
  /** Друга команда матчу, у тому ж порядку. */
  teamB: string;
  /** Початок за даними матчу. Він правдивіший за розклад стадії: розклад
   *  вносили один раз міграцією, а матч заводять із сітки події. */
  startAt: string | null;
  /** Матч уже почався і ще не завершений. */
  live: boolean;
};

/**
 * Матчі мейджора, ключем — пара команд.
 *
 * Розклад стадії лежить у `major_stages.opening` (0095) і нічого не знає про
 * таблицю матчів: пари вносилися, коли мейджора в турнірах ще не було. Тепер
 * він там є, і ті самі вісім пар можуть мати живий матч зі своєю сторінкою й
 * рахунком — але зв'язати їх можна лише по командах, бо спільного ключа в
 * них немає і заводити його заднім числом нема сенсу.
 *
 * Ключ складається з двох слагів, відсортованих за абеткою, тож порядок
 * команд у матчі й у парі може не збігатися — а він і не збігається, коли
 * матч заводять руками. Саме тому тут їде `teamA`, а не прапорець «перевернуто»:
 * перша версія виводила його як `a > b`, тобто з абетки, і мовчки припускала,
 * що в розкладі команди стоять за абеткою теж. Вони там не за абеткою, і
 * чотири рахунки з восьми показувалися задом наперед — 9z, що програли
 * Lynn Vision, стояли в стрічці з 1:0. Порядок знає тільки той, у кого на
 * руках обидві пари, і це місце виклику.
 */
export const getOpeningLive = cache(
  async (): Promise<Record<string, OpeningLive>> => {
    const sb = await createClient();
    const { data } = await sb
      .from("matches")
      .select("id, team_a, team_b, status, score_a, score_b, start_at")
      .eq("tournament_slug", MAJOR_SLUG);

    const now = Date.now();

    const out: Record<string, OpeningLive> = {};
    for (const m of data ?? []) {
      const a = m.team_a as string;
      const b = m.team_b as string;
      if (!a || !b) continue;
      const key = [a, b].sort().join("|");
      const status = (m.status as string) ?? "upcoming";
      const startAt = (m.start_at as string | null) ?? null;
      out[key] = {
        id: m.id as string,
        status,
        scoreA: (m.score_a as number) ?? 0,
        scoreB: (m.score_b as number) ?? 0,
        teamA: a,
        teamB: b,
        startAt,
        /* Живий — або так каже статус, або час старту вже минув, а
           «завершено» ще ніхто не поставив. Друге важливо: у мейджора немає
           фіду, статус міняють руками, і без цієї умови матч, який почався
           півгодини тому, виглядав би як майбутній. */
        live:
          status === "live" ||
          (status !== "finished" && !!startAt && now >= new Date(startAt).getTime()),
      };
    }
    return out;
  },
);

/**
 * Поточний тур стадії — із самої таблиці матчів.
 *
 * Стрічка нагорі сторінки спершу малювала `major_stages.opening`, тобто
 * перший тур і тільки його. Поки йшов перший тур, це було те саме; коли він
 * скінчився, сторінка мейджора лишилася показувати вісім дограних пар, а
 * другий тур, який у цей час ішов, був на ній не видний ніде.
 *
 * Тур тут не читається з поля — такого поля немає. Він виводиться з того, що
 * тур таке: **у турі кожна команда грає не більше разу**. Тому беремо
 * найраніший незавершений матч і додаємо далі за часом, доки не трапиться
 * команда, яка вже є. Це правило не знає ні про вісімки, ні про години, тож
 * однаково працює і на турі з восьми пар, і на турі з трьох, і в плей-офі —
 * і не збивається, коли матчі наступного туру заводять заздалегідь.
 *
 * Коли незавершених не лишилось, показується останній тур: стадія скінчилася,
 * і найкорисніше, що може сказати стрічка, — чим вона скінчилася.
 */
export const getStageRound = cache(
  async (): Promise<{ matches: StageMatch[]; live: Record<string, OpeningLive> }> => {
    const live = await getOpeningLive();
    const all = Object.values(live)
      .filter((r) => !!r.startAt)
      .sort((x, y) => (x.startAt as string).localeCompare(y.startAt as string));
    if (!all.length) return { matches: [], live };

    /* Старт — найраніший незавершений матч. Коли таких немає, стадія
       дограна, і показується останній тур: тоді старт — найпізніший матч, а
       набір іде назад. */
    const open = all.findIndex((r) => r.status !== "finished");
    const from = open >= 0 ? open : all.length - 1;

    const taken = new Set<string>();
    const round: OpeningLive[] = [];
    /* Від старту в обидва боки: найраніший незавершений не обов'язково
       перший у своєму турі — о 12:00 може бути незавершеним, поки матч того ж
       туру о 10:45 іще йде, а вже дограний матч о 10:45 опинився б позаду. */
    for (const side of [all.slice(from), all.slice(0, from).reverse()]) {
      for (const r of side) {
        if (taken.has(r.teamA) || taken.has(r.teamB)) break;
        taken.add(r.teamA);
        taken.add(r.teamB);
        round.push(r);
      }
    }
    round.sort((x, y) => (x.startAt as string).localeCompare(y.startAt as string));

    /* Коефіцієнти — з питання «Хто переможе?», поки воно відкрите. Лінію
       ведуть там, а не в розкладі стадії: розклад вносили один раз. */
    const sb = await createClient();
    const { data: qs } = await sb
      .from("questions")
      .select("match_id, options, status")
      .in("match_id", round.map((r) => r.id));
    const odds = new Map<string, [number | null, number | null]>();
    for (const q of qs ?? []) {
      if ((q.status as string) !== "open") continue;
      const o = (q.options ?? []) as { id: string; odds?: number }[];
      odds.set(q.match_id as string, [
        o.find((x) => x.id === "oa")?.odds ?? null,
        o.find((x) => x.id === "ob")?.odds ?? null,
      ]);
    }

    const matches: StageMatch[] = round.map((r) => {
      const [oa, ob] = odds.get(r.id) ?? [null, null];
      /* Порядок команд — як у матчі: звідти ж і рахунок, і коефіцієнти. */
      return { a: r.teamA, b: r.teamB, at: r.startAt as string, oa, ob };
    });

    return { matches, live };
  },
);

/** Форма картки цієї стадії. */
export function shapeFor(s: MajorStage): CardShape {
  return shapeOf(s.kind);
}

/** Склад зібрано повністю. */
export function isReady(s: MajorStage): boolean {
  return s.teams.length === shapeFor(s).roster;
}

/** Стадія вже почалася. */
export function hasStarted(s: MajorStage, now = Date.now()): boolean {
  return now >= new Date(s.startsAt).getTime();
}

/** Стадія відкрита для заповнення: укомплектована і ще не почалася. */
export function isOpen(s: MajorStage, now = Date.now()): boolean {
  return isReady(s) && now < new Date(s.startsAt).getTime();
}

/** Яку стадію показувати першою: найближчу відкриту, інакше останню, що
 *  почалася. Сторінка має відкриватись на тому, що зараз грає роль. */
export function currentStage(stages: MajorStage[], now = Date.now()): MajorStage | null {
  if (!stages.length) return null;
  const open = stages.find((s) => isOpen(s, now));
  if (open) return open;
  const started = stages.filter((s) => now >= new Date(s.startsAt).getTime());
  return started.length ? started[started.length - 1] : stages[0];
}

/** Чи є хто за екраном. Порожні картки гостя й недозаповнена картка гравця
 *  виглядають однаково, а причини в них різні — і сказати треба різне. */
export const isSignedIn = cache(async (): Promise<boolean> => {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  return !!user;
});

/** Усі картки гравця, ключем — номер стадії. Для гостя — порожньо. */
export const getMyCards = cache(async (): Promise<Record<number, PickemCard>> => {
  const sb = await createClient();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return {};

  const { data } = await sb
    .from("major_pickem")
    .select("stage, picks, points, hits, scored_at")
    .eq("user_id", user.id);

  const out: Record<number, PickemCard> = {};
  for (const r of data ?? []) {
    out[r.stage as number] = {
      stage: r.stage as number,
      picks: (r.picks as PickemPicks) ?? {},
      points: (r.points as number) ?? 0,
      hits: (r.hits as number) ?? 0,
      scored: !!r.scored_at,
    };
  }
  return out;
});

/** Чужа картка: хто це і що він виклав. */
export type SomeonesCards = {
  handle: string | null;
  avatarUrl: string | null;
  cards: Record<number, PickemCard>;
};

/**
 * Картки однієї людини — чиї завгодно.
 *
 * Жодної перевірки «чи можна» тут немає, і це не недогляд. Політика на
 * `major_pickem` (0094) уже каже рівно те, що треба: своя картка видна
 * завжди, чужа — лише після замка стадії. Писати ту саму умову вдруге в
 * запиті означало б завести друге правило про те саме, і одного дня вони
 * розійшлися б. Тож запит іде як є, а повертається те, що людині видно: до
 * замка чужа картка просто не приходить, і сторінка каже, що її немає.
 *
 * Ключ — uuid, а не нік. Ніки в нас неунікальні й бувають із пробілами та
 * лапками; у посиланні з такого нічого доброго не виходить, а в таблиці
 * `major_pickem_board` uuid і так лежить відкрито.
 */
export const getCardsOf = cache(
  async (userId: string): Promise<SomeonesCards | null> => {
    const sb = await createClient();

    const [{ data: who }, { data: rows }] = await Promise.all([
      sb.from("profiles").select("handle, avatar_url").eq("id", userId).maybeSingle(),
      sb.from("major_pickem").select("stage, picks, points, hits, scored_at").eq("user_id", userId),
    ]);
    if (!who) return null;

    const cards: Record<number, PickemCard> = {};
    for (const r of rows ?? []) {
      cards[r.stage as number] = {
        stage: r.stage as number,
        picks: (r.picks as PickemPicks) ?? {},
        points: (r.points as number) ?? 0,
        hits: (r.hits as number) ?? 0,
        scored: !!r.scored_at,
      };
    }
    return {
      handle: (who.handle as string | null) ?? null,
      avatarUrl: (who.avatar_url as string | null) ?? null,
      cards,
    };
  },
);

/**
 * Підсумкова таблиця — сума за всі зіграні стадії.
 *
 * Порядок приходить із бази разом із місцем: тайбрейк (очки → влучання → час
 * збереження) описаний у в'юсі 0096, і перераховувати його тут означало б
 * завести друге правило про те, кому дістається скін.
 */
export const getBoard = cache(async (limit = 100): Promise<BoardRow[]> => {
  const sb = await createClient();
  const q = () => sb.from("major_pickem_board").select("*").limit(limit);

  /* Спершу — порядком, який порахувала база. Якщо 0096 ще не виконана, колонки
     `rank` немає, PostgREST відповідає помилкою на сортування за нею, і дошка
     зникла б цілком. Тому запасний варіант: той самий порядок без тайбрейка.
     Він гірший — рівні рядки стануть у довільному порядку, — але це краще за
     порожню таблицю, і живе рівно до моменту, коли міграцію виконають. */
  const [first, staff] = await Promise.all([q().order("rank"), getStaffIds()]);
  const { data } = first.error
    ? await q().order("points", { ascending: false }).order("hits", { ascending: false })
    : first;

  return withPrizeRank(
    (data ?? []).map((r, i) => ({ ...toRow(r), rank: (r.rank as number) ?? i + 1 })),
    staff,
  );
});

/** Таблиця однієї стадії. Саме по ній видаються скіни за цю стадію. */
export const getStageBoard = cache(
  async (stage: number, limit = 50): Promise<BoardRow[]> => {
    const sb = await createClient();
    const [{ data }, staff] = await Promise.all([
      sb
        .from("major_stage_board")
        .select("rank, user_id, handle, avatar_url, points, hits")
        .eq("stage", stage)
        .order("rank")
        .limit(limit),
      getStaffIds(),
    ]);

    return withPrizeRank((data ?? []).map(toRow), staff);
  },
);

/**
 * Хто вже виграв скін і за яку стадію.
 *
 * Підсумкова таблиця шикує людей за сумою — і мовчить про те, що половина з
 * тих, хто в ній стоїть, уже щось забрала. Стадія розігрується один раз, її
 * десятка зафіксована назавжди, і людина, яка взяла AWP за першу стадію й
 * провалила другу, стоїть у підсумку п'ятдесятою без жодного сліду тієї AWP.
 *
 * Звідси цей запит: ключ — користувач, значення — стадії, в десятці яких він
 * опинився. Межа та сама `PRIZE_TOP`, що й на дошці, і береться вона з того
 * самого в'ю з тим самим тайбрейком — другого правила про те, кому дістався
 * скін, тут не заводиться.
 */
export const getStagePrizes = cache(async (): Promise<Record<string, PrizeKey[]>> => {
  const sb = await createClient();
  const [staff, stages] = await Promise.all([getStaffIds(), getStages()]);
  /* Беремо з запасом на весь персонал: якщо хтось із нього стоїть у десятці,
     десятий скін їде одинадцятому, і його рядок має приїхати разом з усіма. */
  const { data, error } = await sb
    .from("major_stage_board")
    .select("stage, user_id, rank")
    .lte("rank", PRIZE_TOP + staff.size)
    .order("stage")
    .order("rank");

  /* Помилка тут — це відсутність в'ю, а не відсутність переможців. Порожня
     мапа лишає таблицю такою, якою вона була до скінів, замість п'ятисотки. */
  if (error) return {};

  const taken: Record<number, number> = {};
  const out: Record<string, PrizeKey[]> = {};
  for (const r of data ?? []) {
    const id = r.user_id as string;
    if (staff.has(id)) continue;
    const stage = r.stage as number;
    if ((taken[stage] ?? 0) >= PRIZE_TOP) continue;
    taken[stage] = (taken[stage] ?? 0) + 1;
    (out[id] ??= []).push(stage);
  }

  /* Підсумковий скін стоїть в одному ряду з рештою, але дістається з іншої
     таблиці — і не завжди.

     Стадія закінчується назавжди: її десятка зафіксована тієї миті, коли
     стадію зараховано, і далі не змінюється. Підсумок — ні: доки лишається
     хоч одна незіграна стадія, перша десятка суми це просто той, хто веде
     зараз, а не той, хто візьме AK. Намалювати йому автомат біля імені
     означало б пообіцяти приз, якого ще ніхто не виграв, — і забрати його
     наступного вівторка.

     Тому умова одна: всі стадії зараховані. Тоді сума більше не зміниться,
     і підсумок справді підсумок. */
  const over = stages.length > 0 && stages.every((st) => st.scoredAt);
  if (over) {
    const { data: final } = await sb
      .from("major_pickem_board")
      .select("user_id, rank")
      .lte("rank", PRIZE_TOP + staff.size)
      .order("rank");
    let given = 0;
    for (const r of final ?? []) {
      const id = r.user_id as string;
      if (staff.has(id)) continue;
      if (given >= PRIZE_TOP) break;
      given += 1;
      (out[id] ??= []).push("final");
    }
  }

  return out;
});

/**
 * Хто веде роздачу.
 *
 * Адміністрація складає ті самі картки, що й усі, і стоїть у тій самій
 * таблиці — інакше в неї не було б жодної причини грати. Але скін із десятки
 * вона не забирає: роздає його вона ж, і місце, зайняте нею, — це місце,
 * якого хтось не дорахувався.
 *
 * Читається службовим ключем навмисне: `admin_users` закрита політикою, і
 * список тих, хто має доступ до адмінки, не має залежати від того, хто
 * дивиться на сторінку.
 */
/**
 * Адміністрація без доступу до панелі.
 *
 * Частина команди веде канал, а не сайт, і рядка в `admin_users` не має. Доступ
 * до адмінки й право на скін — різні речі, і щоб забрати друге, не треба
 * видавати перше: вписати людину в `admin_users` заради виключення з розіграшу
 * означало б дати їй ключі від усього сайту.
 *
 * Тому окремий список, і в ньому самі ідентифікатори: нік людина міняє, id —
 * ні. Хто це, написано поруч.
 */
const EXTRA_STAFF = [
  "a3dd56f7-8f14-4208-8c73-430da97e4441", // Олег
];

const getStaffIds = cache(async (): Promise<Set<string>> => {
  const { data, error } = await createAdminClient().from("admin_users").select("user_id");
  /* Помилка — це недоступна таблиця, а не порожній персонал. Порожня множина
     лишає таблицю такою, якою вона була: краще зайвий рядок у черзі, ніж
     п'ятисотка на сторінці, яку щойно відкрили подивитись на своє місце. */
  if (error) return new Set(EXTRA_STAFF);
  return new Set([...(data ?? []).map((r) => r.user_id as string), ...EXTRA_STAFF]);
});

/** Проставляє чергу за скіном рядкам, що вже стоять у порядку місць. */
function withPrizeRank(rows: BoardRow[], staff: Set<string>): BoardRow[] {
  let queue = 0;
  return rows.map((r) => {
    const isStaff = staff.has(r.userId);
    return { ...r, staff: isStaff, prizeRank: isStaff ? null : (queue += 1) };
  });
}

function toRow(r: Record<string, unknown>): BoardRow {
  return {
    rank: (r.rank as number) ?? 0,
    prizeRank: null,
    staff: false,
    userId: r.user_id as string,
    handle: (r.handle as string | null) ?? null,
    avatarUrl: (r.avatar_url as string | null) ?? null,
    points: (r.points as number) ?? 0,
    hits: (r.hits as number) ?? 0,
    stages: (r.stages as number) ?? 1,
  };
}

/**
 * Як розклалася спільнота — ще до замка.
 *
 * Чужі картки закриті політикою, і це правильно. Агрегат — інша річ: він
 * каже, скільки людей зробило так само, і нічого про те, хто саме. Рахує
 * його функція з 0100, у якої межа стоїть у сигнатурі, а не в тексті
 * запиту; там же живе й поріг у п'ять карток, нижче якого відсоток це не
 * статистика, а чужа картка, прочитана вголос.
 *
 * «Без ролі» теж роль: у швейцарській картці десять виборів із шістнадцяти,
 * і шестеро, що лишилися, — це теж твердження («вилетить, але не всуха»).
 * Тому повертаємо й загальну кількість карток: частку тих, хто команду не
 * чіпав, інакше не порахувати.
 */
export type Spread = {
  total: number;
  byTeam: Record<string, Record<string, number>>;
};

export const getSpread = cache(async (stage: number): Promise<Spread> => {
  const sb = await createClient();
  const [count, rows] = await Promise.all([
    sb.rpc("major_pickem_count", { p_stage: stage }),
    sb.rpc("major_pickem_spread", { p_stage: stage }),
  ]);

  const byTeam: Record<string, Record<string, number>> = {};
  const list = (rows.data as { team: string; role: string; cards: number }[] | null) ?? [];
  for (const r of list) {
    byTeam[r.team] ??= {};
    byTeam[r.team][r.role] = r.cards;
  }

  /* Нуль, коли розкладу немає.
     Нижче порога функція віддає порожньо, а карток при цьому може бути,
     скажімо, дві — і сторінка чесно ділила нуль на два, показуючи «0%» на
     кожній команді. Читається це як «ніхто так не зробив», тобто як факт,
     якого ми не знаємо. Знаменник існує рівно тоді, коли є що ділити. */
  return { total: list.length ? ((count.data as number | null) ?? 0) : 0, byTeam };
});

/**
 * Розподіл виборів по стадії.
 *
 * До замка RLS віддасть сюди щонайбільше власну картку, і цифра «100% обрали
 * Spirit» була б не статистикою, а дзеркалом. Тому функція сама не рахує
 * нічого, поки стадія не почалася: краще не показати розподіл, ніж показати
 * вигаданий.
 */
export const getDistribution = cache(
  async (stage: number, startsAt: string): Promise<Distribution | null> => {
    if (Date.now() < new Date(startsAt).getTime()) return null;

    const sb = await createClient();
    const { data } = await sb.from("major_pickem").select("picks").eq("stage", stage);
    if (!data?.length) return { total: 0, byTeam: {} };

    const byTeam: Record<string, Record<string, number>> = {};
    for (const row of data) {
      for (const [team, role] of Object.entries((row.picks as PickemPicks) ?? {})) {
        byTeam[team] ??= {};
        byTeam[team][role as PickRole] = (byTeam[team][role as PickRole] ?? 0) + 1;
      }
    }
    return { total: data.length, byTeam };
  },
);
