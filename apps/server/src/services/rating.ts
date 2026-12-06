import { eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { cupHolders, ratingAwards, settings, ticketEntries, users } from '../db/schema';
import { credit } from './wallet';
import { getWeekAnchor, setWeekAnchor } from './rating-weeks';

/**
 * Недельный рейтинг клуба.
 *
 * Правила (одинаковые для интерфейса и для наград):
 *  - профит — сумма `net` по раздачам, а не изменение баланса: вклад и вывод
 *    фишек рейтинг не двигают;
 *  - винрейт — доля выигранных раздач от сыгранных;
 *  - нокауты — сколько раз игрок выбил соперника (у того стек стал нулём);
 *    «получил нокаутов» — сколько раз выбили его самого;
 *  - в недельном зачёте участвуют только игроки с 100+ раздачами.
 *
 * Призы: 10% недельного рейка делятся 50/30/20 между первыми тремя местами,
 * остальным местам — билеты: 4–6 по 15, 7–9 по 10, все следующие по 5.
 */

/** Сколько раздач нужно, чтобы попасть в недельный зачёт. */
export const MIN_HANDS_FOR_RATING = 100;

/** Доля рейка, которая идёт в призовой фонд недели. */
export const PRIZE_POOL_SHARE = 0.1;

/** Билеты за места вне топ-3. */
export function ticketsForPlace(place: number): number {
  if (place <= 3) return 0;
  if (place <= 6) return 15;
  if (place <= 9) return 10;
  return 5;
}

export interface RatingRow {
  userId: string;
  nickname: string;
  role: string;
  hands: number;
  profit: number;
  /** Профит в BB: сравним между лимитами. */
  profitBb: number;
  /** bb/100 — сколько больших блайндов игрок зарабатывает на 100 раздач. */
  bbPer100: number;
  wins: number;
  /** Доля выигранных раздач, 0..1. */
  winrate: number;
  knockoutsDealt: number;
  knockoutsReceived: number;
  /** Место в зачёте; null — не хватило раздач. */
  place: number | null;
  tickets: number;
}

export interface RatingTitle {
  key: string;
  title: string;
  userId: string;
  nickname: string;
  value: string;
}

export interface RatingPrize {
  rake: number;
  pool: number;
  places: Array<{ place: number; userId: string; nickname: string; chips: number; tickets: number }>;
}

export interface RatingWeek {
  number: number;
  startsAt: Date;
  endsAt: Date;
  current: boolean;
}

export interface RatingCup {
  /** gravity — профит, light_year — раздачи, pulsar — винрейт. */
  key: 'gravity' | 'light_year' | 'pulsar';
  title: string;
  value: string;
  userId: string;
  nickname: string;
  /** С какого момента кубок у текущего держателя. */
  since: Date | null;
  /** Кто держал до него — для ленты «перешёл от…». */
  previousNickname: string | null;
  previousSince: Date | null;
}

export interface RatingResult {
  period: 'all' | number;
  from: Date | null;
  to: Date;
  minHands: number;
  rows: RatingRow[];
  titles: RatingTitle[];
  prize: RatingPrize | null;
  weeks: RatingWeek[];
  /** Переходящие кубки за всё время: держатели меняются с каждой раздачей. */
  cups: RatingCup[];
}

function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

interface RawRow {
  user_id: string;
  nickname: string;
  role: string;
  hands: number;
  profit: number;
  /** Профит в больших блайндах — главная метрика рейтинга. */
  profit_bb: number;
  wins: number;
  dealt: number;
  received: number;
}

async function standings(db: Db, from: Date | null, to: Date): Promise<RawRow[]> {
  const result = await db.execute(sql`
    with period_hands as (
      select hp.user_id, hp.net, h.big_blind as bb
        from hand_players hp
        join hands h on h.id = hp.hand_id
        join users u on u.id = hp.user_id
       where h.ended_at is not null
         and h.ended_at < ${to.toISOString()}
         and (${from === null ? null : from.toISOString()}::timestamptz is null
              or h.ended_at >= ${from === null ? null : from.toISOString()}::timestamptz)
         and u.is_bot = false
    ),
    dealt as (
      select winner_id as user_id, count(*)::int as total
        from knockouts
       where created_at < ${to.toISOString()}
         and (${from === null ? null : from.toISOString()}::timestamptz is null
              or created_at >= ${from === null ? null : from.toISOString()}::timestamptz)
       group by winner_id
    ),
    received as (
      select victim_id as user_id, count(*)::int as total
        from knockouts
       where created_at < ${to.toISOString()}
         and (${from === null ? null : from.toISOString()}::timestamptz is null
              or created_at >= ${from === null ? null : from.toISOString()}::timestamptz)
       group by victim_id
    )
    select u.id as user_id,
           u.nickname,
           u.role,
           count(ph.user_id)::int as hands,
           coalesce(sum(ph.net), 0)::int as profit,
           coalesce(sum(case when ph.bb > 0 then ph.net::numeric / ph.bb else 0 end), 0) as profit_bb,
           count(*) filter (where ph.net > 0)::int as wins,
           coalesce(max(d.total), 0)::int as dealt,
           coalesce(max(r.total), 0)::int as received
      from users u
      left join period_hands ph on ph.user_id = u.id
      left join dealt d on d.user_id = u.id
      left join received r on r.user_id = u.id
     where u.is_bot = false
     group by u.id, u.nickname, u.role
    having count(ph.user_id) > 0
     order by coalesce(sum(ph.net), 0) desc
  `);

  return rowsOf<RawRow>(result).map((row) => ({
    ...row,
    hands: Number(row.hands),
    profit: Number(row.profit),
    profit_bb: Number(row.profit_bb),
    wins: Number(row.wins),
    dealt: Number(row.dealt),
    received: Number(row.received),
  }));
}

/** Сколько рейка собрано за период: из него считается призовой фонд. */
async function rakeOf(db: Db, from: Date | null, to: Date): Promise<number> {
  const result = await db.execute(sql`
    select coalesce(sum(amount), 0)::int as total
      from rake_entries
     where created_at < ${to.toISOString()}
       and (${from === null ? null : from.toISOString()}::timestamptz is null
            or created_at >= ${from === null ? null : from.toISOString()}::timestamptz)
  `);
  return Number(rowsOf<{ total: number }>(result)[0]?.total ?? 0);
}

/** 50/30/20 с точным остатком: сумма частей всегда равна фонду. */
export function splitPrizePool(pool: number): [number, number, number] {
  const first = Math.floor(pool * 0.5);
  const second = Math.floor(pool * 0.3);
  const third = pool - first - second;
  return [first, second, third];
}

/** Минимумы для кубков: без них кубок у случайного игрока после пары раздач. */
const CUP_MIN_HANDS = 500;
const PULSAR_MIN_HANDS = 1000;

/**
 * Три переходящих кубка общей таблицы. Держатель — текущий лидер метрики,
 * поэтому таблица обновляется непрерывно, а не «выдаёт» кубок раз в неделю.
 */
function buildCups(rows: readonly RatingRow[]): RatingCup[] {
  const eligible = rows.filter((row) => row.hands >= CUP_MIN_HANDS);
  if (eligible.length === 0) return [];

  const top = (list: readonly RatingRow[], compare: (a: RatingRow, b: RatingRow) => number) =>
    [...list].sort(compare)[0];

  const cups: RatingCup[] = [];

  // Кубок за профит вручаем только тому, кто в плюсе: «лучший минус» — не кубок.
  const gravity = top(eligible, (a, b) => b.profitBb - a.profitBb);
  if (gravity && gravity.profitBb > 0) {
    cups.push({
      key: 'gravity',
      title: 'Гравитация',
      value: `${gravity.profitBb > 0 ? '+' : ''}${gravity.profitBb} BB`,
      userId: gravity.userId,
      nickname: gravity.nickname,
      since: null,
      previousNickname: null,
      previousSince: null,
    });
  }

  const lightYear = top(eligible, (a, b) => b.hands - a.hands);
  if (lightYear) {
    cups.push({
      key: 'light_year',
      title: 'Световой год',
      value: `${lightYear.hands} раздач`,
      userId: lightYear.userId,
      nickname: lightYear.nickname,
      since: null,
      previousNickname: null,
      previousSince: null,
    });
  }

  const pulsarPool = eligible.filter((row) => row.hands >= PULSAR_MIN_HANDS);
  const pulsar = top(pulsarPool, (a, b) => b.winrate - a.winrate);
  if (pulsar) {
    cups.push({
      key: 'pulsar',
      title: 'Пульсар',
      value: `${Math.round(pulsar.winrate * 100)}% винрейт`,
      userId: pulsar.userId,
      nickname: pulsar.nickname,
      since: null,
      previousNickname: null,
      previousSince: null,
    });
  }

  return cups;
}

function buildTitles(rows: readonly RatingRow[], minHands: number): RatingTitle[] {
  // Титулы считаются только среди тех, кто набрал порог раздач.
  const qualified = rows.filter((row) => row.hands >= minHands);
  if (qualified.length === 0) return [];

  const by = <T>(pick: (row: RatingRow) => T, compare: (a: T, b: T) => number): RatingRow =>
    [...qualified].sort((left, right) => compare(pick(left), pick(right)))[0]!;

  const titles: RatingTitle[] = [];
  const add = (key: string, title: string, row: RatingRow, value: string): void => {
    titles.push({ key, title, userId: row.userId, nickname: row.nickname, value });
  };

  const bestProfit = by((row) => row.profit, (a, b) => b - a);
  add('profit_legend', 'Profit Legend', bestProfit, `${formatSigned(bestProfit.profit)} фишек`);

  const worstProfit = by((row) => row.profit, (a, b) => a - b);
  add('legend_fish', 'Legend Fish', worstProfit, `${formatSigned(worstProfit.profit)} фишек`);

  const bestWinrate = by((row) => row.winrate, (a, b) => b - a);
  add('winrate_monster', 'Winrate Monster', bestWinrate, `${Math.round(bestWinrate.winrate * 100)}%`);

  const worstWinrate = by((row) => row.winrate, (a, b) => a - b);
  add('monster_fish', 'Monster Fish', worstWinrate, `${Math.round(worstWinrate.winrate * 100)}%`);

  const sniper = by((row) => row.knockoutsDealt, (a, b) => b - a);
  add('sniper', 'Sniper', sniper, `${sniper.knockoutsDealt} нокаутов`);

  const grinder = by((row) => row.hands, (a, b) => b - a);
  add('shuffle_machine', 'Shuffle Machine', grinder, `${grinder.hands} раздач`);

  const knockedOut = by((row) => row.knockoutsReceived, (a, b) => b - a);
  add('knocked_out', 'Knocked Out', knockedOut, `${knockedOut.knockoutsReceived} раз`);

  return titles;
}

function formatSigned(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/**
 * Полный рейтинг за период. `period` — 'all' или номер недели.
 * `now` передаётся явно, чтобы тесты не зависели от системного времени.
 */
export async function computeRating(
  db: Db,
  options: { period?: 'all' | number; minHands?: number; now?: Date } = {},
): Promise<RatingResult> {
  const minHands = options.minHands ?? MIN_HANDS_FOR_RATING;
  const now = options.now ?? new Date();
  const requested = options.period ?? 'all';

  const anchor = await getWeekAnchor(db, now);
  const weeks = buildWeeks(anchor, now);

  let from: Date | null = null;
  let to: Date = now;
  let period: 'all' | number = 'all';

  if (requested !== 'all') {
    const week = weeks.find((entry) => entry.number === requested);
    if (week) {
      from = week.startsAt;
      // Для прошлых недель граница — конец недели, для текущей — сейчас.
      to = week.current ? now : week.endsAt;
      period = week.number;
    }
  }

  const raw = await standings(db, from, to);
  const isPeriodRating = period !== 'all';

  const rows: RatingRow[] = raw.map((row) => ({
    userId: row.user_id,
    nickname: row.nickname,
    role: row.role,
    hands: row.hands,
    profit: row.profit,
    profitBb: Math.round(row.profit_bb),
    bbPer100: row.hands > 0 ? Math.round((row.profit_bb / row.hands) * 1000) / 10 : 0,
    wins: row.wins,
    winrate: row.hands > 0 ? row.wins / row.hands : 0,
    knockoutsDealt: row.dealt,
    knockoutsReceived: row.received,
    place: null,
    tickets: 0,
  }));

  // Места и награды считаем только для недельного зачёта и только по порогу.
  if (isPeriodRating) {
    // Места считаем по профиту в BB: фишки на разных лимитах несравнимы.
    const qualified = rows
      .filter((row) => row.hands >= minHands)
      .sort(
        (left, right) =>
          right.profitBb - left.profitBb ||
          right.hands - left.hands ||
          right.knockoutsDealt - left.knockoutsDealt,
      );

    qualified.forEach((row, index) => {
      row.place = index + 1;
      row.tickets = ticketsForPlace(index + 1);
    });
  }

  const rake = isPeriodRating ? await rakeOf(db, from, to) : 0;
  const pool = Math.floor(rake * PRIZE_POOL_SHARE);
  const [first, second, third] = splitPrizePool(pool);
  const chipPrizes = [first, second, third];

  const prize: RatingPrize | null = isPeriodRating
    ? {
        rake,
        pool,
        places: rows
          .filter((row) => row.place !== null && row.place <= 3)
          .sort((left, right) => (left.place ?? 0) - (right.place ?? 0))
          .map((row) => ({
            place: row.place!,
            userId: row.userId,
            nickname: row.nickname,
            chips: chipPrizes[row.place! - 1] ?? 0,
            tickets: row.tickets,
          })),
      }
    : null;

  return {
    period,
    from,
    to,
    minHands,
    rows: [...rows].sort(
      (left, right) => right.profitBb - left.profitBb || right.hands - left.hands,
    ),
    cups: buildCups(rows),
    titles: buildTitles(rows, minHands),
    prize,
    weeks,
  };
}

/** Список недель с понедельника первой недели по текущую. */
export function buildWeeks(anchor: Date, now: Date): RatingWeek[] {
  const week = 7 * 24 * 60 * 60 * 1000;
  const weeks: RatingWeek[] = [];

  for (let index = 0; ; index += 1) {
    const startsAt = new Date(anchor.getTime() + index * week);
    if (startsAt.getTime() > now.getTime()) break;

    const endsAt = new Date(startsAt.getTime() + week);
    weeks.push({
      number: index + 1,
      startsAt,
      endsAt,
      current: now.getTime() >= startsAt.getTime() && now.getTime() < endsAt.getTime(),
    });
  }

  return weeks.reverse();
}

/**
 * Запоминает держателей кубков и время, когда кубок перешёл.
 *
 * Вызывается при просмотре общей таблицы: держатель всё равно считается
 * на лету, а таблица нужна только чтобы показать «с 3 декабря» и от кого
 * кубок перешёл.
 */
export async function syncCupHolders(db: Db, cups: readonly RatingCup[]): Promise<RatingCup[]> {
  const now = new Date();
  const rows = await db.select().from(cupHolders);
  const stored = new Map(rows.map((row) => [row.cup, row]));

  const nicknames = new Map<string, string>();
  const userIds = rows
    .flatMap((row) => [row.userId, row.prevUserId])
    .filter((value): value is string => Boolean(value));

  if (userIds.length > 0) {
    const people = await db
      .select({ id: users.id, nickname: users.nickname })
      .from(users)
      .where(inArray(users.id, userIds));
    for (const person of people) nicknames.set(person.id, person.nickname);
  }

  const result: RatingCup[] = [];

  for (const cup of cups) {
    const current = stored.get(cup.key);

    if (!current) {
      await db.insert(cupHolders).values({ cup: cup.key, userId: cup.userId, since: now });
      result.push({ ...cup, since: now, previousNickname: null, previousSince: null });
      continue;
    }

    if (current.userId === cup.userId) {
      result.push({
        ...cup,
        since: current.since,
        previousNickname: current.prevUserId ? (nicknames.get(current.prevUserId) ?? null) : null,
        previousSince: current.prevSince ?? null,
      });
      continue;
    }

    // Кубок перешёл к новому игроку: сохраняем прошлого держателя.
    await db
      .update(cupHolders)
      .set({
        userId: cup.userId,
        since: now,
        prevUserId: current.userId,
        prevSince: current.since,
      })
      .where(eq(cupHolders.cup, cup.key));

    result.push({
      ...cup,
      since: now,
      previousNickname: current.userId ? (nicknames.get(current.userId) ?? null) : null,
      previousSince: current.since,
    });
  }

  return result;
}

export interface HallOfFameWeek {
  week: number;
  places: Array<{ place: number | null; nickname: string; chips: number; tickets: number }>;
  titles: Array<{ title: string; nickname: string }>;
}

/** Человеческие названия титулов для зала славы. */
const TITLE_LABEL: Record<string, string> = {
  profit_legend: 'Profit Legend',
  legend_fish: 'Legend Fish',
  winrate_monster: 'Winrate Monster',
  monster_fish: 'Monster Fish',
  sniper: 'Sniper',
  shuffle_machine: 'Shuffle Machine',
  knocked_out: 'Knocked Out',
};

/** Зал славы: выданные награды по прошлым неделям. */
export async function hallOfFame(db: Db, limit = 8): Promise<HallOfFameWeek[]> {
  const rows = await db.execute(sql`
    select a.week_number, a.kind, a.title, a.tickets, a.chips, u.nickname
      from rating_awards a
      join users u on u.id = a.user_id
     order by a.week_number desc, a.kind, a.chips desc, a.tickets desc
     limit ${limit * 30}
  `);

  const weeks = new Map<number, HallOfFameWeek>();

  for (const row of rowsOf<{
    week_number: number;
    kind: string;
    title: string | null;
    tickets: number;
    chips: number;
    nickname: string;
  }>(rows)) {
    const week = weeks.get(row.week_number) ?? { week: row.week_number, places: [], titles: [] };
    weeks.set(row.week_number, week);

    if (row.kind === 'place') {
      week.places.push({
        place: week.places.length + 1,
        nickname: row.nickname,
        chips: Number(row.chips),
        tickets: Number(row.tickets),
      });
    } else {
      // В базе хранится ключ титула — показываем человеческое название.
      week.titles.push({
        title: TITLE_LABEL[row.title ?? ''] ?? row.title ?? '',
        nickname: row.nickname,
      });
    }
  }

  return [...weeks.values()].slice(0, limit);
}

export interface AwardResult {
  week: number;
  awarded: Array<{ userId: string; nickname: string; place: number | null; chips: number; tickets: number; title?: string }>;
  chips: number;
  tickets: number;
}

/**
 * Выдача наград за неделю: фишки топ-3, билеты остальным, титулы — записью.
 * Повторный вызов ничего не дублирует: награда на человека и вид одна.
 */
export async function awardWeek(
  db: Db,
  weekNumber: number,
  options: { now?: Date; adminId?: string } = {},
): Promise<AwardResult> {
  const rating = await computeRating(db, { period: weekNumber, now: options.now });
  const awarded: AwardResult['awarded'] = [];
  let chips = 0;
  let tickets = 0;

  const grant = async (
    userId: string,
    nickname: string,
    kind: 'place' | 'title',
    title: string | null,
    chipAmount: number,
    ticketAmount: number,
    place: number | null,
  ): Promise<void> => {
    const inserted = await db
      .insert(ratingAwards)
      .values({
        weekNumber,
        userId,
        kind,
        title,
        tickets: ticketAmount,
        chips: chipAmount,
      })
      .onConflictDoNothing()
      .returning({ id: ratingAwards.id });

    // Уже выдавали — второй раз не начисляем.
    if (inserted.length === 0) return;

    if (chipAmount > 0) {
      await credit(db, {
        userId,
        amount: chipAmount,
        reason: 'rating_prize',
        note: `приз недели Week #${weekNumber}`,
        refType: 'rating',
        refId: `week-${weekNumber}`,
        adminId: options.adminId ?? null,
      });
    }

    if (ticketAmount > 0) {
      await db.insert(ticketEntries).values({
        userId,
        amount: ticketAmount,
        reason: 'bonus',
        note: `награда недели Week #${weekNumber}`,
      });
    }

    chips += chipAmount;
    tickets += ticketAmount;
    awarded.push({
      userId,
      nickname,
      place,
      chips: chipAmount,
      tickets: ticketAmount,
      ...(title ? { title } : {}),
    });
  };

  for (const row of rating.rows) {
    if (row.place === null) continue;

    const chipPrize = rating.prize?.places.find((entry) => entry.userId === row.userId)?.chips ?? 0;
    if (chipPrize === 0 && row.tickets === 0) continue;

    await grant(row.userId, row.nickname, 'place', null, chipPrize, row.tickets, row.place);
  }

  for (const title of rating.titles) {
    await grant(title.userId, title.nickname, 'title', title.key, 0, 0, null);
  }

  return { week: weekNumber, awarded, chips, tickets };
}

/** Текущая неделя по номеру: нужно для подписи на экране рейтинга. */
export async function currentWeekNumber(db: Db, now: Date = new Date()): Promise<number> {
  const anchor = await getWeekAnchor(db, now);
  const weeks = buildWeeks(anchor, now);
  return weeks.find((week) => week.current)?.number ?? weeks[0]?.number ?? 1;
}

export { setWeekAnchor, getWeekAnchor };
export { ratingAwards };
export const settingsTable = settings;
