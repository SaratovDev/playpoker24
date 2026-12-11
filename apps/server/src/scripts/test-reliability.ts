import { and, eq, isNull } from 'drizzle-orm';
import { buildApp } from '../app';
import { closeDb, getDb } from '../db/client';
import { migrate } from '../db/migrate';
import { hands, pokerTables, tableSeats } from '../db/schema';
import { createUserWithRole } from '../services/auth';
import { checkIntegrity, recoverIncompleteHands } from '../services/reliability';
import { TableRuntime } from '../services/table';

/**
 * Надёжность: восстановление после рестарта, нумерация рук, метрики.
 */

process.env.BOTS_ENABLED = 'false';

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string): void {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main(): Promise<void> {
  await migrate();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const password = 'relpass123';

  const players = [];
  for (const label of ['a', 'b']) {
    players.push(
      await createUserWithRole({
        nickname: `r_${label}_${stamp}`,
        password,
        role: 'player',
      }),
    );
  }

  const table = await TableRuntime.createTable(db, {
    name: `Надёжность ${stamp}`,
    smallBlind: 5,
    bigBlind: 10,
    maxSeats: 6,
  });

  for (const [index, player] of players.entries()) {
    await db.insert(tableSeats).values({
      tableId: table.id,
      seatIndex: index,
      userId: player.id,
      stack: 1_000,
      status: 'occupied',
    });
  }

  try {
    // 1. Незакрытая рука после «падения».
    await db.insert(hands).values({
      tableId: table.id,
      handNumber: 1,
      initialSnapshot: {} as never,
      bigBlind: 10,
    });
    await db.insert(hands).values({
      tableId: table.id,
      handNumber: 2,
      initialSnapshot: {} as never,
      bigBlind: 10,
    });
    // Закрытая рука не должна отменяться.
    await db.insert(hands).values({
      tableId: table.id,
      handNumber: 3,
      initialSnapshot: {} as never,
      bigBlind: 10,
      endedAt: new Date(),
    });

    const newHand = await db.insert(hands).values({
      tableId: table.id,
      handNumber: 7,
      initialSnapshot: {} as never,
      bigBlind: 10,
    }).returning({ id: hands.id });

    // 2. Зависшая рука: началась 20 минут назад и не закрыта.
    await db
      .update(hands)
      .set({ startedAt: new Date(Date.now() - 20 * 60_000) })
      .where(eq(hands.id, newHand[0]!.id));

    const before = await checkIntegrity(db);
    check('зависшая рука видна', before.staleHands >= 1, `stale ${before.staleHands}`);

    const recovery = await recoverIncompleteHands(db);
    check('отменены незакрытые руки', recovery.abortedHands >= 3, `отменено ${recovery.abortedHands}`);

    const openRows = await db
      .select({ id: hands.id })
      .from(hands)
      .where(and(eq(hands.tableId, table.id), isNull(hands.endedAt)));
    check('открытых рук не осталось', openRows.length === 0, `открыто ${openRows.length}`);

    const after = await checkIntegrity(db);
    check(
      'восстановление не трогает кошельки',
      after.walletMismatches === before.walletMismatches,
      `было ${before.walletMismatches}, стало ${after.walletMismatches}`,
    );

    const [closed] = await db
      .select({ endedAt: hands.endedAt, abortedAt: hands.abortedAt, reason: hands.abortReason })
      .from(hands)
      .where(eq(hands.id, newHand[0]!.id));
    check(
      'рука закрыта с причиной',
      Boolean(closed?.endedAt) && Boolean(closed?.abortedAt) && closed?.reason === 'server_restart',
      closed?.reason ?? '—',
    );

    // 3. Нумерация продолжается с базы, а не с нуля.
    TableRuntime.forget(table.id);
    const runtime = await TableRuntime.load(db, table.id);
    check('счётчик рук продолжен', runtime.handCounter >= 7, `счётчик ${runtime.handCounter}`);

    // 4. Метрики доступны и содержат ключевые значения.
    const app = await buildApp();
    try {
      const metrics = await app.inject({ method: 'GET', url: '/metrics' });
      check('GET /metrics — 200', metrics.statusCode === 200, `HTTP ${metrics.statusCode}`);
      check(
        'метрики: сервер и база живы',
        metrics.body.includes('club_up 1') && metrics.body.includes('club_db_up 1'),
      );
      check(
        'метрики: есть счётчики целостности',
        /club_wallet_mismatches \d+/.test(metrics.body) && /club_stale_hands \d+/.test(metrics.body),
      );

      const health = await app.inject({ method: 'GET', url: '/health' });
      check('GET /health — 200', health.statusCode === 200, `HTTP ${health.statusCode}`);
    } finally {
      await app.close();
    }
  } finally {
    await db.delete(hands).where(eq(hands.tableId, table.id));
    await db.delete(tableSeats).where(eq(tableSeats.tableId, table.id));
    await db.delete(pokerTables).where(eq(pokerTables.id, table.id));
    for (const player of players) {
      await db.execute(`delete from wallets where user_id = '${player.id}'`);
      await db.execute(`delete from users where id = '${player.id}'`);
    }
    await closeDb();
  }

  console.log(`\nИтог: ${passed}/${passed + failed} проверок пройдено`);
  process.exit(failed > 0 ? 1 : 0);
}

await main();
