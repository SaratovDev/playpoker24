import { eq } from 'drizzle-orm';
import { closeDb, getDb } from '../db/client';
import { pokerTables, tableSeats } from '../db/schema';
import { credit } from '../services/wallet';

/**
 * Освобождает места за всеми столами, включая закрытые.
 *   pnpm table:clear
 *
 * Нужно, когда после тестов остались «мёртвые» игроки: они держат места,
 * а на закрытых столах их вообще не видно в лобби.
 *
 * ВАЖНО: PGlite — однопроцессная база. Скрипт работает только при
 * остановленном сервере, иначе база занята и очистка не пройдёт.
 */

try {
  const db = await getDb();

  // Все столы, а не только открытые: на закрытых тоже остаются сиденья.
  const tables = await db.select().from(pokerTables);

  let seatsRemoved = 0;
  let refunded = 0;
  let botsRemoved = 0;

  for (const table of tables) {
    const seats = await db
      .select({
        userId: tableSeats.userId,
        stack: tableSeats.stack,
        isBot: tableSeats.isBot,
      })
      .from(tableSeats)
      .where(eq(tableSeats.tableId, table.id));

    for (const seat of seats) {
      if (seat.isBot) {
        botsRemoved += 1;
      } else if (seat.stack > 0) {
        await credit(db, {
          userId: seat.userId,
          amount: seat.stack,
          reason: 'cashout',
          refType: 'table',
          refId: table.id,
          note: 'освобождение стола',
        });
        refunded += seat.stack;
      }
    }

    if (seats.length > 0) {
      await db.delete(tableSeats).where(eq(tableSeats.tableId, table.id));
      seatsRemoved += seats.length;
    }
  }

  console.log(`Столов обработано: ${tables.length}`);
  console.log(`Мест освобождено: ${seatsRemoved} (из них ботов: ${botsRemoved})`);
  console.log(`Возвращено в кошельки: ${refunded} фишек`);

  await closeDb();
  process.exit(0);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('Не удалось очистить столы:', message);

  if (/PGlite|initialize|lock|busy/i.test(message)) {
    console.error(
      '\nПохоже, сервер запущен и держит базу. Остановите `pnpm dev` и повторите очистку.',
    );
  }

  await closeDb().catch(() => undefined);
  process.exit(1);
}
