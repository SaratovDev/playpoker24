/**
 * Обвязка для сценарных тестов сервера.
 *
 * Каждый тест поднимает свою базу в памяти: PGlite без аргументов не пишет
 * на диск, поэтому тесты не видят данные друг друга и не трогают боевую базу.
 * Миграции накатываются с нуля — заодно проверяется, что они применяются.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import type { Db, Driver } from '../../db/client';
import * as schema from '../../db/schema';
import { users, wallets } from '../../db/schema';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../../migrations');

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];

/** Одна проверка: падение внутри превращается в FAIL, а не в остановку набора. */
export async function check(name: string, work: () => Promise<void> | void): Promise<void> {
  try {
    await work();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({
      name,
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function assertEqual(actual: unknown, expected: unknown, what: string): void {
  if (actual !== expected) throw new Error(`${what}: ожидали ${expected}, получили ${actual}`);
}

/** Код ошибки приложения — чтобы отличить «мало денег» от падения базы. */
export function codeOf(error: unknown): string {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : 'unknown';
}

/** Сырой SQL возвращает результат по-разному для pg и PGlite — нормализуем. */
export function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

export interface TestDb {
  db: Db;
  client: PGlite;
  driver: Driver;
  close: () => Promise<void>;
}

/** Чистая база в памяти со всеми миграциями. */
export async function createTestDb(): Promise<TestDb> {
  const client = new PGlite();
  await client.waitReady;

  const files = (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort();
  assert(files.length > 0, `в ${migrationsDir} нет миграций`);

  // Как и настоящий мигратор, ведём учёт применённых файлов: бэкап сверяет
  // их число, значит таблица должна существовать.
  await client.exec(`
    create table if not exists schema_migrations (
      name       text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  for (const file of files) {
    const text = await readFile(path.join(migrationsDir, file), 'utf8');
    try {
      await client.exec(text);
      const escaped = file.replace(/'/g, "''");
      await client.exec(`insert into schema_migrations (name) values ('${escaped}')`);
    } catch (error) {
      throw new Error(`миграция ${file} не применилась: ${(error as Error).message}`);
    }
  }

  const db = drizzlePglite(client, { schema }) as unknown as Db;
  const driver: Driver = { kind: 'pglite', client, dir: 'memory', db };
  return { db, client, driver, close: () => client.close() };
}

let playerSeq = 0;

/** Игрок с пустым кошельком. Фишки в тесте кладём через `credit`. */
export async function makePlayer(db: Db, nickname?: string): Promise<string> {
  playerSeq += 1;
  const created = await db
    .insert(users)
    .values({ nickname: nickname ?? `Тестовый${playerSeq}`, passwordHash: 'not-a-real-hash' })
    .returning({ id: users.id });

  const id = created[0]!.id;
  await db.insert(wallets).values({ userId: id, balance: 0 });
  return id;
}

/** Итог набора: печатает проверки и завершает процесс с кодом 1 при провале. */
export function report(): void {
  let failed = 0;
  for (const result of results) {
    const mark = result.ok ? 'ok  ' : 'FAIL';
    console.log(`  ${mark} ${result.name}${result.ok ? '' : ` — ${result.detail}`}`);
    if (!result.ok) failed += 1;
  }

  console.log(`\nИтог: ${results.length - failed}/${results.length} проверок пройдено`);
  if (failed > 0) process.exit(1);
}
