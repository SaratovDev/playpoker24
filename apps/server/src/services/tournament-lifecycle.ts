import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  pokerTables,
  tableSeats,
  tournamentEntries,
  tournamentSeats,
  tournaments,
} from '../db/schema';
import { broadcastTable } from '../realtime';
import { currentLevel, startClock, type LevelSnapshot } from './tournament-clock';

/** Строка турнира из БД: только нужные поля. */
export interface TournamentRow {
  id: string;
  name: string;
  status: string;
  buyin: number;
  startingStack: number;
  levelSeconds: number;
  rebuysAllowed: number;
  blindStructure: unknown;
}

/**
 * Рассадка записавшихся по турнирным столам. Если столы уже созданы —
 * ничего не делает, это идемпотентная операция.
 */
export async function prepareTables(
  db: Db,
  tournament: TournamentRow,
): Promise<string[]> {
  const existing = await db
    .select({ id: pokerTables.id })
    .from(pokerTables)
    .where(eq(pokerTables.tournamentId, tournament.id));

  if (existing.length > 0) return existing.map((table) => table.id);

  const entries = await db
    .select({ userId: tournamentEntries.userId })
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournament.id))
    .orderBy(asc(tournamentEntries.registeredAt));

  if (entries.length === 0) return [];

  const levels = (tournament.blindStructure ?? []) as Array<{
    smallBlind?: number;
    bigBlind?: number;
  }>;
  const firstSmall = levels[0]?.smallBlind ?? 5;
  const firstBig = levels[0]?.bigBlind ?? 10;

  const perTable = 9;
  const tablesCount = Math.ceil(entries.length / perTable);
  const created: string[] = [];

  for (let tableNo = 0; tableNo < tablesCount; tableNo += 1) {
    const [table] = await db
      .insert(pokerTables)
      .values({
        name: `${tournament.name} · Стол ${tableNo + 1}`,
        smallBlind: firstSmall,
        bigBlind: firstBig,
        minBuyin: tournament.startingStack,
        maxBuyin: tournament.startingStack,
        maxSeats: perTable,
        status: 'open',
        kind: 'tournament',
        tournamentId: tournament.id,
      })
      .returning({ id: pokerTables.id });

    if (!table) continue;
    created.push(table.id);

    const slice = entries.slice(tableNo * perTable, (tableNo + 1) * perTable);
    for (const [seatNo, entry] of slice.entries()) {
      await db
        .insert(tableSeats)
        .values({
          tableId: table.id,
          seatIndex: seatNo,
          userId: entry.userId,
          status: 'occupied',
          stack: tournament.startingStack,
        })
        .onConflictDoNothing();

      await db
        .insert(tournamentSeats)
        .values({
          tournamentId: tournament.id,
          userId: entry.userId,
          tableNo: tableNo + 1,
          seatNo,
        })
        .onConflictDoNothing();
    }
  }

  return created;
}

/**
 * Полный запуск турнира: рассадка, часы, статусы, рассылка столам.
 * Используется и кнопкой в админке, и автозапуском по времени.
 */
export async function startTournamentNow(
  db: Db,
  tournament: TournamentRow,
): Promise<{ tables: string[]; level: LevelSnapshot | null }> {
  const tables = await prepareTables(db, tournament);

  const levels = (tournament.blindStructure ?? []) as Array<{
    level: number;
    smallBlind: number;
    bigBlind: number;
    ante?: number;
  }>;

  startClock({
    tournamentId: tournament.id,
    levelSeconds: tournament.levelSeconds,
    levels: levels.map((level) => ({
      level: level.level,
      smallBlind: level.smallBlind,
      bigBlind: level.bigBlind,
      ante: level.ante ?? 0,
    })),
    breakAfterLevel: 6,
    breakSeconds: 600,
  });

  await db
    .update(tournaments)
    .set({ status: 'running', clockStartedAt: new Date() })
    .where(eq(tournaments.id, tournament.id));

  await db
    .update(tournamentEntries)
    .set({ status: 'playing' })
    .where(
      and(
        eq(tournamentEntries.tournamentId, tournament.id),
        eq(tournamentEntries.status, 'registered'),
      ),
    );

  for (const tableId of tables) {
    await broadcastTable(tableId);
  }

  return { tables, level: currentLevel(tournament.id) };
}
