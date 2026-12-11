import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { achievements, users } from '../db/schema';

/**
 * Постоянные достижения клуба.
 *
 * Космическая иерархия: Комета → Планета → Звезда → Сингулярность.
 * У каждого — условие, легенда и прогресс. Легенда нужна, чтобы карточка
 * читалась как награда, а не как строчка в списке.
 */

export type AchievementTier = 'comet' | 'planet' | 'star' | 'singularity';

export interface AchievementDefinition {
  code: string;
  title: string;
  tier: AchievementTier;
  /** Что нужно сделать — короткая формулировка условия. */
  description: string;
  /** Легенда: как звучит подвиг для игрока. */
  legend: string;
  /** Человеческая цель: «Сыграть 1 000 раздач». */
  goal: string;
  /** Награда за достижение. */
  reward: string;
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

/** Пятнадцать достижений: от первого витка до сингулярности. */
export const ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    code: 'monster_winrate',
    title: 'Monster Winrate',
    tier: 'star',
    description: 'Винрейт 60% на дистанции 10 000 раздач',
    legend:
      'Десять тысяч раздач и шестьдесят процентов побед. Не удача, не серия — статистика, которую невозможно подделать. Такую фишку не покупают.',
    goal: '10 000 раздач с винрейтом 60%',
    reward: 'Фишка Monster Winrate',
    kind: 'winrate',
    threshold: 60,
    minHands: 10_000,
  },
  // --- Комета: первые шаги ---
  {
    code: 'first_orbit',
    title: 'Первый виток',
    tier: 'comet',
    description: 'Сыграть первую раздачу',
    legend:
      'Первый шаг в открытый космос. Доска под вами ещё пахнет краской, но гравитация уже отпустила.',
    goal: 'Сыграть 1 раздачу',
    reward: 'Жетон «Первый виток»',
    kind: 'hands',
    threshold: 1,
  },
  {
    code: 'to_orbit',
    title: 'Выход на орбиту',
    tier: 'comet',
    description: 'Сыграть 50 раздач',
    legend: 'Вы больше не падаете. Вы летите по кругу — и этот круг ваш.',
    goal: 'Сыграть 50 раздач',
    reward: 'Жетон «Орбита»',
    kind: 'hands',
    threshold: 50,
  },
  {
    code: 'satellite',
    title: 'Спутник',
    tier: 'comet',
    description: 'Играть три дня подряд',
    legend: 'Три дня подряд — это уже не случайность, а траектория.',
    goal: 'Играть 3 дня подряд',
    reward: 'Жетон «Спутник»',
    kind: 'streak-days',
    threshold: 3,
  },
  {
    code: 'gravity_first',
    title: 'Гравитация',
    tier: 'comet',
    description: 'Выиграть первый банк',
    legend: 'Первое доказательство, что притяжение работает на вас, а не против.',
    goal: 'Выиграть первый банк',
    reward: 'Жетон «Гравитация»',
    kind: 'first-win',
    threshold: 1,
  },

  // --- Планета: регулярная игра ---
  {
    code: 'asteroid',
    title: 'Астероид',
    tier: 'planet',
    description: 'Выиграть банк не меньше 50 BB',
    legend: 'Осколок пробил ваш щит — но щит выдержал, а банк остался у вас.',
    goal: 'Выиграть банк ≥ 50 BB',
    reward: 'Жетон «Астероид»',
    kind: 'win-pot-bb',
    threshold: 50,
  },
  {
    code: 'giant_planet',
    title: 'Планета-гигант',
    tier: 'planet',
    description: 'Выйти в плюс на 1 000 BB за всё время',
    legend: 'Вы набрали массу. Теперь вокруг вас крутятся чужие надежды.',
    goal: 'Профит ≥ 1 000 BB',
    reward: 'Плашка «Гигант»',
    kind: 'profit-bb',
    threshold: 1000,
  },
  {
    code: 'nebula',
    title: 'Туманность',
    tier: 'planet',
    description: 'Сыграть 1 000 раздач',
    legend: 'Тысяча раздач — это уже не пыль, а облако, из которого рождаются звёзды.',
    goal: 'Сыграть 1 000 раздач',
    reward: 'Жетон «Туманность»',
    kind: 'hands',
    threshold: 1000,
  },

  // --- Звезда: серьёзный уровень ---
  {
    code: 'supernova',
    title: 'Сверхновая',
    tier: 'star',
    description: 'Выиграть банк не меньше 150 BB',
    legend: 'Вспышка ярче целой галактики: банк, который сожгли все, достался вам.',
    goal: 'Выиграть банк ≥ 150 BB',
    reward: 'Плашка «Сверхновая»',
    kind: 'win-pot-bb',
    threshold: 150,
  },
  {
    code: 'collider',
    title: 'Коллайдер',
    tier: 'star',
    description: 'Выбить 50 соперников',
    legend: 'Пятьдесят выбитых — это уже не игрок, это ускоритель частиц.',
    goal: 'Выбить 50 игроков',
    reward: 'Жетон «Коллайдер»',
    kind: 'knockouts',
    threshold: 50,
  },
  {
    code: 'black_hole',
    title: 'Чёрная дыра',
    tier: 'star',
    description: 'Выбить соперника, потерявшего 200 BB за раздачу',
    legend: 'Он растворился. Осталась только гравитационная аномалия и ваш стек.',
    goal: 'Нокаут с потерей ≥ 200 BB',
    reward: 'Плашка «Чёрная дыра»',
    kind: 'knockout-max-bb',
    threshold: 200,
  },
  {
    code: 'light_year',
    title: 'Световой год',
    tier: 'star',
    description: 'Сыграть 10 000 раздач',
    legend: 'Расстояние, которое измеряют светом. Вы его прошли.',
    goal: 'Сыграть 10 000 раздач',
    reward: 'Плашка «Световой год»',
    kind: 'hands',
    threshold: 10_000,
  },

  // --- Сингулярность: легендарные ---
  {
    code: 'collapse',
    title: 'Коллапс',
    tier: 'singularity',
    description: 'Выбить двух соперников в одной раздаче',
    legend: 'Двое ушли в одну секунду. Сверхплотное ядро теперь носит ваше имя.',
    goal: '2 нокаута за одну раздачу',
    reward: 'Жетон «Коллапс»',
    kind: 'multi-knockout',
    threshold: 2,
  },
  {
    code: 'singularity',
    title: 'Сингулярность',
    tier: 'singularity',
    description: 'Винрейт 65% на 2 000 раздачах',
    legend: 'Шестьдесят пять процентов — точка, где привычные законы перестают работать.',
    goal: 'Винрейт 65% на 2 000+ раздачах',
    reward: 'Титул «Сингулярность»',
    kind: 'winrate',
    threshold: 65,
    minHands: 2000,
  },
  {
    code: 'meteor_rain',
    title: 'Метеоритный дождь',
    tier: 'singularity',
    description: 'Пять нокаутов за сутки',
    legend: 'Пять попаданий за один день. Небо сегодня было против них.',
    goal: '5 нокаутов за сутки',
    reward: 'Жетон «Метеорит»',
    kind: 'knockouts-day',
    threshold: 5,
  },
  {
    code: 'dark_matter',
    title: 'Тёмная материя',
    tier: 'singularity',
    description: 'Выбить 100 соперников',
    legend: 'Сто нокаутов. Вас не видно, но всё вокруг движется к вам.',
    goal: 'Выбить 100 игроков',
    reward: 'Титул «Тёмная материя»',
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

/** Текущий прогресс по метрике достижения. */
function progressOf(
  achievement: AchievementDefinition,
  stats: PlayerStats,
  streak: number,
): number {
  switch (achievement.kind) {
    case 'hands':
      return stats.hands;
    case 'win-pot-bb':
      return stats.bestPotBb;
    case 'profit-bb':
      return stats.profitBb;
    case 'streak-days':
      return streak;
    case 'first-win':
      return stats.wins;
    case 'knockouts':
      return stats.knockouts;
    case 'knockout-max-bb':
      return stats.knockoutMaxBb;
    case 'multi-knockout':
      return stats.multiKnockout;
    case 'knockouts-day':
      return stats.knockoutDay;
    case 'winrate':
      // Винрейт считаем только когда набрана дистанция.
      return stats.hands >= (achievement.minHands ?? 0) ? stats.winrate : 0;
    default:
      return 0;
  }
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
    const progress = progressOf(achievement, stats, streak);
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

  // Monster Winrate — не покупка: фишка выдаётся за статистику.
  if (issued.includes('monster_winrate')) {
    await db.update(users).set({ trophy: 'monster' }).where(eq(users.id, userId));
  }

  return issued;
}

export interface AchievementView extends AchievementDefinition {
  awardedAt: Date | null;
  /** Текущий прогресс по метрике. */
  progress: number;
  /** Цель, к которой идёт прогресс. */
  target: number;
  /** Доля игроков с этим достижением, 0..100. */
  rarity: number | null;
}

/** Полный каталог с прогрессом и редкостью — для профиля. */
export async function achievementCatalog(db: Db, userId: string): Promise<AchievementView[]> {
  // Выдаём всё, что игрок уже заслужил: достижения не должны «висеть»
  // с полным прогрессом, если человек давно не сыграл ни одной раздачи.
  await awardAchievements(db, userId);

  const [owned, stats, streak, rarityRows, totalRows] = await Promise.all([
    listAchievements(db, userId),
    collectStats(db, userId),
    playStreakDays(db, userId),
    db.execute(sql`
      select code, count(*)::int as owners
        from achievements
       group by code
    `),
    db.execute(sql`
      select count(distinct user_id)::int as total
        from hand_players
    `),
  ]);

  const ownedMap = new Map(owned.map((row) => [row.code, row]));
  const owners = new Map(
    rowsOf<{ code: string; owners: number }>(rarityRows).map((row) => [
      row.code,
      Number(row.owners),
    ]),
  );
  const total = Number(rowsOf<{ total: number }>(totalRows)[0]?.total ?? 0);

  return ACHIEVEMENTS.map((definition) => ({
    ...definition,
    awardedAt: ownedMap.get(definition.code)?.awardedAt ?? null,
    progress: progressOf(definition, stats, streak),
    target:
      definition.kind === 'winrate'
        ? definition.threshold
        : definition.threshold,
    rarity:
      total > 0 && owners.has(definition.code)
        ? Math.round((Number(owners.get(definition.code)) / total) * 100)
        : 0,
  }));
}

/** ����������, � ������� ������ ��� �� �������: ���������� �����������. */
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

/** �������� ���������� ����������: ����������� �� ������ �����������. */
export async function markAchievementsSeen(db: Db, userId: string): Promise<void> {
  await db.execute(sql`
    update achievements
       set seen = true
     where user_id = ${userId}
       and seen = false
  `);
}
