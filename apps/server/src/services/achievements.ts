import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { achievements } from '../db/schema';

/**
 * Постоянные достижения клуба.
 *
 * Космическая иерархия: Комета → Планета → Звезда → Сингулярность.
 * На старте включены восемь первых — те, что можно взять за первый месяц.
 * Проверка идёт после каждой раздачи и не стоит почти ничего: один запрос
 * по индексу и вставка при выполнении условия.
 */

export type AchievementTier = 'comet' | 'planet' | 'star' | 'singularity';

export interface AchievementDefinition {
  code: string;
  title: string;
  tier: AchievementTier;
  /** Что нужно сделать — показываем игроку как подсказку. */
  description: string;
  /** Как проверить: считается в сервисе ниже. */
  kind:
    | 'hands'
    | 'win-pot-bb'
    | 'profit-bb'
    | 'streak-days'
    | 'first-win'
    | 'knockouts'
    | 'knockout-max-bb'
    | 'multi-knockout'
    | 'knockouts-day'
    | 'winrate';
  /** Порог для метрики. */
  threshold: number;
  /** Дополнительный минимум раздач (для винрейта). */
  minHands?: number;
}

/** Восемь достижений на старте: Комета и Планета. */
export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    code: 'first_orbit',
    title: 'Первый виток',
    tier: 'comet',
    description: 'Сыграть первую раздачу',
    kind: 'hands',
    threshold: 1,
  },
  {
    code: 'to_orbit',
    title: 'Выход на орбиту',
    tier: 'comet',
    description: 'Сыграть 50 раздач',
    kind: 'hands',
    threshold: 50,
  },
  {
    code: 'satellite',
    title: 'Спутник',
    tier: 'comet',
    description: 'Играть три дня подряд',
    kind: 'streak-days',
    threshold: 3,
  },
  {
    code: 'gravity_first',
    title: 'Гравитация',
    tier: 'comet',
    description: 'Выиграть первый банк',
    kind: 'first-win',
    threshold: 1,
  },
  {
    code: 'asteroid',
    title: 'Астероид',
    tier: 'planet',
    description: 'Выиграть банк не меньше 50 BB',
    kind: 'win-pot-bb',
    threshold: 50,
  },
  {
    code: 'supernova',
    title: 'Сверхновая',
    tier: 'planet',
    description: 'Выиграть банк не меньше 150 BB',
    kind: 'win-pot-bb',
    threshold: 150,
  },
  {
    code: 'giant_planet',
    title: 'Планета-гигант',
    tier: 'planet',
    description: 'Выйти в плюс на 1 000 BB за всё время',
    kind: 'profit-bb',
    threshold: 1000,
  },
  {
    code: 'nebula',
    title: 'Туманность',
    tier: 'planet',
    description: 'Сыграть 1 000 раздач',
    kind: 'hands',
    threshold: 1000,
  },

  // --- Звезда: серьёзный уровень ---
  {
    code: 'collider',
    title: 'Коллайдер',
    tier: 'star',
    description: 'Выбить 50 соперников',
    kind: 'knockouts',
    threshold: 50,
  },
  {
    code: 'black_hole',
    title: 'Чёрная дыра',
    tier: 'star',
    description: 'Выбить соперника, потерявшего 200 BB за раздачу',
    kind: 'knockout-max-bb',
    threshold: 200,
  },
  {
    code: 'light_year',
    title: 'Световой год',
    tier: 'star',
    description: 'Сыграть 10 000 раздач',
    kind: 'hands',
    threshold: 10_000,
  },

  // --- Сингулярность: легендарные ---
  {
    code: 'collapse',
    title: 'Коллапс',
    tier: 'singularity',
    description: 'Выбить двух соперников в одной раздаче',
    kind: 'multi-knockout',
    threshold: 2,
  },
  {
    code: 'singularity',
    title: 'Сингулярность',
    tier: 'singularity',
    description: 'Винрейт 65% на 2 000 раздачах',
    kind: 'winrate',
    threshold: 65,
    minHands: 2000,
  },
  {
    code: 'meteor_rain',
    title: 'Метеоритный дождь',
    tier: 'singularity',
    description: 'Пять нокаутов за сутки',
    kind: 'knockouts-day',
    threshold: 5,
  },
  {
    code: 'dark_matter',
    title: 'Тёмная материя',
    tier: 'singularity',
    description: 'Выбить 100 соперников',
    kind: 'knockouts',
    threshold: 100,
  },
];

export interface AchievementRecord {
  code: string;
  tier: AchievementTier;
  awardedAt: Date;
  progress: number | null;
}

function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

/** Что уже взято игроком. */
export async function listAchievements(db: Db, userId: string): Promise<AchievementRecord[]> {
  const rows = await db.execute(sql`
    select code, tier, awarded_at, progress
      from achievements
     where user_id = ${userId}
  `);

  return rowsOf<{ code: string; tier: AchievementTier; awarded_at: string; progress: number | null }>(
    rows,
  ).map((row) => ({
    code: row.code,
    tier: row.tier,
    awardedAt: new Date(row.awarded_at),
    progress: row.progress,
  }));
}

interface PlayerStats {
  hands: number;
  profitBb: number;
  bestPotBb: number;
  wins: number;
  knockouts: number;
  /** Максимальная потеря выбитого соперника в BB. */
  knockoutMaxBb: number;
  /** Больше всего нокаутов за одну раздачу. */
  multiKnockout: number;
  /** Больше всего нокаутов за сутки. */
  knockoutDay: number;
  winrate: number;
}

/** Числа игрока для проверки условий. */
async function collectStats(db: Db, userId: string): Promise<PlayerStats> {
  const rows = await db.execute(sql`
    select count(*)::int as hands,
           coalesce(sum(case when h.big_blind > 0 then hp.net::numeric / h.big_blind else 0 end), 0) as profit_bb,
           coalesce(max(case when hp.net > 0 and h.big_blind > 0 then h.pot::numeric / h.big_blind else 0 end), 0) as best_pot_bb,
           count(*) filter (where hp.net > 0)::int as wins
      from hand_players hp
      join hands h on h.id = hp.hand_id
     where hp.user_id = ${userId}
       and h.ended_at is not null
  `);

  const row = rowsOf<{ hands: number; profit_bb: string; best_pot_bb: string; wins: number }>(rows)[0];

  // Нокауты: сколько всего, максимум за раздачу, максимум за сутки
  // и самая большая потеря выбитого соперника.
  const knockoutRows = await db.execute(sql`
    select count(*)::int as total,
           coalesce(max(loss_bb), 0) as max_bb,
           coalesce(max(per_hand), 0)::int as max_hand,
           coalesce(max(per_day), 0)::int as max_day
      from (
        select (
                 select max(-hp2.net::numeric / nullif(h2.big_blind, 0))
                   from hand_players hp2
                   join hands h2 on h2.id = hp2.hand_id
                  where hp2.hand_id = k.hand_id
                    and hp2.user_id = k.victim_id
               ) as loss_bb,
               count(*) over (partition by k.hand_id) as per_hand,
               count(*) over (partition by (k.created_at at time zone 'Europe/Moscow')::date) as per_day
          from knockouts k
         where k.winner_id = ${userId}
      ) t
  `);

  const knocks = rowsOf<{
    total: number;
    max_bb: string;
    max_hand: number;
    max_day: number;
  }>(knockoutRows)[0];

  const hands = Number(row?.hands ?? 0);
  const wins = Number(row?.wins ?? 0);

  return {
    hands,
    profitBb: Math.floor(Number(row?.profit_bb ?? 0)),
    bestPotBb: Math.floor(Number(row?.best_pot_bb ?? 0)),
    wins,
    knockouts: Number(knocks?.total ?? 0),
    knockoutMaxBb: Math.floor(Number(knocks?.max_bb ?? 0)),
    multiKnockout: Number(knocks?.max_hand ?? 0),
    knockoutDay: Number(knocks?.max_day ?? 0),
    winrate: hands > 0 ? Math.round((wins / hands) * 100) : 0,
  };
}

/** Сколько дней подряд игрок садился за стол (считая назад от сегодня). */
async function playStreakDays(db: Db, userId: string): Promise<number> {
  const rows = await db.execute(sql`
    select distinct (h.ended_at at time zone 'Europe/Moscow')::date as day
      from hand_players hp
      join hands h on h.id = hp.hand_id
     where hp.user_id = ${userId}
       and h.ended_at is not null
     order by day desc
     limit 30
  `);

  const days = rowsOf<{ day: string }>(rows).map((row) => new Date(row.day).getTime());
  if (days.length === 0) return 0;

  const DAY = 24 * 60 * 60 * 1000;
  let streak = 1;
  for (let index = 1; index < days.length; index += 1) {
    if (days[index - 1]! - days[index]! === DAY) streak += 1;
    else break;
  }
  return streak;
}

/**
 * Проверяет достижения после раздачи и выдаёт новые.
 * Возвращает коды, которые только что открылись — для уведомления в интерфейсе.
 */
export async function awardAchievements(db: Db, userId: string): Promise<string[]> {
  const stats = await collectStats(db, userId);
  const streak = await playStreakDays(db, userId);

  const earned: Array<{ code: string; progress: number }> = [];

  for (const achievement of ACHIEVEMENTS) {
    let progress = 0;

    switch (achievement.kind) {
      case 'hands':
        progress = stats.hands;
        break;
      case 'win-pot-bb':
        progress = stats.bestPotBb;
        break;
      case 'profit-bb':
        progress = stats.profitBb;
        break;
      case 'streak-days':
        progress = streak;
        break;
      case 'first-win':
        progress = stats.wins;
        break;
      case 'knockouts':
        progress = stats.knockouts;
        break;
      case 'knockout-max-bb':
        progress = stats.knockoutMaxBb;
        break;
      case 'multi-knockout':
        progress = stats.multiKnockout;
        break;
      case 'knockouts-day':
        progress = stats.knockoutDay;
        break;
      case 'winrate':
        // Винрейт считаем только когда набрана дистанция: на 50 руках
        // «65%» — это шум, а не мастерство.
        progress = stats.hands >= (achievement.minHands ?? 0) ? stats.winrate : 0;
        break;
    }

    if (progress >= achievement.threshold) {
      earned.push({ code: achievement.code, progress });
    }
  }

  if (earned.length === 0) return [];

  const issued: string[] = [];
  for (const entry of earned) {
    const definition = ACHIEVEMENTS.find((item) => item.code === entry.code);
    if (!definition) continue;

    const inserted = await db
      .insert(achievements)
      .values({
        userId,
        code: entry.code,
        tier: definition.tier,
        progress: entry.progress,
      })
      .onConflictDoNothing()
      .returning({ code: achievements.code });

    if (inserted.length > 0) issued.push(inserted[0]!.code);
  }

  return issued;
}

/** Полный каталог с отметкой «взято» — для профиля. */
export async function achievementCatalog(db: Db, userId: string): Promise<
  Array<AchievementDefinition & { awardedAt: Date | null; progress: number | null }>
> {
  const owned = new Map((await listAchievements(db, userId)).map((row) => [row.code, row]));

  return ACHIEVEMENTS.map((definition) => ({
    ...definition,
    awardedAt: owned.get(definition.code)?.awardedAt ?? null,
    progress: owned.get(definition.code)?.progress ?? null,
  }));
}

/** Достижения, о которых игроку ещё не сказали: показываем всплывашкой. */
export async function unseenAchievements(
  db: Db,
  userId: string,
): Promise<Array<{ code: string; title: string; tier: AchievementTier }>> {
  const rows = await db.execute(sql`
    select code, tier
      from achievements
     where user_id = ${userId}
       and seen = false
     order by awarded_at asc
     limit 5
  `);

  return rowsOf<{ code: string; tier: AchievementTier }>(rows).map((row) => ({
    code: row.code,
    tier: row.tier,
    title: ACHIEVEMENTS.find((item) => item.code === row.code)?.title ?? row.code,
  }));
}

/** Отметить показанные достижения: уведомление не должно повторяться. */
export async function markAchievementsSeen(db: Db, userId: string): Promise<void> {
  await db.execute(sql`
    update achievements
       set seen = true
     where user_id = ${userId}
       and seen = false
  `);
}