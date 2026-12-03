/**
 * Автотесты торговли и денег на движке.
 *
 * Закрывают класс багов, которые раньше ловились руками:
 * доплата на колл без учёта блайнда, потеря опции BB после лимпа,
 * зависание на олл-ине короткого стека, расхождение фишек.
 *
 * Запуск: pnpm --filter @club/server test:betting
 */
import {
  SessionManager,
  bootstrapSession,
  dealHoleCards,
  selectDecisionContext,
  selectTableView,
  toSnapshotEnvelope,
} from '@club/engine';
import type { Card, PlayerAction, SeatBootstrapConfig, SessionConfig } from '@club/engine';

const DECK: readonly Card[] = [
  'As', 'Ks', 'Qs', 'Js', 'Ts', '9s', '8s', '7s', '6s', '5s', '4s', '3s', '2s',
  'Ah', 'Kh', 'Qh', 'Jh', 'Th', '9h', '8h', '7h', '6h', '5h', '4h', '3h', '2h',
  'Ad', 'Kd', 'Qd', 'Jd', 'Td', '9d', '8d', '7d', '6d', '5d', '4d', '3d', '2d',
  'Ac', 'Kc', 'Qc', 'Jc', 'Tc', '9c', '8c', '7c', '6c', '5c', '4c', '3c', '2c',
];

function makeConfig(maxSeats: number): SessionConfig {
  return {
    tableVariant: 'texas-holdem',
    bettingStructure: 'no-limit',
    maxSeats: maxSeats as 2 | 6 | 9,
    startingStack: 1000,
    blindSchedule: [{ level: 1, smallBlind: 5, bigBlind: 10 }],
    personaPolicy: { defaultStyle: 'balanced' },
    ruleSet: {
      streets: ['preflop', 'flop', 'turn', 'river', 'showdown'],
      postingOrder: ['small-blind', 'big-blind'],
      minRaisePolicy: 'double-last-bet',
      showdownOrdering: 'high-card',
      cardDistribution: {
        holeCardsPerPlayer: 2,
        burnPerStreet: [0, 1, 1],
        communityReveal: [0, 3, 1, 1],
      },
    },
    evaluationPolicy: {
      engine: 'lookup-table',
      evaluatorId: 'default',
      supportsHiLo: false,
      cacheSize: 1024,
    },
    autoAdvance: true,
  };
}

interface Table {
  manager: SessionManager;
  config: SessionConfig;
  seats: readonly SeatBootstrapConfig[];
}

function createTable(stacks: readonly number[]): Table {
  const config = makeConfig(stacks.length);
  const seats: SeatBootstrapConfig[] = stacks.map((stack, index) => ({
    playerId: `p${index}`,
    seatIndex: index,
    stack,
  }));

  const boot = bootstrapSession(config, seats, { deck: DECK });
  const dealt = dealHoleCards(boot, seats.map((seat) => seat.playerId));
  const manager = SessionManager.resume({
    sessionId: dealt.session.id,
    config,
    runtimeContext: { mode: 'live' },
    initialSnapshot: toSnapshotEnvelope(dealt.session.activeSnapshot),
    events: [],
    metrics: dealt.session.metrics,
    channels: dealt.session.channels,
    hooks: {},
  });

  return { manager, config, seats };
}

function view(table: Table) {
  return selectTableView(table.manager.session);
}

function decision(table: Table) {
  return selectDecisionContext(table.manager.session);
}

async function act(table: Table, action: PlayerAction): Promise<void> {
  const decisionNow = decision(table);
  if (!decisionNow.actor) throw new Error('нет игрока для действия');
  const result = await table.manager.applyIntent({
    id: `a${Date.now()}${Math.random()}`,
    actor: decisionNow.actor,
    requested: action,
    origin: 'automation',
    issuedAt: Date.now(),
  });
  if (result.validation.kind !== 'accepted') {
    throw new Error(`действие ${action.type} отклонено: ${JSON.stringify(result.validation)}`);
  }
}

function pick(table: Table, type: string): PlayerAction | null {
  const option = decision(table).availableActions.find((entry) => entry.type === type && !entry.disabled);
  if (!option) return null;
  if (option.type === 'check' || option.type === 'fold') return { type: option.type } as PlayerAction;
  const amount = (option as { amount?: number; min?: number }).amount ?? (option as { min?: number }).min ?? 0;
  return { type: option.type, amount } as PlayerAction;
}

function stacks(table: Table): number[] {
  return view(table).seats.map((seat) => seat.stack);
}

const results: Array<{ name: string; ok: boolean; detail: string }> = [];

function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      results.push({ name, ok: true, detail: '' });
    })
    .catch((cause: unknown) => {
      results.push({ name, ok: false, detail: cause instanceof Error ? cause.message : String(cause) });
    });
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual(actual: number | string, expected: number | string, message: string): void {
  if (actual !== expected) throw new Error(`${message}: ожидалось ${expected}, получено ${actual}`);
}

// 1. Лимп SB: BB обязан получить слово, банк 20
await check('лимп SB и опция BB', async () => {
  const table = createTable([1000, 1000]);
  await act(table, pick(table, 'call')!);
  assertEqual(view(table).potTotal, 20, 'банк после лимпа');

  const bbOptions = decision(table).availableActions.map((option) => option.type);
  assert(bbOptions.includes('check'), 'у BB нет чека');
  assert(bbOptions.some((type) => type === 'raise' || type === 'bet'), 'у BB нет рейза');

  await act(table, { type: 'check' });
  assertEqual(view(table).handStage, 'flop', 'стадия после чека BB');
  assertEqual(view(table).potTotal, 20, 'банк на флопе');
});

// 2. Рейз 3 ББ и колл
await check('рейз 3 ББ и колл', async () => {
  const table = createTable([1000, 1000]);
  const raise = decision(table).availableActions.find((option) => option.type === 'raise');
  assert(Boolean(raise), 'нет опции рейза');
  await act(table, { type: 'raise', amount: 30 } as PlayerAction);
  assertEqual(view(table).potTotal, 40, 'банк после рейза 30');

  const call = pick(table, 'call')!;
  await act(table, call);
  assertEqual(view(table).potTotal, 60, 'банк после колла');
  assertEqual(view(table).handStage, 'flop', 'стадия после колла');

  const contributions = view(table).seats.map((seat) => seat.contribution).sort((a, b) => a - b);
  assertEqual(contributions[0]!, 30, 'вклад первого игрока');
  assertEqual(contributions[1]!, 30, 'вклад второго игрока');
});

// 3. 3-бет: рейз 30, ре-рейз 90, колл
await check('3-бет и колл', async () => {
  const table = createTable([1000, 1000]);
  await act(table, { type: 'raise', amount: 30 } as PlayerAction);
  await act(table, { type: 'raise', amount: 90 } as PlayerAction);
  assertEqual(view(table).potTotal, 120, 'банк после 3-бета');
  await act(table, pick(table, 'call')!);
  assertEqual(view(table).potTotal, 180, 'банк после колла 3-бета');
  assertEqual(view(table).handStage, 'flop', 'стадия после 3-бета');
});

// 4. Короткий стек: олл-ин вместо колла
await check('короткий стек уходит в олл-ин', async () => {
  const table = createTable([1000, 60]);
  const before = 1060;

  await act(table, { type: 'raise', amount: 200 } as PlayerAction);
  const options = decision(table).availableActions.map((option) => option.type);
  assert(!options.includes('call'), 'короткому стеку не должны предлагать обычный колл');
  assert(options.includes('all-in'), 'короткому стеку должен быть доступен олл-ин');

  await act(table, pick(table, 'all-in')!);
  const after = stacks(table).reduce((total, stack) => total + stack, 0);
  assertEqual(after, before, 'сумма фишек после олл-ина');
});

// 5. Трое, разные стеки, все в олл-ине: сайд-поты и сохранение фишек
await check('мультиуэй олл-ин сохраняет фишки', async () => {
  const table = createTable([1000, 300, 120]);
  const before = 1420;

  await act(table, { type: 'raise', amount: 1000 } as PlayerAction);
  await act(table, pick(table, 'all-in')!);
  await act(table, pick(table, 'all-in')!);

  const after = stacks(table).reduce((total, stack) => total + stack, 0);
  assertEqual(after, before, 'сумма фишек после мультиуэй-олл-ина');
  assertEqual(view(table).potTotal, 0, 'банк после расчёта');
});

// 6. Полная рука до ривера: банк сходится на каждой улице
await check('банк на всех улицах', async () => {
  const table = createTable([1000, 1000]);
  await act(table, pick(table, 'call')!);
  await act(table, { type: 'check' });
  assertEqual(view(table).potTotal, 20, 'банк на флопе');

  const bet = pick(table, 'bet')!;
  await act(table, bet);
  assertEqual(view(table).potTotal, 20 + Number((bet as { amount?: number }).amount ?? 0), 'банк после бета');
  await act(table, pick(table, 'call')!);

  const expected = view(table).potTotal;
  await act(table, pick(table, 'check') ?? { type: 'check' });
  await act(table, pick(table, 'check') ?? { type: 'check' });
  assert(view(table).potTotal >= expected, 'банк не должен уменьшаться');
});

let failed = 0;
for (const result of results) {
  const mark = result.ok ? 'ok  ' : 'FAIL';
  console.log(`  ${mark} ${result.name}${result.ok ? '' : ` — ${result.detail}`}`);
  if (!result.ok) failed += 1;
}

console.log(`\nИтог: ${results.length - failed}/${results.length} проверок пройдено`);
if (failed > 0) process.exit(1);
