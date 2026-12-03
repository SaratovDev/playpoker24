import { eq } from 'drizzle-orm';
import { engineSmokeTest } from '@club/engine';
import { RAKE_CAP_BB, RAKE_PERCENT, computeRake } from '@club/shared';
import { closeDb, getDb, queryRows } from '../db/client';
import { migrate } from '../db/migrate';
import * as schema from '../db/schema';

/**
 * Приёмочная проверка Этапа 0.
 * Запуск: pnpm verify
 *
 * Проверяет, что фундамент действительно стоит: миграции применяются,
 * БД отвечает, типизированные запросы работают, append-only защищён
 * на уровне БД, рейк считается, движок поднимает сессию.
 */

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function record(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name} — ${detail}`);
}

const EXPECTED_TABLES = [
  'users',
  'auth_sessions',
  'invites',
  'wallets',
  'ledger_entries',
  'tables',
  'table_seats',
  'hands',
  'hand_events',
  'tournaments',
  'tournament_entries',
  'tournament_seats',
  'audit_log',
  'settings',
  'schema_migrations',
];

async function main(): Promise<void> {
  console.log('\nЭтап 0 — приёмочная проверка\n');

  // 1. Миграции
  try {
    const { applied, skipped } = await migrate();
    record(
      'миграции применяются',
      true,
      applied.length > 0 ? `применено: ${applied.join(', ')}` : `уже применено: ${skipped.length}`,
    );
  } catch (error) {
    record('миграции применяются', false, String(error));
    return;
  }

  // 2. Наличие таблиц
  try {
    const rows = await queryRows<{ table_name: string }>(
      `select table_name from information_schema.tables
       where table_schema = 'public' and table_type = 'BASE TABLE'`,
    );
    const present = new Set(rows.map((row) => row.table_name));
    const missing = EXPECTED_TABLES.filter((table) => !present.has(table));
    record(
      'схема БД на месте',
      missing.length === 0,
      missing.length === 0
        ? `${EXPECTED_TABLES.length} таблиц`
        : `нет таблиц: ${missing.join(', ')}`,
    );
  } catch (error) {
    record('схема БД на месте', false, String(error));
  }

  // 3. Типизированные запросы через drizzle
  let ledgerId: number | undefined;
  try {
    const db = await getDb();
    const nickname = `verify_${Date.now()}`;

    const insertedUsers = await db
      .insert(schema.users)
      .values({ nickname, passwordHash: 'not-a-real-hash' })
      .returning();
    const user = insertedUsers[0];
    if (!user) throw new Error('пользователь не создан');

    const insertedWallets = await db
      .insert(schema.wallets)
      .values({ userId: user.id, balance: 10_000 })
      .returning();
    const wallet = insertedWallets[0];
    if (!wallet) throw new Error('кошелёк не создан');

    const insertedLedger = await db
      .insert(schema.ledgerEntries)
      .values({
        userId: user.id,
        delta: 10_000,
        balanceAfter: wallet.balance,
        reason: 'club_purchase',
        note: 'проверка этапа 0',
      })
      .returning();
    const entry = insertedLedger[0];
    if (!entry) throw new Error('проводка не создана');
    ledgerId = entry.id;

    const readBack = await db
      .select()
      .from(schema.ledgerEntries)
      .where(eq(schema.ledgerEntries.userId, user.id));

    const ok = readBack.length === 1 && readBack[0]?.delta === 10_000;
    record('типизированные запросы', ok, `создан пользователь ${nickname}, прочитана проводка`);
  } catch (error) {
    record('типизированные запросы', false, String(error));
  }

  // 4. Append-only защищён БД, а не только кодом
  if (ledgerId === undefined) {
    record('append-only запрещает update', false, 'нет проводки для проверки');
  } else {
    try {
      await queryRows('update ledger_entries set note = $1 where id = $2', [
        'взлом',
        ledgerId,
      ]);
      record('append-only запрещает update', false, 'UPDATE прошёл — защиты нет');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const blocked = /только на добавление|append-only/i.test(message);
      record(
        'append-only запрещает update',
        blocked,
        blocked ? 'триггер отклонил изменение журнала' : `неожиданная ошибка: ${message}`,
      );
    }
  }

  // 5. Рейк
  try {
    const bigBlind = 10;
    const cases = [
      { pot: 1000, sawFlop: true, expected: 50, label: '1000 при 5% = 50' },
      {
        pot: 5000,
        sawFlop: true,
        expected: RAKE_CAP_BB * bigBlind,
        label: `5000 упирается в кэп ${RAKE_CAP_BB} ББ`,
      },
      { pot: 1000, sawFlop: false, expected: 0, label: 'no flop no drop' },
      { pot: 0, sawFlop: true, expected: 0, label: 'пустой банк' },
    ];

    const failures = cases
      .filter((test) => computeRake(test.pot, bigBlind, test.sawFlop) !== test.expected)
      .map(
        (test) =>
          `${test.label}: получено ${computeRake(test.pot, bigBlind, test.sawFlop)}, ожидалось ${test.expected}`,
      );

    record(
      `рейк ${RAKE_PERCENT}% с кэпом ${RAKE_CAP_BB} ББ`,
      failures.length === 0,
      failures.length === 0 ? `${cases.length} случая сошлись` : failures.join('; '),
    );
  } catch (error) {
    record('рейк', false, String(error));
  }

  // 6. Движок
  try {
    const smoke = engineSmokeTest();
    // Блайнды 5/10 — значит в банке 15, и раздача стартовала.
    const ok =
      smoke.engineVersion.length > 0 &&
      smoke.stage === 'preflop' &&
      smoke.potTotal === 15 &&
      smoke.seats >= 2;
    record(
      'движок поднимает сессию',
      ok,
      `${smoke.engineVersion}, стадия ${smoke.stage}, мест ${smoke.seats}, банк ${smoke.potTotal} (блайнды 5/10)`,
    );
  } catch (error) {
    record('движок поднимает сессию', false, String(error));
  }
}

try {
  await main();
} finally {
  const failed = results.filter((result) => !result.ok);
  console.log(
    `\nИтог: ${results.length - failed.length}/${results.length} проверок пройдено${
      failed.length > 0 ? ' — ЕСТЬ ОШИБКИ' : ''
    }\n`,
  );
  await closeDb().catch(() => undefined);
  process.exit(failed.length > 0 ? 1 : 0);
}
