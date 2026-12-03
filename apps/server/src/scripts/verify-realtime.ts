import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { buildApp } from '../app';
import { closeDb, getDb } from '../db/client';
import { migrate } from '../db/migrate';
import { attachRealtime, type RealtimeHandle } from '../realtime';
import { createUserWithRole, loginUser } from '../services/auth';
import { TableRuntime } from '../services/table';
import { credit } from '../services/wallet';

/**
 * Приёмочная проверка Этапа 4 — реалтайм.
 * Запуск: pnpm verify:realtime
 *
 * Поднимает настоящий HTTP-сервер на свободном порту и играет двумя
 * websocket-клиентами, как два телефона за одним столом.
 */

// Приёмка не должна зависеть от ботов: они садятся сами и мешают сценарию.
process.env.BOTS_ENABLED = 'false';

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

interface TableState {
  tableId: string;
  view: {
    stage: string | null;
    actor: string | null;
    holeCards: string[] | null;
    version: number;
    seq: number;
    potTotal: number;
    actions: { type: string; amount?: number }[];
    seats: { userId: string | null; stack: number; isActor: boolean }[];
  };
  presence: { userId: string; online: boolean }[];
  deadline: number | null;
  lastHand: { handNumber: number; pot: number; rake: number } | null;
}

const results: CheckResult[] = [];

function record(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name} — ${detail}`);
}

function connect(port: number, token: string): Promise<ClientSocket> {
  const socket = ioClient(`http://127.0.0.1:${port}`, {
    path: '/socket.io',
    transports: ['websocket'],
    reconnection: false,
    extraHeaders: { cookie: `club_sid=${token}` },
  });

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('не удалось подключиться')), 8000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function nextState(
  socket: ClientSocket,
  predicate: (state: TableState) => boolean,
  timeoutMs = 6000,
): Promise<TableState> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('table:state', handler);
      reject(new Error('не дождались состояния стола'));
    }, timeoutMs);

    const handler = (payload: TableState): void => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off('table:state', handler);
      resolve(payload);
    };

    socket.on('table:state', handler);
  });
}

function emitAck(
  socket: ClientSocket,
  event: string,
  payload: unknown,
  timeoutMs = 6000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`нет ответа на ${event}`)), timeoutMs);
    socket.emit(event, payload, (response: Record<string, unknown>) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

async function main(): Promise<void> {
  console.log('\nЭтап 4 — приёмочная проверка реалтайма\n');

  await migrate();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const password = 'realtimepass123';
  const admin = await createUserWithRole({
    nickname: `rt_admin_${stamp}`,
    password,
    role: 'admin',
  });
  const first = await createUserWithRole({
    nickname: `rt_one_${stamp}`,
    password,
    role: 'player',
  });
  const second = await createUserWithRole({
    nickname: `rt_two_${stamp}`,
    password,
    role: 'player',
  });

  for (const player of [first, second]) {
    await credit(db, {
      userId: player.id,
      amount: 10_000,
      reason: 'admin_adjustment',
      adminId: admin.id,
      note: 'финансирование приёмочного теста реалтайма',
    });
  }

  const table = await TableRuntime.createTable(db, {
    name: `RT ${5}/${10} ${stamp}`,
    smallBlind: 5,
    bigBlind: 10,
    maxSeats: 6,
  });

  const runtime = await TableRuntime.load(db, table.id);
  await runtime.sit(db, first.id, 1_000);
  await runtime.sit(db, second.id, 1_000);

  const app = await buildApp();
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  const realtime: RealtimeHandle = attachRealtime(app);
  realtime.setTurnMs(30_000);

  const tokenFirst = (await loginUser({ nickname: first.nickname, password })).token;
  const tokenSecond = (await loginUser({ nickname: second.nickname, password })).token;

  let a = await connect(port, tokenFirst);
  let b = await connect(port, tokenSecond);

  record(
    'авторизация по cookie в websocket',
    a.connected && b.connected,
    `порт ${port}`,
  );

  // Подписка
  const subscribedA = nextState(a, () => true);
  const subscribeAck = await emitAck(a, 'table:subscribe', { tableId: table.id });
  const subA = await subscribedA;

  const subscribedB = nextState(b, () => true);
  await emitAck(b, 'table:subscribe', { tableId: table.id });
  const subB = await subscribedB;

  record(
    'подписка на стол',
    subscribeAck.ok === true &&
      subA.tableId === table.id &&
      subB.view.seats.length === 6 &&
      subB.view.seats.filter((seat) => seat.userId !== null).length === 2,
    `в срезе ${subB.view.seats.length} мест, занято ${subB.view.seats.filter((seat) => seat.userId !== null).length}`,
  );

  // Раздача
  const waitA = nextState(a, (state) => state.view.stage === 'preflop');
  const waitB = nextState(b, (state) => state.view.stage === 'preflop');
  await runtime.startHand(db);
  await realtime.broadcast(table.id);
  const [stateA, stateB] = await Promise.all([waitA, waitB]);

  record(
    'раздача разослана обоим',
    stateA.view.stage === 'preflop' && stateB.view.stage === 'preflop',
    `стадия ${stateA.view.stage}, банк ${stateA.view.potTotal}`,
  );

  const cardsA = stateA.view.holeCards ?? [];
  const cardsB = stateB.view.holeCards ?? [];
  record(
    'чужие карты не уходят в эфир',
    cardsA.length === 2 && cardsB.length === 2 && JSON.stringify(cardsA) !== JSON.stringify(cardsB),
    `у первого ${cardsA.join(' ')}, у второго ${cardsB.join(' ')}`,
  );

  const sockets = new Map<string, ClientSocket>([
    [first.id, a],
    [second.id, b],
  ]);

  // Действие
  const actorId = stateA.view.actor;
  const actorSocket = actorId ? sockets.get(actorId) : undefined;
  if (!actorId || !actorSocket) {
    record('действие игрока', false, 'нет активного игрока');
  } else {
    const choice =
      stateA.view.actions.find((action) => action.type === 'check') ??
      stateA.view.actions.find((action) => action.type === 'call');

    const action =
      choice?.type === 'call'
        ? { type: 'call', amount: choice.amount ?? 0 }
        : { type: 'check' };

    const waited = nextState(actorSocket, (state) => state.view.seq !== stateA.view.seq);
    const ack = await emitAck(actorSocket, 'table:action', {
      tableId: table.id,
      action,
      expectedVersion: stateA.view.version,
    });
    const updated = await waited;

    record(
      'действие применилось и разослано',
      ack.ok === true && updated.view.seq > stateA.view.seq,
      `изменение ${stateA.view.seq} → ${updated.view.seq}, ответ ${String(ack.ok)}`,
    );

    // Идемпотентность: тот же интент дважды.
    const current = updated;
    const actorNow = current.view.actor;
    const socketNow = actorNow ? sockets.get(actorNow) : undefined;

    if (!socketNow || !actorNow) {
      record('повторный интент отклонён', false, 'нет активного игрока для повтора');
    } else {
      const legal = current.view.actions;
      const preferred =
        legal.find((option) => option.type === 'check') ??
        legal.find((option) => option.type === 'call') ??
        legal.find((option) => option.type === 'fold');

      const repeatAction =
        preferred?.type === 'call'
          ? { type: 'call', amount: preferred.amount ?? 0 }
          : { type: preferred?.type ?? 'fold' };

      const repeat = {
        tableId: table.id,
        action: repeatAction,
        expectedVersion: current.view.version,
      };

      const [firstAck, secondAck] = await Promise.all([
        emitAck(socketNow, 'table:action', repeat),
        emitAck(socketNow, 'table:action', repeat),
      ]);

      const okCount = [firstAck, secondAck].filter((ack) => ack.ok === true).length;
      record(
        'повторный интент отклонён',
        okCount === 1,
        `принято ${okCount} из 2, второй ответ: ${String(
          [firstAck, secondAck].find((ack) => ack.ok !== true)?.error ?? '—',
        )}`,
      );
    }
  }

  // Реконнект
  b.disconnect();
  b = undefined as unknown as ClientSocket;

  const offlineState = await nextState(a, (state) =>
    (state.presence.find((entry) => entry.userId === second.id)?.online ?? true) === false,
  );
  record(
    'обрыв виден в presence',
    offlineState.presence.some((entry) => entry.userId === second.id && !entry.online),
    'второй игрок отмечен офлайн',
  );

  b = await connect(port, tokenSecond);
  sockets.set(second.id, b);
  const reconnectWait = nextState(b, (state) => state.view.seq > 0);
  await emitAck(b, 'table:subscribe', { tableId: table.id });
  const afterReconnect = await reconnectWait;

  const stackAfter = afterReconnect.view.seats.find((seat) => seat.userId === second.id)?.stack;
  record(
    'реконнект возвращает за стол',
    afterReconnect.view.stage !== null &&
      (afterReconnect.view.holeCards?.length ?? 0) === 2 &&
      stackAfter !== undefined,
    `стадия ${afterReconnect.view.stage}, стек ${stackAfter}, игрок снова онлайн`,
  );

  // Таймер хода
  let latest = afterReconnect;
  for (let step = 0; step < 40 && latest.view.stage !== 'settled' && latest.view.actor; step += 1) {
    const socketForActor = sockets.get(latest.view.actor);
    if (!socketForActor) break;
    const choice =
      latest.view.actions.find((action) => action.type === 'check') ??
      latest.view.actions.find((action) => action.type === 'call');
    if (!choice) break;

    const waited = nextState(socketForActor, (state) => state.view.seq !== latest.view.seq);
    const ack = await emitAck(socketForActor, 'table:action', {
      tableId: table.id,
      action:
        choice.type === 'call'
          ? { type: 'call', amount: choice.amount ?? 0 }
          : { type: 'check' },
      expectedVersion: latest.view.version,
    });
    if (ack.ok !== true) break;
    latest = await waited;
  }

  record(
    'раздача доиграна до конца',
    latest.view.stage === null && latest.lastHand !== null,
    `рука ${latest.lastHand?.handNumber ?? '—'}, банк ${latest.lastHand?.pot ?? '—'}, рейк ${latest.lastHand?.rake ?? '—'}`,
  );

  // Ограничение частоты: рука закрыта, действия всё равно отклоняются,
  // но лимит частоты считает их и должен сработать.
  const flood = await Promise.all(
    Array.from({ length: 16 }, () =>
      emitAck(b, 'table:action', {
        tableId: table.id,
        action: { type: 'check' },
        expectedVersion: 0,
      }),
    ),
  );
  const limited = flood.filter((ack) => ack.error === 'rate_limited').length;
  record('флуд ограничен', limited > 0, `${limited} из 16 ответов ограничены`);

  realtime.setTurnMs(1_200);
  const startWait = nextState(b, (state) => state.view.stage === 'preflop');
  await runtime.startHand(db);
  await realtime.broadcast(table.id);
  const fresh = await startWait;

  const timeoutWait = nextState(
    b,
    (state) => state.view.seq !== fresh.view.seq,
    6000,
  );
  const afterTimeout = await timeoutWait;

  record(
    'таймер хода играет пас за игрока',
    afterTimeout.view.seq > fresh.view.seq,
    `изменение ${fresh.view.seq} → ${afterTimeout.view.seq} без действия игрока`,
  );

  realtime.setTurnMs(30_000);

  await a.close();
  await b?.close();
  await realtime.close();
  await app.close();
  await closeDb().catch(() => undefined);

  const failed = results.filter((result) => !result.ok);
  console.log(
    `Итог: ${results.length - failed.length}/${results.length} проверок пройдено${
      failed.length > 0 ? ' — ЕСТЬ ОШИБКИ' : ''
    }\n`,
  );
  process.exit(failed.length > 0 ? 1 : 0);
}

try {
  await main();
} catch (error) {
  console.error('\nПадение приёмки:', error);
  await closeDb().catch(() => undefined);
  process.exit(1);
}
