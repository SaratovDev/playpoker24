import { and, eq, sql } from 'drizzle-orm';
import { getDb } from '../db/client';
import { botStats, botWallets, users } from '../db/schema';
import {
  BOT_DAILY_CHIPS,
  botLeaderboard,
  claimDailyChips,
  creditBotChips,
  debitBotChips,
  getBotStats,
  getBotWallet,
  recordBotHand,
  saratovDay,
} from '../services/bot-bank';
import { getWallet } from '../services/wallet';

/**
 * Проверки арены «Игра против ИИ»: фейковые фишки, суточное начисление,
 * отдельная статистика и отсутствие влияния на рублёвый кошелёк.
 */

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, details?: string): void {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${details ? ` — ${details}` : ''}`);
  }
}

const db = await getDb();

const nickname = `Arena_${Math.random().toString(36).slice(2, 7)}`;
const inserted = await db
  .insert(users)
  .values({
    nickname,
    passwordHash: 'test',
    role: 'player',
    consentVersion: 'test',
    consentAt: new Date(),
  })
  .returning({ id: users.id });
const userId = inserted[0]!.id;

try {
  // 1. Первое получение: 500 фишек.
  const wallet = await getBotWallet(db, userId);
  check('новичку 500 фейковых фишек', wallet.balance === BOT_DAILY_CHIPS, `баланс: ${wallet.balance}`);
  check('сегодня повторно нельзя', wallet.canClaim === false);

  // 2. Следующий день: +500.
  const yesterday = new Date(Date.now() - 26 * 60 * 60 * 1000);
  await db.update(botWallets).set({ lastClaimAt: yesterday }).where(eq(botWallets.userId, userId));

  const beforeClaim = await getBotWallet(db, userId);
  check('на следующий день можно получить', beforeClaim.canClaim === true);

  const claimed = await claimDailyChips(db, userId);
  check(
    'начислено ещё 500',
    claimed.balance === BOT_DAILY_CHIPS * 2,
    `баланс: ${claimed.balance}`,
  );

  let claimedTwice = false;
  try {
    await claimDailyChips(db, userId);
  } catch {
    claimedTwice = true;
  }
  check('второй раз за день нельзя', claimedTwice);

  // 3. Списание и возврат фейковых фишек.
  await debitBotChips(db, userId, 200);
  const afterDebit = await getBotWallet(db, userId);
  check('списание фейковых', afterDebit.balance === BOT_DAILY_CHIPS * 2 - 200, `${afterDebit.balance}`);

  await creditBotChips(db, userId, 150);
  const afterCredit = await getBotWallet(db, userId);
  check('возврат фейковых', afterCredit.balance === BOT_DAILY_CHIPS * 2 - 50, `${afterCredit.balance}`);

  // 4. Рублёвый кошелёк не тронут.
  const realWallet = await getWallet(db, userId);
  check('рублёвый кошелёк не тронут', realWallet.balance === 0, `баланс: ${realWallet.balance}`);

  // 5. Статистика и лидерборд.
  await recordBotHand(db, userId, 120);
  await recordBotHand(db, userId, -40);
  const stats = await getBotStats(db, userId);
  check('руки посчитаны', stats.hands === 2, `рук: ${stats.hands}`);
  check('победы посчитаны', stats.wins === 1, `побед: ${stats.wins}`);
  check('результат посчитан', stats.net === 80, `net: ${stats.net}`);

  const board = await botLeaderboard(db, 10);
  const mine = board.find((row) => row.userId === userId);
  check('игрок в таблице ИИ', mine !== undefined);
  check('в таблице верный результат', mine?.net === 80, `net: ${mine?.net}`);

  // 6. День по Саратову.
  const day = saratovDay(new Date('2026-12-10T22:30:00.000Z'));
  check('день считается по Саратову', day === '2026-12-11', day);
} finally {
  await db.delete(botStats).where(and(eq(botStats.userId, userId)));
  await db.delete(botWallets).where(and(eq(botWallets.userId, userId)));
  await db.execute(sql`delete from users where id = ${userId}`);
}

console.log(`\nИтог: ${passed}/${passed + failed} проверок пройдено`);
if (failed > 0) process.exit(1);
process.exit(0);
