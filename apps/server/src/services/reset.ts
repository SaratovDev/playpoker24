import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { writeAudit } from './audit';
import { dropAllRuntimes } from './table';

/**
 * Сброс демонстрационных данных.
 *
 * Нужен владельцу клуба: показать заказчику живую статистику, а получив
 * одобрение — обнулить всё при нём и начать регистрировать людей.
 *
 * Правила, которые нельзя нарушать:
 *  - журнал кошельков append-only: балансы обнуляем компенсирующими
 *    проводками, а не правкой истории;
 *  - сброс делается только супер-админом и только с подтверждающей фразой;
 *  - каждый сброс пишется в журнал действий.
 */

export const RESET_CONFIRM = 'СБРОС';

const ZERO_REASON = 'admin_adjustment';
const ZERO_NOTE = 'Обнуление кошельков перед стартом клуба';

/**
 * Обнуляет кошельки: столы освобождаются без возврата, каждому балансу
 * пишется компенсирующая проводка, затем баланс становится нулём.
 */
export async function resetWallets(
  db: Db,
  adminId: string,
): Promise<{ users: number; writtenOff: number }> {
  dropAllRuntimes();

  await db.execute(sql`delete from table_seats`);
  await db.execute(sql`delete from table_waitlist`);

  const rows = await db.execute(sql`
    select user_id, balance::bigint as balance
      from wallets
     where balance <> 0
  `);
  const wallets = (rows as unknown as { rows?: Array<{ user_id: string; balance: string }> }).rows ?? [];

  let writtenOff = 0;
  for (const wallet of wallets) {
    const balance = Number(wallet.balance);
    if (balance === 0) continue;

    writtenOff += balance;
    await db.execute(sql`
      insert into ledger_entries (user_id, delta, balance_after, reason, admin_id, note)
      values (${wallet.user_id}, ${-balance}, 0, ${ZERO_REASON}, ${adminId}, ${ZERO_NOTE})
    `);
  }

  await db.execute(sql`update wallets set balance = 0, updated_at = now()`);

  await writeAudit(db, {
    actorId: adminId,
    action: 'club.reset',
    targetType: 'club',
    targetId: 'wallets',
    payload: { reset: 'wallets', users: wallets.length, writtenOff },
  });

  return { users: wallets.length, writtenOff };
}

/** Сбрасывает статистику достижений: достижения и уведомления о них. */
export async function resetAchievements(
  db: Db,
  adminId: string,
): Promise<{ removed: number }> {
  const rows = await db.execute(sql`select count(*)::int as total from achievements`);
  const removed = Number(
    (rows as unknown as { rows?: Array<{ total: number }> }).rows?.[0]?.total ?? 0,
  );

  await db.execute(sql`delete from achievements`);

  await writeAudit(db, {
    actorId: adminId,
    action: 'club.reset',
    targetType: 'club',
    targetId: 'achievements',
    payload: { reset: 'achievements', removed },
  });

  return { removed };
}

/**
 * Сбрасывает статистику раздач: историю рук, рейк, нокауты и награды недель.
 * Достижения и билеты остаются.
 */
export async function resetHandStats(
  db: Db,
  adminId: string,
): Promise<{ hands: number; rake: number }> {
  dropAllRuntimes();

  const before = await db.execute(sql`
    select (select count(*) from hands)::int as hands,
           (select count(*) from rake_entries)::int as rake
  `);
  const counts = (before as unknown as { rows?: Array<{ hands: number; rake: number }> }).rows?.[0];

  // TRUNCATE не вызывает построчные триггеры append-only: история удаляется
  // осознанно, по команде супер-админа, а не случайной правкой.
  await db.execute(sql`
    truncate table hand_events, rake_entries, knockouts, hand_players, hands, rating_awards, bot_stats
    restart identity cascade
  `);
  await db.execute(sql`delete from table_seats`);
  await db.execute(sql`delete from cup_holders`);

  await writeAudit(db, {
    actorId: adminId,
    action: 'club.reset',
    targetType: 'club',
    targetId: 'hands',
    payload: { reset: 'hands', ...counts },
  });

  return { hands: Number(counts?.hands ?? 0), rake: Number(counts?.rake ?? 0) };
}

/**
 * Полный сброс к состоянию «клуб только открылся»: остаются только
 * супер-админы, настройки, столы и каталог магазина.
 */
export async function resetEverything(
  db: Db,
  adminId: string,
): Promise<{
  removedUsers: number;
  hands: number;
  achievements: number;
  tickets: number;
}> {
  dropAllRuntimes();

  const before = await db.execute(sql`
    select
      (select count(*) from users where role <> 'super_admin')::int as users,
      (select count(*) from hands)::int as hands,
      (select count(*) from achievements)::int as achievements,
      (select count(*) from ticket_entries)::int as tickets
  `);
  const counts = (
    before as unknown as {
      rows?: Array<{ users: number; hands: number; achievements: number; tickets: number }>;
    }
  ).rows?.[0];

  // Историю и игровые данные убираем целиком.
  await db.execute(sql`
    truncate table
      hand_events, rake_entries, knockouts, hand_players, hands,
      rating_awards, achievements, ticket_entries, shop_purchases,
      cup_holders, invites, table_seats, table_waitlist,
      ledger_entries, bot_stats, bot_wallets
    restart identity cascade
  `);

  // Турниры удаляем построчно: у столов есть FK на турниры с ON DELETE CASCADE,
  // а TRUNCATE ... CASCADE снёс бы вместе с ними и кэш-столы клуба.
  await db.execute(sql`delete from tournament_entries`);
  await db.execute(sql`delete from tournament_seats`);
  await db.execute(sql`delete from tournaments`);

  // Игроки уходят каскадом: кошельки, журнал, сессии, билеты.
  await db.execute(sql`delete from users where role <> 'super_admin'`);

  // Себя не удаляем. Журнал уже пуст, поэтому балансы обнуляем напрямую:
  // инвариант «сумма проводок = баланс» остаётся 0 = 0.
  await db.execute(sql`update wallets set balance = 0, updated_at = now()`);

  await writeAudit(db, {
    actorId: adminId,
    action: 'club.reset',
    targetType: 'club',
    targetId: 'everything',
    payload: { reset: 'everything', ...counts },
  });

  return {
    removedUsers: Number(counts?.users ?? 0),
    hands: Number(counts?.hands ?? 0),
    achievements: Number(counts?.achievements ?? 0),
    tickets: Number(counts?.tickets ?? 0),
  };
}
