import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Отметка «сервер работает».
 *
 * PGlite 0.6 не мешает второму процессу открыть каталог базы: два процесса
 * на одном каталоге могут испортить данные. Поэтому сервер при старте пишет
 * свой PID в `.data/server.pid`, а скрипты (бэкап, восстановление, сверка
 * кошельков) проверяют отметку и отказываются работать на живой базе.
 *
 * Если сервер упал, файл остаётся, но проверка «жив ли процесс» это ловит —
 * мёртвая отметка не блокирует работу.
 */

const here = path.dirname(fileURLToPath(import.meta.url));

export function serverLockFile(): string {
  return path.resolve(here, '../../.data/server.pid');
}

/** Записать отметку о запуске сервера. */
export async function writeServerLock(): Promise<void> {
  const file = serverLockFile();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${process.pid}|${new Date().toISOString()}`, 'utf8');
}

/** Убрать отметку при штатной остановке. */
export async function clearServerLock(): Promise<void> {
  await rm(serverLockFile(), { force: true }).catch(() => undefined);
}

/** Живой ли процесс из отметки. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM значит, что процесс существует, но принадлежит другому пользователю.
    return (error as { code?: string }).code === 'EPERM';
  }
}

/**
 * Бросить ошибку, если сервер запущен. `operation` — что именно не стали делать,
 * чтобы сообщение было понятным без чтения кода.
 */
export async function assertNoServer(operation: string): Promise<void> {
  const raw = await readFile(serverLockFile(), 'utf8').catch(() => '');
  const pid = Number(raw.split('|')[0]);

  if (!Number.isInteger(pid) || pid <= 0) return;
  if (!isAlive(pid)) {
    // Сервер упал — отметка устарела, мешать не должна.
    await clearServerLock();
    return;
  }

  throw new Error(
    `${operation} нельзя выполнять при запущенном сервере (PID ${pid}). ` +
      'Остановите сервер и повторите, либо выполните действие из админки.',
  );
}
