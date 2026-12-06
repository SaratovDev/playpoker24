/**
 * Сверка кошельков: баланс против суммы проводок.
 *
 * Основной инвариант клуба — «журнал это правда». Скрипт находит игроков,
 * у которых баланс разошёлся с суммой проводок, и умеет выровнять их
 * **без создания фишек**: недостающая разница записывается проводкой
 * `admin_adjustment`, то есть в журнале остаётся след, кто и когда это сделал.
 *
 * Сервер должен быть остановлен: PGlite не мешает второму процессу открыть
 * каталог базы, и два писателя могут её испортить.
 *
 * Запуск: pnpm wallet:audit                    — только показать расхождения
 *         pnpm wallet:audit --fix --yes        — выровнять журнал под балансы
 */
import { sql } from 'drizzle-orm';
import { closeDb, getDb } from '../db/client';
import { assertNoServer } from '../lib/server-lock';
import { getWallet } from '../services/wallet';

/** Сырой SQL возвращает результат по-разному для pg и PGlite — нормализуем. */
function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

interface MismatchRow {
  id: string;
  nickname: string;
  role: string;
  balance: number;
  ledger_sum: number;
}

const shouldFix = process.argv.includes('--fix');
const confirmed = process.argv.includes('--yes');

function diffOf(row: MismatchRow): number {
  // Сколько нужно дописать в журнал, чтобы он сошёлся с балансом.
  return Number(row.balance) - Number(row.ledger_sum);
}

try {
  await assertNoServer('сверка кошельков');

  const db = await getDb();
  const result = await db.execute(sql`
    select u.id,
           u.nickname,
           u.role,
           coalesce(w.balance, 0) as balance,
           coalesce(sum(l.delta), 0) as ledger_sum
      from users u
      left join wallets w on w.user_id = u.id
      left join ledger_entries l on l.user_id = u.id
     group by u.id, u.nickname, u.role, w.balance
    having coalesce(w.balance, 0) <> coalesce(sum(l.delta), 0)
     order by abs(coalesce(w.balance, 0) - coalesce(sum(l.delta), 0)) desc
  `);

  const rows = rowsOf<MismatchRow>(result).map((row) => ({
    ...row,
    balance: Number(row.balance),
    ledger_sum: Number(row.ledger_sum),
  }));

  if (rows.length === 0) {
    console.log('[wallet-audit] расхождений нет: баланс каждого игрока равен сумме проводок');
    process.exit(0);
  }

  console.log(`[wallet-audit] расхождений: ${rows.length}`);
  for (const row of rows) {
    const diff = diffOf(row);
    console.log(
      `  ${row.nickname} (${row.role}): баланс ${row.balance}, журнал ${row.ledger_sum}, ` +
        `разница ${diff > 0 ? '+' : ''}${diff}`,
    );
  }

  if (!shouldFix) {
    console.log('');
    console.log('Это только отчёт. Чтобы выровнять журнал под фактические балансы:');
    console.log('  pnpm wallet:audit --fix --yes');
    process.exit(1);
  }

  if (!confirmed) {
    console.error('');
    console.error('Выравнивание пишет проводки в журнал. Добавьте --yes.');
    process.exit(1);
  }

  console.log('');
  for (const row of rows) {
    const diff = diffOf(row);
    if (diff === 0) continue;

    const walletBefore = await getWallet(db, row.id);
    // Пишем проводку напрямую: applyMovement уменьшил бы уже «правильный» баланс.
    // Баланс не трогаем — он то, что видит игрок; приводим к нему журнал.
    await db.execute(sql`
      insert into ledger_entries (user_id, delta, balance_after, reason, note)
      values (
        ${row.id},
        ${diff},
        ${walletBefore.balance},
        'admin_adjustment',
        ${`выравнивание журнала: баланс ${row.balance}, сумма проводок ${row.ledger_sum}`}
      )
    `);

    console.log(`  ${row.nickname}: дописана проводка ${diff > 0 ? '+' : ''}${diff}`);
  }

  const check = await db.execute(sql`
    select count(*)::int as broken
      from (
        select u.id
          from users u
          left join wallets w on w.user_id = u.id
          left join ledger_entries l on l.user_id = u.id
         group by u.id, w.balance
        having coalesce(w.balance, 0) <> coalesce(sum(l.delta), 0)
      ) t
  `);
  const broken = Number(rowsOf<{ broken: number }>(check)[0]?.broken ?? -1);

  if (broken === 0) {
    console.log('[wallet-audit] готово: журнал сходится с балансами у всех игроков');
  } else {
    console.error(`[wallet-audit] после правки осталось расхождений: ${broken}`);
    process.exitCode = 2;
  }
} catch (error) {
  console.error(`[wallet-audit] ошибка: ${(error as Error).message}`);
  process.exitCode = 1;
} finally {
  await closeDb().catch(() => undefined);
}
