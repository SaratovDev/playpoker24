import { sql } from 'drizzle-orm';
import { closeDb, getDb } from '../db/client';

/**
 * Убирает из лобби столы, созданные приёмочными прогонами.
 *
 *   pnpm db:clean-test
 *
 * Столы не удаляются (руки и события — append-only), а закрываются:
 * лобби показывает только открытые, история при этом остаётся целой.
 */
const PATTERN = '^(NL|RT|CLI) [0-9]+/[0-9]+ [a-z0-9]{8}$';

try {
  const db = await getDb();
  const result = await db.execute(sql`
    update tables
       set status = 'closed'
     where status = 'open'
       and name ~ ${PATTERN}
    returning id, name
  `);

  const rows = (result as unknown as { rows?: { name: string }[] }).rows ?? [];
  console.log(`Закрыто тестовых столов: ${rows.length}`);

  const left = await db.execute(sql`
    select name from tables where status = 'open' order by name
  `);
  const open = (left as unknown as { rows?: { name: string }[] }).rows ?? [];
  console.log(`Открытых столов осталось: ${open.length}`);
  for (const row of open) console.log(`  ${row.name}`);

  await closeDb();
  process.exit(0);
} catch (error) {
  console.error('Не удалось почистить столы:', error instanceof Error ? error.message : error);
  await closeDb().catch(() => undefined);
  process.exit(1);
}
