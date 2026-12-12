import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  SessionManager,
  bootstrapSession,
  collectAllInPlayers,
  collectFoldedPlayers,
  dealHoleCards,
  selectDecisionContext,
  selectTableView,
  toSnapshotEnvelope,
  toTurnEventEnvelope,
  applyAutoRunout,
  evaluateShowdown,
  settlePots,
  applyAutomaticPayout,
} from '@club/engine';
import type {
  PlayerAction,
  SeatBootstrapConfig,
  SessionConfig,
  TurnIntent,
} from '@club/engine';
import { RAKE_CAP_BB, computeRake } from '@club/shared';
import { currentLevel } from './tournament-clock';
import {
  balanceTournamentTables,
  eliminatePlayers,
  finishTournamentIfOver,
} from './tournament-lifecycle';
import { awardActivityTickets } from './tickets';
import { awardAchievements } from './achievements';
import { getDb, type Db } from '../db/client';
import { handEvents, handPlayers, hands, knockouts, pokerTables, rakeEntries, tableSeats, tournamentEntries, users } from '../db/schema';
import { inArray } from 'drizzle-orm';
import { badRequest, conflict, notFound } from '../lib/errors';
import { shuffledDeck } from './random';
import { ensureBots } from './bots';
import {
  creditBotChips,
  debitBotChips,
  getBotWallet,
  recordBotHand,
} from './bot-bank';
import { credit, debit, getWallet } from './wallet';

/**
 * Стол клуба: обёртка над движком плюс деньги.
 *
 * Разделение ответственности:
 *  - движок считает правила, ставки, сайдпоты и шоудаун;
 *  - стол двигает фишки между кошельком и местом, считает рейк,
 *    пишет журнал руки в БД.
 *
 * Особенность движка (проверено разведкой): `applyTurnEvent` НЕ двигает улицы.
 * Улицы, раздачу борда и расчёт шоудауна делает только SessionManager.
 * Поэтому холд-карты раздаются функционально, а дальше работаем менеджером,
 * передав ему снапшот с уже розданными картами.
 */

export interface TableRow {
  id: string;
  name: string;
  smallBlind: number;
  bigBlind: number;
  minBuyin: number;
  maxBuyin: number;
  maxSeats: number;
  status: string;
  kind: string;
  tournamentId: string | null;
  /** Стол против ИИ: играют на фейковые фишки. */
  isBotTable: boolean;
}

export interface SeatedPlayer {
  userId: string;
  nickname: string;
  /** Роль в клубе: по ней рисуем плашку [admin] / [dealer]. */
  role: string;
  seatIndex: number;
  stack: number;
  status: 'occupied' | 'sitting_out' | 'leaving';
  isBot: boolean;
}

export interface HandResult {
  handId: string;
  handNumber: number;
  pot: number;
  rake: number;
  sawFlop: boolean;
  /** Была ли вскрышка: если да, карты показываем всем и держим паузу дольше. */
  showdown: boolean;
  payouts: readonly { playerId: string; amount: number }[];
  /** Карты, которые вскрыты на шоудауне: кому и что показывать. */
  revealed: Record<string, readonly string[]>;
  /** Оценённые комбинации: по ним показываем победную руку крупно. */
  ranks: Record<string, { rankClass: string; bestFive: readonly string[] }>;
  /** Кто забрал банк: ники нужны для баннера шоудауна. */
  winners: readonly { userId: string; nickname: string; amount: number }[];
  /** Достижения, открытые в этой раздаче: событие уходит за стол. */
  awarded: readonly { userId: string; nickname: string; codes: readonly string[] }[];
}

const runtimes = new Map<string, TableRuntime>();

/** Забыть все столы в памяти: нужно после полного сброса данных. */
export function dropAllRuntimes(): void {
  runtimes.clear();
}

function buildConfig(table: TableRow, blinds?: { smallBlind: number; bigBlind: number }): SessionConfig {
  return {
    tableVariant: 'texas-holdem',
    bettingStructure: 'no-limit',
    maxSeats: table.maxSeats as 2 | 6 | 9,
    startingStack: table.maxBuyin,
    blindSchedule: [
      {
        level: 1,
        smallBlind: blinds?.smallBlind ?? table.smallBlind,
        bigBlind: blinds?.bigBlind ?? table.bigBlind,
      },
    ],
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

export class TableRuntime {
  private manager: SessionManager | undefined;
  private handId: string | undefined;
  /** Стеки на старте руки: нужны для чистого результата в истории. */
  private handStartStacks = new Map<string, number>();
  private handNumber = 0;
  private dealerSeatIndex: number | null = null;
  private lastResult: HandResult | undefined;

  /**
   * Режим бога: включивший его супер-админ видит карты соперников.
   * Хранится на процесс и никогда не попадает в срез другим игрокам.
   */
  private static readonly godUsers = new Set<string>();

  static setGodMode(userId: string, enabled: boolean): void {
    if (enabled) TableRuntime.godUsers.add(userId);
    else TableRuntime.godUsers.delete(userId);
  }

  static isGodMode(userId: string): boolean {
    return TableRuntime.godUsers.has(userId);
  }

  /**
   * Снимок закрытой руки: после расчёта менеджер уничтожается, и без этого
   * у клиента пропадали борд и карты ровно в момент вскрытия.
   */
  private lastTableau:
    | {
        community: { flop?: readonly string[]; turn?: string; river?: string };
        holeCards: Record<string, readonly string[] | null>;
        revealed: Record<string, readonly string[]>;
        ranks: Record<string, { rankClass: string; bestFive: readonly string[] }>;
      }
    | undefined;
  /** Стек, с которым игрок вышел по таймауту: вернётся ровно с ним. */
  private timeoutReturns = new Map<string, { stack: number; at: number }>();

  /** Очередь операций по столу: исключает гонку между двумя сокетами. */
  private queue: Promise<unknown> = Promise.resolve();

  /**
   * Окно докупки после обнуления: `userId → момент, когда игрок уходит
   * в наблюдатели`. Стол ждёт решения, но не дольше REBUY_SECONDS.
   * Иначе за heads-up столом с одним обнулившимся раздача не начнётся никогда.
   */
  private rebuyDeadlines = new Map<string, number>();

  /** Сколько секунд даём на решение о докупке. */
  static readonly REBUY_SECONDS = 10;

  /**
   * Монотонный счётчик изменений стола. Нужен клиенту, чтобы отличить
   * свежее состояние от старого: версия снапшота обнуляется на каждой новой
   * раздаче и для этого не годится.
   */
  private seq = 0;

  private constructor(
    readonly table: TableRow,
    private players: SeatedPlayer[],
  ) {}

  private runExclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  static async createTable(
    db: Db,
    input: { name: string; smallBlind: number; bigBlind: number; maxSeats?: number },
  ): Promise<TableRow> {
    const maxSeats = input.maxSeats ?? 6;
    if (![2, 6, 9].includes(maxSeats)) {
      throw badRequest('invalid_seats', 'Число мест: 2, 6 или 9');
    }
    if (!Number.isInteger(input.smallBlind) || !Number.isInteger(input.bigBlind)) {
      throw badRequest('invalid_blinds', 'Блайнды должны быть целыми');
    }
    if (input.smallBlind <= 0 || input.bigBlind < input.smallBlind) {
      throw badRequest('invalid_blinds', 'Некорректные блайнды');
    }

    const inserted = await db
      .insert(pokerTables)
      .values({
        name: input.name,
        smallBlind: input.smallBlind,
        bigBlind: input.bigBlind,
        minBuyin: input.bigBlind * 25,
        maxBuyin: input.bigBlind * 150,
        maxSeats,
      })
      .returning();

    const row = inserted[0];
    if (!row) throw new Error('не удалось создать стол');
    return row as TableRow;
  }

  static async load(db: Db, tableId: string): Promise<TableRuntime> {
    const cached = runtimes.get(tableId);
    if (cached) return cached;

    const tableRows = await db.select().from(pokerTables).where(eq(pokerTables.id, tableId));
    const table = tableRows[0];
    if (!table) throw notFound('Стол не найден');

    const seatRows = await db
      .select({
        userId: tableSeats.userId,
        seatIndex: tableSeats.seatIndex,
        stack: tableSeats.stack,
        status: tableSeats.status,
        nickname: users.nickname,
        role: users.role,
        isBot: users.isBot,
      })
      .from(tableSeats)
      .innerJoin(users, eq(users.id, tableSeats.userId))
      .where(eq(tableSeats.tableId, tableId))
      .orderBy(asc(tableSeats.seatIndex));

    const players: SeatedPlayer[] = seatRows.map((row) => ({
      userId: row.userId,
      nickname: row.nickname,
      role: row.role,
      seatIndex: row.seatIndex,
      stack: row.stack,
      status:
        row.status === 'sitting_out'
          ? 'sitting_out'
          : row.status === 'leaving'
            ? 'leaving'
            : 'occupied',
      isBot: row.isBot,
    }));

    const maxHandRows = await db
      .select({ value: sql<number>`coalesce(max(${hands.handNumber}), 0)::int` })
      .from(hands)
      .where(eq(hands.tableId, tableId));

    const runtime = new TableRuntime(table as TableRow, players);
    // После рестарта счётчик руки начинается с нуля, а в базе уже есть
    // раздачи. Иначе история получает дубли номеров.
    runtime.primeHandNumber(Number(maxHandRows[0]?.value ?? 0));
    runtimes.set(tableId, runtime);

    // Пустой кэш-стол сразу занимают боты: клуб не выглядит мёртвым,
    // а одинокому игроку не приходится ждать загрузки.
    try {
      await runtime.syncBots(db);
    } catch {
      // Боты — не критичная часть: без них стол продолжает работать.
    }

    return runtime;
  }

  /** Сброс кеша: нужен тестам и перезапуску стола. */
  static forget(tableId: string): void {
    runtimes.delete(tableId);
  }

  get seatedPlayers(): readonly SeatedPlayer[] {
    return this.players;
  }

  get isHandInProgress(): boolean {
    return this.manager !== undefined;
  }

  get currentHandId(): string | undefined {
    return this.handId;
  }

  get lastHandResult(): HandResult | undefined {
    return this.lastResult;
  }

  get totalChips(): number {
    return this.players.reduce((sum, player) => sum + player.stack, 0);
  }

  /** Кто сейчас должен действовать. undefined — раздача не идёт или ход не нужен. */
  get currentActor(): string | undefined {
    if (!this.manager) return undefined;
    return selectDecisionContext(this.manager.session).actor;
  }

  /** Текущая улица: нужна для пауз между улицами. */
  get stage(): string | null {
    return this.manager ? this.manager.session.activeSnapshot.hand.stage : null;
  }

  /** Версия снапшота: защита от повторной отправки того же действия. */
  get snapshotVersion(): number {
    return this.manager?.session.activeSnapshot.index ?? 0;
  }

  playerOf(userId: string): SeatedPlayer | undefined {
    return this.players.find((player) => player.userId === userId);
  }

  private freeSeat(): number | undefined {
    const taken = new Set(this.players.map((player) => player.seatIndex));
    for (let index = 0; index < this.table.maxSeats; index += 1) {
      if (!taken.has(index)) return index;
    }
    return undefined;
  }

  /** Посадка: фишки уходят из кошелька на место за столом. */
  /**
   * Посадка за стол. `wantedSeat` — конкретное место (наблюдатель выбирает сам);
   * без него садим на первое свободное.
   */
  async sit(db: Db, userId: string, amount: number, wantedSeat?: number): Promise<SeatedPlayer> {
    if (this.table.status !== 'open') throw conflict('table_closed', 'Стол закрыт');
    // Турнирные места создаёт только турнирный слой: иначе игрок
    // попадает за стол без заявки и может обналичить стек через выход.
    if (this.table.kind === 'tournament') {
      throw conflict('tournament_table', 'За турнирный стол садятся через регистрацию');
    }
    if (this.playerOf(userId)) throw conflict('already_seated', 'Вы уже за этим столом');

    if (wantedSeat !== undefined) {
      if (!Number.isInteger(wantedSeat) || wantedSeat < 0 || wantedSeat >= this.table.maxSeats) {
        throw badRequest('invalid_seat', 'Такого места за столом нет');
      }
      if (this.players.some((player) => player.seatIndex === wantedSeat)) {
        throw conflict('seat_taken', 'Место уже занято');
      }
    }

    let seatIndex = wantedSeat ?? this.freeSeat();

    if (seatIndex === undefined) {
      // Место освобождает бот, но только между раздачами: убрать бота
      // из идущей руки нельзя — движок держит его в снапшоте.
      if (this.isHandInProgress) {
        throw conflict('hand_in_progress', 'Дождитесь конца раздачи');
      }

      const bot = this.players.find((player) => player.isBot);
      if (bot) {
        await this.removeSeat(db, bot.userId);
        seatIndex = this.freeSeat();
      }
    }

    if (seatIndex === undefined) throw conflict('table_full', 'За столом нет свободных мест');

    if (amount < this.table.minBuyin || amount > this.table.maxBuyin) {
      throw badRequest(
        'invalid_buyin',
        `Бай-ин от ${this.table.minBuyin} до ${this.table.maxBuyin} фишек`,
      );
    }

    if (this.table.isBotTable) {
      // Игра против ИИ: отдельные фейковые фишки, кошелёк не трогаем.
      await debitBotChips(db, userId, amount);
    } else {
      await debit(db, {
        userId,
        amount,
        reason: 'buyin',
        refType: 'table',
        refId: this.table.id,
        note: `бай-ин за стол ${this.table.smallBlind}/${this.table.bigBlind}`,
      });
    }

    const nicknameRows = await db
      .select({ nickname: users.nickname, role: users.role })
      .from(users)
      .where(eq(users.id, userId));
    const nickname = nicknameRows[0]?.nickname ?? userId;
    const role = nicknameRows[0]?.role ?? 'player';

    await db.insert(tableSeats).values({
      tableId: this.table.id,
      seatIndex,
      userId,
      stack: amount,
      status: 'occupied',
    });

    const player: SeatedPlayer = {
      userId,
      nickname,
      role,
      seatIndex,
      stack: amount,
      status: 'occupied',
      isBot: false,
    };
    this.players.push(player);
    this.clearTimeoutReturn(userId);

    // Если это второй человек — боты уходят; если первый — добираются.
    await this.syncBots(db);
    return player;
  }

  /** Докупка фишек на место: снова из кошелька. */
  /** Есть ли игроки, ожидающие решения о докупке: пока да — стол ждёт. */
  get hasPendingRebuys(): boolean {
    return this.rebuyDeadlines.size > 0;
  }

  /** Сколько секунд осталось на докупку конкретному игроку. */
  rebuySecondsLeft(userId: string): number | null {
    const deadline = this.rebuyDeadlines.get(userId);
    if (deadline === undefined) return null;
    return Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  }

  /** Все окна докупки: нужно рассылке, чтобы завести таймер. */
  get rebuyWindows(): Array<{ userId: string; deadline: number }> {
    return [...this.rebuyDeadlines].map(([userId, deadline]) => ({ userId, deadline }));
  }

  /**
   * После раздачи: обнулившимся игрокам открываем окно докупки.
   * Если на кошельке меньше минимального закупа — сразу в наблюдатели,
   * предлагать нечего.
   */
  private async openRebuyWindows(db: Db): Promise<void> {
    if (this.table.kind === 'tournament') return;

    const deadline = Date.now() + TableRuntime.REBUY_SECONDS * 1000;

    for (const player of [...this.players]) {
      if (player.isBot) continue;

      if (player.stack > 0) {
        this.rebuyDeadlines.delete(player.userId);
        continue;
      }

      // Сидаут и «выход» — это осознанное решение, докупку не предлагаем.
      if (player.status !== 'occupied') continue;

      const balance = this.table.isBotTable
        ? (await getBotWallet(db, player.userId)).balance
        : (await getWallet(db, player.userId)).balance;
      if (balance < this.table.minBuyin) {
        this.rebuyDeadlines.delete(player.userId);
        await this.removeSeat(db, player.userId);
        continue;
      }

      this.rebuyDeadlines.set(player.userId, deadline);
    }

    if (this.rebuyDeadlines.size > 0) this.seq += 1;
  }

  /**
   * Закрывает окна, у которых вышло время: место освобождается,
   * игрок становится наблюдателем. Возвращает true, если что-то изменилось.
   */
  async expireRebuys(db: Db, now: number = Date.now()): Promise<boolean> {
    let changed = false;

    for (const [userId, deadline] of [...this.rebuyDeadlines]) {
      if (deadline > now) continue;

      this.rebuyDeadlines.delete(userId);
      const player = this.playerOf(userId);

      if (player && player.stack === 0 && !this.isHandInProgress) {
        await this.removeSeat(db, userId);
        changed = true;
      }
    }

    if (changed) this.seq += 1;
    return changed;
  }

  async rebuy(db: Db, userId: string, amount: number): Promise<SeatedPlayer> {
    if (this.table.kind === 'tournament') {
      throw conflict('tournament_table', 'Докупать стек в турнире нельзя');
    }
    const player = this.playerOf(userId);
    if (!player) throw notFound('Вы не за этим столом');
    if (this.isHandInProgress) {
      throw conflict('hand_in_progress', 'Дождитесь конца раздачи');
    }
    if (amount < this.table.minBuyin || amount > this.table.maxBuyin) {
      throw badRequest(
        'invalid_buyin',
        `Докупка от ${this.table.minBuyin} до ${this.table.maxBuyin} фишек`,
      );
    }

    if (this.table.isBotTable) {
      await debitBotChips(db, userId, amount);
    } else {
      await debit(db, {
        userId,
        amount,
        reason: 'buyin',
        refType: 'table',
        refId: this.table.id,
        note: 'докупка за столом',
      });
    }

    player.stack += amount;
    await db
      .update(tableSeats)
      .set({ stack: player.stack })
      .where(and(eq(tableSeats.tableId, this.table.id), eq(tableSeats.userId, userId)));

    // Докупился — окно закрыто, стол может начинать следующую раздачу.
    this.rebuyDeadlines.delete(userId);
    this.seq += 1;

    return player;
  }

  /**
   * Принудительный выход. Без раздачи — сразу освобождаем место и возвращаем
   * фишки. В раздаче — помечаем игрока уходящим, играем за него пас, а место
   * освобождаем в конце руки: выдернуть место из идущей руки нельзя.
   */
  /**
   * Сидаут: место сохраняется, но новые раздачи игрок не получает.
   * Вернуться можно в любой момент — участие возобновится со следующей руки.
   */
  async setSittingOut(db: Db, userId: string, sittingOut: boolean): Promise<void> {
    if (this.table.kind === 'tournament' && sittingOut) {
      // Иначе стек не постит блайнды и турнир не может закончиться.
      throw conflict('tournament_sitting_out', 'В турнире нельзя сидеть вне игры');
    }

    const player = this.playerOf(userId);
    if (!player) throw new Error('вы не сидите за этим столом');

    player.status = sittingOut ? 'sitting_out' : 'occupied';
    await db
      .update(tableSeats)
      .set({ status: sittingOut ? 'sitting_out' : 'occupied' })
      .where(and(eq(tableSeats.tableId, this.table.id), eq(tableSeats.userId, userId)));

    this.seq += 1;
  }
  /**
   * Освобождает все места за столом: людям возвращает стек в кошелёк,
   * ботов просто убирает. Доступно только когда раздача не идёт.
   */
  async clearAll(db: Db): Promise<{ removed: number; refunded: number }> {
    if (this.isHandInProgress) throw new Error('за столом идёт раздача');

    let removed = 0;
    let refunded = 0;

    for (const player of [...this.players]) {
      const stack = player.stack;
      const isBot = player.isBot;
      await this.removeSeat(db, player.userId);

      if (!isBot && stack > 0) {
        await credit(db, {
          userId: player.userId,
          amount: stack,
          reason: 'cashout',
          refType: 'table',
          refId: this.table.id,
          note: 'освобождение стола',
        });
        refunded += stack;
      }

      removed += 1;
    }

    this.seq += 1;
    return { removed, refunded };
  }
  async requestLeave(db: Db, userId: string): Promise<{ immediate: boolean }> {
    if (this.table.kind === 'tournament') {
      throw conflict('tournament_running', 'Из идущего турнира выйти нельзя');
    }
    const player = this.playerOf(userId);
    if (!player) return { immediate: true };

    if (!this.isHandInProgress) {
      await this.stand(db, userId);
      return { immediate: true };
    }

    player.status = 'leaving';

    if (this.currentActor === userId) {
      try {
        await this.act(db, userId, { type: 'fold' });
      } catch {
        // Ход уже ушёл дальше — рука закроется таймером.
      }
    }

    return { immediate: false };
  }

  /** Убирает ушедших игроков после раздачи и возвращает им фишки. */
  private async flushLeavingPlayers(db: Db): Promise<void> {
    for (const player of [...this.players]) {
      if (player.status !== 'leaving') continue;
      // В турнире стек не возвращается в кошелёк: игрок либо играет
      // дальше, либо выбывает через блайнды и проигрыш раздачи.
      if (this.table.kind === 'tournament') {
        player.status = 'occupied';
        continue;
      }

      await this.removeSeat(db, player.userId);

      if (player.stack > 0) {
        await credit(db, {
          userId: player.userId,
          amount: player.stack,
          reason: 'cashout',
          refType: 'table',
          refId: this.table.id,
          note: 'выход из-за стола',
        });
      }
    }
  }

  /** Выход: остаток возвращается в кошелёк. */
  async stand(db: Db, userId: string): Promise<number> {
    if (this.table.kind === 'tournament') {
      throw conflict('tournament_running', 'Из идущего турнира выйти нельзя');
    }

    if (this.isHandInProgress) {
      throw conflict('hand_in_progress', 'Дождитесь конца раздачи');
    }

    const player = this.playerOf(userId);
    if (!player) throw notFound('Вы не за этим столом');

    await db
      .delete(tableSeats)
      .where(and(eq(tableSeats.tableId, this.table.id), eq(tableSeats.userId, userId)));

    this.players = this.players.filter((entry) => entry.userId !== userId);

    if (player.stack > 0) {
      if (this.table.isBotTable) {
        await creditBotChips(db, userId, player.stack);
      } else {
        await credit(db, {
          userId,
          amount: player.stack,
          reason: 'cashout',
          refType: 'table',
          refId: this.table.id,
          note: 'выход из-за стола',
        });
      }
    }

    // Человек ушёл — боты снова занимают пустые места.
    await this.syncBots(db);
    return player.stack;
  }

  get humanCount(): number {
    return this.players.filter((player) => !player.isBot).length;
  }

  get botCount(): number {
    return this.players.filter((player) => player.isBot).length;
  }

  /** Посадка бота: фишки берутся из воздуха, кошелёк не трогаем. */
  async sitBot(db: Db, botUserId: string, amount: number): Promise<SeatedPlayer> {
    const seatIndex = this.freeSeat();
    if (seatIndex === undefined) throw conflict('table_full', 'За столом нет свободных мест');

    const rows = await db
      .select({ nickname: users.nickname })
      .from(users)
      .where(eq(users.id, botUserId));
    const nickname = rows[0]?.nickname ?? 'Бот';

    await db.insert(tableSeats).values({
      tableId: this.table.id,
      seatIndex,
      userId: botUserId,
      stack: amount,
      status: 'occupied',
      isBot: true,
    });

    const player: SeatedPlayer = {
      userId: botUserId,
      nickname,
      role: 'player',
      seatIndex,
      stack: amount,
      status: 'occupied',
      isBot: true,
    };
    this.players.push(player);
    return player;
  }

  /** Убрать место без возврата в кошелёк: выход бота или освобождение под человека. */
  async removeSeat(db: Db, userId: string): Promise<void> {
    this.rebuyDeadlines.delete(userId);
    await db
      .delete(tableSeats)
      .where(and(eq(tableSeats.tableId, this.table.id), eq(tableSeats.userId, userId)));
    this.players = this.players.filter((player) => player.userId !== userId);
  }

  /**
   * Боты держат пустые места, пока за столом меньше двух живых игроков.
   * Как только второй человек сел — боты уходят целиком.
   */
  async syncBots(db: Db): Promise<void> {
    // Боты — фон для одинокого игрока: заполняют три места, пока людей меньше
    // двух. Как только за столом двое живых, боты уходят, чтобы не мешать.
    if (this.isHandInProgress) return;

    // Турнирные столы ботами не управляем: там бот — соперник в тесте.
    if (this.table.kind === 'tournament') return;

    // Явный флаг для отладки и автотестов: BOTS_ENABLED=false убирает ботов.
    if (process.env.BOTS_ENABLED === 'false') {
      for (const bot of this.players.filter((player) => player.isBot)) {
        await this.removeSeat(db, bot.userId);
      }
      return;
    }

    // Оставляем человеку место даже за коротким столом: иначе пустой
    // хедз-ап с двумя ботами выглядит полным и сесть некуда.
    const freeSeatForHuman = this.humanCount === 0 ? 1 : 0;
    const desiredBots =
      this.humanCount >= 2
        ? 0
        : Math.min(3, this.table.maxSeats - this.humanCount - freeSeatForHuman);

    // Лишних убираем с конца, чтобы места освобождались ровно.
    while (this.players.filter((player) => player.isBot).length > desiredBots) {
      const bot = [...this.players].reverse().find((player) => player.isBot);
      if (!bot) break;
      await this.removeSeat(db, bot.userId);
    }

    if (this.players.filter((player) => player.isBot).length >= desiredBots) return;

    const botIds = await ensureBots(db);
    for (const botId of botIds) {
      if (this.players.filter((player) => player.isBot).length >= desiredBots) break;
      if (this.players.some((player) => player.userId === botId)) continue;
      if (this.players.length >= this.table.maxSeats) break;
      await this.sitBot(db, botId, this.table.bigBlind * 100);
    }
  }

  /** Начать раздачу. Требует минимум двух игроков с фишками. */
  async startHand(db: Db): Promise<void> {
    return this.runExclusive(async () => {
      await this.startHandUnlocked(db);
    });
  }

  /** Следующий баттон: двигается по занятым местам от раздачи к раздаче. */
  private nextDealerSeat(active: readonly { seatIndex: number }[]): number {
    const seats = active.map((player) => player.seatIndex).sort((left, right) => left - right);
    if (seats.length === 0) return 0;

    const current = this.dealerSeatIndex;
    if (current === null || !seats.includes(current)) {
      this.dealerSeatIndex = seats[0]!;
      return this.dealerSeatIndex;
    }

    const next = seats.find((seat) => seat > current) ?? seats[0]!;
    this.dealerSeatIndex = next;
    return next;
  }
  private async startHandUnlocked(db: Db): Promise<void> {
    if (this.isHandInProgress) throw conflict('hand_in_progress', 'Раздача уже идёт');

    const active = this.players.filter(
      (player) => player.status === 'occupied' && player.stack > 0,
    );
    if (active.length < 2) {
      throw badRequest('not_enough_players', 'Нужно минимум два игрока с фишками');
    }

    const seats: SeatBootstrapConfig[] = active.map((player) => ({
      playerId: player.userId,
      seatIndex: player.seatIndex,
      stack: player.stack,
    }));

    this.handNumber += 1;

    // Турнирный стол берёт блайнды текущего уровня; кэш — свои.
    const tournamentBlinds = this.table.tournamentId
      ? currentLevel(this.table.tournamentId)
      : null;
    const config = buildConfig(
      this.table,
      tournamentBlinds && !tournamentBlinds.finished
        ? { smallBlind: tournamentBlinds.smallBlind, bigBlind: tournamentBlinds.bigBlind }
        : undefined,
    );

    // Раздача холд-карт: движок сам этого не делает в живом состоянии.
    const buttonIndex = this.nextDealerSeat(active);
    const bootstrapped = bootstrapSession(config, seats, {
      deck: shuffledDeck(),
      buttonIndex,
    });
    this.dealerSeatIndex = buttonIndex;
    const dealt = dealHoleCards(
      bootstrapped,
      active.map((player) => player.userId),
    );

    this.manager = SessionManager.resume({
      sessionId: randomUUID(),
      config,
      runtimeContext: { mode: 'live' },
      initialSnapshot: toSnapshotEnvelope(dealt.session.activeSnapshot),
      events: [],
      metrics: dealt.session.metrics,
      channels: dealt.session.channels,
      hooks: {},
    });

    const inserted = await db
      .insert(hands)
      .values({
        tableId: this.table.id,
        handNumber: this.handNumber,
        initialSnapshot: toSnapshotEnvelope(dealt.session.activeSnapshot) as never,
        // Блайнд руки: по нему рейтинг считается в BB, а не в фишках.
        bigBlind:
          tournamentBlinds && !tournamentBlinds.finished
            ? tournamentBlinds.bigBlind
            : this.table.bigBlind,
        // Без этого контекста руку нельзя восстановить после перезапуска:
        // улицы и шоудаун считает менеджер, а не журнал событий.
        engineState: {
          config,
          runtimeContext: { mode: 'live' },
          metrics: dealt.session.metrics,
          channels: dealt.session.channels,
        } as never,
        startedAt: new Date(),
      })
      .returning({ id: hands.id });

    this.handStartStacks = new Map(this.players.map((player) => [player.userId, player.stack]));

    const hand = inserted[0];
    if (!hand) throw new Error('не удалось создать запись руки');
    this.handId = hand.id;
    // Новая раздача: вскрытые карты и комбинации прошлой руки больше не показываем.
    this.lastTableau = undefined;
    this.seq += 1;
  }

  /**
   * Страховка на случай, когда движок оставил руку без актора и без исхода:
   * например, после паса, если у соперника олл-ин. Такая рука больше не
   * двигается сама, поэтому доигрываем её здесь: отдаём банк единственному
   * оставшемуся игроку и закрываем раздачу.
   *
   * Возвращает true, если руку удалось закрыть.
   */
  async settleIfStuck(db: Db): Promise<boolean> {
    return this.runExclusive(async () => {
      const manager = this.manager;
      if (!manager || !this.handId) return false;
      if (this.currentActor) return false;

      const snapshot = manager.session.activeSnapshot as unknown as {
        hand: {
          stage: string;
          payouts?: unknown;
          bettingRounds?: Array<{
            stage: string;
            turns: Array<{ actor?: string; type?: string; action?: { type?: string } }>;
          }>;
        };
        pots: { main: { amount: number }; sides: Array<{ amount: number }> };
        seating: { seats: Array<{ occupant?: { playerId?: string } | null; stack: number }> };
      };

      const stage = snapshot.hand.stage;
      if (stage === 'settled' || stage === 'showdown') return false;

      // Пас ищем в фактических записях ходов: движковый хелпер видит не все формы.
      const folded = new Set<string>(collectFoldedPlayers(snapshot.hand as never));
      for (const round of snapshot.hand.bettingRounds ?? []) {
        for (const turn of round.turns ?? []) {
          const entry = turn as unknown as {
            actor?: string;
            type?: string;
            action?: { type?: string };
          };
          const kind = entry.action?.type ?? entry.type;
          if (kind === 'fold' && entry.actor) folded.add(entry.actor);
        }
      }
      const contenders = snapshot.seating.seats.filter((seat) => {
        const playerId = seat.occupant?.playerId;
        return Boolean(playerId) && !folded.has(playerId!);
      });

// Все в олл-ине: движку нужен актор, которого нет. Вскрываем борд,
      // считаем руки и банк его же функциями — деньги считает движок.
      if (contenders.length !== 1) {
        return this.settleAllInShowdown(db);
      }
      const winnerSeat = contenders[0]!;
      const winnerId = winnerSeat.occupant!.playerId!;
      const pot =
        snapshot.pots.main.amount +
        snapshot.pots.sides.reduce((sum, side) => sum + side.amount, 0);
      if (pot <= 0) return false;

      // Начисляем банк и помечаем руку как закрытую: дальнейшая запись
      // результатов идёт обычным путём через finishHand.
      winnerSeat.stack += pot;
      snapshot.pots.main.amount = 0;
      for (const side of snapshot.pots.sides) side.amount = 0;
      snapshot.hand.stage = 'settled';
      snapshot.hand.payouts = {
        entries: [{ playerId: winnerId, amount: pot, potIds: ['main'] }],
        rake: 0,
      };

      await this.finishHand(db);
      await this.flushLeavingPlayers(db);
      this.seq += 1;
      return true;
    });
  }
  /**
   * Вскрытие, когда актора нет: все оставшиеся в олл-ине.
   *
   * Движок сам такое не доигрывает — ему нужен игрок, который должен
   * действовать. Поэтому вскрываем борд, считаем руки и банк его же
   * функциями (`applyAutoRunout`, `evaluateShowdown`, `settlePots`),
   * а результат переносим в текущий снапшот и закрываем руку обычным путём.
   */
  private async settleAllInShowdown(db: Db): Promise<boolean> {
    const manager = this.manager;
    if (!manager) return false;

    const snapshot = manager.session.activeSnapshot;
    const config = manager.session.config;

    const runout = applyAutoRunout({ snapshot, config, timestamp: Date.now() });
    const revealed = runout.snapshot;

    const summary = evaluateShowdown(revealed);
    if (!summary) return false;

    const payout = settlePots(revealed, summary);
    const settled = applyAutomaticPayout(revealed, payout);

    // Переносим результат в живой снапшот: дальше работает finishHand.
    const target = snapshot as unknown as Record<string, unknown>;
    target.seating = settled.seating;
    target.pots = settled.pots;
    target.cards = settled.cards;
    target.hand = {
      ...settled.hand,
      stage: 'settled',
      showdown: summary,
      payouts: payout,
    };
    target.flags = settled.flags;

    await this.finishHand(db);
    await this.flushLeavingPlayers(db);
    this.seq += 1;
    return true;
  }
  /** Действие игрока. Возвращает стадию после действия. */
  async act(
    db: Db,
    userId: string,
    action: PlayerAction,
  ): Promise<{ stage: string; finished: boolean }> {
    return this.runExclusive(() => this.actUnlocked(db, userId, action));
  }

  private async actUnlocked(
    db: Db,
    userId: string,
    action: PlayerAction,
  ): Promise<{ stage: string; finished: boolean }> {
    const manager = this.manager;
    if (!manager || !this.handId) throw conflict('no_active_hand', 'Раздача не идёт');

    const decision = selectDecisionContext(manager.session);
    if (decision.actor !== userId) {
      throw conflict('not_your_turn', 'Сейчас не ваш ход');
    }

    const intent: TurnIntent = {
      id: randomUUID(),
      actor: userId,
      requested: action,
      origin: 'ui',
      issuedAt: Date.now(),
      expectedSnapshotVersion: manager.session.activeSnapshot.index,
    };

    const result = await manager.applyIntent(intent);
    if (result.validation.kind !== 'accepted') {
      throw badRequest('illegal_action', result.validation.reason);
    }

    const eventIndex = manager.eventLog.length - 1;
    await db.insert(handEvents).values({
      handId: this.handId,
      eventIndex,
      payload: toTurnEventEnvelope(result.validation.event) as never,
    });

    this.seq += 1;

    const stage = manager.session.activeSnapshot.hand.stage;
    const finished = stage === 'settled' || stage === 'showdown';
    if (process.env.TABLE_DEBUG === 'true') {
      console.error('[act]', userId.slice(0, 8), action.type, '→ stage', stage, '| actor', this.currentActor?.slice(0, 8) ?? '—', '| pot', manager.session.activeSnapshot.pots.main.amount);
    }

    if (stage === 'settled') {
      await this.finishHand(db);
      // Раздача закрыта: убираем тех, кто нажал «Выйти» во время неё.
      await this.flushLeavingPlayers(db);
      // Конец раздачи — единственный безопасный момент убрать или добрать ботов.
      // Делаем это здесь, а не только в рассылке: за столом может не быть
      // ни одного открытого сокета, и тогда боты остались бы навсегда.
      await this.syncBots(db);
    }

    return { stage, finished };
  }

  /**
   * Закрытие руки: рейк, пересчёт стеков, запись итогов.
   *
   * Рейк снимается с выплат победителям и сгорает: фишки уходят со стола
   * и в кошельки не возвращаются. В `hands.rake` остаётся след для отчёта.
   */
  private async finishHand(db: Db): Promise<void> {
    const manager = this.manager;
    const handId = this.handId;
    if (!manager || !handId) return;

    const snapshot = manager.session.activeSnapshot;
    const payouts = snapshot.hand.payouts?.entries ?? [];
    const pot = payouts.reduce((sum, entry) => sum + entry.amount, 0);
    const sawFlop = Boolean(snapshot.cards.community.flop);
    // Рейк берём только в кэше: в турнире он уже удержан из призового фонда,
    // иначе фишки за столом перестают сходиться.
    const rake =
      this.table.isBotTable || this.table.kind === 'tournament'
        ? 0
        : computeRake(pot, this.table.bigBlind, sawFlop);

    // Кто вскрылся: движок перечисляет оценённые руки на шоудауне.
    const showdownIds = new Set(
      (snapshot.hand.showdown?.evaluatedHands ?? []).map((hand) => hand.playerId),
    );
    const revealed: Record<string, readonly string[]> = {};
    const ranks: Record<string, { rankClass: string; bestFive: readonly string[] }> = {};
    for (const evaluated of snapshot.hand.showdown?.evaluatedHands ?? []) {
      const hole = snapshot.cards.holeCards[evaluated.playerId];
      if (hole && hole.length > 0) revealed[evaluated.playerId] = hole;
      ranks[evaluated.playerId] = {
        rankClass: evaluated.rankClass,
        bestFive: evaluated.bestFive,
      };
    }

    this.lastTableau = {
      community: snapshot.cards.community,
      holeCards: { ...snapshot.cards.holeCards },
      revealed,
      ranks,
    };

    // Рейк снимаем последовательно с выплат: сумма всегда сходится точно.
    let remainingRake = rake;
    const creditByPlayer = new Map<string, number>();
    for (const entry of payouts) {
      let amount = entry.amount;
      if (remainingRake > 0) {
        const taken = Math.min(remainingRake, amount);
        amount -= taken;
        remainingRake -= taken;
      }
      creditByPlayer.set(entry.playerId, (creditByPlayer.get(entry.playerId) ?? 0) + amount);
    }

    // Стеки после раздачи: движок уже начислил выигрыш, вычитаем рейк.
    const view = selectTableView(manager.session);
    for (const seat of view.seats) {
      if (!seat.playerId) continue;
      const player = this.playerOf(seat.playerId);
      if (!player) continue;
      const gross = payouts.find((entry) => entry.playerId === seat.playerId)?.amount ?? 0;
      const net = creditByPlayer.get(seat.playerId) ?? 0;
      const rakeShare = gross - net;
      player.stack = Math.max(0, seat.stack - rakeShare);
    }

    await db
      .update(hands)
      .set({
        pot,
        rake,
        board: snapshot.cards.community as never,
        endedAt: new Date(),
      })
      .where(eq(hands.id, handId));

    // Журнал рейка: фиксируем каждую раздачу, даже если рейк нулевой.
    if (!this.table.isBotTable && this.table.kind !== 'tournament') {
    const cap = RAKE_CAP_BB * this.table.bigBlind;
    await db
      .insert(rakeEntries)
      .values({
        handId,
        tableId: this.table.id,
        pot,
        amount: rake,
        bigBlind: this.table.bigBlind,
        cap,
        capped: rake >= cap && cap > 0,
        sawFlop,
      })
      .onConflictDoNothing();
    }

    for (const player of this.players) {
      await db
        .update(tableSeats)
        .set({ stack: player.stack })
        .where(
          and(eq(tableSeats.tableId, this.table.id), eq(tableSeats.userId, player.userId)),
        );
    }

    // Участники руки: результат и карты. По ним строится история и статистика,
    // поэтому пишем в отдельную таблицу, а не ищем по JSONB снапшота.
    const participantRows = this.players
      .filter((player) => !player.isBot)
      .map((player) => {
        const start = this.handStartStacks.get(player.userId) ?? 0;
        const hole = snapshot.cards.holeCards[player.userId];
        return {
          handId,
          userId: player.userId,
          seatIndex: player.seatIndex,
          net: player.stack - start,
          holeCards: (hole ?? null) as never,
          revealed: showdownIds.has(player.userId),
        };
      });

    if (participantRows.length > 0 && !this.table.isBotTable) {
      await db.insert(handPlayers).values(participantRows).onConflictDoNothing();
    }

    /**
     * Нокауты: кто выбил кого.
     *
     * Считаем по итоговым стекам: у выбитого стек стал нулём, а выплату
     * получил победитель. Пишем пару «победитель — выбитый», чтобы потом
     * одной таблицей считать и «больше всех нокаутов», и «больше всех
     * получил нокаутов».
     */
    const busted = this.players.filter(
      (player) => !player.isBot && player.stack === 0 && (this.handStartStacks.get(player.userId) ?? 0) > 0,
    );

    if (busted.length > 0 && payouts.length > 0 && !this.table.isBotTable) {
      const knockoutWinner = [...payouts].sort((left, right) => right.amount - left.amount)[0];
      const rows = busted
        .filter((victim) => victim.userId !== knockoutWinner?.playerId)
        .map((victim) => ({
          handId,
          winnerId: knockoutWinner!.playerId,
          victimId: victim.userId,
        }));

      if (rows.length > 0) {
        await db.insert(knockouts).values(rows).onConflictDoNothing();
      }
    }

    // Активность: каждые 50 раздач — билет недели. Начисление идемпотентно.
    // Здесь же проверяем постоянные достижения: один проход по игрокам руки.
    const awarded: Array<{ userId: string; nickname: string; codes: string[] }> = [];

    if (this.table.isBotTable) {
      // Отдельная статистика: руки, победы и чистый результат в фейковых фишках.
      for (const player of this.players) {
        if (player.isBot) continue;
        const start = this.handStartStacks.get(player.userId);
        if (start === undefined) continue;
        await recordBotHand(db, player.userId, player.stack - start);
      }
    }

    for (const row of this.table.isBotTable ? [] : participantRows) {
      await awardActivityTickets(db, row.userId);
      const codes = await awardAchievements(db, row.userId);
      if (codes.length > 0) {
        const player = this.playerOf(row.userId);
        awarded.push({
          userId: row.userId,
          nickname: player?.nickname ?? '',
          codes,
        });
      }
    }

    // Турнир: выбывшие получают место и выходят из игры.
    if (this.table.kind === 'tournament' && this.table.tournamentId) {
      const busted = this.players.filter((player) => !player.isBot && player.stack === 0);

      if (busted.length > 0) {
        await eliminatePlayers(
          db,
          this.table.tournamentId,
          busted.map((player) => player.userId),
        );

        // Выбывшие освобождают место: стол не должен держать пустые места.
        for (const player of busted) {
          await this.removeSeat(db, player.userId);
        }
      }

      // Остался один игрок — турнир закончен: места и призы.
      await finishTournamentIfOver(db, this.table.tournamentId);
    }

    const winnerNicknames = new Map(
      this.players.map((player) => [player.userId, player.nickname] as const),
    );

    this.lastResult = {
      handId,
      handNumber: this.handNumber,
      pot,
      rake,
      sawFlop,
      showdown: Boolean(snapshot.hand.showdown),
      payouts: payouts.map((entry) => ({ playerId: entry.playerId, amount: entry.amount })),
      revealed,
      ranks,
      winners: payouts.map((entry) => ({
        userId: entry.playerId,
        nickname: winnerNicknames.get(entry.playerId) ?? '',
        amount: entry.amount,
      })),
      awarded,
    };

    this.manager = undefined;
    this.handId = undefined;

    // Раздача закрыта. Обнулившимся игрокам даём окно докупки, иначе за
    // heads-up столом с одним нулём раздача не начнётся никогда.
    await this.openRebuyWindows(db);

    // Турнир: после каждой раздачи проверяем, не пора ли свести столы
    // и собрать финальный стол. Пересадки идут только между раздачами.
    if (this.table.kind === 'tournament' && this.table.tournamentId) {
      await balanceTournamentTables(db, this.table.tournamentId);
    }
  }

  /** Номер следующей руки продолжается с истории, а не с нуля. */
  primeHandNumber(value: number): void {
    this.handNumber = Math.max(this.handNumber, value);
  }

  /** Текущий счётчик рук, для тестов восстановления. */
  get handCounter(): number {
    return this.handNumber;
  }

  /** Стек игрока за столом или null, если он не сидит. */
  stackOf(userId: string): number | null {
    return this.playerOf(userId)?.stack ?? null;
  }

  /**
   * Запоминает стек для возврата после таймаута. Игрок уходит в наблюдатели,
   * но при возврате садится с тем же стеком — блайнды не съедают его,
   * пока человек отошёл.
   */
  markTimeoutReturn(userId: string): void {
    const stack = this.stackOf(userId);
    if (stack === null || stack <= 0) return;
    this.timeoutReturns.set(userId, { stack, at: Date.now() });
  }

  /** Стек возврата, если игрок недавно выходил по таймауту. */
  timeoutReturnFor(userId: string): number | null {
    const entry = this.timeoutReturns.get(userId);
    if (!entry) return null;
    // Полчаса — достаточно, чтобы вернуться; дальше это уже обычная посадка.
    if (Date.now() - entry.at > 30 * 60 * 1000) {
      this.timeoutReturns.delete(userId);
      return null;
    }
    return entry.stack;
  }

  clearTimeoutReturn(userId: string): void {
    this.timeoutReturns.delete(userId);
  }

  /** Срез стола для конкретного игрока: чужие карты не отдаются. */
  viewFor(userId: string): {
    table: TableRow;
    seats: readonly {
      seatIndex: number;
      userId: string;
      stack: number;
      status: string;
      isActor: boolean;
    }[];
    stage: string | null;
    potTotal: number;
    board: unknown;
    holeCards: readonly string[] | null;
    actor: string | null;
    /** Версия снапшота: клиент возвращает её с действием для защиты от повторов. */
    version: number;
    /** Сквозной номер изменения стола: меняется на каждой раздаче и каждом действии. */
    seq: number;
    actions: readonly { type: string; amount?: number; min?: number; max?: number }[];
  } {
    if (!this.manager) {
      return {
        table: this.table,
        seats: this.players.map((player) => ({
          seatIndex: player.seatIndex,
          userId: player.userId,
          stack: player.stack,
          status: player.status,
          isActor: false,
        })),
        stage: null,
        potTotal: 0,
        board: null,
        holeCards: null,
        actor: null,
        version: 0,
        seq: this.seq,
        actions: [],
      };
    }

    const view = selectTableView(this.manager.session);
    const decision = selectDecisionContext(this.manager.session);
    const holeCards = this.manager.session.activeSnapshot.cards.holeCards[userId] ?? null;

    return {
      table: this.table,
      seats: view.seats
        .filter((seat) => seat.playerId !== undefined)
        .map((seat) => ({
          seatIndex: seat.seatIndex,
          userId: seat.playerId ?? '',
          stack: seat.stack,
          status: seat.status,
          isActor: decision.actor === seat.playerId,
        })),
      stage: view.handStage,
      potTotal: view.potTotal,
      board: view.board,
      holeCards: holeCards as readonly string[] | null,
      actor: decision.actor ?? null,
      version: this.snapshotVersion,
      seq: this.seq,
      actions: decision.availableActions
        .filter((option) => !option.disabled)
        .map((option) => ({
          type: option.type,
          ...('amount' in option ? { amount: option.amount } : {}),
          ...('min' in option ? { min: option.min } : {}),
          ...('max' in option ? { max: option.max } : {}),
        })),
    };
  }

  /**
   * Срез для клиента: все места стола, включая пустые, плюс флаги паса и олл-ина.
   * Клиенту нужно рисовать шесть позиций всегда, иначе стол «прыгает».
   */
  /**
   * Карты всех участников для режима бога. Пусто, если режим выключен
   * или раздача не идёт — наружу это уходит только самому админу.
   */
  private godCardsFor(
    userId: string,
    snapshot: { cards: { holeCards: Record<string, readonly string[] | null> } } | undefined,
  ): Record<string, readonly string[]> {
    if (!snapshot || !TableRuntime.godUsers.has(userId)) return {};

    const cards: Record<string, readonly string[]> = {};
    for (const [playerId, hole] of Object.entries(snapshot.cards.holeCards)) {
      if (hole && hole.length > 0) cards[playerId] = hole;
    }
    return cards;
  }

  clientView(userId: string): ClientTableView {
    const base = this.viewFor(userId);
    const snapshot = this.manager?.session.activeSnapshot;
    const engineView = this.manager ? selectTableView(this.manager.session) : null;

    const folded = snapshot ? collectFoldedPlayers(snapshot.hand) : new Set<string>();
    const allIn = snapshot ? collectAllInPlayers(snapshot) : new Set<string>();

    /**
     * Ставки «перед игроком» — только текущая улица. Движок отдаёт
     * накопительный вклад за всю руку, из-за этого фишки висели перед
     * игроками и на флопе, хотя уже лежали в банке.
     */
    const roundContributions = new Map<string, number>();
    if (snapshot) {
      const round = snapshot.hand.bettingRounds.at(-1);
      for (const turn of round?.turns ?? []) {
        roundContributions.set(
          turn.actor,
          (roundContributions.get(turn.actor) ?? 0) + turn.contribution,
        );
      }
      // Блайнды уже записаны в ходы круга патчем движка — второй раз не считаем.
    }

    // Последнее действие каждого игрока в текущей руке: подпись под ником.
    const lastActions = new Map<string, { type: string; amount: number | null }>();
    if (snapshot) {
      for (const round of snapshot.hand.bettingRounds) {
        for (const turn of round.turns) {
          if (turn.action.type === 'post-blind' || turn.action.type === 'post-ante') continue;
          lastActions.set(turn.actor, {
            type: turn.action.type,
            amount: 'amount' in turn.action && typeof turn.action.amount === 'number'
              ? turn.action.amount
              : null,
          });
        }
      }
    }

    const seats: SeatView[] = [];
    for (let index = 0; index < this.table.maxSeats; index += 1) {
      const player = this.players.find((entry) => entry.seatIndex === index);

      if (!player) {
        seats.push({
          seatIndex: index,
          userId: null,
          nickname: null,
          role: '',
          stack: 0,
          isActor: false,
          isFolded: false,
          isAllIn: false,
          isSelf: false,
          isBot: false,
          isSittingOut: false,
          lastAction: null,
          contribution: 0,
        });
        continue;
      }

      const engineSeat = engineView?.seats.find((seat) => seat.playerId === player.userId);

      seats.push({
        seatIndex: index,
        userId: player.userId,
        nickname: player.nickname,
        role: player.role,
        stack: engineSeat?.stack ?? player.stack,
        isActor: base.actor === player.userId,
        isFolded: folded.has(player.userId),
        isAllIn: allIn.has(player.userId),
        isSelf: player.userId === userId,
        isBot: player.isBot,
        isSittingOut: player.status === 'sitting_out',
        lastAction: lastActions.get(player.userId) ?? null,
        contribution: roundContributions.get(player.userId) ?? 0,
      });
    }

    const community = snapshot?.cards.community ?? this.lastTableau?.community;
    const blinds = snapshot?.hand.blinds;
    const ownCards =
      base.holeCards ?? this.lastTableau?.holeCards[userId] ?? null;

    return {
      table: base.table,
      seats,
      dealerSeat: engineView?.dealerButton ?? null,
      handBlinds: snapshot?.hand.blinds
        ? {
            smallBlind: snapshot.hand.blinds.smallBlind?.amount ?? this.table.smallBlind,
            bigBlind: snapshot.hand.blinds.bigBlind?.amount ?? this.table.bigBlind,
          }
        : null,
      smallBlindPlayerId: blinds?.smallBlind?.playerId ?? null,
      bigBlindPlayerId: blinds?.bigBlind?.playerId ?? null,
      stage: base.stage,
      potTotal: base.potTotal,
      board: {
        flop: community?.flop ?? null,
        turn: community?.turn ?? null,
        river: community?.river ?? null,
      },
      holeCards: ownCards,
      // Вскрытые карты и комбинации принадлежат только что закрытой руке.
      // В идущей раздаче их быть не должно, иначе старые карты висят поверх рубашек.
      godCards: this.godCardsFor(userId, snapshot),
      revealed: snapshot ? {} : (this.lastTableau?.revealed ?? {}),
      handRanks: snapshot ? {} : (this.lastTableau?.ranks ?? {}),
      actor: base.actor,
      version: base.version,
      seq: base.seq,
      actions: base.actions,
      inHand: this.manager !== undefined,
      /**
       * Окно докупки. Пока оно открыто, стол не начинает новую раздачу:
       * иначе за heads-up столом с одним обнулившимся игра просто встанет.
       */
      /** Стек, с которым игрок вышел по таймауту: подсказка для возврата. */
    timeoutReturn: this.timeoutReturnFor(userId),
    rebuy: this.rebuyDeadlines.has(userId)
        ? {
            secondsLeft: this.rebuySecondsLeft(userId) ?? 0,
            minBuyin: this.table.minBuyin,
            maxBuyin: this.table.maxBuyin,
          }
        : null,
      waitingForRebuy: this.rebuyDeadlines.size > 0,
    };
  }
}

export interface SeatView {
  seatIndex: number;
  userId: string | null;
  nickname: string | null;
  /** Роль в клубе: плашка [admin] / [dealer]. */
  role: string;
  stack: number;
  isActor: boolean;
  isFolded: boolean;
  isAllIn: boolean;
  isSelf: boolean;
  isBot: boolean;
  /** Игрок на сидауте: место занято, но новые руки не играет. */
  isSittingOut: boolean;
  /** Последнее действие в руке — показываем под ником. */
  lastAction: { type: string; amount: number | null } | null;
  contribution: number;
}

export interface ClientTableView {
  table: TableRow;
  seats: SeatView[];
  dealerSeat: number | null;
  /** Блайнды текущей руки: на турнире они меняются по уровням. */
  handBlinds: { smallBlind: number; bigBlind: number } | null;
  smallBlindPlayerId: string | null;
  bigBlindPlayerId: string | null;
  stage: string | null;
  potTotal: number;
  board: {
    flop: readonly string[] | null;
    turn: string | null;
    river: string | null;
  };
  holeCards: readonly string[] | null;
  /** Вскрытые карты соперников: заполняется на шоудауне и живёт до новой раздачи. */
  revealed: Record<string, readonly string[]>;
  /** Карты соперников: заполняется только для включившего режим бога. */
  godCards: Record<string, readonly string[]>;
  /** Комбинации участников вскрытия: «стрит», «две пары» и т.д. */
  handRanks: Record<string, { rankClass: string; bestFive: readonly string[] }>;
  actor: string | null;
  version: number;
  seq: number;
  actions: readonly { type: string; amount?: number; min?: number; max?: number }[];
  inHand: boolean;
  /** Окно докупки для этого игрока, если он только что обнулился. */
  rebuy: { secondsLeft: number; minBuyin: number; maxBuyin: number } | null;
  /** Стол ждёт чьего-то решения о докупке. */
  waitingForRebuy: boolean;
  /** Стек, с которым игрок вышел по таймауту: подсказка для возврата. */
  timeoutReturn: number | null;
}

/** Загруженный стол по идентификатору (с кешем в памяти процесса). */
/**
 * Заполнить ботом все открытые кэш-столы.
 *
 * Вызывается на старте сервера и после очистки столов: лобби не должно
 * показывать пустые столы, пока боты занимают места только по запросу.
 */
export async function syncBotsOnAllCashTables(): Promise<void> {
  const db = await getDb();
  const rows = await db
    .select({ id: pokerTables.id })
    .from(pokerTables)
    .where(and(eq(pokerTables.kind, 'cash'), eq(pokerTables.status, 'open')));

  for (const row of rows) {
    try {
      const runtime = await getTableRuntime(row.id);
      await runtime.syncBots(db);
    } catch {
      // Один сломанный стол не мешает остальным.
    }
  }
}

export async function getTableRuntime(tableId: string): Promise<TableRuntime> {
  const db = await getDb();
  return TableRuntime.load(db, tableId);
}

/** Текущие стеки: нужны приёмке и отчётам. */
export async function tableStacks(tableId: string): Promise<SeatedPlayer[]> {
  const runtime = await getTableRuntime(tableId);
  return [...runtime.seatedPlayers];
}
