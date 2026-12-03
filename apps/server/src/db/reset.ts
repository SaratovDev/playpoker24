import { rm } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config';
import { closeDb } from './client';

/**
 * Удаление локальной PGlite-базы. Только для разработки.
 * При заданном DATABASE_URL отказывается работать, чтобы случайно не снести прод.
 */
if (config.DATABASE_URL) {
  console.error('DATABASE_URL задан — это не локальная база. Сброс отменён.');
  process.exit(1);
}

const dir = path.resolve(config.PGLITE_DIR);
const cwd = process.cwd();

if (!dir.startsWith(cwd + path.sep) && dir !== cwd) {
  console.error(`Каталог БД вне рабочей папки, отказываюсь удалять: ${dir}`);
  process.exit(1);
}

if (!dir.toLowerCase().includes('pglite')) {
  console.error(`Каталог не похож на базу PGlite, отказываюсь удалять: ${dir}`);
  process.exit(1);
}

await closeDb().catch(() => undefined);
await rm(dir, { recursive: true, force: true });
console.log(`Локальная база удалена: ${dir}`);
