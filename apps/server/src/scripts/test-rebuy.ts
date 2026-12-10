// В тестах столы без ботов: иначе боты занимают места и мешают сценарию.
process.env.BOTS_ENABLED = 'false';

/**
 * Автотесты докупки после обнуления.
 *
 * Раньше это место вешало стол: за heads-up один игрок уходил в ноль,
 * второй оставался с фишками, и раздача не начиналась никогда — ждать
 * было нечего и некого. Теперь обнулившемуся даётся 10 секунд на докупку,
 * после чего он уходит в наблюдатели, а остальные играют дальше.
 *
 * Запуск: pnpm --filter @club/server test:rebuy
 */
import type { PlayerAction } from '@club/engine';
import type { Db } from '../db/client';
import { TableRuntime } from '../services/table';
import { checkInvariant, credit, getWallet } from '../services/wallet';
import { assert, assertEqual, check, createTestDb, makePlayer, report } from './lib/harness';

const BIG_BLIND = 10;
const MIN_BUYIN = BIG_BLIND * 25;

type AvailableActions = readonly { type: string; amount?: number; min?: number; max?: number }[];

/** Всегда олл-ин: так короткий стек обнуляется за пару раздач. */
function aggressive(actions: AvailableActions): PlayerAction {
  const allIn = actions.find((option) => option.type === 'all-in');
  if (allIn) return { type: 'all-in', amount: allIn.amount ?? 0 } as PlayerAction;

  const raise = actions.find((option) => option.type === 'raise' || option.type === 'bet');
  if (raise) {
    return { type: raise.type, amount: raise.max ?? raise.amount ?? 0 } as PlayerAction;
  }

  const call = actions.find((option) => option.type === 'call');
  if (call) return { type: 'call', amount: call.amount ?? 0 } as PlayerAction;

  return { type: 'check' } as PlayerAction;
}

async function makeTable(db: Db): Promise<TableRuntime> {
  const row = await TableRuntime.createTable(db, {
    name: `Докупка ${Math.random().toString(36).slice(2, 7)}`,
    smallBlind: BIG_BLIND / 2,
    bigBlind: BIG_BLIND,
    maxSeats: 2,
  });
  return TableRuntime.load(db, row.id);
}

async function seed(
  db: Db,
  stacks: readonly number[],
  /** Сколько оставить на кошельке сверх закупа: от этого зависит, предложат ли докупку. */
  walletExtra = 1_000,
): Promise<{ runtime: TableRuntime; players: string[] }> {
  const runtime = await makeTable(db);
  const players: string[] = [];

  for (const [index, stack] of stacks.entries()) {
    const player = await makePlayer(db, `Игрок${index}-${Math.random().toString(36).slice(2, 6)}`);
    await credit(db, { userId: player, amount: stack + walletExtra, reason: 'club_purchase' });
    await runtime.sit(db, player, stack);
    players.push(player);
  }

  return { runtime, players };
}

/** Играет раздачи, пока кто-то не обнулится. */
async function playUntilBust(db: Db, runtime: TableRuntime): Promise<void> {
  for (let hand = 0; hand < 30; hand += 1) {
    if (runtime.rebuyWindows.length > 0) return;

    const withChips = runtime.seatedPlayers.filter((player) => player.stack > 0);
    if (withChips.length < 2) return;

    await runtime.startHand(db);

    for (let step = 0; step < 200 && runtime.isHandInProgress; step += 1) {
      const actor = runtime.currentActor;
      if (!actor) {
        if (await runtime.settleIfStuck(db)) break;
        throw new Error('раздача встала');
      }
      const view = runtime.clientView(actor);
      await runtime.act(db, actor, aggressive(view.actions));
    }
  }
}

const { db, close } = await createTestDb();

await check('обнуление открывает окно докупки вместо зависания', async () => {
  const { runtime, players } = await seed(db, [1_000, MIN_BUYIN]);
  await playUntilBust(db, runtime);

  assertEqual(runtime.rebuyWindows.length, 1, 'окон докупки');

  const busted = runtime.seatedPlayers.find((player) => player.stack === 0);
  assert(busted, 'должен быть обнулившийся игрок');
  assert(players.includes(busted.userId), 'обнулился один из тестовых игроков');
  assertEqual(runtime.rebuySecondsLeft(busted.userId), TableRuntime.REBUY_SECONDS, 'секунд на решение');
  assert(runtime.hasPendingRebuys, 'стол обязан ждать решения');

  // Именно эти поля рисует клиент: окно докупки и признак «стол ждёт».
  const bustedView = runtime.clientView(busted.userId);
  assert(bustedView.rebuy, 'клиент обнулившегося должен получить окно докупки');
  assertEqual(bustedView.rebuy!.secondsLeft, TableRuntime.REBUY_SECONDS, 'секунды в срезе');
  assertEqual(bustedView.waitingForRebuy, true, 'стол помечен как ожидающий');

  const other = runtime.seatedPlayers.find((player) => player.userId !== busted.userId);
  assert(other, 'второй игрок должен остаться за столом');
  assertEqual(runtime.clientView(other.userId).rebuy, null, 'второму окно не показываем');
});

await check('таймаут: игрок уходит в наблюдатели со своим стеком', async () => {
  const { runtime } = await seed(db, [1_000, 1_000]);
  await runtime.startHand(db);

  const actor = runtime.currentActor;
  assert(actor, 'должен быть активный игрок');
  const stack = runtime.stackOf(actor as string);
  assert(stack !== null, 'стек известен');

  // Как в обработчике таймаута: запоминаем стек и уводим в наблюдатели.
  runtime.markTimeoutReturn(actor as string);
  await runtime.requestLeave(db, actor as string);

  for (let step = 0; step < 20 && runtime.isHandInProgress; step += 1) {
    const next = runtime.currentActor;
    if (!next) break;
    await runtime.act(db, next, { type: 'fold' });
  }

  assertEqual(runtime.timeoutReturnFor(actor as string), stack, 'стек возврата сохранён');
  assert(!runtime.seatedPlayers.some((player) => player.userId === actor), 'игрок в наблюдателях');

  // Возврат тем же стеком: сумма не нужна, сервер берёт сохранённую.
  await runtime.sit(db, actor as string, stack as number);
  assertEqual(runtime.timeoutReturnFor(actor as string), null, 'после посадки подсказка сброшена');
  assert(runtime.seatedPlayers.some((player) => player.userId === actor), 'игрок снова за столом');
});


await check('докупка возвращает игрока в игру', async () => {
  // Продолжаем предыдущий стол: берём игрока с открытым окном.
  const { runtime } = await seed(db, [1_000, MIN_BUYIN]);
  await playUntilBust(db, runtime);

  const window = runtime.rebuyWindows[0];
  assert(window, 'нужно окно докупки');

  const before = (await getWallet(db, window.userId)).balance;
  assert(before >= MIN_BUYIN, 'на кошельке должно хватать на минимальный закуп');

  const player = await runtime.rebuy(db, window.userId, MIN_BUYIN);
  assertEqual(player.stack, MIN_BUYIN, 'стек после докупки');
  assertEqual(runtime.rebuyWindows.length, 0, 'окно закрыто');
  assert(!runtime.hasPendingRebuys, 'стол больше не ждёт');

  const after = (await getWallet(db, window.userId)).balance;
  assertEqual(after, before - MIN_BUYIN, 'списано ровно на закуп');

  // Следующая раздача должна начаться и раздать карты обоим.
  await runtime.startHand(db);
  assert(runtime.isHandInProgress, 'раздача началась');
  assert(runtime.currentActor, 'в раздаче есть активный игрок');

  const invariant = await checkInvariant(db, window.userId);
  assert(invariant.ok, 'инвариант кошелька после докупки');
});

await check('без решения за 10 секунд игрок уходит в наблюдатели', async () => {
  const { runtime } = await seed(db, [1_000, MIN_BUYIN]);
  await playUntilBust(db, runtime);

  const window = runtime.rebuyWindows[0];
  assert(window, 'нужно окно докупки');

  const stillSeated = runtime.playerOf(window.userId);
  assert(stillSeated, 'до истечения игрок ещё за столом');

  const expired = await runtime.expireRebuys(db, Date.now() + (TableRuntime.REBUY_SECONDS + 1) * 1000);
  assert(expired, 'истечение должно что-то изменить');
  assertEqual(runtime.rebuyWindows.length, 0, 'окон после истечения');
  assertEqual(runtime.playerOf(window.userId), undefined, 'место освобождено');
  assertEqual(runtime.seatedPlayers.length, 1, 'за столом остался один игрок');
});

await check('без денег на минимальный закуп сразу в наблюдатели', async () => {
  // Весь баланс ушёл в закупку: докупаться нечем, поэтому место освобождается.
  const { runtime } = await seed(db, [1_000, MIN_BUYIN], 0);
  await playUntilBust(db, runtime);

  // Окна быть не должно: wallet пуст, значит докупка невозможна.
  assertEqual(runtime.rebuyWindows.length, 0, 'окон докупки без денег');
  assert(runtime.seatedPlayers.length < 2, 'обнулившийся ушёл в наблюдатели');
});

await check('наблюдатель садится на конкретное место', async () => {
  const runtime = await makeTable(db);
  const player = await makePlayer(db);
  await credit(db, { userId: player, amount: 2_000, reason: 'club_purchase' });

  const seated = await runtime.sit(db, player, 1_000, 1);
  assertEqual(seated.seatIndex, 1, 'посадка на выбранное место');

  const other = await makePlayer(db);
  await credit(db, { userId: other, amount: 2_000, reason: 'club_purchase' });

  let rejected = false;
  try {
    await runtime.sit(db, other, 1_000, 1);
  } catch {
    rejected = true;
  }
  assert(rejected, 'занятое место нельзя занять дважды');

  const elsewhere = await runtime.sit(db, other, 1_000, 0);
  assertEqual(elsewhere.seatIndex, 0, 'второй игрок сел на свободное место');
});

await check('стол больше не зависает: раздача идёт после решения', async () => {
  const { runtime } = await seed(db, [1_000, MIN_BUYIN]);
  await playUntilBust(db, runtime);

  const window = runtime.rebuyWindows[0];
  if (window) {
    await runtime.rebuy(db, window.userId, MIN_BUYIN);
  } else {
    await runtime.expireRebuys(db, Date.now() + 60_000);
  }

  // После любого решения за столом снова есть два стека — раздача возможна.
  const withChips = runtime.seatedPlayers.filter((player) => player.stack > 0);
  assertEqual(withChips.length, 2, 'два игрока со стеком');
  assert(!runtime.hasPendingRebuys, 'никто не ждёт докупку');

  await runtime.startHand(db);
  assert(runtime.isHandInProgress, 'раздача стартовала');
});

await close();
report();
