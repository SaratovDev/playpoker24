import { and, eq, isNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { hands } from '../db/schema';

/**
 * Надёжность после рестарта.
 *
 * Состояние раздачи (карты, ставки, банк) живёт в памяти процесса, а стеки
 * пишутся в базу только в конце руки. Если сервер упал посреди раздачи, то:
 *
 *  - в базе остались стеки на момент до раздачи — фишки не потеряны;
 *  - строка `hands` осталась без `ended_at` — её нужно закрыть, иначе история
 *    будет вечно показывать «идёт»;
 *  - номер следующей руки нельзя начинать с нуля — иначе дубли в истории.
 *
 * Поэтому при старте мы не пытаемся доиграть руку, а аккуратно отменяем её:
 * игроки остаются со стеками до раздачи, рука помечается `aborted_at`.
 * Это единственный безопасный вариант без персистентного состояния движка.
 */

export interface RecoveryResult {
  /** Сколько незавершённых рук закрыто. */
  abortedHands: number;
}

export async function recoverIncompleteHands(db: Db): Promise<RecoveryResult> {
  const open = await db
    .select({ id: hands.id, tableId: hands.tableId, handNumber: hands.handNumber })
    .from(hands)
    .where(isNull(hands.endedAt));

  if (open.length === 0) return { abortedHands: 0 };

  const now = new Date();
  await db
    .update(hands)
    .set({
      endedAt: now,
      abortedAt: now,
      abortReason: 'server_restart',
    })
    .where(isNull(hands.endedAt));

  return { abortedHands: open.length };
}

export interface IntegrityReport {
  /** Незавершённые руки старше 15 минут: движок завис или потерял таймер. */
  staleHands: number;
  /** Кошельки, где баланс не равен сумме проводок. Должно быть 0. */
  walletMismatches: number;
  /** Раздачи, отменённые при рестартах (накопительно). */
  abortedHands: number;
}

export async function checkIntegrity(db: Db): Promise<IntegrityReport> {
  const stale = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(hands)
    .where(and(isNull(hands.endedAt), lt(hands.startedAt, new Date(Date.now() - 15 * 60_000))));

  const mismatches = await db.execute(sql`
    select count(*)::int as total
      from (
        select u.id
          from users u
          left join wallets w on w.user_id = u.id
          left join ledger_entries l on l.user_id = u.id
         group by u.id, w.balance
        having coalesce(w.balance, 0) <> coalesce(sum(l.delta), 0)
      ) t
  `);
  const aborted = await db.execute(
    sql`select count(*)::int as total from hands where aborted_at is not null`,
  );

  const mismatchRows = mismatches as unknown as { rows?: Array<{ total: number }> };
  const abortedRows = aborted as unknown as { rows?: Array<{ total: number }> };

  return {
    staleHands: Number(stale[0]?.value ?? 0),
    walletMismatches: Number(mismatchRows.rows?.[0]?.total ?? 0),
    abortedHands: Number(abortedRows.rows?.[0]?.total ?? 0),
  };
}

/**
 * Фоновый контроль: раз в минуту проверяем зависшие руки и расхождение денег.
 * Ничего не «лечит» автоматически, кроме закрытия зависших рук после рестарта,
 * — только пишет громкий лог, чтобы это увидел мониторинг.
 */
export function startReliabilityMonitor(
  getDb: () => Promise<Db>,
  log: (level: 'info' | 'error', message: string, details?: unknown) => void,
): () => void {
  let stopped = false;
  let ticks = 0;

  const tick = async (): Promise<void> => {
    if (stopped) return;
    ticks += 1;
    try {
      const db = await getDb();
      const report = await checkIntegrity(db);

      if (report.walletMismatches > 0) {
        log('error', 'расхождение кошельков и журнала проводок', report);
      }
      if (report.staleHands > 0) {
        log('error', 'зависшие раздачи без ended_at', report);
      }
      if (ticks % 10 === 0) {
        const memory = process.memoryUsage();
        log('info', 'состояние сервера', {
          rssMb: Math.round(memory.rss / 1024 / 1024),
          heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
          uptimeMin: Math.round(process.uptime() / 60),
          ...report,
        });
      }
    } catch (error) {
      log('error', 'проверка надёжности не удалась', {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), 60_000);
  timer.unref?.();

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
