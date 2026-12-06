import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { Pool } from 'pg';
import { config } from '../config';
import { assertNoServer } from '../lib/server-lock';
import * as schema from './schema';

/**
 * Доступ к БД.
 *
 * Если задан DATABASE_URL — реальный PostgreSQL (прод, VPS).
 * Иначе — локальный PGlite: настоящий Postgres, скомпилированный в WASM,
 * без Docker и без установки. SQL и запросы одинаковые.
 */

export type Db = NodePgDatabase<typeof schema>;

export type Driver =
  | { readonly kind: 'pg'; readonly pool: Pool; readonly db: Db }
  | { readonly kind: 'pglite'; readonly client: PGlite; readonly dir: string; readonly db: Db };

let driverPromise: Promise<Driver> | undefined;

async function createDriver(): Promise<Driver> {
  if (config.DATABASE_URL) {
    const pool = new Pool({ connectionString: config.DATABASE_URL, max: 10 });
    const db = drizzlePg(pool, { schema });
    return { kind: 'pg', pool, db };
  }

  const dir = path.resolve(config.PGLITE_DIR);

  /**
   * PGlite не блокирует каталог данных между процессами: два писателя
   * теряют обновления (был случай с двойной проводкой на одно начисление).
   * Поэтому второй процесс к базе не пускаем.
   */
  await assertNoServer('открытие базы PGlite');

  await mkdir(dir, { recursive: true });

  /**
   * PGlite держит файловую блокировку. При перезапуске в watch-режиме
   * предыдущий процесс может не успеть её отпустить — пробуем несколько раз,
   * иначе сервер падает на старте.
   */
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      const client = new PGlite(dir);
      await client.waitReady;
      const db = drizzlePglite(client, { schema }) as unknown as Db;
      return { kind: 'pglite', client, dir, db };
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('PGlite не запустилась');
}

export function getDriver(): Promise<Driver> {
  driverPromise ??= createDriver();
  return driverPromise;
}

export async function getDb(): Promise<Db> {
  const driver = await getDriver();
  return driver.db;
}

/** Выполнить SQL без параметров (DDL, многострочные скрипты). */
export async function execSql(text: string): Promise<void> {
  const driver = await getDriver();
  if (driver.kind === 'pg') {
    await driver.pool.query(text);
    return;
  }
  await driver.client.exec(text);
}

export async function queryRows<T>(text: string, params?: unknown[]): Promise<T[]> {
  const driver = await getDriver();
  if (driver.kind === 'pg') {
    const result = await driver.pool.query(text, params as never);
    return result.rows as T[];
  }
  const result = await driver.client.query(text, params as never);
  return result.rows as T[];
}

/**
 * Транзакция на одном соединении. Для миграций и денежных операций:
 * PGlite однопоточный, у pg соединение берётся из пула на всё время работы.
 */
export async function withTransaction<T>(
  work: (exec: (sqlText: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  const driver = await getDriver();

  if (driver.kind === 'pg') {
    const client = await driver.pool.connect();
    try {
      await client.query('begin');
      const result = await work(async (sqlText) => {
        await client.query(sqlText);
      });
      await client.query('commit');
      return result;
    } catch (error) {
      await client.query('rollback').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  await driver.client.exec('begin');
  try {
    const result = await work(async (sqlText) => {
      await driver.client.exec(sqlText);
    });
    await driver.client.exec('commit');
    return result;
  } catch (error) {
    await driver.client.exec('rollback').catch(() => undefined);
    throw error;
  }
}

export async function closeDb(): Promise<void> {
  const driver = await driverPromise;
  if (!driver) return;
  driverPromise = undefined;
  if (driver.kind === 'pg') {
    await driver.pool.end();
    return;
  }
  await driver.client.close();
}
