/**
 * Восстановление базы из резервной копии.
 *
 * Порядок: копия сначала проверяется в стороне, затем текущая база
 * переименовывается в `<dir>.before-restore-<время>` (это путь откатa),
 * и только потом копия разворачивается на место. Если что-то не сошлось,
 * прежняя база возвращается автоматически.
 *
 * Сервер обязательно должен быть остановлен: PGlite держит каталог базы
 * эксклюзивно, и скрипт откажется работать на живой базе.
 *
 * Запуск: pnpm restore -- <файл.tgz> --yes
 *         pnpm restore backups/club-2026-12-06_04-00-00.tgz --yes
 */
import { stat } from 'node:fs/promises';
import { closeDb } from '../db/client';
import { backupDir, listBackups, restoreBackup } from '../services/backup';
import { assertNoServer } from '../lib/server-lock';

function formatSize(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${Math.round(bytes / 1024)} КБ`;
}

const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const confirmed = process.argv.includes('--yes');
const target = args[0];

if (!target) {
  console.error('Укажите файл копии: pnpm restore -- backups/club-YYYY-MM-DD_HH-mm-ss.tgz --yes');
  const items = await listBackups();
  if (items.length > 0) {
    console.error('\nДоступные копии:');
    for (const item of items.slice(0, 10)) {
      console.error(`  ${item.name}  ${formatSize(item.bytes)}  ${item.createdAt.toISOString()}`);
    }
  } else {
    console.error(`\nВ каталоге ${backupDir()} копий нет.`);
  }
  console.error('\nДобавьте --yes, чтобы подтвердить замену текущей базы.');
  process.exit(1);
}

if (!confirmed) {
  console.error('Восстановление заменит текущую базу. Добавьте --yes, если это осознанное решение.');
  process.exit(1);
}

const info = await stat(target).catch(() => null);
if (!info?.isFile()) {
  console.error(`Файл не найден: ${target}`);
  process.exit(1);
}

try {
  await assertNoServer('восстановление базы');

  console.log(`[restore] копия: ${target} (${formatSize(info.size)})`);
  console.log('[restore] проверяю копию до замены базы…');

  const { stats, previousDir, warnings } = await restoreBackup(target);

  console.log(`[restore] готово: игроков ${stats.users}, кошельков ${stats.wallets}, ` +
    `проводок ${stats.ledgerEntries}, расхождений ${stats.walletMismatches}`);
  for (const warning of warnings) console.warn(`[restore] внимание: ${warning}`);
  if (previousDir) {
    console.log(`[restore] прежняя база сохранена: ${previousDir}`);
    console.log('[restore] если всё в порядке — её можно удалить вручную');
  }
  console.log('[restore] запустите сервер: pnpm dev:server');
} catch (error) {
  console.error(`[restore] не удалось: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await closeDb().catch(() => undefined);
}
