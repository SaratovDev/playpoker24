/**
 * Автотесты денег и рейка.
 *
 * Клуб играет на реальные фишки (1 фишка = 1 ₽), поэтому здесь проверяется
 * не «работает ли кнопка», а то, что нельзя нарушить:
 *
 *  - рейк: 5%, кап 10 ББ, no flop no drop, никогда не больше банка;
 *  - кошелёк: баланс и журнал меняются вместе, из журнала всегда
 *    восстанавливается баланс, в минус уйти нельзя;
 *  - конкурентные списания не могут потратить одни и те же фишки дважды;
 *  - журнал и аудит неизменяемы, отрицательный баланс не пускает БД.
 *
 * Тесты идут на отдельной in-memory PGlite: боевая база не трогается,
 * миграции накатываются с нуля, поэтому тест проверяет и сами миграции.
 *
 * Запуск: pnpm --filter @club/server test:money
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { RAKE_CAP_BB, RAKE_MIN_CHIPS, RAKE_PERCENT, computeRake } from '@club/shared';
import type { Db } from '../db/client';
import * as schema from '../db/schema';
import { ledgerEntries, users, wallets } from '../db/schema';
import { checkInvariant, credit, debit, getWallet, listLedger } from '../services/wallet';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../../migrations');

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];

async function check(name: string, work: () => Promise<void> | void): Promise<void> {
  try {
    await work();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEqual(actual: unknown, expected: unknown, what: string): void {
  if (actual !== expected) throw new Error(`${what}: ожидали ${expected}, получили ${actual}`);
}

/** Сырой SQL возвращает результат по-разному для pg и PGlite — нормализуем. */
function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

/** Код ошибки приложения — чтобы отличить «мало денег» от падения базы. */
function codeOf(error: unknown): string {
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : 'unknown';
}

async function createTestDb(): Promise<{ db: Db; close: () => Promise<void> }> {
  // Без аргумента PGlite держит базу в памяти: полная изоляция и чистое состояние.
  const client = new PGlite();
  await client.waitReady;

  const files = (await readdir(migrationsDir)).filter((file) => file.endsWith('.sql')).sort();
  assert(files.length > 0, `в ${migrationsDir} нет миграций`);

  for (const file of files) {
    const text = await readFile(path.join(migrationsDir, file), 'utf8');
    try {
      await client.exec(text);
    } catch (error) {
      throw new Error(`миграция ${file} не применилась: ${(error as Error).message}`);
    }
  }

  const db = drizzlePglite(client, { schema }) as unknown as Db;
  return { db, close: () => client.close() };
}

let playerSeq = 0;

async function makePlayer(db: Db, nickname?: string): Promise<string> {
  playerSeq += 1;
  const created = await db
    .insert(users)
    .values({ nickname: nickname ?? `Тестовый${playerSeq}`, passwordHash: 'not-a-real-hash' })
    .returning({ id: users.id });

  const id = created[0]!.id;
  await db.insert(wallets).values({ userId: id, balance: 0 });
  return id;
}

// ---------------------------------------------------------------- рейк

await check('рейк берёт 5% от банка', () => {
  assertEqual(RAKE_PERCENT, 5, 'ставка рейка');
  assertEqual(computeRake(100, 2, true), 5, 'рейк с банка 100');
  assertEqual(computeRake(200, 2, true), 10, 'рейк с банка 200');
});

await check('рейк округляется вниз в пользу игрока', () => {
  assertEqual(computeRake(123, 10, true), 6, 'рейк с банка 123');
  assertEqual(computeRake(39, 10, true), 1, 'рейк с банка 39');
});

await check(`кап рейка — ${RAKE_CAP_BB} больших блайндов`, () => {
  assertEqual(RAKE_CAP_BB, 10, 'кап в ББ');
  // Банк 10 000 при ББ 10: 5% = 500, но кап 100.
  assertEqual(computeRake(10_000, 10, true), 100, 'рейк на большом банке');
  // Ровно на границе капа: 2 000 * 5% = 100 — тоже 100.
  assertEqual(computeRake(2_000, 10, true), 100, 'рейк ровно на капе');
  // Кап растёт вместе с лимитом: на ББ 50 потолок 500.
  assertEqual(computeRake(10_000, 50, true), 500, 'кап на высоком лимите');
});

await check('no flop no drop', () => {
  assertEqual(computeRake(500, 10, false), 0, 'рейк без флопа');
  assertEqual(computeRake(500, 10, true) > 0, true, 'рейк после флопа');
});

await check(`минимальный рейк — ${RAKE_MIN_CHIPS} фишка`, () => {
  // 10 * 5% = 0.5 → обрезается до нуля, а не до единицы.
  assertEqual(computeRake(10, 10, true), 0, 'банк ниже порога');
  // 20 * 5% = 1 → ровно порог, рейк есть.
  assertEqual(computeRake(20, 10, true), RAKE_MIN_CHIPS, 'банк на пороге');
});

await check('рейк никогда не больше банка и не ломается на мусоре', () => {
  for (const pot of [0, 1, 19, 20, 500, 10_000, 1_000_000]) {
    const rake = computeRake(pot, 10, true);
    assert(rake >= 0 && rake <= pot, `рейк ${rake} вне [0, ${pot}]`);
  }
  assertEqual(computeRake(Number.NaN, 10, true), 0, 'NaN вместо банка');
  assertEqual(computeRake(100, 0, true), 0, 'нулевой блайнд');
  assertEqual(computeRake(-50, 10, true), 0, 'отрицательный банк');
});

await check('рейк не убывает с ростом банка', () => {
  let previous = 0;
  for (let pot = 0; pot <= 5_000; pot += 10) {
    const rake = computeRake(pot, 10, true);
    assert(rake >= previous, `рейк упал при банке ${pot}: ${rake} < ${previous}`);
    previous = rake;
  }
});

// ---------------------------------------------------------------- кошелёк

const { db, close } = await createTestDb();

await check('начисление создаёт ровно одну проводку', async () => {
  const player = await makePlayer(db);
  const wallet = await credit(db, { userId: player, amount: 500, reason: 'club_purchase' });

  assertEqual(wallet.balance, 500, 'баланс после начисления');
  assertEqual((await getWallet(db, player)).balance, 500, 'баланс из базы');

  const ledger = await listLedger(db, player);
  assertEqual(ledger.length, 1, 'проводок в журнале');
  assertEqual(ledger[0]!.delta, 500, 'сумма проводки');
  assertEqual(ledger[0]!.balanceAfter, 500, 'баланс после проводки');
  assertEqual(ledger[0]!.reason, 'club_purchase', 'причина проводки');
});

await check('списание уменьшает баланс', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 500, reason: 'club_purchase' });
  const wallet = await debit(db, { userId: player, amount: 200, reason: 'buyin' });

  assertEqual(wallet.balance, 300, 'баланс после списания');
});

await check('нельзя списать больше, чем есть', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 300, reason: 'club_purchase' });

  let failed = false;
  try {
    await debit(db, { userId: player, amount: 1_000, reason: 'buyin' });
  } catch (error) {
    failed = true;
    assertEqual(codeOf(error), 'insufficient_funds', 'код ошибки');
  }

  assert(failed, 'списание сверх баланса должно падать');
  assertEqual((await getWallet(db, player)).balance, 300, 'баланс не изменился');
  assertEqual((await listLedger(db, player)).length, 1, 'лишних проводок не появилось');
});

await check('дробная и нулевая сумма отклоняются', async () => {
  const player = await makePlayer(db);

  for (const [amount, expected] of [[1.5, 'invalid_amount'], [0, 'invalid_amount']] as const) {
    let code = 'none';
    try {
      await credit(db, { userId: player, amount, reason: 'admin_adjustment' });
    } catch (error) {
      code = codeOf(error);
    }
    assertEqual(code, expected, `сумма ${amount}`);
  }

  assertEqual((await getWallet(db, player)).balance, 0, 'баланс после отказов');
});

await check('balance_after сходится с бегущим итогом', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 100, reason: 'club_purchase' });
  await credit(db, { userId: player, amount: 250, reason: 'club_purchase' });
  await debit(db, { userId: player, amount: 50, reason: 'buyin' });
  await credit(db, { userId: player, amount: 700, reason: 'cashout' });

  // listLedger отдаёт новые сверху — разворачиваем в хронологию.
  const ledger = (await listLedger(db, player)).reverse();
  let running = 0;
  for (const row of ledger) {
    running += row.delta;
    assertEqual(row.balanceAfter, running, `balance_after проводки #${row.id}`);
  }
  assertEqual(running, 1_000, 'итоговый баланс');
});

await check('инвариант: сумма журнала равна балансу', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 1_000, reason: 'club_purchase' });
  await debit(db, { userId: player, amount: 250, reason: 'buyin' });
  await credit(db, { userId: player, amount: 120, reason: 'cashout' });

  const invariant = await checkInvariant(db, player);
  assertEqual(invariant.balance, invariant.ledgerSum, 'баланс против журнала');
  assert(invariant.ok, 'инвариант должен сходиться');
});

await check('конкурентные списания не тратят фишки дважды', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 250, reason: 'club_purchase' });

  // Пять одновременных списаний по 100 при балансе 250: пройти могут только два.
  const attempts = await Promise.allSettled(
    Array.from({ length: 5 }, () => debit(db, { userId: player, amount: 100, reason: 'buyin' })),
  );

  const successes = attempts.filter((attempt) => attempt.status === 'fulfilled').length;
  const failures = attempts.filter((attempt) => attempt.status === 'rejected');

  assertEqual(successes, 2, 'успешных списаний');
  assertEqual(failures.length, 3, 'отклонённых списаний');
  for (const failure of failures) {
    assertEqual(codeOf((failure as PromiseRejectedResult).reason), 'insufficient_funds', 'код отказа');
  }

  const wallet = await getWallet(db, player);
  assertEqual(wallet.balance, 50, 'баланс после гонки');

  const invariant = await checkInvariant(db, player);
  assert(invariant.ok, `инвариант разошёлся: баланс ${invariant.balance}, журнал ${invariant.ledgerSum}`);
});

await check('закупка и выход возвращают те же фишки', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 1_000, reason: 'club_purchase' });
  await debit(db, { userId: player, amount: 1_000, reason: 'buyin' });
  assertEqual((await getWallet(db, player)).balance, 0, 'баланс в игре');
  await credit(db, { userId: player, amount: 1_000, reason: 'cashout' });

  const invariant = await checkInvariant(db, player);
  assertEqual(invariant.balance, 1_000, 'баланс после выхода');
  assert(invariant.ok, 'инвариант после цикла закупка-выход');
});

await check('журнал защищён от правки и удаления', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 100, reason: 'club_purchase' });
  const entry = (await listLedger(db, player))[0]!;

  const update = await db
    .execute(sql`update ledger_entries set delta = 999 where id = ${entry.id}`)
    .then(() => 'изменение прошло')
    .catch(() => 'запрещено');
  assertEqual(update, 'запрещено', 'UPDATE журнала');

  const remove = await db
    .execute(sql`delete from ledger_entries where id = ${entry.id}`)
    .then(() => 'удаление прошло')
    .catch(() => 'запрещено');
  assertEqual(remove, 'запрещено', 'DELETE журнала');
});

await check('база не принимает отрицательный баланс', async () => {
  const player = await makePlayer(db);

  const result = await db
    .execute(sql`update wallets set balance = -5 where user_id = ${player}`)
    .then(() => 'прошло')
    .catch(() => 'запрещено');
  assertEqual(result, 'запрещено', 'UPDATE в минус');
});

await check('случайная серия операций сохраняет инвариант', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 5_000, reason: 'club_purchase' });

  let seed = 42;
  const random = (): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };

  for (let step = 0; step < 200; step += 1) {
    const amount = 1 + Math.floor(random() * 500);
    const isCredit = random() < 0.45;
    try {
      if (isCredit) {
        await credit(db, { userId: player, amount, reason: 'club_purchase' });
      } else {
        await debit(db, { userId: player, amount, reason: 'buyin' });
      }
    } catch (error) {
      // Единственная допустимая причина отказа — нехватка фишек.
      assertEqual(codeOf(error), 'insufficient_funds', 'неожиданная ошибка операции');
    }
  }

  const invariant = await checkInvariant(db, player);
  assert(invariant.ok, `инвариант разошёлся: баланс ${invariant.balance}, журнал ${invariant.ledgerSum}`);
  assert(invariant.balance >= 0, `баланс ушёл в минус: ${invariant.balance}`);
});

// Сверка всех игроков разом: в базе не должно быть кошелька без проводок или с расхождением.
await check('инвариант держится по всей таблице', async () => {
  const rows = await db.execute(sql`
    select u.id,
           w.balance,
           coalesce(sum(l.delta), 0) as ledger_sum
      from users u
      left join wallets w on w.user_id = u.id
      left join ledger_entries l on l.user_id = u.id
     group by u.id, w.balance
    having coalesce(w.balance, 0) <> coalesce(sum(l.delta), 0)
  `);

    const mismatched = rowsOf<unknown>(rows).length;
  assertEqual(mismatched, 0, 'игроков с расхождением баланса и журнала');
});

await check('на одну раздачу нельзя взять рейк дважды', async () => {
  const rows = await db.execute(sql`
    select indexdef
      from pg_indexes
     where tablename = 'rake_entries'
  `);

    const definitions = rowsOf<{ indexdef: string }>(rows).map((row) => row.indexdef);

  const guard = definitions.find(
    (definition) => /unique/i.test(definition) && /hand_id/i.test(definition),
  );
  assert(Boolean(guard), `нет уникального индекса по hand_id: ${definitions.join(' | ')}`);
});

await check('триггеры append-only на месте', async () => {
  const rows = await db.execute(sql`
    select tgname from pg_trigger where not tgisinternal
  `);

    const names = rowsOf<{ tgname: string }>(rows).map((row) => row.tgname);
  for (const required of ['ledger_entries_append_only', 'hand_events_append_only', 'audit_log_append_only']) {
    assert(names.includes(required), `нет триггера ${required}`);
  }
});

await close();

let failed = 0;
for (const result of results) {
  const mark = result.ok ? 'ok  ' : 'FAIL';
  console.log(`  ${mark} ${result.name}${result.ok ? '' : ` — ${result.detail}`}`);
  if (!result.ok) failed += 1;
}

console.log(`\nИтог: ${results.length - failed}/${results.length} проверок пройдено`);
if (failed > 0) process.exit(1);
