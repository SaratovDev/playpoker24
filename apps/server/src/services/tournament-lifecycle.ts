import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  pokerTables,
  tableSeats,
  tournamentEntries,
  tournamentSeats,
  tournaments,
} from '../db/schema';
import { broadcastTable } from '../realtime';
import { currentLevel, startClock, stopClock, type LevelSnapshot } from './tournament-clock';
import { TableRuntime } from './table';
import { credit } from './wallet';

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

  // Максимум 9 за столом, но рассаживаем равномерно: 10 игроков — это
  // 5+5, а не 9+1, иначе второй стол не может начать раздачу.
  const tablesCount = Math.ceil(entries.length / 9);
  const perTable = Math.ceil(entries.length / tablesCount);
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

    // Сбрасываем кеш стола: он мог быть загружен до рассадки,
    // и тогда живые руки не видели игроков.
    TableRuntime.forget(table.id);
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

/** Призовой фонд: бай-ины + ре-энтри + аддоны (все списаны с кошельков). */
export function prizeFund(tournament: {
  buyin: number;
  addonPrice: number;
}, entries: Array<{ reentries: number; addons: number }>): number {
  return entries.reduce(
    (sum, entry) =>
      sum + tournament.buyin * (1 + entry.reentries) + tournament.addonPrice * entry.addons,
    0,
  );
}

/**
 * Выбивает игроков из турнира и расставляет места.
 *
 * Место — по числу оставшихся в игре: выбил пятым из пяти — получаешь 5-е.
 * Несколько выбитых за одну раздачу обрабатываем по очереди, чтобы места
 * не повторялись.
 */
export async function eliminatePlayers(
  db: Db,
  tournamentId: string,
  userIds: readonly string[],
): Promise<Array<{ userId: string; place: number }>> {
  const result: Array<{ userId: string; place: number }> = [];

  for (const userId of userIds) {
    const rows = await db
      .select({ userId: tournamentEntries.userId })
      .from(tournamentEntries)
      .where(
        and(
          eq(tournamentEntries.tournamentId, tournamentId),
          inArray(tournamentEntries.status, ['registered', 'playing']),
        ),
      );

    const place = rows.length;

    await db
      .update(tournamentEntries)
      .set({ status: 'eliminated', place, eliminatedAt: new Date() })
      .where(
        and(
          eq(tournamentEntries.tournamentId, tournamentId),
          eq(tournamentEntries.userId, userId),
        ),
      );

    result.push({ userId, place });
  }

  return result;
}

export interface TournamentFinishResult {
  finished: boolean;
  places: Array<{ userId: string; place: number; prize: number }>;
}

/**
 * Проверяет, закончился ли турнир: если в игре остался один игрок —
 * фиксируем места, выплачиваем призы из призового фонда и закрываем турнир.
 * Идемпотентна: повторный вызов на завершённом турнире ничего не делает.
 */
export async function finishTournamentIfOver(
  db: Db,
  tournamentId: string,
): Promise<TournamentFinishResult | null> {
  const [tournament] = await db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .limit(1);

  if (!tournament || tournament.status === 'finished') return null;
  if (tournament.status !== 'running') return null;

  const entries = await db
    .select()
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournamentId));

  const alive = entries.filter(
    (entry) => entry.status === 'playing' || entry.status === 'registered',
  );

  // Турнир окончен, когда в игре остался один игрок (или ни одного).
  if (alive.length > 1) return null;

  const winner = alive[0];
  if (winner) {
    await db
      .update(tournamentEntries)
      .set({ status: 'paid', place: 1 })
      .where(eq(tournamentEntries.id, winner.id));
  }

  // Пересчитываем места и призы по фактическому фонду.
  const fund = prizeFund(tournament, entries);
  const rake = Math.floor((fund * tournament.rakePercent) / 100);
  const prizePool = fund - rake;
  const payout = (tournament.payoutStructure ?? []) as Array<{
    place: number;
    percent: number;
  }>;

  const fresh = await db
    .select()
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournamentId));

  const places: Array<{ userId: string; place: number; prize: number }> = [];

  for (const entry of fresh) {
    const place = entry.place ?? null;
    if (place === null) continue;

    const share = payout.find((row) => row.place === place);
    const prize = share ? Math.floor((prizePool * share.percent) / 100) : 0;

    await db
      .update(tournamentEntries)
      .set({ prize, status: entry.status === 'playing' ? 'paid' : entry.status })
      .where(eq(tournamentEntries.id, entry.id));

    if (prize > 0) {
      await credit(db, {
        userId: entry.userId,
        amount: prize,
        reason: 'tournament_prize',
        note: `приз за ${place} место · «${tournament.name}»`,
      });
    }

    places.push({ userId: entry.userId, place, prize });
  }

  await db
    .update(tournaments)
    .set({ status: 'finished' })
    .where(eq(tournaments.id, tournamentId));

  stopClock(tournamentId);

  // Столы турнира освобождаем полностью: игра окончена, места не нужны.
  const tables = await db
    .select({ id: pokerTables.id })
    .from(pokerTables)
    .where(eq(pokerTables.tournamentId, tournamentId));

  for (const table of tables) {
    await db.delete(tableSeats).where(eq(tableSeats.tableId, table.id));
    await db
      .update(pokerTables)
      .set({ status: 'closed' })
      .where(eq(pokerTables.id, table.id));
    TableRuntime.forget(table.id);
  }

  return { finished: true, places };
}