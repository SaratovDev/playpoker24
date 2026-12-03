import { and, eq, inArray, lte } from 'drizzle-orm';
import { getDb } from '../db/client';
import { pokerTables, tournaments } from '../db/schema';
import { broadcastTable } from '../realtime';
import { startTournamentNow } from './tournament-lifecycle';

/**
 * Жизненный цикл турниров по расписанию:
 *
 * 1. Запуск турниров, у которых наступило время старта.
 * 2. Поддержание столов играющими: даже если за столом нет ни одного
 *    открытого сокета, раздачи идут, а ходы по таймеру закрываются.
 *
 * Второй пункт критичен: игрок может быть офлайн, но его стол обязан
 * жить — он вернётся и увидит, что турнир продолжался.
 */
export function startTournamentScheduler(): void {
  const startDue = async (): Promise<void> => {
    try {
      const db = await getDb();
      const due = await db
        .select()
        .from(tournaments)
        .where(
          and(
            inArray(tournaments.status, ['registration']),
            lte(tournaments.startsAt, new Date()),
          ),
        );

      for (const tournament of due) {
        await startTournamentNow(db, tournament);
      }
    } catch {
      // Следующий тик повторит; одиночный сбой не должен ронять сервер.
    }
  };

  const keepTablesAlive = async (): Promise<void> => {
    try {
      const db = await getDb();
      const running = await db
        .select({ id: tournaments.id })
        .from(tournaments)
        .where(eq(tournaments.status, 'running'));

      if (running.length === 0) return;

      const tables = await db
        .select({ id: pokerTables.id })
        .from(pokerTables)
        .where(
          inArray(
            pokerTables.tournamentId,
            running.map((row) => row.id),
          ),
        );

      // Рассылка запускает автостарт раздачи и таймеры ходов,
      // даже если комната пуста.
      for (const table of tables) {
        await broadcastTable(table.id);
      }
    } catch {
      // Тихо: следующий тик попробует снова.
    }
  };

  void startDue();
  void keepTablesAlive();
  setInterval(() => void startDue(), 15_000);
  setInterval(() => void keepTablesAlive(), 3_000);
}