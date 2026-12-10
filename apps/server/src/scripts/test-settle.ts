// В тестах столы без ботов: иначе их стеки попадут в сверку фишек.
process.env.BOTS_ENABLED = 'false';

/**
 * Интеграционные тесты расчёта раздачи: рейк, выплаты, сохранность фишек.
 *
 * `test-money` проверяет формулы и кошелёк, но не связывает их с живой рукой.
 * Здесь раздача играется через настоящий `TableRuntime`: движок, посадка,
 * торговля, шоудаун, расчёт и запись в историю. Проверяется то, что нельзя
 * увидеть в отдельной функции:
 *
 *  - рейк снимается ровно один раз и попадает в журнал рейка и в историю;
 *  - фишки сходятся: стеки на столе плюс сгоревший рейк равны тому,
 *    что было на столе до раздачи;
 *  - банк и выплаты в истории совпадают с тем, что насчитал движок;
 *  - без флопа рейка нет;
 *  - сайд-поты не ломают расчёт (один игрок может выиграть два банка);
 *  - выход со стола возвращает в кошелёк ровно текущий стек.
 *
 * Запуск: pnpm --filter @club/server test:settle
 */
import type { PlayerAction } from '@club/engine';
import { eq } from 'drizzle-orm';
import { computeRake } from '@club/shared';
import type { Db } from '../db/client';
import { hands, rakeEntries } from '../db/schema';
import { TableRuntime } from '../services/table';
import { checkInvariant, credit, getWallet } from '../services/wallet';
import {
  assert,
  assertEqual,
  check,
  createTestDb,
  makePlayer,
  report,
} from './lib/harness';

const BIG_BLIND = 10;

type AvailableActions = readonly { type: string; amount?: number; min?: number; max?: number }[];

/** Мирная линия: чек, если можно, иначе колл. Так рука доходит до шоудауна. */
function passive(actions: AvailableActions): PlayerAction {
  const checkOption = actions.find((option) => option.type === 'check');
  if (checkOption) return { type: 'check' } as PlayerAction;

  const call = actions.find((option) => option.type === 'call');
  if (call) return { type: 'call', amount: call.amount ?? 0 } as PlayerAction;

  const fold = actions.find((option) => option.type === 'fold');
  if (fold) return { type: 'fold' } as PlayerAction;

  throw new Error(`нет доступных действий: ${actions.map((a) => a.type).join(',')}`);
}

/** Агрессивная линия: олл-ин при первой возможности. */
function aggressive(actions: AvailableActions): PlayerAction {
  const allIn = actions.find((option) => option.type === 'all-in');
  if (allIn) return { type: 'all-in', amount: allIn.amount ?? 0 } as PlayerAction;

  const raise = actions.find((option) => option.type === 'raise' || option.type === 'bet');
  if (raise) {
    return { type: raise.type, amount: raise.max ?? raise.amount ?? 0 } as PlayerAction;
  }

  return passive(actions);
}

/** Пас при первой возможности: рука заканчивается до флопа. */
function foldFirst(actions: AvailableActions): PlayerAction {
  const fold = actions.find((option) => option.type === 'fold');
  if (fold) return { type: 'fold' } as PlayerAction;
  return passive(actions);
}

async function makeTable(db: Db, maxSeats: number): Promise<TableRuntime> {
  const row = await TableRuntime.createTable(db, {
    name: `Тестовый стол ${Math.random().toString(36).slice(2, 8)}`,
    smallBlind: BIG_BLIND / 2,
    bigBlind: BIG_BLIND,
    maxSeats,
  });
  return TableRuntime.load(db, row.id);
}

/** Играет раздачу до конца, отдавая каждому актёру действие из стратегии. */
async function playHand(
  db: Db,
  runtime: TableRuntime,
  strategy: (actions: AvailableActions) => PlayerAction,
): Promise<void> {
  await runtime.startHand(db);

  for (let step = 0; step < 300; step += 1) {
    if (!runtime.isHandInProgress) return;

    const actor = runtime.currentActor;
    if (!actor) {
      // Автоматического актёра нет: движок оставил руку без хода (например,
      // после паса при олл-ине). Такие руки закрывает settleIfStuck.
      const closed = await runtime.settleIfStuck(db);
      if (closed) return;
      throw new Error('раздача встала: хода нет, а закрыть не удалось');
    }

    const view = runtime.clientView(actor);
    await runtime.act(db, actor, strategy(view.actions));
  }

  throw new Error('раздача не закончилась за 300 действий');
}

async function seedPlayers(
  db: Db,
  stacks: readonly number[],
): Promise<{ players: string[]; runtime: TableRuntime }> {
  // Столы бывают только на 2, 6 и 9 мест: для трёх игроков берём шестиместный.
  const runtime = await makeTable(db, stacks.length === 2 ? 2 : 6);
  const players: string[] = [];

  for (const [index, stack] of stacks.entries()) {
    const player = await makePlayer(db, `Игрок${index + 1}-${Math.random().toString(36).slice(2, 6)}`);
    await credit(db, { userId: player, amount: stack, reason: 'club_purchase' });
    await runtime.sit(db, player, stack);
    players.push(player);
  }

  return { players, runtime };
}

const { db, close } = await createTestDb();

await check('посадка списывает закупку из кошелька', async () => {
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 1_000, reason: 'club_purchase' });

  const runtime = await makeTable(db, 2);
  await runtime.sit(db, player, 1_000);

  assertEqual((await getWallet(db, player)).balance, 0, 'баланс после посадки');
  assertEqual(runtime.playerOf(player)?.stack, 1_000, 'стек за столом');
});

await check('раздача до шоудауна: рейк снят один раз, фишки сходятся', async () => {
  const { players, runtime } = await seedPlayers(db, [1_000, 1_000]);
  const before = runtime.totalChips;
  assertEqual(before, 2_000, 'фишек на столе до раздачи');

  await playHand(db, runtime, passive);

  const result = runtime.lastHandResult;
  assert(result, 'раздача должна оставить результат');
  assert(result.sawFlop, 'мирная линия доходит до флопа');
  assert(result.rake > 0, 'с банка после флопа рейк берётся');
  assertEqual(result.rake, computeRake(result.pot, BIG_BLIND, true), 'рейк по общей формуле');

  // Сохранность фишек: то, что осталось на столе, плюс сгоревший рейк.
  const after = runtime.totalChips;
  assertEqual(after + result.rake, before, 'фишки на столе плюс рейк');

  const rakeRows = await db.select().from(rakeEntries).where(eq(rakeEntries.handId, result.handId));
  assertEqual(rakeRows.length, 1, 'записей рейка на раздачу');
  assertEqual(rakeRows[0]!.amount, result.rake, 'рейк в журнале');
  assertEqual(rakeRows[0]!.pot, result.pot, 'банк в журнале рейка');

  const handRow = (await db.select().from(hands).where(eq(hands.id, result.handId)))[0];
  assert(handRow, 'раздача записана в историю');
  assertEqual(handRow.rake, result.rake, 'рейк в истории рук');
  assertEqual(handRow.pot, result.pot, 'банк в истории рук');

  for (const player of players) {
    const invariant = await checkInvariant(db, player);
    assert(invariant.ok, `инвариант кошелька: ${invariant.balance} != ${invariant.ledgerSum}`);
  }
});

await check('без флопа рейк не берётся', async () => {
  const { runtime } = await seedPlayers(db, [1_000, 1_000]);
  const before = runtime.totalChips;

  await playHand(db, runtime, foldFirst);

  const result = runtime.lastHandResult;
  assert(result, 'раздача должна оставить результат');
  assert(!result.sawFlop, 'пас до флопа');
  assertEqual(result.rake, 0, 'рейк без флопа');

  assertEqual(runtime.totalChips, before, 'фишки вернулись игрокам полностью');

  const rakeRows = await db.select().from(rakeEntries).where(eq(rakeEntries.handId, result.handId));
  assertEqual(rakeRows.length, 1, 'нулевой рейк тоже фиксируется');
  assertEqual(rakeRows[0]!.amount, 0, 'нулевой рейк в журнале');
});

await check('серия олл-инов втроём: сайд-поты не ломают расчёт', async () => {
  // Разные стеки гарантируют сайд-поты: банк делится на несколько частей.
  for (let round = 0; round < 5; round += 1) {
    const { players, runtime } = await seedPlayers(db, [1_000, 600, 300]);
    const before = runtime.totalChips;
    assertEqual(before, 1_900, 'фишек на столе до раздачи');

    await playHand(db, runtime, aggressive);

    const result = runtime.lastHandResult;
    assert(result, 'раздача должна оставить результат');
    assertEqual(result.rake, computeRake(result.pot, BIG_BLIND, result.sawFlop), 'рейк по формуле');
    assertEqual(runtime.totalChips + result.rake, before, `фишки на столе плюс рейк, круг ${round + 1}`);

    // Движок отдаёт не больше одной выплаты на игрока: на этом держится
    // расчёт доли рейка в finishHand.
    const payees = new Set(result.payouts.map((entry) => entry.playerId));
    assertEqual(payees.size, result.payouts.length, 'выплат на игрока больше одной');

    for (const player of players) {
      const stack = runtime.playerOf(player)?.stack ?? 0;
      assert(stack >= 0, `отрицательный стек у игрока: ${stack}`);
      const invariant = await checkInvariant(db, player);
      assert(invariant.ok, 'инвариант кошелька после мультиуэй-олл-ина');
    }

    // Никто не может выиграть больше, чем было на столе.
    const richest = Math.max(...players.map((player) => runtime.playerOf(player)?.stack ?? 0));
    assert(richest <= before, `выигрыш ${richest} больше стола ${before}`);
  }
});

await check('повторный расчёт не берёт рейк дважды', async () => {
  const { runtime } = await seedPlayers(db, [1_000, 1_000]);
  await playHand(db, runtime, passive);

  const result = runtime.lastHandResult;
  assert(result, 'раздача должна оставить результат');

  const stacksAfterHand = runtime.totalChips;
  // Повторный вызов на уже закрытой руке ничего не делает.
  const repeated = await runtime.settleIfStuck(db);
  assertEqual(repeated, false, 'повторный расчёт');
  assertEqual(runtime.totalChips, stacksAfterHand, 'стеки не изменились');

  const rakeRows = await db.select().from(rakeEntries).where(eq(rakeEntries.handId, result.handId));
  assertEqual(rakeRows.length, 1, 'записей рейка после повтора');
});

await check('две раздачи подряд: рейк копится, кошельки сходятся', async () => {
  const { players, runtime } = await seedPlayers(db, [1_000, 1_000]);
  const before = runtime.totalChips;
  const rakeTotal: number[] = [];

  for (let index = 0; index < 2; index += 1) {
    await playHand(db, runtime, passive);
    const result = runtime.lastHandResult;
    assert(result, `раздача №${index + 1} не оставила результат`);
    rakeTotal.push(result.rake);
  }

  const burned = rakeTotal.reduce((sum, rake) => sum + rake, 0);
  assertEqual(runtime.totalChips + burned, before, 'фишки на столе плюс весь рейк');

  for (const player of players) {
    const invariant = await checkInvariant(db, player);
    assert(invariant.ok, 'инвариант кошелька после двух раздач');
    const stack = runtime.playerOf(player)?.stack ?? 0;
    assert(stack >= 0, 'стек не ушёл в минус');
  }
});

await check('выход со стола возвращает ровно текущий стек', async () => {
  const { players, runtime } = await seedPlayers(db, [1_000, 1_000]);
  await playHand(db, runtime, passive);

  const player = players[0]!;
  const stack = runtime.playerOf(player)?.stack ?? 0;
  assert(stack >= 0, 'стек перед выходом');

  const refunded = await runtime.stand(db, player);
  assertEqual(refunded, stack, 'вернули ровно стек');
  assertEqual((await getWallet(db, player)).balance, stack, 'баланс кошелька после выхода');

  const invariant = await checkInvariant(db, player);
  assert(invariant.ok, 'инвариант после выхода');
});

await close();

report();
