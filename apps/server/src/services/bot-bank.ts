import { desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { botStats, botWallets, users } from '../db/schema';
import { badRequest } from '../lib/errors';

/**
 * Фейковые фишки для игры против ИИ.
 *
 * Отдельный баланс: настоящий кошелёк и журнал проводок не трогаются.
 * Раз в сутки начисляем 500 фишек. День считаем по Саратову (UTC+4),
 * чтобы «сутки» совпадали с клубными.
 */

export const BOT_DAILY_CHIPS = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Календарный день по Саратову: 2026-12-10. */
export function saratovDay(date: Date = new Date()): string {
  return new Date(date.getTime() + 4 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export interface BotWallet {
  balance: number;
  lastClaimAt: Date;
  canClaim: boolean;
}

async function ensureWallet(db: Db, userId: string): Promise<BotWallet> {
  const rows = await db.select().from(botWallets).where(eq(botWallets.userId, userId));
  const row = rows[0];

  if (!row) {
    const inserted = await db
      .insert(botWallets)
      .values({ userId, balance: BOT_DAILY_CHIPS, lastClaimAt: new Date() })
      .returning();
    const created = inserted[0]!;
    return { balance: created.balance, lastClaimAt: created.lastClaimAt, canClaim: false };
  }

  return {
    balance: row.balance,
    lastClaimAt: row.lastClaimAt,
    canClaim: saratovDay(row.lastClaimAt) !== saratovDay(),
  };
}

export async function getBotWallet(db: Db, userId: string): Promise<BotWallet> {
  return ensureWallet(db, userId);
}

/** Раз в сутки: +500 фишек. */
export async function claimDailyChips(db: Db, userId: string): Promise<BotWallet> {
  const wallet = await ensureWallet(db, userId);
  if (!wallet.canClaim) {
    throw badRequest('already_claimed', 'На сегодня фишки уже получены. Заходите завтра');
  }

  const next = wallet.balance + BOT_DAILY_CHIPS;
  await db
    .update(botWallets)
    .set({ balance: next, lastClaimAt: new Date(), updatedAt: new Date() })
    .where(eq(botWallets.userId, userId));

  return { balance: next, lastClaimAt: new Date(), canClaim: false };
}

/** Списать фейковые фишки при посадке за ИИ-стол. */
export async function debitBotChips(db: Db, userId: string, amount: number): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw badRequest('bad_amount', 'Некорректная сумма');
  }

  const wallet = await ensureWallet(db, userId);
  if (wallet.balance < amount) {
    throw badRequest('not_enough_bot_chips', 'Недостаточно фишек для игры с ИИ');
  }

  await db
    .update(botWallets)
    .set({ balance: wallet.balance - amount, updatedAt: new Date() })
    .where(eq(botWallets.userId, userId));
}

/** Вернуть фейковые фишки при выходе из-за ИИ-стола. */
export async function creditBotChips(db: Db, userId: string, amount: number): Promise<void> {
  if (!Number.isFinite(amount) || amount <= 0) return;

  await ensureWallet(db, userId);
  await db
    .update(botWallets)
    .set({ balance: sql`${botWallets.balance} + ${amount}`, updatedAt: new Date() })
    .where(eq(botWallets.userId, userId));
}

export interface BotPlayerStats {
  hands: number;
  wins: number;
  net: number;
}

/** Записать итог раздачи против ИИ. */
export async function recordBotHand(
  db: Db,
  userId: string,
  delta: number,
): Promise<void> {
  const won = delta > 0 ? 1 : 0;
  await db
    .insert(botStats)
    .values({ userId, hands: 1, wins: won, net: delta, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: botStats.userId,
      set: {
        hands: sql`${botStats.hands} + 1`,
        wins: sql`${botStats.wins} + ${won}`,
        net: sql`${botStats.net} + ${delta}`,
        updatedAt: new Date(),
      },
    });
}

export async function getBotStats(db: Db, userId: string): Promise<BotPlayerStats> {
  const rows = await db.select().from(botStats).where(eq(botStats.userId, userId));
  const row = rows[0];
  return { hands: row?.hands ?? 0, wins: row?.wins ?? 0, net: row?.net ?? 0 };
}

export interface BotLeaderRow {
  userId: string;
  nickname: string;
  hands: number;
  wins: number;
  net: number;
}

/** Таблица рейтинга «Игра против ИИ». */
export async function botLeaderboard(db: Db, limit = 50): Promise<BotLeaderRow[]> {
  return db
    .select({
      userId: botStats.userId,
      nickname: users.nickname,
      hands: botStats.hands,
      wins: botStats.wins,
      net: botStats.net,
    })
    .from(botStats)
    .innerJoin(users, eq(users.id, botStats.userId))
    // Боты в bot_stats не попадают (recordBotHand пишет только людей),
    // поэтому фильтруем по числу раздач, а не по флагу is_bot.
    .where(sql`${botStats.hands} > 0`)
    .orderBy(desc(botStats.net), desc(botStats.hands))
    .limit(limit);
}

export { DAY_MS };
