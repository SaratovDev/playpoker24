import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';

/**
 * Живые метрики клуба.
 *
 * Всё считается по «горячим» таблицам за короткое окно, поэтому запрос лёгкий
 * и его не страшно дёргать каждые 10 секунд с лобби.
 */

export interface LiveWin {
  nickname: string;
  amount: number;
  table: string;
  /** Сколько секунд назад была раздача. */
  ago: number;
}

export interface LiveMetrics {
  /** Игроки за столами прямо сейчас. */
  seated: number;
  /** Кто-то играл за последние 15 минут. */
  online: number;
  /** Сколько столов открыто / из них с игроками. */
  tables: { open: number; active: number };
  /** Раздачи за сегодня (по Москве) и за последний час. */
  handsToday: number;
  handsLastHour: number;
  /** Рейк за сегодня. */
  rakeToday: number;
  /** Самый большой банк за сегодня. */
  biggestPot: { pot: number; nickname: string | null; table: string | null } | null;
  /** Фишки, которые сейчас стоят на столах. */
  chipsInPlay: number;
  /** Последние выигрыши: бегущая строка «вау» на лобби. */
  recentWins: LiveWin[];
}

function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

export async function liveMetrics(db: Db): Promise<LiveMetrics> {
  const [seats, activity, tables, rakeRows, potRows] = await Promise.all([
    // Кто сидит и с каким стеком.
    db.execute(sql`
      select count(*)::int as seated,
             coalesce(sum(s.stack), 0)::int as chips
        from table_seats s
        join users u on u.id = s.user_id
        join tables t on t.id = s.table_id
       where s.status = 'occupied'
         and coalesce(u.is_bot, false) = false
         and t.is_bot_table = false
    `),

    // Активность: раздачи за сутки, за час и рейк за сутки.
    db.execute(sql`
      select
        count(*) filter (where h.ended_at >= date_trunc('day', now()))::int as hands_today,
        count(*) filter (where h.ended_at >= now() - interval '1 hour')::int as hands_hour,
        count(*) filter (where h.ended_at >= now() - interval '15 minutes')::int as hands_quarter
        from hands h
        join tables t on t.id = h.table_id
       where h.ended_at is not null
         and t.is_bot_table = false
    `),

    db.execute(sql`
      select count(*)::int as open,
             count(*) filter (where exists (
               select 1 from table_seats s
                 join users u on u.id = s.user_id
                where s.table_id = t.id
                  and s.status = 'occupied'
                  and coalesce(u.is_bot, false) = false
             ))::int as active
        from tables t
       where t.status = 'open'
    `),

    db.execute(sql`
      select coalesce(sum(amount), 0)::int as rake
        from rake_entries
       where created_at >= date_trunc('day', now())
    `),

    // Самый большой банк дня и последние выигрыши.
    db.execute(sql`
      with today as (
        select h.id, h.pot, h.ended_at, t.name as table_name
          from hands h
          join tables t on t.id = h.table_id
         where h.ended_at >= date_trunc('day', now())
           and t.is_bot_table = false
      )
      select today.pot,
             today.table_name,
             (
               select u.nickname
                 from hand_players hp
                 join users u on u.id = hp.user_id
                where hp.hand_id = today.id and hp.net > 0
                order by hp.net desc
                limit 1
             ) as nickname
        from today
       order by today.pot desc
       limit 1
    `),
  ]);

  const seatRow = rowsOf<{ seated: number; chips: number }>(seats)[0];
  const activityRow = rowsOf<{ hands_today: number; hands_hour: number; hands_quarter: number }>(
    activity,
  )[0];
  const tableRow = rowsOf<{ open: number; active: number }>(tables)[0];
  const rakeRow = rowsOf<{ rake: number }>(rakeRows)[0];
  const potRow = rowsOf<{ pot: number; table_name: string; nickname: string | null }>(potRows)[0];

  const winsRows = await db.execute(sql`
    select u.nickname,
           hp.net::int as amount,
           t.name as table_name,
           extract(epoch from (now() - h.ended_at))::int as ago
      from hand_players hp
      join hands h on h.id = hp.hand_id
      join users u on u.id = hp.user_id
      join tables t on t.id = h.table_id
     where h.ended_at is not null
       and h.ended_at >= now() - interval '3 hours'
       and hp.net > 0
       and u.role = 'player'
     order by hp.net desc, h.ended_at desc
     limit 6
  `);

  const seated = Number(seatRow?.seated ?? 0);
  const activeSessions = await onlinePlayers(db);

  return {
    seated,
    // Онлайн — большее из «сидят за столами» и «активные сессии за 15 минут».
    online: Math.max(seated, activeSessions),
    tables: { open: Number(tableRow?.open ?? 0), active: Number(tableRow?.active ?? 0) },
    handsToday: Number(activityRow?.hands_today ?? 0),
    handsLastHour: Number(activityRow?.hands_hour ?? 0),
    rakeToday: Number(rakeRow?.rake ?? 0),
    biggestPot:
      potRow && Number(potRow.pot) > 0
        ? {
            pot: Number(potRow.pot),
            nickname: potRow.nickname,
            table: potRow.table_name,
          }
        : null,
    chipsInPlay: Number(seatRow?.chips ?? 0),
    recentWins: rowsOf<{ nickname: string; amount: number; table_name: string; ago: number }>(
      winsRows,
    ).map((row) => ({
      nickname: row.nickname,
      amount: Number(row.amount),
      table: row.table_name,
      ago: Number(row.ago),
    })),
  };
}

/** Люди на связи: активные сессии за последние 15 минут. */
export async function onlinePlayers(db: Db): Promise<number> {
  const result = await db.execute(sql`
    select count(distinct user_id)::int as total
      from auth_sessions
     where revoked_at is null
       and expires_at > now()
       and last_seen_at >= now() - interval '15 minutes'
  `);
  return Number(rowsOf<{ total: number }>(result)[0]?.total ?? 0);
}
