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
  kind: 'hands' | 'win-pot-bb' | 'profit-bb' | 'streak-days' | 'first-win';
  /** Порог для метрики. */
  threshold: number;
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

  return {
    hands: Number(row?.hands ?? 0),
    profitBb: Math.floor(Number(row?.profit_bb ?? 0)),
    bestPotBb: Math.floor(Number(row?.best_pot_bb ?? 0)),
    wins: Number(row?.wins ?? 0),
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
