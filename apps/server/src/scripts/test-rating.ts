/**
 * Автотесты недельного рейтинга.
 *
 * Проверяется математика, а не игра: руки кладём прямо в базу, как будто они
 * уже сыграны. Это позволяет точно задать профит, винрейт и нокауты и
 * убедиться, что места, призы, билеты и титулы считаются по правилам клуба.
 *
 * Запуск: pnpm --filter @club/server test:rating
 */
import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { handPlayers, hands, knockouts, rakeEntries, ticketEntries } from '../db/schema';
import { TableRuntime } from '../services/table';
import { credit, getWallet } from '../services/wallet';
import { setWeekAnchor } from '../services/rating-weeks';
import { awardAchievements } from '../services/achievements';
import {
  MIN_HANDS_FOR_RATING,
  awardWeek,
  buildWeeks,
  computeRating,
  splitPrizePool,
  ticketsForPlace,
} from '../services/rating';
import { assert, assertEqual, check, createTestDb, makePlayer, report, rowsOf } from './lib/harness';

const { db, close } = await createTestDb();

const table = await TableRuntime.createTable(db, {
  name: 'Рейтинг',
  smallBlind: 5,
  bigBlind: 10,
  maxSeats: 6,
});

/** Сыгранная рука: кладём итог игроков и рейк одной записью. */
async function playHand(
  index: number,
  endedAt: Date,
  results: Array<{ userId: string; net: number }>,
  rake: number,
): Promise<string> {
  const inserted = await db
    .insert(hands)
    .values({
      tableId: table.id,
      handNumber: index,
      initialSnapshot: {} as never,
      engineState: {} as never,
      startedAt: new Date(endedAt.getTime() - 60_000),
      endedAt,
      pot: results.reduce((sum, row) => sum + Math.max(0, row.net), 0),
      rake,
      bigBlind: 10,
    })
    .returning({ id: hands.id });

  const handId = inserted[0]!.id;

  await db.insert(handPlayers).values(
    results.map((row, seat) => ({
      handId,
      userId: row.userId,
      seatIndex: seat,
      net: row.net,
      holeCards: null as never,
      revealed: false,
    })),
  );

  if (rake > 0) {
    await db.insert(rakeEntries).values({
      handId,
      tableId: table.id,
      pot: 100,
      amount: rake,
      bigBlind: 10,
      cap: 100,
      capped: false,
      sawFlop: true,
      // Явная дата: иначе тест зависит от системных часов и «переезжает»
      // в другую неделю ровно в полночь.
      createdAt: endOfWeek,
    });
  }

  return handId;
}

// Прошлая неделя: считаем рейтинг «вчерашним» now, чтобы недели были закрыты.
const anchor = new Date('2026-11-30T00:00:00+03:00');
const weekOneEnd = new Date('2026-12-07T00:00:00+03:00');
const now = new Date('2026-12-08T12:00:00+03:00');
await setWeekAnchor(db, anchor);

const alice = await makePlayer(db, 'Алиса');
const bob = await makePlayer(db, 'Боб');
const carl = await makePlayer(db, 'Карл');
const dina = await makePlayer(db, 'Дина');

const endOfWeek = new Date('2026-12-05T20:00:00+03:00');

await check('профит, раздачи и винрейт считаются по рукам', async () => {
  await playHand(1, endOfWeek, [{ userId: alice, net: 300 }, { userId: bob, net: -300 }], 15);
  await playHand(2, endOfWeek, [{ userId: alice, net: 200 }, { userId: bob, net: -200 }], 10);
  await playHand(3, endOfWeek, [{ userId: bob, net: 100 }, { userId: alice, net: -100 }], 5);

  const rating = await computeRating(db, { period: 1, now, minHands: 1 });
  const row = rating.rows.find((entry) => entry.userId === alice);

  assert(row, 'Алиса должна быть в таблице');
  assertEqual(row.hands, 3, 'раздач у Алисы');
  assertEqual(row.profit, 400, 'профит Алисы');
  assertEqual(row.wins, 2, 'выигранных раздач');
  assertEqual(Math.round(row.winrate * 100), 67, 'винрейт, %');
});

await check('порог раздач отсекает случайных лидеров', async () => {
  // У всех меньше порога — мест нет.
  const withoutQualification = await computeRating(db, { period: 1, now });
  assertEqual(MIN_HANDS_FOR_RATING, 100, 'порог раздач');
  assert(
    withoutQualification.rows.every((row) => row.place === null),
    'без 100 раздач мест быть не должно',
  );
  assertEqual(withoutQualification.titles.length, 0, 'титулы тоже без порога не выдаются');
});

await check('места и билеты: 4–6 по 15, 7–9 по 10, дальше по 5', () => {
  assertEqual(ticketsForPlace(1), 0, 'первое место — фишки');
  assertEqual(ticketsForPlace(3), 0, 'третье место — фишки');
  assertEqual(ticketsForPlace(4), 15, 'четвёртое место');
  assertEqual(ticketsForPlace(6), 15, 'шестое место');
  assertEqual(ticketsForPlace(7), 10, 'седьмое место');
  assertEqual(ticketsForPlace(9), 10, 'девятое место');
  assertEqual(ticketsForPlace(10), 5, 'десятое место');
});

await check('призовой фонд: 10% рейка, деление 50/30/20 без потерь', async () => {
  const rating = await computeRating(db, { period: 1, now, minHands: 1 });
  const rake = 15 + 10 + 5;
  assert(rating.prize, 'для недели приз должен считаться');
  assertEqual(rating.prize!.rake, rake, 'рейк недели');
  assertEqual(rating.prize!.pool, Math.floor(rake * 0.1), 'фонд — 10% рейка');

  const pool = 333;
  const [first, second, third] = splitPrizePool(pool);
  assertEqual(first + second + third, pool, 'сумма частей равна фонду');
  assertEqual(first, 166, 'первое место — половина');
  assertEqual(second, 99, 'второе — 30%');
  assertEqual(third, 68, 'третье — остаток');
});

await check('недели нумеруются от точки отсчёта', () => {
  const weeks = buildWeeks(anchor, now);
  assertEqual(weeks.length, 2, 'недель от 30.11 до 08.12');
  assertEqual(weeks[0]!.number, 2, 'свежая неделя сверху');
  assertEqual(weeks[1]!.number, 1, 'первая неделя');
  assertEqual(weeks[0]!.current, true, 'вторая неделя идёт сейчас');
});

await check('нокауты считаются в обе стороны', async () => {
  const handId = await playHand(4, endOfWeek, [{ userId: alice, net: 250 }, { userId: bob, net: -250 }], 12);
  await db.insert(knockouts).values({ handId, winnerId: alice, victimId: bob, createdAt: endOfWeek });

  const rating = await computeRating(db, { period: 1, now, minHands: 1 });
  const winner = rating.rows.find((row) => row.userId === alice)!;
  const victim = rating.rows.find((row) => row.userId === bob)!;

  assertEqual(winner.knockoutsDealt, 1, 'Алиса выбила');
  assertEqual(victim.knockoutsReceived, 1, 'Боба выбили');
});

await check('титулы достаются лучшим и худшим', async () => {
  // Карл играет мало, но с большим профитом; Дина — в минусе.
  await playHand(5, endOfWeek, [{ userId: carl, net: 900 }, { userId: dina, net: -900 }], 20);

  const rating = await computeRating(db, { period: 1, now, minHands: 1 });
  const titles = new Map(rating.titles.map((entry) => [entry.key, entry]));

  assertEqual(titles.get('profit_legend')?.userId, carl, 'Profit Legend');
  assertEqual(titles.get('legend_fish')?.userId, dina, 'Legend Fish');
  assertEqual(titles.get('sniper')?.userId, alice, 'Sniper — у Алисы нокаут');
  assertEqual(titles.get('knocked_out')?.userId, bob, 'Knocked Out — Боба выбили');
  assertEqual(titles.get('shuffle_machine')?.userId, alice, 'Shuffle Machine — больше всех раздач');
});

await check('выдача наград: фишки топ-3, билеты по местам, без повторов', async () => {
  // Даём всем по 100+ раздач, чтобы был полноценный зачёт: за порогом
  // появляются места, призы и билеты.
  for (let index = 0; index < 100; index += 1) {
    await playHand(
      200 + index,
      endOfWeek,
      [
        { userId: alice, net: 15 },
        { userId: bob, net: 5 },
        { userId: carl, net: -10 },
        { userId: dina, net: -10 },
      ],
      0,
    );
  }

  const before = await getWallet(db, carl);
  const first = await awardWeek(db, 1, { now });
  assert(first.awarded.length > 0, 'награды должны выдаться');

  const after = await getWallet(db, carl);
  assert(after.balance >= before.balance, 'баланс после награды не уменьшился');

  const second = await awardWeek(db, 1, { now });
  assertEqual(second.awarded.length, 0, 'повторная выдача ничего не начисляет');
  assertEqual(second.chips, 0, 'повторных фишек нет');

  const awards = rowsOf<{ total: number }>(
    await db.execute(sql`select count(*)::int as total from rating_awards`),
  )[0];
  assert(Number(awards?.total ?? 0) > 0, 'награды записаны в таблицу');
});

await check('билеты за неделю пришли на счёт', async () => {
  const tickets = rowsOf<{ total: number }>(
    await db.execute(sql`select coalesce(sum(amount),0)::int as total from ticket_entries`),
  )[0];
  assert(Number(tickets?.total ?? 0) > 0, 'билеты начислены');
});

await check('профит считается в больших блайндах', async () => {
  const rating = await computeRating(db, { period: 'all', now });
  const row = rating.rows.find((entry) => entry.userId === alice);

  assert(row, 'Алиса должна быть в таблице');
  assert(row.hands > 0, 'раздачи должны посчитаться');
  // Каждая раздача записана с блайндом 10, значит bb/100 = профитBB / руки × 100.
  assertEqual(
    row.profitBb,
    Math.round(row.profit / 10),
    'профит в BB равен профиту в фишках, делённому на блайнд',
  );
  assert(typeof row.bbPer100 === 'number', 'bb/100 должен считаться');
});

await check('кубок винрейта не выдаётся без порога раздач', async () => {
  const rating = await computeRating(db, { period: 'all', now });
  const pulsar = rating.cups.find((cup) => cup.key === 'pulsar');

  // У тестовых игроков меньше 1000 раздач, поэтому «Пульсар» вакантен.
  assertEqual(pulsar, undefined, 'кубок винрейта без порога');
});

await check('достижения выдаются по факту раздач', async () => {
  const issued = await awardAchievements(db, alice);

  assert(issued.includes('first_orbit'), 'первая раздача должна открыть «Первый виток»');
  assert(issued.includes('to_orbit'), '100+ раздач открывают «Выход на орбиту»');
  assert(issued.includes('gravity_first'), 'выигранная раздача открывает «Гравитацию»');

  // Повторная выдача ничего не дублирует.
  const second = await awardAchievements(db, alice);
  assertEqual(second.length, 0, 'повторных достижений быть не должно');
});

await check('каталог достижений содержит все четыре уровня', async () => {
  const { ACHIEVEMENTS } = await import('../services/achievements');
  const tiers = new Set(ACHIEVEMENTS.map((item) => item.tier));

  assertEqual(tiers.has('comet'), true, 'уровень Комета');
  assertEqual(tiers.has('planet'), true, 'уровень Планета');
  assertEqual(tiers.has('star'), true, 'уровень Звезда');
  assertEqual(tiers.has('singularity'), true, 'уровень Сингулярность');
  assert(ACHIEVEMENTS.length >= 15, `достижений должно быть много, сейчас ${ACHIEVEMENTS.length}`);
});

await check('нокауты открывают достижения Звезды', async () => {
  const { awardAchievements } = await import('../services/achievements');

  // Пятьдесят нокаутов — порог «Коллайдера».
  const handIds: string[] = [];
  for (let index = 0; index < 50; index += 1) {
    const handId = await playHand(500 + index, endOfWeek, [{ userId: alice, net: 20 }], 0);
    handIds.push(handId);
  }

  for (const handId of handIds) {
    await db.insert(knockouts).values({ handId, winnerId: alice, victimId: bob, createdAt: endOfWeek });
  }

  const issued = await awardAchievements(db, alice);
  assert(issued.includes('collider'), `Коллайдер должен открыться: ${issued.join(', ')}`);
});

await check('уведомления о достижениях показываются один раз', async () => {
  const { markAchievementsSeen, unseenAchievements } = await import('../services/achievements');

  const unseen = await unseenAchievements(db, alice);
  assert(unseen.length > 0, 'должны быть непоказанные достижения');
  assert(unseen.every((item) => item.title.length > 0), 'у достижения должно быть имя');

  await markAchievementsSeen(db, alice);
  const after = await unseenAchievements(db, alice);
  assertEqual(after.length, 0, 'после отметки непоказанных нет');
});

await check('бо́ты и игроки без рук в рейтинг не попадают', async () => {
  const botId = await makePlayer(db, 'Бот');
  await db.execute(sql`update users set is_bot = true where id = ${botId}`);

  const idleId = await makePlayer(db, 'Праздный');
  await credit(db, { userId: idleId, amount: 100, reason: 'club_purchase' });

  const rating = await computeRating(db, { period: 'all', now });
  assert(!rating.rows.some((row) => row.userId === botId), 'бота в таблице быть не должно');
  assert(!rating.rows.some((row) => row.userId === idleId), 'игрока без рук тоже');
});

await check('неделя закрывается: конец недели — воскресенье 23:59', () => {
  const weeks = buildWeeks(anchor, now);
  const firstWeek = weeks.find((week) => week.number === 1)!;
  assertEqual(firstWeek.startsAt.toISOString(), anchor.toISOString(), 'начало недели');
  assertEqual(
    firstWeek.endsAt.toISOString(),
    weekOneEnd.toISOString(),
    'конец недели — ровно через 7 дней',
  );
});

await close();
report();
