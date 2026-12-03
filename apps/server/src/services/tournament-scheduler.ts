import { and, inArray, lte } from 'drizzle-orm';
import { getDb } from '../db/client';
import { tournaments } from '../db/schema';
import { startTournamentNow } from './tournament-lifecycle';

/**
 * Автозапуск турниров по времени.
 *
 * Каждые 15 секунд проверяем турниры со статусом `registration`, у которых
 * наступило время старта — и запускаем их. Кнопка в админке остаётся как
 * ручной путь, но штатный сценарий — по расписанию.
 */
export function startTournamentScheduler(): void {
  const tick = async (): Promise<void> => {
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

  void tick();
  setInterval(() => void tick(), 15_000);
}
