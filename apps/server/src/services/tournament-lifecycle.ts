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
import { TableRuntime as RuntimeClass } from './table';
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
  breakAfterLevel: number;
  breakSeconds: number;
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
        maxSeats: entries.length <= 6 ? 6 : 9,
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
  const entryCount = await db
    .select({ userId: tournamentEntries.userId })
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournament.id));

  // Один игрок — это не турнир: ждём второго, иначе стол зависнет.
  if (entryCount.length < 2) {
    return { tables: [], level: null };
  }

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
    breakAfterLevel: tournament.breakAfterLevel,
    breakSeconds: tournament.breakSeconds,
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

  // Атомарно забираем завершение: два стола не могут выплатить пул дважды.
  const claim = await db
    .update(tournaments)
    .set({ status: 'finished' })
    .where(and(eq(tournaments.id, tournamentId), eq(tournaments.status, 'running')))
    .returning({ id: tournaments.id });

  if (claim.length === 0) return null;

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
        refType: 'tournament',
        refId: tournamentId,
      });
    }

    places.push({ userId: entry.userId, place, prize });
  }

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

/* ------------------------------------------------------------------------- */
/*  Балансировка столов и финальный стол                                     */
/* ------------------------------------------------------------------------- */

/**
 * Пауза турнира: пока идёт пересадка, новые раздачи не начинаются.
 *
 * Иначе балансировка пытается двигать игроков посреди раздачи. Пауза
 * ставится, когда другой стол ещё доигрывает руку, и снимается, когда все
 * столы свободны.
 */
const pausedTournaments = new Set<string>();

export function isTournamentPaused(tournamentId: string): boolean {
  return pausedTournaments.has(tournamentId);
}

export function clearTournamentPause(tournamentId: string): void {
  pausedTournaments.delete(tournamentId);
}

interface TableSeatRow {
  tableId: string;
  userId: string;
  seatIndex: number;
  stack: number;
}

/**
 * Пересаживает игроков между столами турнира.
 *
 * Правила:
 *   * осталось 6 и меньше игроков — собираем финальный стол на 6 мест;
 *   * за столом остался один игрок — пересаживаем его за другой стол;
 *   * пустые столы закрываем.
 *
 * Вызывается после завершения каждой раздачи. Если какой-то стол ещё играет,
 * ставим паузу и повторим, когда он доиграет.
 */
export async function balanceTournamentTables(db: Db, tournamentId: string): Promise<void> {
  const [tournament] = await db
    .select()
    .from(tournaments)
    .where(eq(tournaments.id, tournamentId))
    .limit(1);

  if (!tournament || tournament.status !== 'running') {
    clearTournamentPause(tournamentId);
    return;
  }

  const entries = await db
    .select({ userId: tournamentEntries.userId, status: tournamentEntries.status })
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournamentId));

  const alive = entries.filter(
    (entry) => entry.status === 'playing' || entry.status === 'registered',
  );

  if (alive.length <= 1) {
    clearTournamentPause(tournamentId);
    return;
  }

  const tables = await db
    .select({ id: pokerTables.id, name: pokerTables.name, maxSeats: pokerTables.maxSeats })
    .from(pokerTables)
    .where(
      and(
        eq(pokerTables.tournamentId, tournamentId),
        eq(pokerTables.status, 'open'),
      ),
    )
    .orderBy(asc(pokerTables.createdAt));

  if (tables.length === 0) return;

  // Ждём, пока все столы доиграют: иначе пересадка сломает раздачу.
  let busy = false;
  for (const table of tables) {
    try {
      const runtime = await RuntimeClass.load(db, table.id);
      if (runtime.isHandInProgress) busy = true;
    } catch {
      // Сломанный стол не должен блокировать пересадку остальных.
    }
  }

  if (busy) {
    pausedTournaments.add(tournamentId);
    return;
  }

  const hadPause = pausedTournaments.has(tournamentId);
  let moved = false;
  const tablesToBroadcast = new Set<string>();

  const seats = await db
    .select({
      tableId: tableSeats.tableId,
      userId: tableSeats.userId,
      seatIndex: tableSeats.seatIndex,
      stack: tableSeats.stack,
    })
    .from(tableSeats)
    .where(inArray(tableSeats.tableId, tables.map((table) => table.id)));

  const seatsByTable = new Map<string, TableSeatRow[]>();
  for (const seat of seats) {
    const list = seatsByTable.get(seat.tableId) ?? [];
    list.push(seat);
    seatsByTable.set(seat.tableId, list);
  }

  const activeTables = tables.filter((table) => (seatsByTable.get(table.id)?.length ?? 0) > 0);

  // Поздняя регистрация: игрок уже в турнире, но мог не найти свободное место
  // посреди раздачи. Сажаем его, как только все столы освободились.
  const seatedIds = new Set(seats.map((seat) => seat.userId));
  const waiting = alive.filter((entry) => !seatedIds.has(entry.userId));

  for (const entry of waiting) {
    for (const [index, table] of tables.entries()) {
      const current = seatsByTable.get(table.id) ?? [];
      if (current.length >= table.maxSeats) continue;

      const taken = new Set(current.map((seat) => seat.seatIndex));
      let seatIndex = 0;
      while (taken.has(seatIndex)) seatIndex += 1;
      if (seatIndex >= table.maxSeats) continue;

      const stack = tournament.startingStack;
      await db.insert(tableSeats).values({
        tableId: table.id,
        seatIndex,
        userId: entry.userId,
        stack,
        status: 'occupied',
      });

      await db
        .insert(tournamentSeats)
        .values({
          tournamentId,
          userId: entry.userId,
          tableNo: index + 1,
          seatNo: seatIndex,
        })
        .onConflictDoNothing();

      current.push({ tableId: table.id, userId: entry.userId, seatIndex, stack });
      seatsByTable.set(table.id, current);
      TableRuntime.forget(table.id);
      tablesToBroadcast.add(table.id);
      moved = true;
      break;
    }
  }

  const tableNumber = new Map<string, number>();
  tables.forEach((table, index) => tableNumber.set(table.id, index + 1));

  const movePlayer = async (
    fromTableId: string,
    toTableId: string,
    seat: TableSeatRow,
    targetSeatIndex: number,
  ): Promise<void> => {
    await db
      .delete(tableSeats)
      .where(
        and(
          eq(tableSeats.tableId, fromTableId),
          eq(tableSeats.userId, seat.userId),
        ),
      );

    await db.insert(tableSeats).values({
      tableId: toTableId,
      seatIndex: targetSeatIndex,
      userId: seat.userId,
      stack: seat.stack,
      status: 'occupied',
    });

    await db
      .update(tournamentSeats)
      .set({ tableNo: tableNumber.get(toTableId) ?? 1, seatNo: targetSeatIndex })
      .where(
        and(
          eq(tournamentSeats.tournamentId, tournamentId),
          eq(tournamentSeats.userId, seat.userId),
        ),
      );

    TableRuntime.forget(fromTableId);
    TableRuntime.forget(toTableId);
    moved = true;
    tablesToBroadcast.add(fromTableId);
    tablesToBroadcast.add(toTableId);
  };

  /** Финальный стол на шесть мест. */
  if (
    alive.length <= 6 &&
    (activeTables.length > 1 ||
      (activeTables.length === 1 && (activeTables[0]?.maxSeats ?? 9) > 6))
  ) {
    const levels = (tournament.blindStructure ?? []) as Array<{
      smallBlind?: number;
      bigBlind?: number;
    }>;
    const level = currentLevel(tournamentId);
    const smallBlind = level?.smallBlind ?? levels[0]?.smallBlind ?? 5;
    const bigBlind = level?.bigBlind ?? levels[0]?.bigBlind ?? 10;

    const [finalTable] = await db
      .insert(pokerTables)
      .values({
        name: `${tournament.name} · Финал`,
        smallBlind,
        bigBlind,
        minBuyin: tournament.startingStack,
        maxBuyin: tournament.startingStack,
        maxSeats: 6,
        status: 'open',
        kind: 'tournament',
        tournamentId,
      })
      .returning({ id: pokerTables.id });

    if (finalTable) {
      const finalTableNo = tables.length + 1;
      tableNumber.set(finalTable.id, finalTableNo);
      const finalSeats: TableSeatRow[] = [];

      // Старые позиции могут конфликтовать по уникальному индексу
      // (tournament, table, seat): финальный стол — новая нумерация.
      await db
        .delete(tournamentSeats)
        .where(eq(tournamentSeats.tournamentId, tournamentId));
      for (const table of activeTables) {
        finalSeats.push(...(seatsByTable.get(table.id) ?? []));
      }

      let seatIndex = 0;
      for (const seat of finalSeats) {
        await movePlayer(seat.tableId, finalTable.id, seat, seatIndex);

        await db
          .insert(tournamentSeats)
          .values({
            tournamentId,
            userId: seat.userId,
            tableNo: finalTableNo,
            seatNo: seatIndex,
          })
          .onConflictDoNothing();

        seatIndex += 1;
      }

      for (const table of activeTables) {
        await db
          .update(pokerTables)
          .set({ status: 'closed' })
          .where(eq(pokerTables.id, table.id));
        TableRuntime.forget(table.id);
        tablesToBroadcast.add(table.id);
      }

      tablesToBroadcast.add(finalTable.id);
    }
  } else {
    // Сводим короткие столы (три игрока и меньше) за стол с местами:
    // турнир не должен тянуть несколько полупустых столов.
    let active = [...activeTables];

    for (const table of [...active].sort(
      (left, right) =>
        (seatsByTable.get(left.id)?.length ?? 0) - (seatsByTable.get(right.id)?.length ?? 0),
    )) {
      if (!active.some((row) => row.id === table.id)) continue;

      const tableSeatsList = seatsByTable.get(table.id) ?? [];
      if (tableSeatsList.length === 0) {
        await db
          .update(pokerTables)
          .set({ status: 'closed' })
          .where(eq(pokerTables.id, table.id));
        TableRuntime.forget(table.id);
        tablesToBroadcast.add(table.id);
        active = active.filter((row) => row.id !== table.id);
        continue;
      }

      if (tableSeatsList.length > 3) continue;

      const target = active
        .filter((row) => row.id !== table.id)
        .map((row) => ({
          table: row,
          free: row.maxSeats - (seatsByTable.get(row.id)?.length ?? 0),
        }))
        .filter((row) => row.free > 0)
        .sort((left, right) => right.free - left.free)[0];

      if (!target) continue;

      let free = target.free;
      for (const seat of [...tableSeatsList]) {
        if (free <= 0) break;
        const taken = new Set(
          (seatsByTable.get(target.table.id) ?? []).map((row) => row.seatIndex),
        );
        let targetSeat = 0;
        while (taken.has(targetSeat)) targetSeat += 1;

        await movePlayer(table.id, target.table.id, seat, targetSeat);
        seatsByTable.set(target.table.id, [
          ...(seatsByTable.get(target.table.id) ?? []),
          { ...seat, tableId: target.table.id, seatIndex: targetSeat },
        ]);
        seatsByTable.set(
          table.id,
          (seatsByTable.get(table.id) ?? []).filter((row) => row.userId !== seat.userId),
        );
        free -= 1;
      }

      if ((seatsByTable.get(table.id)?.length ?? 0) === 0) {
        await db
          .update(pokerTables)
          .set({ status: 'closed' })
          .where(eq(pokerTables.id, table.id));
        TableRuntime.forget(table.id);
        tablesToBroadcast.add(table.id);
        active = active.filter((row) => row.id !== table.id);
      }
    }
  }

  // Закрываем полностью опустевшие столы.
  for (const table of tables) {
    const left = seatsByTable.get(table.id)?.length ?? 0;
    if (left === 0 && !tablesToBroadcast.has(table.id)) {
      await db
        .update(pokerTables)
        .set({ status: 'closed' })
        .where(eq(pokerTables.id, table.id));
      TableRuntime.forget(table.id);
      tablesToBroadcast.add(table.id);
    }
  }

  clearTournamentPause(tournamentId);

  // Если стояла пауза или были пересадки — будим столы, чтобы продолжить игру.
  if (moved || hadPause) {
    for (const tableId of tablesToBroadcast) {
      await broadcastTable(tableId);
    }
  }
}
