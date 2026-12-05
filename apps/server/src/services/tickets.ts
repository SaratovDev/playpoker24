import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { handPlayers, ticketEntries } from '../db/schema';

/** Раздач на один билет активности. */
export const HANDS_PER_TICKET = 50;

export interface TicketSummary {
  balance: number;
  handsPlayed: number;
  toNext: number;
  nextMilestone: number;
  entries: Array<{
    id: string;
    amount: number;
    reason: string;
    note: string | null;
    createdAt: string;
  }>;
}

/** Сколько раздач игрок отыграл всего: основа прогресса к билету. */
export async function countPlayedHands(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(handPlayers)
    .where(eq(handPlayers.userId, userId));

  return Number(row?.value ?? 0);
}

/** Баланс билетов: сумма журнала, как и у фишек. */
export async function getTicketBalance(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ value: sql<number>`coalesce(sum(${ticketEntries.amount}), 0)::int` })
    .from(ticketEntries)
    .where(eq(ticketEntries.userId, userId));

  return Number(row?.value ?? 0);
}

/**
 * Начисляет билеты за пройденные вехи по 50 раздач.
 *
 * Идемпотентна: на каждую веху есть уникальный индекс, поэтому повторный
 * вызов (например, после перезапуска) второй билет не выдаст.
 */
export async function awardActivityTickets(db: Db, userId: string): Promise<number> {
  const hands = await countPlayedHands(db, userId);
  const milestones = Math.floor(hands / HANDS_PER_TICKET);
  if (milestones <= 0) return 0;

  let awarded = 0;
  for (let step = 1; step <= milestones; step += 1) {
    const milestone = step * HANDS_PER_TICKET;
    const inserted = await db
      .insert(ticketEntries)
      .values({
        userId,
        amount: 1,
        reason: 'activity',
        milestone,
        note: `билет за ${milestone} раздач`,
      })
      .onConflictDoNothing()
      .returning({ id: ticketEntries.id });

    if (inserted.length > 0) awarded += 1;
  }

  return awarded;
}

/** Сводка для интерфейса: баланс, прогресс и последние операции. */
export async function getTicketSummary(db: Db, userId: string): Promise<TicketSummary> {
  // Догоняем начисления: заявки за прошлые раздачи тоже должны быть выданы.
  await awardActivityTickets(db, userId);

  const [balance, handsPlayed, entries] = await Promise.all([
    getTicketBalance(db, userId),
    countPlayedHands(db, userId),
    db
      .select({
        id: ticketEntries.id,
        amount: ticketEntries.amount,
        reason: ticketEntries.reason,
        note: ticketEntries.note,
        createdAt: ticketEntries.createdAt,
      })
      .from(ticketEntries)
      .where(eq(ticketEntries.userId, userId))
      .orderBy(desc(ticketEntries.createdAt))
      .limit(10),
  ]);

  const remainder = handsPlayed % HANDS_PER_TICKET;
  const nextMilestone = (Math.floor(handsPlayed / HANDS_PER_TICKET) + 1) * HANDS_PER_TICKET;

  return {
    balance,
    handsPlayed,
    toNext: HANDS_PER_TICKET - remainder,
    nextMilestone,
    entries: entries.map((entry) => ({
      id: entry.id,
      amount: entry.amount,
      reason: entry.reason,
      note: entry.note,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

/** Списание билетов (магазин): не даём уйти в минус. */
export async function spendTickets(
  db: Db,
  userId: string,
  amount: number,
  note: string,
): Promise<{ ok: boolean; balance: number }> {
  const balance = await getTicketBalance(db, userId);
  if (amount <= 0) return { ok: false, balance };
  if (balance < amount) return { ok: false, balance };

  await db.insert(ticketEntries).values({
    userId,
    amount: -amount,
    reason: 'shop',
    note,
  });

  return { ok: true, balance: balance - amount };
}
