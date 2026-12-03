import { eq } from 'drizzle-orm';
import { closeDb, getDb } from '../db/client';
import { pokerTables } from '../db/schema';
import { migrate } from '../db/migrate';
import { TableRuntime } from '../services/table';

/**
 * Готовый стол для проверки на телефоне.
 *   pnpm seed
 *
 * Создаёт один стол NL 5/10 на 6 мест, если такого ещё нет.
 * Дальше: зарегистрируйте два аккаунта, сядьте обоими и нажмите «Начать раздачу».
 */

const NAME = 'NL 5/10';

try {
  await migrate();
  const db = await getDb();

  const existing = await db.select().from(pokerTables).where(eq(pokerTables.name, NAME));

  if (existing.length > 0) {
    console.log(`Стол уже есть: ${NAME} (${existing[0]?.id})`);
  } else {
    const table = await TableRuntime.createTable(db, {
      name: NAME,
      smallBlind: 5,
      bigBlind: 10,
      maxSeats: 6,
    });
    console.log(`Создан стол ${table.name} на ${table.maxSeats} мест (${table.id})`);
    console.log('Бай-ин: от 1000 до 2000 фишек при курсе 1 фишка = 1 ₽');
  }

  await closeDb();
  process.exit(0);
} catch (error) {
  console.error('Не удалось подготовить стол:', error instanceof Error ? error.message : error);
  await closeDb().catch(() => undefined);
  process.exit(1);
}
