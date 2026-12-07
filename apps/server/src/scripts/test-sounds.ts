/**
 * Проверка звуковой логики стола.
 *
 * Считаем, какой звук должен играть между двумя состояниями, и убеждаемся,
 * что на одно событие приходится ровно один звук: раньше смена улицы давала
 * и карту, и «фишки в банк» одновременно.
 *
 *   pnpm --filter @club/server test:sounds
 */
import { diffSounds, snapshotOf } from '../../../web/src/sound-events';
import { assert, assertEqual, check, report } from './lib/harness';

const ME = 'me';

interface StateOptions {
  inHand?: boolean;
  board?: number;
  actions?: Record<string, string>;
  handId?: string;
  winners?: string[];
}

/** Минимальное состояние стола: только то, что нужно звуковой логике. */
function makeState(options: StateOptions): Parameters<typeof snapshotOf>[0] {
  const board = options.board ?? 0;
  const seats = Object.entries(options.actions ?? {}).map(([userId, value], index) => {
    const [type, amount] = value.split(':');
    return {
      seatIndex: index,
      userId,
      nickname: userId,
      stack: 1000,
      isActor: false,
      isFolded: type === 'fold',
      isAllIn: false,
      isSelf: userId === ME,
      isBot: false,
      isSittingOut: false,
      lastAction: { type: type ?? 'check', amount: Number(amount ?? 0) },
      contribution: 0,
    };
  });

  return {
    tableId: 't1',
    presence: [],
    deadline: null,
    serverTime: 0,
    lastHand: options.handId
      ? {
          handId: options.handId,
          handNumber: 1,
          pot: 100,
          rake: 0,
          sawFlop: true,
          showdown: true,
          payouts: [],
          revealed: {},
          ranks: {},
          winners: (options.winners ?? []).map((userId) => ({
            userId,
            nickname: userId,
            amount: 100,
          })),
        }
      : null,
    view: {
      table: {
        id: 't1',
        name: 'T',
        smallBlind: 5,
        bigBlind: 10,
        minBuyin: 250,
        maxBuyin: 1500,
        maxSeats: 2,
        kind: 'cash',
        tournamentId: null,
      },
      seats,
      dealerSeat: 0,
      smallBlindPlayerId: null,
      bigBlindPlayerId: null,
      stage: options.inHand ? 'preflop' : null,
      potTotal: 0,
      board: {
        flop: board >= 3 ? ['2h', '7d', 'Jc'] : null,
        turn: board >= 4 ? '9s' : null,
        river: board >= 5 ? 'Kd' : null,
      },
      holeCards: null,
      revealed: {},
      handRanks: {},
      handBlinds: null,
      godCards: {},
      actor: null,
      version: 1,
      seq: 1,
      actions: [],
      inHand: options.inHand ?? false,
      rebuy: null,
      waitingForRebuy: false,
      timeoutReturn: null,
    },
  } as never;
}

await check('новая раздача звучит картой', async () => {
  const before = snapshotOf(makeState({ inHand: false, handId: 'h0', winners: [] }));
  const sound = diffSounds(before, makeState({ inHand: true, handId: 'h0' }), ME);

  assertEqual(sound, 'card-deal', 'новая раздача');
});

await check('смена улицы — только карта, без фишек в банк', async () => {
  // На переходе ставки уходят в банк: раньше это давало второй звук.
  const actions = { me: 'call:10', other: 'call:10' };
  const before = snapshotOf(makeState({ inHand: true, handId: 'h1', board: 3, actions }));
  const sound = diffSounds(
    before,
    makeState({ inHand: true, handId: 'h1', board: 4, actions }),
    ME,
  );

  assertEqual(sound, 'card-deal', 'смена улицы озвучивается только картой');
});

await check('чек звучит один раз и только чеком', async () => {
  const before = snapshotOf(
    makeState({ inHand: true, handId: 'h1', board: 3, actions: { other: 'call:10' } }),
  );
  const sound = diffSounds(
    before,
    makeState({
      inHand: true,
      handId: 'h1',
      board: 3,
      actions: { other: 'call:10', me: 'check:0' },
    }),
    ME,
  );

  assertEqual(sound, 'check', 'чек');
});

await check('ставки: колл — фишки, рейз — рейз', async () => {
  const empty = snapshotOf(makeState({ inHand: true, handId: 'h1', board: 3 }));
  assertEqual(
    diffSounds(empty, makeState({ inHand: true, handId: 'h1', board: 3, actions: { other: 'call:10' } }), ME),
    'chip-bet',
    'колл',
  );

  const called = snapshotOf(
    makeState({ inHand: true, handId: 'h1', board: 3, actions: { other: 'call:10' } }),
  );
  assertEqual(
    diffSounds(called, makeState({ inHand: true, handId: 'h1', board: 3, actions: { other: 'raise:30' } }), ME),
    'raise',
    'рейз',
  );
});

await check('фолд и конец раздачи', async () => {
  const before = snapshotOf(
    makeState({ inHand: true, handId: 'h1', board: 3, actions: { other: 'call:10' } }),
  );
  assertEqual(
    diffSounds(before, makeState({ inHand: true, handId: 'h1', board: 3, actions: { other: 'fold:0' } }), ME),
    'fold',
    'фолд',
  );

  assertEqual(
    diffSounds(before, makeState({ inHand: false, handId: 'h1', winners: [ME] }), ME),
    'win-hand',
    'победа',
  );
  assertEqual(
    diffSounds(before, makeState({ inHand: false, handId: 'h1', winners: ['other'] }), ME),
    'lose-hand',
    'проигрыш',
  );
});

await check('пустое обновление молчит', async () => {
  const before = snapshotOf(makeState({ inHand: true, handId: 'h1', board: 3 }));
  const sound = diffSounds(before, makeState({ inHand: true, handId: 'h1', board: 3 }), ME);

  assert(sound === null, 'без изменений звука нет');
});

await report();
