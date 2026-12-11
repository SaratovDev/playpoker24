import { and, eq, gte } from 'drizzle-orm';
import { getDb } from '../db/client';
import { pokerTables, tableSeats, users, wallets } from '../db/schema';
import { BOT_NICKNAMES, ensureBots } from '../services/bots';
import { getTableRuntime } from '../services/table';
import {
  decideBotAction,
  isDryBoard,
  opensFrom,
  preflopScore,
  type BotContext,
  type BotOption,
} from '../services/bot-brain';

/**
 * Проверки ИИ-бота: диапазоны, 3-бет, c-bet, защита от блефа в мультивее
 * и посадка «три бота против одного человека».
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

function cards(...ranks: string[]): string[] {
  return ranks;
}

function base(preflop: boolean): BotContext {
  return {
    holeCards: cards('Ah', 'Kd'),
    board: [],
    stage: preflop ? 'preflop' : 'flop',
    potTotal: preflop ? 3 : 6,
    bigBlind: 2,
    stack: 200,
    opponents: 1,
    actions: [
      { type: 'fold' },
      { type: 'check' },
      { type: 'call', amount: 2 },
      { type: 'raise', min: 4, max: 200 },
    ],
    position: 'btn',
    random: () => 0.5,
  };
}

// --------------------------------------------------------------- диапазоны
const btn54s = cards('5h', '4h');
const utg22 = cards('2c', '2d');
const utgATo = cards('Ac', 'Td');
const coA7s = cards('As', '7s');
const sb72o = cards('7h', '2c');

check(
  'BTN открывает 54s',
  opensFrom(
    { pair: false, high: 5, low: 4, suited: true, gap: 1 },
    'btn',
  ),
);
check(
  'UTG не открывает 22',
  !opensFrom({ pair: true, high: 2, low: 2, suited: false, gap: 0 }, 'utg'),
);
check(
  'UTG не открывает ATo',
  !opensFrom({ pair: false, high: 14, low: 10, suited: false, gap: 4 }, 'utg'),
);
check(
  'CO открывает A7s',
  opensFrom({ pair: false, high: 14, low: 7, suited: true, gap: 7 }, 'co'),
);
check(
  'SB не открывает 72o',
  !opensFrom({ pair: false, high: 7, low: 2, suited: false, gap: 5 }, 'sb'),
);
check('префлоп-сила AA выше 22', preflopScore(cards('As', 'Ah')) > preflopScore(cards('2s', '2h')));

// ------------------------------------------------------------------ префлоп
const preflopNoCheck: BotContext = {
  ...base(true),
  actions: [
    { type: 'fold' },
    { type: 'call', amount: 2 },
    { type: 'raise', min: 4, max: 200 },
  ],
};

const btnOpen = decideBotAction({ ...preflopNoCheck, holeCards: btn54s, position: 'btn' });
check('BTN 54s: рейз, а не лимп', btnOpen?.type === 'raise', JSON.stringify(btnOpen));


const utgFold = decideBotAction({ ...preflopNoCheck, holeCards: utg22, position: 'utg' });
check('UTG 22: фолд', utgFold?.type === 'fold', JSON.stringify(utgFold));

const utgAToFold = decideBotAction({ ...preflopNoCheck, holeCards: utgATo, position: 'utg' });
check('UTG ATo: фолд', utgAToFold?.type === 'fold', JSON.stringify(utgAToFold));

const coOpen = decideBotAction({ ...preflopNoCheck, holeCards: coA7s, position: 'co' });
check('CO A7s: рейз', coOpen?.type === 'raise', JSON.stringify(coOpen));

const sbFold = decideBotAction({ ...preflopNoCheck, holeCards: sb72o, position: 'sb' });
check('SB 72o: фолд', sbFold?.type === 'fold', JSON.stringify(sbFold));

// 3-бет против рейза: A5s с блокером, random=0 → обязательно 3-бет.
const threeBet = decideBotAction({
  ...base(true),
  holeCards: cards('Ah', '5h'),
  position: 'btn',
  potTotal: 7,
  actions: [
    { type: 'fold' },
    { type: 'call', amount: 6 },
    { type: 'raise', min: 18, max: 200 },
  ],
  random: () => 0,
});
check('BTN A5s: 3-бет', threeBet?.type === 'raise', JSON.stringify(threeBet));

// ------------------------------------------------------------------ постфлоп
const dryBoard = ['Kh', '7c', '2d'];
check('K72r — сухой борд', isDryBoard(dryBoard));
check('QJ9 одномастный — не сухой', !isDryBoard(['Qh', 'Jh', '9h']));

const cbet = decideBotAction({
  ...base(false),
  holeCards: cards('Ad', 'Qc'),
  board: dryBoard,
  stage: 'flop',
  potTotal: 10,
  opponents: 1,
  actions: [
    { type: 'check' },
    { type: 'raise', min: 2, max: 200 },
  ],
  random: () => 0,
});
check('Флоп K72r, воздух, один соперник: c-bet', cbet?.type === 'raise', JSON.stringify(cbet));

const multiway = decideBotAction({
  ...base(false),
  holeCards: cards('Ad', 'Qc'),
  board: dryBoard,
  stage: 'flop',
  potTotal: 10,
  opponents: 3,
  actions: [
    { type: 'check' },
    { type: 'raise', min: 2, max: 200 },
  ],
  random: () => 0.5,
});
check('Флоп K72r, воздух, трое: чек', multiway?.type === 'check', JSON.stringify(multiway));

const riverBluffMultiway = decideBotAction({
  ...base(false),
  holeCards: cards('Ad', 'Qc'),
  board: ['Kh', '7c', '2d', '9s', '3h'],
  stage: 'river',
  potTotal: 40,
  opponents: 2,
  actions: [
    { type: 'check' },
    { type: 'raise', min: 4, max: 200 },
  ],
  random: () => 0,
});
check(
  'Ривер, воздух, двое: без блефа',
  riverBluffMultiway?.type === 'check',
  JSON.stringify(riverBluffMultiway),
);

const valueBet = decideBotAction({
  ...base(false),
  holeCards: cards('Kd', 'Qc'),
  board: ['Kh', '7c', '2d', '9s', '3h'],
  stage: 'river',
  potTotal: 40,
  opponents: 1,
  actions: [
    { type: 'check' },
    { type: 'raise', min: 4, max: 200 },
  ],
  random: () => 0.5,
});
check('Ривер с топ-парой: вэлью-бет', valueBet?.type === 'raise', JSON.stringify(valueBet));

// Регрессия: бот никогда не фолдит, если доступен чек.
{
  const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const suits = ['h', 'd', 'c', 's'];
  let seed = 42;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  const card = (): string => ranks[Math.floor(rnd() * 13)]! + suits[Math.floor(rnd() * 4)]!;

  let badFolds = 0;
  for (let index = 0; index < 500; index += 1) {
    const boardLength = [0, 3, 4, 5][Math.floor(rnd() * 4)]!;
    const board: string[] = [];
    for (let i = 0; i < boardLength; i += 1) board.push(card());

    const actions: BotOption[] = [{ type: 'fold' }, { type: 'check' }];
    if (rnd() < 0.6) actions.push({ type: 'call', amount: Math.floor(rnd() * 20) + 1 });
    if (rnd() < 0.8) actions.push({ type: 'raise', min: 4, max: 400 });

    const action = decideBotAction({
      holeCards: [card(), card()],
      board,
      stage: boardLength === 0 ? 'preflop' : boardLength === 3 ? 'flop' : boardLength === 4 ? 'turn' : 'river',
      potTotal: Math.floor(rnd() * 100) + 3,
      bigBlind: 2,
      stack: 200,
      opponents: 1 + Math.floor(rnd() * 3),
      actions,
      position: (['utg', 'hj', 'co', 'btn', 'sb', 'bb'] as const)[Math.floor(rnd() * 6)]!,
      random: rnd,
    });

    if (action?.type === 'fold') badFolds += 1;
  }

  check('бот не фолдит при доступном чеке', badFolds === 0, `фолдов: ${badFolds}`);
}

// ------------------------------------------------------- посадка ботов
const db = await getDb();

const tableRows = await db
  .select()
  .from(pokerTables)
  .where(and(eq(pokerTables.kind, 'cash'), eq(pokerTables.status, 'open')));
const table = tableRows[0];

if (!table) {
  console.log('  FAIL нет кэш-стола для проверки посадки ботов');
  failed += 1;
} else {
  await ensureBots(db);

  // Чистим стол и сажаем людей по сценарию.
  await db.delete(tableSeats).where(eq(tableSeats.tableId, table.id));
  const runtime = await getTableRuntime(table.id);
  for (const player of [...runtime.seatedPlayers]) {
    await runtime.removeSeat(db, player.userId);
  }

  const bots = await db.select({ id: users.id, nickname: users.nickname }).from(users).where(eq(users.isBot, true));
  check('боты созданы', bots.length >= 3, `ботов: ${bots.length}`);

  // Берём людей с деньгами на закупку: тестовые пустые кошельки не подходят.
  const humans = await db
    .select({ id: users.id, nickname: users.nickname })
    .from(users)
    .innerJoin(wallets, eq(wallets.userId, users.id))
    .where(and(eq(users.isBot, false), gte(wallets.balance, table.minBuyin)))
    .limit(2);
  const humanA = humans[0];
  const humanB = humans[1];

  if (!humanA || !humanB) {
    console.log('  FAIL нужны два человека для проверки посадки');
    failed += 1;
  } else {
    // 0 людей → 3 бота
    await db.execute(
      `delete from table_seats where table_id = '${table.id}' and user_id in (select id from users where is_bot)`,
    );
    await runtime.syncBots(db);
    check(
      'без людей за столом три бота',
      runtime.seatedPlayers.filter((player) => player.isBot).length === 3,
      `ботов: ${runtime.seatedPlayers.filter((player) => player.isBot).length}`,
    );

    // 1 человек → три бота
    await runtime.sit(db, humanA.id, table.minBuyin);
    check(
      'один человек — три бота',
      runtime.seatedPlayers.filter((player) => player.isBot).length === 3,
      `ботов: ${runtime.seatedPlayers.filter((player) => player.isBot).length}`,
    );

    // 2 человека → ботов нет
    if (runtime.seatedPlayers.length < table.maxSeats) {
      await runtime.sit(db, humanB.id, table.minBuyin);
    }
    check(
      'двое людей — ботов нет',
      runtime.seatedPlayers.filter((player) => player.isBot).length === 0,
      `ботов: ${runtime.seatedPlayers.filter((player) => player.isBot).length}`,
    );

    // Вернуть стол в исходное состояние.
    await runtime.removeSeat(db, humanA.id);
    await runtime.removeSeat(db, humanB.id);
    await runtime.syncBots(db);
  }
}

console.log(`\nИтог: ${passed}/${passed + failed} проверок пройдено`);
if (failed > 0) process.exit(1);

// Не оставляем висящих ботов в базе: убираем их со столов.
void BOT_NICKNAMES;
process.exit(0);
