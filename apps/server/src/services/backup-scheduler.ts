import { config } from '../config';
import { listBackups, runBackupCycle } from './backup';

/**
 * Ежедневные резервные копии.
 *
 * Живут внутри сервера, а не отдельным кроном: PGlite держит файл базы
 * эксклюзивно, и второй процесс её просто не откроет. Плюс так копия снимается
 * на живой базе, без остановки клуба.
 *
 * Расписание: раз в сутки в `BACKUP_HOUR` (по умолчанию 04:00 местного времени).
 * Если копий ещё нет ни одной — первая снимается почти сразу после старта,
 * чтобы клуб не работал без резерва.
 */
export function startBackupScheduler(): () => void {
  if (!config.BACKUP_ENABLED) {
    console.log('[backup] ежедневные копии выключены (BACKUP_ENABLED=false)');
    return () => undefined;
  }

  let timer: NodeJS.Timeout | undefined;
  let stopped = false;

  const log = (message: string): void => console.log(`[backup] ${message}`);

  const runOnce = async (reason: string): Promise<void> => {
    try {
      const { record, removed } = await runBackupCycle();
      const { verification } = record;

      if (verification.ok) {
        const stats = verification.stats;
        log(
          `${reason}: ${record.name} (${Math.round(record.bytes / 1024)} КБ), ` +
            `проверка за ${verification.durationMs} мс — игроков ${stats?.users ?? '?'}, ` +
            `проводок ${stats?.ledgerEntries ?? '?'}, расхождений ${stats?.walletMismatches ?? '?'}`,
        );
      } else {
        console.error(
          `[backup] ${reason}: копия ${record.name} НЕ ПРОШЛА проверку — ${verification.problems.join('; ')}`,
        );
      }

      if (record.mirrorFile) log(`копия продублирована: ${record.mirrorFile}`);
      if (removed.length > 0) log(`удалены старые копии: ${removed.join(', ')}`);
    } catch (error) {
      console.error(`[backup] ${reason}: копия не снята — ${(error as Error).message}`);
    }
  };

  const scheduleIn = (delayMs: number, reason: string): void => {
    timer = setTimeout(() => {
      void (async () => {
        if (stopped) return;
        await runOnce(reason);
        if (stopped) return;
        // Дальше — раз в сутки. Плюс минута, чтобы не попасть в тот же миг.
        scheduleIn(24 * 60 * 60 * 1000 + 60_000, 'ежедневная копия');
      })();
    }, delayMs);

    timer.unref?.();
  };

  const msUntilNextRun = (hour: number, from: Date): number => {
    const next = new Date(from);
    next.setHours(hour, 0, 0, 0);
    if (next.getTime() <= from.getTime()) next.setDate(next.getDate() + 1);
    return next.getTime() - from.getTime();
  };

  void listBackups().then((existing) => {
    if (stopped) return;

    if (existing.length === 0) {
      log('копий ещё нет — сниму первую через 30 секунд');
      scheduleIn(30_000, 'первая копия');
      return;
    }

    const delay = msUntilNextRun(config.BACKUP_HOUR, new Date());
    const hours = Math.round((delay / (60 * 60 * 1000)) * 10) / 10;
    log(
      `копий в архиве: ${existing.length}, следующая через ~${hours} ч ` +
        `(в ${String(config.BACKUP_HOUR).padStart(2, '0')}:00, храним ${config.BACKUP_KEEP})`,
    );
    scheduleIn(delay, 'ежедневная копия');
  });

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
