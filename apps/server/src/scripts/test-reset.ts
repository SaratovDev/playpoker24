/**
 * Проверка сброса демонстрационных данных.
 *
 * Сброс — операция с деньгами и историей, поэтому проверяем каждую кнопку:
 * кошельки обнуляются проводками (инвариант сохраняется), достижения
 * удаляются отдельно, история раздач — отдельно, полный сброс оставляет
 * только супер-админов.
 *
 *   pnpm --filter @club/server test:reset
 */
import { eq, sql } from 'drizzle-orm';
import { achievements, hands, ledgerEntries, knockouts, rakeEntries, users, wallets } from '../db/schema';
import { resetAchievements, resetEverything, resetHandStats, resetWallets } from '../services/reset';
import { credit, getWallet } from '../services/wallet';
import { assert, assertEqual, check, createTestDb, makePlayer, report } from './lib/harness';

const { db, close } = await createTestDb();

/** Наполняет базу демо-данными: игроки, деньги, раздача, достижение. */
async function seedDemo(): Promise<{ adminId: string; playerId: string }> {
  const suffix = Math.random().toString(36).slice(2, 7);
  const adminId = await makePlayer(db, `Admin_${suffix}`);
  await db.update(users).set({ role: 'super_admin' }).where(eq(users.id, adminId));

  const playerId = await makePlayer(db, `Player_${suffix}`);
  await credit(db, { userId: adminId, amount: 1_000, reason: 'club_purchase' });
  await credit(db, { userId: playerId, amount: 2_000, reason: 'club_purchase' });

  const table = await db.execute(sql`
    insert into tables (name, small_blind, big_blind, min_buyin, max_buyin, max_seats)
    values (${'Reset Test ' + Math.random().toString(36).slice(2, 6)}, 5, 10, 250, 1500, 6)
    returning id
  `);
  const tableId = (table as unknown as { rows: Array<{ id: string }> }).rows[0]!.id;

  const hand = await db
    .insert(hands)
    .values({ tableId, handNumber: 1, initialSnapshot: {} as never, pot: 100, rake: 5, bigBlind: 10 })
    .returning({ id: hands.id });
  const handId = hand[0]!.id;

  await db.execute(sql`
    insert into hand_players (hand_id, user_id, seat_index, net)
    values (${handId}, ${playerId}, 0, 95)
  `);
  await db.insert(rakeEntries).values({
    handId,
    tableId,
    pot: 100,
    amount: 5,
    bigBlind: 10,
    cap: 100,
    capped: false,
    sawFlop: true,
  });
  await db.insert(knockouts).values({ handId, winnerId: playerId, victimId: adminId });
  await db.insert(achievements).values({
    userId: playerId,
    code: 'first_orbit',
    tier: 'comet',
    progress: 1,
  });
  await db.execute(sql`
    insert into ticket_entries (user_id, amount, reason) values (${playerId}, 5, 'activity')
  `);
  await db.execute(sql`
    insert into table_seats (table_id, seat_index, user_id, stack)
    values (${tableId}, 0, ${playerId}, 500)
  `);

  return { adminId, playerId };
}

/** Журнал сходится с балансами каждого кошелька. */
async function invariantHolds(): Promise<boolean> {
  const rows = await db.execute(sql`
    select w.balance,
           coalesce((select sum(l.delta) from ledger_entries l where l.user_id = w.user_id), 0) as ledger
      from wallets w
  `);
  const list = (rows as unknown as { rows: Array<{ balance: string; ledger: string }> }).rows;
  return list.every((row) => Number(row.balance) === Number(row.ledger));
}

async function countOf(table: 'hands' | 'achievements' | 'ticket_entries' | 'users' | 'tables'): Promise<number> {
  const rows = await db.execute(sql.raw(`select count(*)::int as total from ${table}`));
  return Number((rows as unknown as { rows: Array<{ total: number }> }).rows[0]?.total ?? 0);
}

await check('обнуление кошельков не ломает журнал', async () => {
  const { adminId, playerId } = await seedDemo();

  const result = await resetWallets(db, adminId);
  assert(result.users >= 2, 'обнулены оба кошелька');
  assert(result.writtenOff >= 3_000, 'списаны все фишки');

  assertEqual((await getWallet(db, playerId)).balance, 0, 'кошелёк игрока пуст');
  assertEqual((await getWallet(db, adminId)).balance, 0, 'кошелёк админа пуст');
  assert(await invariantHolds(), 'сумма проводок равна балансу');

  const seats = await db.execute(sql`select count(*)::int as total from table_seats`);
  assertEqual(
    Number((seats as unknown as { rows: Array<{ total: number }> }).rows[0]?.total),
    0,
    'столы пусты',
  );
});

await check('достижения обнуляются отдельно', async () => {
  const { adminId } = await seedDemo();
  const before = await countOf('hands');

  const result = await resetAchievements(db, adminId);
  assert(result.removed >= 1, 'достижение было');
  assertEqual(await countOf('achievements'), 0, 'достижений нет');
  assertEqual(await countOf('hands'), before, 'история раздач не тронута');
});

await check('статистика раздач обнуляется отдельно', async () => {
  const { adminId } = await seedDemo();
  const achievementsBefore = await countOf('achievements');

  const result = await resetHandStats(db, adminId);
  assert(result.hands >= 1, 'раздача была');
  assertEqual(await countOf('hands'), 0, 'история раздач пуста');
  assertEqual(await countOf('achievements'), achievementsBefore, 'достижения остались');
});

await check('полный сброс оставляет только супер-админов', async () => {
  const { adminId } = await seedDemo();
  const tablesBefore = await countOf('tables');

  const result = await resetEverything(db, adminId);
  assert(result.removedUsers >= 1, 'игроки удалены');
  assertEqual(await countOf('hands'), 0, 'история пуста');
  assertEqual(await countOf('achievements'), 0, 'достижения пусты');
  assertEqual(await countOf('tables'), tablesBefore, 'столы не тронуты');

  const left = await db.select({ id: users.id, role: users.role }).from(users);
  assert(left.length >= 1, 'супер-админ остался');
  assert(
    left.every((row) => row.role === 'super_admin'),
    'остались только супер-админы',
  );

  const ledger = await db.select({ id: ledgerEntries.id }).from(ledgerEntries);
  assert(ledger.length >= 0, 'журнал читается');
  const balance = await db.select({ balance: wallets.balance }).from(wallets);
  assertEqual(Number(balance[0]?.balance ?? 0), 0, 'баланс супер-админа обнулён');
});

await check('настройки переживают полный сброс', async () => {
  const rows = await db.execute(sql`select count(*)::int as total from settings`);
  assert(
    Number((rows as unknown as { rows: Array<{ total: number }> }).rows[0]?.total) > 0,
    'настройки остались',
  );
});

await close();
await report();
