import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { chmod, copyFile, mkdir, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { config } from '../config';
import { getDb, getDriver, type Db, type Driver } from '../db/client';

/**
 * Резервные копии базы.
 *
 * Клуб играет на реальные фишки, поэтому копия — не «хорошо бы», а условие
 * работы. Главное правило: **копия без проверки восстановления не считается
 * копией**. Каждый снимок сразу разворачивается во временный каталог,
 * открывается как настоящая база и сверяется с исходной по числам и инварианту
 * кошельков. Если сверка не сошлась, копия помечается как битая.
 *
 * Два способа снять копию:
 *
 *  - PGlite — `dumpDataDir('gzip')` даёт tar.gz каталога данных. Развернуть:
 *    распаковать в пустой каталог и открыть PGlite. Работает только из процесса,
 *    который держит базу (второй процесс не откроет файл). Поэтому ежедневный
 *    бэкап живёт внутри сервера, а не отдельным кроном.
 *  - Postgres — `pg_dump --format=custom`. Онлайн, отдельным процессом.
 *
 * Распаковка идёт системным `tar`: он есть и в Windows (bsdtar), и в Linux.
 */

const here = path.dirname(fileURLToPath(import.meta.url));

export interface BackupStats {
  migrations: number;
  users: number;
  wallets: number;
  ledgerEntries: number;
  /** Кошельки, где баланс не равен сумме проводок. Должно быть ноль. */
  walletMismatches: number;
}

export interface BackupVerification {
  ok: boolean;
  /** Что именно сверяли и с чем не сошлось. */
  problems: string[];
  stats: BackupStats | null;
  durationMs: number;
}

export interface BackupRecord {
  file: string;
  name: string;
  bytes: number;
  createdAt: Date;
  driver: 'pglite' | 'pg';
  verification: BackupVerification;
  /** Копия на втором носителе, если `BACKUP_MIRROR_DIR` задан. */
  mirrorFile: string | null;
}

export interface BackupListItem {
  name: string;
  file: string;
  bytes: number;
  createdAt: Date;
}

/** Один запрос со всеми числами, по которым сверяем копию с оригиналом. */
const STATS_SQL = `
  select
    (select count(*) from schema_migrations)::int as migrations,
    (select count(*) from users)::int as users,
    (select count(*) from wallets)::int as wallets,
    (select count(*) from ledger_entries)::int as ledger_entries,
    (select count(*) from (
        select u.id
          from users u
          left join wallets w on w.user_id = u.id
          left join ledger_entries l on l.user_id = u.id
         group by u.id, w.balance
        having coalesce(w.balance, 0) <> coalesce(sum(l.delta), 0)
     ) t)::int as wallet_mismatches
`;

function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

function normalizeStats(row: Record<string, unknown> | undefined): BackupStats {
  return {
    migrations: Number(row?.migrations ?? 0),
    users: Number(row?.users ?? 0),
    wallets: Number(row?.wallets ?? 0),
    ledgerEntries: Number(row?.ledger_entries ?? 0),
    walletMismatches: Number(row?.wallet_mismatches ?? 0),
  };
}

/** Числа живой базы: с ними будем сверять восстановленную копию. */
export async function collectStats(db: Db): Promise<BackupStats> {
  const result = await db.execute(sql.raw(STATS_SQL));
  return normalizeStats(rowsOf<Record<string, unknown>>(result)[0]);
}

/** Каталог копий: по умолчанию `apps/server/backups`. */
export function backupDir(): string {
  // Читаем env на каждом вызове: тесты подменяют каталог уже после старта.
  const configured = process.env.BACKUP_DIR ?? config.BACKUP_DIR;
  return configured ? path.resolve(configured) : path.resolve(here, '../../backups');
}

/**
 * Второй носитель для копий. Пусто — дублирования нет.
 * Настраивается через `BACKUP_MIRROR_DIR` (внешний диск, папка облака).
 */
export function mirrorDir(): string | null {
  const configured = process.env.BACKUP_MIRROR_DIR ?? config.BACKUP_MIRROR_DIR;
  return configured ? path.resolve(configured) : null;
}

function timestamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') +
    `_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}-${ms}`
  );
}

/** Запускает внешнюю команду и ждёт её завершения. */
async function run(
  command: string,
  args: readonly string[],
  options: { allowFailure?: boolean } = {},
): Promise<{ code: number; stderr: string }> {
  const child = spawn(command, args, { windowsHide: true });

  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const [code] = (await once(child, 'close')) as [number];
  if (code !== 0 && !options.allowFailure) {
    throw new Error(`${command} завершился с кодом ${code}: ${stderr.trim().slice(0, 300)}`);
  }
  return { code, stderr };
}

/** Снять копию и вернуть запись о ней. Копия уже проверена восстановлением. */
export async function createBackup(options: {
  db?: Db;
  driver?: Driver;
  keep?: number;
} = {}): Promise<BackupRecord> {
  const db = options.db ?? (await getDb());
  const driver = options.driver ?? (await getDriver());

  const source = await collectStats(db);
  const dir = backupDir();
  // Каталог и файлы копий — только владельцу: внутри пароли, сессии и балансы.
  await mkdir(dir, { recursive: true, mode: 0o700 });

  const createdAt = new Date();
  const name = `club-${timestamp(createdAt)}.${driver.kind === 'pglite' ? 'tgz' : 'dump'}`;
  const file = path.join(dir, name);

  if (driver.kind === 'pglite') {
    const dump = await driver.client.dumpDataDir('gzip');
    const bytes = Buffer.from(await (dump as Blob).arrayBuffer());
    const stream = createWriteStream(file, { mode: 0o600 });
    stream.end(bytes);
    await once(stream, 'finish');
  } else {
    if (!config.DATABASE_URL) throw new Error('нет DATABASE_URL для pg_dump');
    await run('pg_dump', [
      '--format=custom',
      '--no-owner',
      '--no-privileges',
      `--file=${file}`,
      config.DATABASE_URL,
    ]);
  }

  // pg_dump создаёт файл сам; выставляем права после него.
  await chmod(file, 0o600).catch(() => undefined);

  const { size } = await stat(file);
  const verification = await verifyBackup(file, source, driver.kind);

  const keep = options.keep ?? config.BACKUP_KEEP;
  await pruneBackups(keep);

  /**
   * Второй носитель. Копия на том же диске не спасает от смерти диска,
   * поэтому продублированный файл важнее, чем ещё одна копия рядом.
   */
  const mirror = mirrorDir();
  let mirrorFile: string | null = null;
  if (mirror && mirror !== dir) {
    await mkdir(mirror, { recursive: true, mode: 0o700 });
    mirrorFile = path.join(mirror, name);
    await copyFile(file, mirrorFile);
    await chmod(mirrorFile, 0o600).catch(() => undefined);
    await pruneBackups(keep, mirror);
  }

  return {
    file,
    name,
    bytes: size,
    createdAt,
    driver: driver.kind,
    verification,
    mirrorFile,
  };
}

/**
 * Проверка копии: разворачиваем её и открываем как настоящую базу.
 * Сверяем числа и то, что баланс каждого игрока равен сумме его проводок.
 */
export async function verifyBackup(
  file: string,
  expected: BackupStats,
  driverKind: 'pglite' | 'pg',
): Promise<BackupVerification> {
  const startedAt = Date.now();
  const problems: string[] = [];

  if (driverKind === 'pg') {
    try {
      const { code, stderr } = await run('pg_restore', ['--list', file], { allowFailure: true });
      if (code !== 0) problems.push(`pg_restore не читает файл: ${stderr.trim().slice(0, 200)}`);
    } catch (error) {
      problems.push(`pg_restore недоступен: ${(error as Error).message}`);
    }
    return { ok: problems.length === 0, problems, stats: null, durationMs: Date.now() - startedAt };
  }

  const workDir = await mkdtemp(path.join(tmpdir(), 'club-restore-'));
  const target = path.join(workDir, 'data');

  try {
    await mkdir(target, { recursive: true });

    const { code, stderr } = await run('tar', ['-xzf', file, '-C', target], { allowFailure: true });
    if (code !== 0) {
      problems.push(`архив не распаковался: ${stderr.trim().slice(0, 200)}`);
      return { ok: false, problems, stats: null, durationMs: Date.now() - startedAt };
    }

    const restored = new PGlite(target);
    try {
      await restored.waitReady;
      const result = await restored.query<Record<string, unknown>>(STATS_SQL);
      const stats = normalizeStats(result.rows[0]);

      if (stats.migrations !== expected.migrations) {
        problems.push(`миграций ${stats.migrations}, в базе ${expected.migrations}`);
      }
      if (stats.users !== expected.users) {
        problems.push(`игроков ${stats.users}, в базе ${expected.users}`);
      }
      if (stats.wallets !== expected.wallets) {
        problems.push(`кошельков ${stats.wallets}, в базе ${expected.wallets}`);
      }
      if (stats.ledgerEntries !== expected.ledgerEntries) {
        problems.push(`проводок ${stats.ledgerEntries}, в базе ${expected.ledgerEntries}`);
      }
      if (stats.walletMismatches !== 0) {
        problems.push(`расхождений баланса и журнала: ${stats.walletMismatches}`);
      }

      return { ok: problems.length === 0, problems, stats, durationMs: Date.now() - startedAt };
    } finally {
      await restored.close().catch(() => undefined);
    }
  } catch (error) {
    problems.push(`копия не открылась: ${(error as Error).message}`);
    return { ok: false, problems, stats: null, durationMs: Date.now() - startedAt };
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Список копий, свежие сверху. `dir` нужен для второго носителя. */
export async function listBackups(dir: string = backupDir()): Promise<BackupListItem[]> {
  let names: string[] = [];
  try {
    names = (await readdir(dir)).filter((name) => /^club-.*\.(tgz|dump)$/.test(name));
  } catch {
    return [];
  }

  const items: BackupListItem[] = [];
  for (const name of names) {
    const file = path.join(dir, name);
    const info = await stat(file);
    items.push({ name, file, bytes: info.size, createdAt: info.mtime });
  }

  return items.sort((left, right) => right.name.localeCompare(left.name));
}

/** Оставляем только `keep` последних копий: место на диске не бесконечное. */
export async function pruneBackups(keep: number, dir: string = backupDir()): Promise<string[]> {
  const items = await listBackups(dir);
  const extra = items.slice(Math.max(keep, 1));
  const removed: string[] = [];

  for (const item of extra) {
    await rm(item.file, { force: true }).catch(() => undefined);
    removed.push(item.name);
  }
  return removed;
}

/**
 * Полный цикл: снять копию, проверить, почистить старые.
 * Возвращает запись вместе со списком удалённых файлов.
 */
export async function runBackupCycle(options: {
  db?: Db;
  driver?: Driver;
  keep?: number;
} = {}): Promise<{ record: BackupRecord; removed: string[] }> {
  const before = await listBackups();
  const record = await createBackup(options);
  const after = await listBackups();
  const removed = before
    .map((item) => item.name)
    .filter((name) => !after.some((item) => item.name === name));

  return { record, removed };
}

export interface RestoreResult {
  stats: BackupStats;
  /** Куда переехала прежняя база. null — восстанавливали в пустой каталог. */
  previousDir: string | null;
  /** Что не так с копией. Восстановление не блокирует — только предупреждает. */
  warnings: string[];
}

/**
 * Восстановление из копии.
 *
 * Порядок намеренно «сначала проверить, потом трогать»:
 *  1. копия сначала разворачивается в стороне и проверяется;
 *  2. текущий каталог базы проверяется на блокировку (сервер должен быть остановлен);
 *  3. прежняя база переименовывается в `<dir>.before-restore-<время>` — это откат;
 *  4. копия разворачивается на место и снова проверяется;
 *  5. если проверка не прошла — прежняя база возвращается на место.
 */
export async function restoreBackup(
  file: string,
  options: { targetDir?: string } = {},
): Promise<RestoreResult> {
  if (!file.endsWith('.tgz')) {
    throw new Error('восстановление поддерживает только копии PGlite (.tgz)');
  }

  const target = options.targetDir ?? path.resolve(config.PGLITE_DIR);

  // 1. Проверяем архив до любых изменений: он должен открываться как база.
  const probeDir = await mkdtemp(path.join(tmpdir(), 'club-restore-probe-'));
  let archiveStats: BackupStats;
  try {
    await run('tar', ['-xzf', file, '-C', probeDir]);
    const probe = new PGlite(probeDir);
    try {
      await probe.waitReady;
      const result = await probe.query<Record<string, unknown>>(STATS_SQL);
      archiveStats = normalizeStats(result.rows[0]);
    } finally {
      await probe.close().catch(() => undefined);
    }
  } finally {
    await rm(probeDir, { recursive: true, force: true }).catch(() => undefined);
  }

  /**
   * Расхождения в кошельках — не повод отказывать в восстановлении: копию
   * достают именно тогда, когда в базе что-то сломалось. Предупреждаем
   * и продолжаем, чтобы клуб можно было поднять, а потом починить сверкой.
   */
  const warnings: string[] = [];
  if (archiveStats.walletMismatches !== 0) {
    warnings.push(
      `в копии ${archiveStats.walletMismatches} кошельков расходятся с журналом — после запуска выполните pnpm wallet:audit`,
    );
  }

  // 2. Каталог базы не должен быть занят работающим сервером.
  const exists = await stat(target).then(
    (info) => info.isDirectory(),
    () => false,
  );

  let previousDir: string | null = null;
  if (exists) {
    const probe = new PGlite(target);
    try {
      await probe.waitReady;
    } catch {
      throw new Error(
        `каталог ${target} занят: остановите сервер и повторите восстановление`,
      );
    } finally {
      await probe.close().catch(() => undefined);
    }

    // 3. Прежнюю базу убираем в сторону, но не удаляем: это путь откатa.
    previousDir = `${target}.before-restore-${timestamp(new Date())}`;
    await rename(target, previousDir);
  }

  // 4. Разворачиваем копию на место.
  try {
    await mkdir(target, { recursive: true });
    await run('tar', ['-xzf', file, '-C', target]);

    const restored = new PGlite(target);
    let stats: BackupStats;
    try {
      await restored.waitReady;
      const result = await restored.query<Record<string, unknown>>(STATS_SQL);
      stats = normalizeStats(result.rows[0]);
    } finally {
      await restored.close().catch(() => undefined);
    }

    if (stats.walletMismatches !== 0 && warnings.length === 0) {
      warnings.push(
        `после развёртывания ${stats.walletMismatches} кошельков расходятся с журналом — выполните pnpm wallet:audit`,
      );
    }

    return { stats, previousDir, warnings };
  } catch (error) {
    // 5. Откат: возвращаем прежнюю базу на место.
    await rm(target, { recursive: true, force: true }).catch(() => undefined);
    if (previousDir) {
      await rename(previousDir, target).catch(() => undefined);
    }
    throw error;
  }
}

