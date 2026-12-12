import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import type { PlayerAction } from '@club/engine';
import { config } from '../config';
import { getDb } from '../db/client';
import { SESSION_COOKIE } from '../http/auth';
import { AppError } from '../lib/errors';
import { resolveSession, type PublicUser } from '../services/auth';
import { decideBotAction, type BotContext } from '../services/bot-brain';
import { getTableRuntime, type TableRuntime } from '../services/table';
import { isTournamentPaused } from '../services/tournament-lifecycle';
import { ACHIEVEMENTS } from '../services/achievements';

/**
 * Реалтайм: одна комната на стол.
 *
 * Правила:
 *  - авторизация по той же cookie, что и HTTP: отдельного токена нет;
 *  - карты рассылаются каждому персонально: чужой снапшот не уходит в эфир;
 *  - повторное действие отклоняется по версии снапшота, а не по таймеру;
 *  - обрыв связи не останавливает стол — за это отвечает серверный таймер хода.
 */

const ALLOWED_ORIGINS = new Set([config.WEB_ORIGIN.replace(/\/$/, '')]);

/**
 * Браузер всегда присылает Origin. Не пускаем чужой origin, иначе страница
 * на соседнем поддомене откроет сокет с cookie жертвы (CSWSH).
 * Клиенты без Origin (нативные, curl) не имеют ambient-cookie вектора.
 */
function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  return ALLOWED_ORIGINS.has(origin.replace(/\/$/, ''));
}

const ACTION_WINDOW_MS = 5_000;
const ACTIONS_PER_WINDOW = 12;
const MAX_SUBSCRIPTIONS_PER_SOCKET = 20;

let io: Server | undefined;
let turnMs = 30_000;

const turnTimers = new Map<string, { handle: NodeJS.Timeout; deadline: number; actor: string }>();
const budgets = new WeakMap<Socket, { count: number; resetAt: number }>();

/** Таймеры окна докупки: по истечении обнулившийся уходит в наблюдатели. */
const rebuyTimers = new Map<string, { handle: NodeJS.Timeout; deadline: number }>();

/** Таймеры ботов: один на стол, чтобы бот не ходил дважды. */
const botTimers = new Map<string, { handle: NodeJS.Timeout; key: string }>();

/**
 * Сторожевые таймеры ботов.
 *
 * Раньше они не отменялись после хода: старый сторож срабатывал, когда тот же
 * бот получал ход на следующей улице, и сбрасывал его фолдом — иногда при
 * доступном чеке. Держим один сторож на стол и снимаем при ходе.
 */
const botWatchdogs = new Map<string, NodeJS.Timeout>();

function clearBotWatchdog(tableId: string): void {
  const pending = botWatchdogs.get(tableId);
  if (pending) {
    clearTimeout(pending);
    botWatchdogs.delete(tableId);
  }
}

/** Паузы: на смену улицы и на показ результата раздачи. */
/**
 * Темп раздачи на сервере. Должен совпадать с клиентским `table-timing.ts`:
 * клиент за это время доигрывает появление карт, сервер держит торговлю.
 * Разные паузы по улицам не случайны — флоп надо собрать целиком, к риверу
 * глаз уже в ритме.
 */
const STREET_PAUSE_MS: Record<string, number> = {
  flop: 620,
  turn: 450,
  river: 550,
};
const SHOWDOWN_PAUSE_MS = 4_000;
const NEXT_HAND_MS = 1_000;

const lastStageByTable = new Map<string, string>();

/** Раздачи, по которым уже разослали уведомления о достижениях. */
const announcedAchievements = new Map<string, string>();
const streetPauseUntil = new Map<string, number>();

/**
 * Подписки по сокету. Нужны потому, что Socket.IO очищает `socket.rooms`
 * до события `disconnect`, и без этой карты обрыв не виден остальным игрокам.
 */
const subscriptions = new Map<string, Set<string>>();

function roomOf(tableId: string): string {
  return `table:${tableId}`;
}

/**
 * Перепроверяет сессию перед каждым событием: logout и блокировка должны
 * действовать и на уже открытый сокет, а не только на HTTP.
 */
async function requireSocketUser(socket: Socket): Promise<PublicUser | null> {
  const token = (socket.data as { token?: string }).token;
  const user = token ? await resolveSession(token) : null;
  if (!user) {
    return null;
  }
  (socket.data as { user?: PublicUser }).user = user;
  return user;
}

function userOf(socket: Socket): PublicUser | undefined {
  return (socket.data as { user?: PublicUser }).user;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    return decodeURIComponent(part.slice(separator + 1).trim());
  }
  return undefined;
}

function consumeActionBudget(socket: Socket): boolean {
  const now = Date.now();
  const bucket = budgets.get(socket) ?? { count: 0, resetAt: now + ACTION_WINDOW_MS };
  if (bucket.resetAt <= now) {
    bucket.count = 0;
    bucket.resetAt = now + ACTION_WINDOW_MS;
  }
  bucket.count += 1;
  budgets.set(socket, bucket);
  return bucket.count <= ACTIONS_PER_WINDOW;
}

/**
 * Таймер докупки. Пока окно открыто, стол ждёт; по истечении игрок уходит
 * в наблюдатели, и следующая раздача стартует уже без него.
 */
function scheduleRebuyTimer(tableId: string, runtime: TableRuntime): void {
  const windows = runtime.rebuyWindows;
  const existing = rebuyTimers.get(tableId);

  if (windows.length === 0) {
    if (existing) {
      clearTimeout(existing.handle);
      rebuyTimers.delete(tableId);
    }
    return;
  }

  const nearest = Math.min(...windows.map((window) => window.deadline));
  if (existing && existing.deadline === nearest) return;
  if (existing) clearTimeout(existing.handle);

  const handle = setTimeout(
    () => {
      rebuyTimers.delete(tableId);
      void (async () => {
        try {
          const db = await getDb();
          const current = await getTableRuntime(tableId);
          await current.expireRebuys(db);
        } catch {
          // Стол мог закрыться — просто пересчитаем окна ниже.
        }
        await broadcastTable(tableId);
      })();
    },
    Math.max(0, nearest - Date.now()) + 250,
  );
  handle.unref?.();

  rebuyTimers.set(tableId, { handle, deadline: nearest });
}

/** Таймер хода: если игрок молчит, сервер играет за него пас. */
function scheduleTurnTimer(tableId: string, runtime: TableRuntime): number | null {
  if (!runtime.isHandInProgress) {
    const current = turnTimers.get(tableId);
    if (current) {
      clearTimeout(current.handle);
      turnTimers.delete(tableId);
    }
    return null;
  }

  const actor = runtime.currentActor;
  if (!actor) return null;

  // За бота ход не держим: у ботов свой сторож, а общий таймер мог
  // «догнать» бота на следующей улице и сбросить его в пас.
  const actorSeat = runtime.seatedPlayers.find((player) => player.userId === actor);
  if (actorSeat?.isBot) {
    const existing = turnTimers.get(tableId);
    if (existing) {
      clearTimeout(existing.handle);
      turnTimers.delete(tableId);
    }
    return null;
  }

  // Таймер не перезапускаем, если ход у того же игрока: иначе частая
  // рассылка (например, поддержание турнирных столов) бесконечно
  // отодвигала автопас, и офлайн-игрок никогда не получал фолд.
  const existing = turnTimers.get(tableId);
  if (existing && existing.actor === actor) return existing.deadline;

  if (existing) clearTimeout(existing.handle);

  const deadline = Date.now() + turnMs;
  const handle = setTimeout(() => {
    void handleTurnTimeout(tableId, actor);
  }, turnMs);
  handle.unref?.();

  turnTimers.set(tableId, { handle, deadline, actor });
  return deadline;
}

async function handleTurnTimeout(tableId: string, actor: string): Promise<void> {
  // Снимаем запись: таймер отработал, и следующий ход должен получить новый.
  const fired = turnTimers.get(tableId);
  if (fired && fired.actor === actor) turnTimers.delete(tableId);

  try {
    const runtime = await getTableRuntime(tableId);
    if (!runtime.isHandInProgress || runtime.currentActor !== actor) return;

    // Диагностика: таймаут бота при свободном чеке — значит, он не сходил сам.
    const timedSeat = runtime.seatedPlayers.find((player) => player.userId === actor);
    if (timedSeat?.isBot) {
      const view = runtime.clientView(actor);
      if (view.actions.some((option) => option.type === 'check')) {
        console.error('[bot] таймаут при доступном чеке', tableId, actor);
      }
    }

    const db = await getDb();

    // В турнире из-за стола не выводим: там вылет — это вылет.
    const cashTable = runtime.table.kind !== 'tournament';

    // Запоминаем стек до действия: игрок вернётся ровно с ним.
    if (cashTable) runtime.markTimeoutReturn(actor);
    await runtime.act(db, actor, { type: 'fold' });

    // Один таймаут — и игрок уходит в наблюдатели, чтобы блайнды не ели стек.
    if (cashTable) await runtime.requestLeave(db, actor);
    await broadcastTable(tableId);
  } catch (cause) {
    // Игрок уже сходил или рука закрылась — молча выходим.
    if (process.env.TABLE_DEBUG === 'true') {
      console.error('[turn-timeout]', tableId, actor, cause instanceof Error ? cause.message : cause);
    }
  }
}

/** Рассылка состояния всем, кто подписан на стол. */
export async function broadcastTable(tableId: string): Promise<void> {
  if (!io) return;

  let runtime: TableRuntime;
  try {
    runtime = await getTableRuntime(tableId);
  } catch {
    return;
  }

  // Зависшая рука (нет актора, но и не закрыта) доигрывается до рассылки.
  if (runtime.isHandInProgress && !runtime.currentActor) {
    try {
      const db = await getDb();
      await runtime.settleIfStuck(db);
    } catch {
      // Если не вышло — состояние просто уйдёт как есть.
    }
  }

  const deadline = scheduleTurnTimer(tableId, runtime);
  scheduleRebuyTimer(tableId, runtime);

  // Смена улицы: даём людям посмотреть новые карты, прежде чем боты продолжат.
  const stageNow = runtime.stage;
  const previousStage = lastStageByTable.get(tableId);
  if (
    stageNow &&
    previousStage &&
    stageNow !== previousStage &&
    (stageNow === 'flop' || stageNow === 'turn' || stageNow === 'river')
  ) {
    streetPauseUntil.set(tableId, Date.now() + (STREET_PAUSE_MS[stageNow] ?? 500));
  }
  lastStageByTable.set(tableId, stageNow ?? '');

  // Стол обязан доиграть раздачу даже без зрителей: иначе игрок, нажавший
  // «Выйти» посреди руки, остался бы заперт за столом навсегда.
  void scheduleBotTurn(tableId);

  const room = io.sockets.adapter.rooms.get(roomOf(tableId));

  if (!room || room.size === 0) return;

  const online = new Set<string>();
  for (const socketId of room) {
    const socket = io.sockets.sockets.get(socketId);
    const user = socket ? userOf(socket) : undefined;
    if (user) online.add(user.id);
  }

  for (const socketId of room) {
    const socket = io.sockets.sockets.get(socketId);
    const user = socket ? userOf(socket) : undefined;
    if (!socket || !user) continue;

    socket.emit('table:state', {
      tableId,
      view: runtime.clientView(user.id),
      presence: runtime.seatedPlayers.map((player) => ({
        userId: player.userId,
        nickname: player.nickname,
        stack: player.stack,
        online: online.has(player.userId),
      })),
      deadline,
      serverTime: Date.now(),
      lastHand: runtime.lastHandResult ?? null,
    });
  }

  // Достижения, открытые в раздаче: своё — модалкой, чужое — короткой строкой.
  const lastHand = runtime.lastHandResult;
  if (lastHand && lastHand.awarded.length > 0 && announcedAchievements.get(tableId) !== lastHand.handId) {
    announcedAchievements.set(tableId, lastHand.handId);

    for (const entry of lastHand.awarded) {
      const achievements = entry.codes.map((code) => {
        const definition = ACHIEVEMENTS.find((item) => item.code === code);
        return {
          code,
          title: definition?.title ?? code,
          tier: definition?.tier ?? 'comet',
          legend: definition?.legend ?? '',
        };
      });

      io.to(roomOf(tableId)).emit('achievement:earned', {
        tableId,
        handId: lastHand.handId,
        userId: entry.userId,
        nickname: entry.nickname,
        achievements,
      });
    }
  }
}

function positionOf(
  dealerSeat: number | null,
  seatIndex: number,
  maxSeats: number,
): BotContext['position'] {
  if (dealerSeat === null) return 'co';
  const relative = (seatIndex - dealerSeat + maxSeats) % maxSeats;

  if (maxSeats === 2) {
    return relative === 0 ? 'btn' : 'bb';
  }

  if (relative === 0) return 'btn';
  if (relative === 1) return 'sb';
  if (relative === 2) return 'bb';
  if (relative === 3) return 'utg';
  if (relative === 4) return 'hj';
  return 'co';
}

/**
 * Ход бота или автостарт следующей раздачи.
 *
 * Планируется после каждой рассылки состояния: пока за столом есть боты,
 * они сами доигрывают руку и начинают следующую. Как только садится второй
 * человек, ботов убирает syncBots, и здесь просто нечего делать.
 */
/**
 * Планирует следующий шаг стола: автостарт раздачи или ход бота.
 *
 * Важно: повторный вызов с тем же ключом не пересоздаёт таймер. Иначе
 * регулярная рассылка (поддержание турнирных столов) бесконечно сдвигала
 * паузу между раздачами, и стол замирал после вскрытия.
 */
async function scheduleBotTurn(tableId: string): Promise<void> {
  let runtime: TableRuntime;
  try {
    runtime = await getTableRuntime(tableId);
  } catch {
    return;
  }

  const pending = botTimers.get(tableId);
  const clearPending = (): void => {
    if (pending) {
      clearTimeout(pending.handle);
      botTimers.delete(tableId);
    }
    clearBotWatchdog(tableId);
  };

  if (!runtime.isHandInProgress) {
    const ready =
      runtime.seatedPlayers.filter((player) => player.stack > 0).length >= 2 &&
      runtime.humanCount > 0;

    if (!ready) {
      clearPending();
      return;
    }
    if (pending?.key === 'auto') return;

    clearPending();

    // После вскрышки держим паузу дольше — успеть увидеть карты и победителя.
    const pause = runtime.lastHandResult?.showdown ? SHOWDOWN_PAUSE_MS : NEXT_HAND_MS;

    const handle = setTimeout(() => {
      botTimers.delete(tableId);
      void autoStartHand(tableId);
    }, pause);
    handle.unref?.();
    botTimers.set(tableId, { handle, key: 'auto' });
    return;
  }

  // Ход бота: на турнирных столах боты-заполнители разрешены всегда,
  // в кэше — только по флагу окружения.
  const tournamentTable = runtime.table.kind === 'tournament';
  // Боты в кэше включены по умолчанию; выключить можно флагом BOTS_ENABLED=false.
  if (!tournamentTable && process.env.BOTS_ENABLED === 'false') {
    clearPending();
    return;
  }

  const actor = runtime.currentActor;
  if (!actor) {
    clearPending();
    return;
  }

  const seat = runtime.seatedPlayers.find((player) => player.userId === actor);
  if (!seat?.isBot) {
    clearPending();
    return;
  }

  const key = `bot:${actor}`;
  if (pending?.key === key) return;

  clearPending();
  clearBotWatchdog(tableId);

  const pauseLeft = Math.max(0, (streetPauseUntil.get(tableId) ?? 0) - Date.now());
  const delay = 600 + Math.floor(Math.random() * 700) + pauseLeft;
  const handle = setTimeout(() => {
    botTimers.delete(tableId);
    void playBotTurn(tableId, actor);
  }, delay);
  handle.unref?.();
  botTimers.set(tableId, { handle, key });

  /**
   * Страховка: если бот почему-то не сходил (например, олл-ин перед ним
   * сузил набор действий), через несколько секунд за него играет пас.
   */
  const watchdog = setTimeout(() => {
    botWatchdogs.delete(tableId);
    void (async () => {
      // Ход мог уйти дальше: тогда старый сторож не имеет права фолдить.
      const fresh = await getTableRuntime(tableId).catch(() => null);
      if (!fresh || !fresh.isHandInProgress || fresh.currentActor !== actor) return;
      await handleTurnTimeout(tableId, actor);
    })();
  }, delay + 6_000);
  watchdog.unref?.();
  botWatchdogs.set(tableId, watchdog);
}

async function autoStartHand(tableId: string): Promise<void> {
  try {
    const db = await getDb();
    const runtime = await getTableRuntime(tableId);

    // Турнир на паузе: идёт пересадка между столами.
    if (
      runtime.table.kind === 'tournament' &&
      runtime.table.tournamentId &&
      isTournamentPaused(runtime.table.tournamentId)
    ) {
      return;
    }

    // Точка синхронизации ботов: между раздачами можно и убрать их
    // (сел второй человек), и добрать.
    await runtime.syncBots(db);

    if (runtime.isHandInProgress) return;
    // Без живых игроков новые раздачи не начинаем — только доигрываем текущую.
    if (runtime.humanCount === 0) return;
    // Кто-то обнулился и решает, докупаться ли: ждём, но не дольше 10 секунд.
    if (runtime.hasPendingRebuys) return;
    if (runtime.seatedPlayers.filter((player) => player.stack > 0).length < 2) return;

    await runtime.startHand(db);
    await broadcastTable(tableId);
  } catch {
    // Стол ещё не готов — попробуем на следующей рассылке.
  }
}

async function playBotTurn(tableId: string, botId: string): Promise<void> {
  clearBotWatchdog(tableId);
  try {
    const db = await getDb();
    const runtime = await getTableRuntime(tableId);
    if (!runtime.isHandInProgress || runtime.currentActor !== botId) return;

    const view = runtime.clientView(botId);
    const seat = view.seats.find((entry) => entry.userId === botId);
    if (!seat) return;

    const context = {
      holeCards: view.holeCards ?? [],
      board: [
        ...(view.board.flop ?? []),
        ...(view.board.turn ? [view.board.turn] : []),
        ...(view.board.river ? [view.board.river] : []),
      ],
      stage: view.stage ?? 'preflop',
      potTotal: view.potTotal,
      bigBlind: view.table.bigBlind,
      stack: seat.stack,
      actions: view.actions,
      // Живые соперники в раздаче: бот не блефует против двоих и больше.
      opponents: view.seats.filter(
        (entry) => entry.userId !== null && entry.userId !== botId && !entry.isFolded,
      ).length,
      position: positionOf(view.dealerSeat, seat.seatIndex, view.table.maxSeats),
    };

    const action = decideBotAction(context) ?? safeAction(view.actions);
    if (!action) return;

    // Диагностика: фолд при доступном чеке — баг, а не стратегия.
    if (action.type === 'fold' && view.actions.some((option) => option.type === 'check')) {
      console.error('[bot] фолд при доступном чеке', tableId, botId);
    }

    try {
      await runtime.act(db, botId, action);
    } catch {
      // Выбранное действие оказалось нелегальным (например, после олл-ина
      // рейз больше недоступен) — пробуем самое безопасное.
      const fallback = safeAction(view.actions);
      if (!fallback) return;
      await runtime.act(db, botId, fallback);
    }

    await broadcastTable(tableId);
  } catch {
    // Не смог — раздачу закроет серверный таймер хода.
  }
}

/**
 * Действие, которое движок примет почти всегда: чек, колл или пас.
 * Нужно как страховка, чтобы бот не «завис» на невозможном рейзе.
 */
function safeAction(
  actions: readonly { type: string; amount?: number }[],
): PlayerAction | null {
  const check = actions.find((option) => option.type === 'check');
  if (check) return { type: 'check' } as PlayerAction;

  const call = actions.find((option) => option.type === 'call');
  if (call) return { type: 'call', amount: call.amount ?? 0 } as PlayerAction;

  const fold = actions.find((option) => option.type === 'fold');
  if (fold) return { type: 'fold' } as PlayerAction;

  const allIn = actions.find((option) => option.type === 'all-in');
  if (allIn) return { type: 'all-in', amount: allIn.amount ?? 0 } as PlayerAction;

  return null;
}

export interface RealtimeHandle {
  readonly io: Server;
  broadcast: (tableId: string) => Promise<void>;
  setTurnMs: (value: number) => void;
  close: () => Promise<void>;
}

/** Немедленно отключает сокеты конкретной сессии (logout). */
export function disconnectRealtimeToken(token: string): void {
  if (!io) return;
  for (const socket of io.sockets.sockets.values()) {
    if ((socket.data as { token?: string }).token === token) socket.disconnect(true);
  }
}

/** Немедленно отключает все сокеты пользователя (блокировка). */
export function disconnectRealtimeUser(userId: string): void {
  if (!io) return;
  for (const socket of io.sockets.sockets.values()) {
    if ((socket.data as { user?: PublicUser }).user?.id === userId) socket.disconnect(true);
  }
}

export function attachRealtime(app: FastifyInstance): RealtimeHandle {
  const server = new Server(app.server, {
    path: '/socket.io',
    cors: {
      origin: config.WEB_ORIGIN,
      credentials: true,
    },
    // Клиент на мобильной сети может пропасть на минуту — не рвём сразу.
    pingTimeout: 25_000,
    pingInterval: 10_000,
  });

  io = server;

  server.use(async (socket, next) => {
    try {
      if (!originAllowed(socket.request.headers.origin)) {
        next(new Error('forbidden_origin'));
        return;
      }

      const token = readCookie(socket.request.headers.cookie, SESSION_COOKIE);
      const user = token ? await resolveSession(token) : null;
      if (!user || !token) {
        next(new Error('unauthorized'));
        return;
      }
      (socket.data as { user?: PublicUser }).user = user;
      (socket.data as { token?: string }).token = token;
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  // Даже если клиент молчит, отозванная сессия не должна висеть вечно.
  const sessionSweep = setInterval(() => {
    for (const socket of server.sockets.sockets.values()) {
      const token = (socket.data as { token?: string }).token;
      if (!token) {
        socket.disconnect(true);
        continue;
      }
      void resolveSession(token)
        .then((user) => {
          if (!user) socket.disconnect(true);
        })
        .catch(() => socket.disconnect(true));
    }
  }, 60_000);
  sessionSweep.unref?.();

  server.on('connection', (socket) => {
    const user = userOf(socket);
    if (!user) {
      socket.disconnect(true);
      return;
    }

    socket.on('table:subscribe', async (payload, ack) => {
      const current = await requireSocketUser(socket);
      if (!current) {
        ack?.({ ok: false, error: 'unauthorized' });
        socket.disconnect(true);
        return;
      }

      if (!consumeActionBudget(socket)) {
        ack?.({ ok: false, error: 'rate_limited', message: 'Слишком часто' });
        return;
      }

      const tableId = typeof payload?.tableId === 'string' ? payload.tableId : '';
      if (!tableId) {
        ack?.({ ok: false, error: 'bad_table' });
        return;
      }

      const tables = subscriptions.get(socket.id) ?? new Set<string>();
      if (!tables.has(tableId) && tables.size >= MAX_SUBSCRIPTIONS_PER_SOCKET) {
        ack?.({ ok: false, error: 'too_many_tables' });
        return;
      }

      await socket.join(roomOf(tableId));
      tables.add(tableId);
      subscriptions.set(socket.id, tables);

      // Самовосстановление стола: если состояние разъехалось (например, после
      // перезапуска остались «мёртвые» места), приводим ботов в соответствие
      // с числом живых игроков, как только кто-то открыл стол.
      try {
        const db = await getDb();
        const runtime = await getTableRuntime(tableId);
        await runtime.syncBots(db);
      } catch {
        // Стол недоступен — рассылка ниже всё равно покажет, что есть.
      }

      await broadcastTable(tableId);
      ack?.({ ok: true });
    });

    socket.on('table:leave', async (payload) => {
      if (!(await requireSocketUser(socket))) {
        socket.disconnect(true);
        return;
      }

      const tableId = typeof payload?.tableId === 'string' ? payload.tableId : '';
      if (!tableId) return;
      subscriptions.get(socket.id)?.delete(tableId);
      await socket.leave(roomOf(tableId));
      await broadcastTable(tableId);
    });

    socket.on('table:action', async (payload, ack) => {
      const current = await requireSocketUser(socket);
      if (!current) {
        ack?.({ ok: false, error: 'unauthorized' });
        socket.disconnect(true);
        return;
      }

      if (!consumeActionBudget(socket)) {
        ack?.({ ok: false, error: 'rate_limited', message: 'Слишком часто' });
        return;
      }

      const tableId = typeof payload?.tableId === 'string' ? payload.tableId : '';
      const action = payload?.action as PlayerAction | undefined;
      if (!tableId || !action || typeof action.type !== 'string') {
        ack?.({ ok: false, error: 'bad_request' });
        return;
      }

      try {
        const runtime = await getTableRuntime(tableId);
        const view = runtime.viewFor(current.id);

        if (view.actor !== current.id) {
          ack?.({ ok: false, error: 'not_your_turn', actor: view.actor ?? null });
          return;
        }

        // Идемпотентность: клиент присылает версию, на которой строил действие.
        // Несовпадение версии больше не блокирует ход: главное — что ход ваш,
        // а законность действия проверит движок. Иначе устаревший экран
        // «съедал» действия игрока, и рука закрывалась по таймеру.
        const expected = payload?.expectedVersion;
        if (
          typeof expected === 'number' &&
          expected !== runtime.snapshotVersion &&
          view.actor !== current.id
        ) {
          ack?.({ ok: false, error: 'stale_state', version: runtime.snapshotVersion });
          return;
        }

        const db = await getDb();
        const result = await runtime.act(db, current.id, action);
        await broadcastTable(tableId);
        ack?.({ ok: true, stage: result.stage, finished: result.finished });
      } catch (error) {
        if (error instanceof AppError) {
          ack?.({ ok: false, error: error.code, message: error.message });
          return;
        }
        ack?.({ ok: false, error: 'internal' });
      }
    });

    socket.on('disconnect', () => {
      const tables = subscriptions.get(socket.id);
      subscriptions.delete(socket.id);
      if (!tables) return;
      for (const tableId of tables) {
        void broadcastTable(tableId);
      }
    });
  });

  return {
    io: server,
    broadcast: broadcastTable,
    setTurnMs: (value: number) => {
      turnMs = Math.max(1_000, Math.floor(value));
    },
    close: async () => {
      for (const entry of turnTimers.values()) clearTimeout(entry.handle);
      turnTimers.clear();
      for (const entry of botTimers.values()) clearTimeout(entry.handle);
      botTimers.clear();
      for (const handle of botWatchdogs.values()) clearTimeout(handle);
      botWatchdogs.clear();
      clearInterval(sessionSweep);
      await server.close();
      io = undefined;
    },
  };
}
