import { and, eq, ne } from 'drizzle-orm';
import type { Db } from '../db/client';
import { pokerTables, tableSeats } from '../db/schema';

/**
 * Набор столов клуба: три профиля, по одному открытому каждого.
 * Когда стол заполняется, клуб открывает ещё один такой же — игроку не
 * нужно ждать, пока освободится место.
 */
export interface TableProfile {
  smallBlind: number;
  bigBlind: number;
  maxSeats: number;
  name: string;
}

/**
 * Профили столов. Порядок важен: сначала 6-max, потом heads-up — так они
 * и показываются в лобби (heads-up всегда ниже).
 */
export const DEFAULT_PROFILES: readonly TableProfile[] = [
  { smallBlind: 1, bigBlind: 2, maxSeats: 6, name: 'Starter' },
  { smallBlind: 5, bigBlind: 10, maxSeats: 6, name: 'Raiser' },
  { smallBlind: 25, bigBlind: 50, maxSeats: 6, name: 'Titan' },
  { smallBlind: 5, bigBlind: 10, maxSeats: 2, name: 'Duel' },
  { smallBlind: 25, bigBlind: 50, maxSeats: 2, name: 'Deadlock' },
];

/** За стол пускают со стеком от 25 до 150 больших блайндов. */
export const BUYIN_MIN_BB = 25;
export const BUYIN_MAX_BB = 150;

function buyinBounds(bigBlind: number): { min: number; max: number } {
  return { min: bigBlind * BUYIN_MIN_BB, max: bigBlind * BUYIN_MAX_BB };
}

/** Создаёт профиль, если такого открытого стола ещё нет. */
export async function ensureProfile(db: Db, profile: TableProfile): Promise<void> {
  const existing = await db
    .select({ id: pokerTables.id })
    .from(pokerTables)
    .where(
      and(
        eq(pokerTables.status, 'open'),
        eq(pokerTables.smallBlind, profile.smallBlind),
        eq(pokerTables.bigBlind, profile.bigBlind),
        eq(pokerTables.maxSeats, profile.maxSeats),
      ),
    )
    .limit(1);

  if (existing.length > 0) return;

  const bounds = buyinBounds(profile.bigBlind);
  await db.insert(pokerTables).values({
    name: profile.name,
    smallBlind: profile.smallBlind,
    bigBlind: profile.bigBlind,
    maxSeats: profile.maxSeats,
    minBuyin: bounds.min,
    maxBuyin: bounds.max,
    status: 'open',
  });
}

/** Гарантирует, что все три профиля столов открыты. */
export async function ensureDefaultTables(db: Db): Promise<void> {
  for (const profile of DEFAULT_PROFILES) {
    await ensureProfile(db, profile);
  }
}

/**
 * Открывает дополнительный стол того же профиля, если все существующие
 * заполнены. Имя получает номер: «NL 5/10 #2».
 */
export async function ensureSpareTable(db: Db, tableId: string): Promise<string | null> {
  const [table] = await db
    .select()
    .from(pokerTables)
    .where(eq(pokerTables.id, tableId))
    .limit(1);

  if (!table) return null;

  const siblings = await db
    .select({ id: pokerTables.id })
    .from(pokerTables)
    .where(
      and(
        eq(pokerTables.status, 'open'),
        eq(pokerTables.smallBlind, table.smallBlind),
        eq(pokerTables.bigBlind, table.bigBlind),
        eq(pokerTables.maxSeats, table.maxSeats),
        ne(pokerTables.id, table.id),
      ),
    );

  for (const sibling of siblings) {
    const seats = await db
      .select({ id: tableSeats.id })
      .from(tableSeats)
      .where(eq(tableSeats.tableId, sibling.id));
    if (seats.length < table.maxSeats) return null;
  }

  const sameProfile = siblings.length + 1;
  const baseName = table.name.replace(/\s#\d+$/, '');
  const [created] = await db
    .insert(pokerTables)
    .values({
      name: `${baseName} #${sameProfile + 1}`,
      smallBlind: table.smallBlind,
      bigBlind: table.bigBlind,
      maxSeats: table.maxSeats,
      minBuyin: table.minBuyin,
      maxBuyin: table.maxBuyin,
      status: 'open',
    })
    .returning({ id: pokerTables.id });

  return created?.id ?? null;
}
