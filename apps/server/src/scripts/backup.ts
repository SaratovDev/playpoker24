/**
 * Резервная копия из командной строки.
 *
 * Нужна для ручных снимков перед обновлением. Если сервер запущен,
 * PGlite не даст открыть файл базы — скрипт скажет об этом прямо
 * и предложит снять копию из админки (там она делается внутри сервера).
 *
 * Запуск: pnpm backup          — снять копию и проверить восстановление
 *         pnpm backup --keep 5 — плюс оставить только 5 последних копий
 */
import { config } from '../config';
import { closeDb } from '../db/client';
import { backupDir, listBackups, runBackupCycle } from '../services/backup';
import { assertNoServer } from '../lib/server-lock';

function keepFromArgs(): number | undefined {
  const index = process.argv.indexOf('--keep');
  if (index < 0) return undefined;
  const value = Number(process.argv[index + 1]);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

function formatSize(bytes: number): string {
  if (bytes > 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${Math.round(bytes / 1024)} КБ`;
}

try {
  await assertNoServer('снятие копии');

  console.log(`[backup] каталог: ${backupDir()}`);
  console.log(`[backup] режим базы: ${config.DATABASE_URL ? 'PostgreSQL' : 'PGlite'}`);

  const { record, removed } = await runBackupCycle({ keep: keepFromArgs() });
  const { verification } = record;

  console.log(`[backup] создана: ${record.name} (${formatSize(record.bytes)})`);

  if (verification.ok) {
    const stats = verification.stats;
    console.log(
      `[backup] проверка восстановлением: ок за ${verification.durationMs} мс ` +
        `(игроков ${stats?.users ?? '?'}, кошельков ${stats?.wallets ?? '?'}, ` +
        `проводок ${stats?.ledgerEntries ?? '?'}, расхождений ${stats?.walletMismatches ?? '?'})`,
    );
  } else {
    console.error('[backup] КОПИЯ НЕ ПРОШЛА ПРОВЕРКУ:');
    for (const problem of verification.problems) console.error(`  - ${problem}`);
    process.exitCode = 2;
  }

  if (record.mirrorFile) console.log(`[backup] копия продублирована: ${record.mirrorFile}`);
  if (removed.length > 0) console.log(`[backup] удалены старые: ${removed.join(', ')}`);

  const items = await listBackups();
  console.log(`[backup] всего копий: ${items.length}`);
} catch (error) {
  const message = (error as Error).message;
  console.error(`[backup] не удалось снять копию: ${message}`);

  if (/lock|занят|EBUSY|ELOCKED/i.test(message)) {
    console.error('');
    console.error('Сервер запущен и держит файл базы. Два варианта:');
    console.error('  1. Снять копию из работающего сервера: POST /api/admin/backup (супер-админ).');
    console.error('  2. Остановить сервер и повторить: pnpm backup');
  }

  process.exitCode = 1;
} finally {
  await closeDb().catch(() => undefined);
}
