import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDb, execSql, queryRows, withTransaction } from './client';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');

interface AppliedRow {
  name: string;
}

function quoteLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Применяет непримененные SQL-миграции по порядку, каждую в отдельной транзакции.
 * Идемпотентна: повторный запуск ничего не делает.
 */
export async function migrate(): Promise<{ applied: string[]; skipped: string[] }> {
  await execSql(`
    create table if not exists schema_migrations (
      name       text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const rows = await queryRows<AppliedRow>('select name from schema_migrations');
  const appliedSet = new Set(rows.map((row) => row.name));

  let files: string[] = [];
  try {
    files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  } catch {
    throw new Error(`Каталог миграций не найден: ${migrationsDir}`);
  }

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    if (appliedSet.has(file)) {
      skipped.push(file);
      continue;
    }

    const sqlText = await readFile(path.join(migrationsDir, file), 'utf8');

    await withTransaction(async (exec) => {
      await exec(sqlText);
      await exec(
        `insert into schema_migrations (name) values (${quoteLiteral(file)})`,
      );
    });

    applied.push(file);
  }

  return { applied, skipped };
}

const invokedDirectly = process.argv[1] ? /migrate\.(ts|js)$/.test(process.argv[1]) : false;

if (invokedDirectly) {
  try {
    const { applied, skipped } = await migrate();
    if (applied.length === 0) {
      console.log(`Миграции: нечего применять (уже применено: ${skipped.length})`);
    } else {
      console.log(`Миграции применены: ${applied.join(', ')}`);
    }
    await closeDb();
    process.exit(0);
  } catch (error) {
    console.error('Ошибка миграции:', error);
    await closeDb().catch(() => undefined);
    process.exit(1);
  }
}
