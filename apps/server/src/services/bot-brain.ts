import type { PlayerAction } from '@club/engine';

/**
 * Мозг бота: контролируемый LAG для 6-max кэша.
 *
 * Не «маньяк»: диапазоны расширяются по позиционной оси, каждый 3-бет имеет
 * причину (вэлью или блокеры + fold equity), блеф ограничен: против двоих и
 * больше соперников ривер не блефуем, без fold equity не выбрасываем стек.
 *
 * Правила взяты из стратегии клуба (разделы 2–4): открытия по позициям,
 * сайзинг 2.2–3bb, поляризованный 3-бет, высокий c-bet на сухих бордах,
 * баррель тёрна на «страшных» картах, полярный ривер.
 */

export type BotPosition = 'utg' | 'hj' | 'co' | 'btn' | 'sb' | 'bb';

export interface BotOption {
  type: string;
  amount?: number;
  min?: number;
  max?: number;
}

export interface BotContext {
  holeCards: readonly string[];
  board: readonly string[];
  stage: string;
  potTotal: number;
  bigBlind: number;
  stack: number;
  /** Сколько активных соперников в раздаче (не сброшенных). */
  opponents?: number;
  actions: readonly BotOption[];
  position: BotPosition;
  random?: () => number;
}

const RANK_VALUE: Record<string, number> = {
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '6': 6,
  '7': 7,
  '8': 8,
  '9': 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

function rankOf(card: string): number {
  return RANK_VALUE[card.slice(0, -1)] ?? 0;
}

function suitOf(card: string): string {
  return card.slice(-1);
}

interface Shape {
  pair: boolean;
  high: number;
  low: number;
  suited: boolean;
  gap: number;
}

function shapeOf(hole: readonly string[]): Shape {
  const first = hole[0];
  const second = hole[1];
  if (!first || !second) {
    return { pair: false, high: 0, low: 0, suited: false, gap: 0 };
  }

  const ranks = [rankOf(first), rankOf(second)].sort((a, b) => b - a);
  const high = ranks[0] ?? 0;
  const low = ranks[1] ?? 0;

  return {
    pair: high === low,
    high,
    low,
    suited: suitOf(first) === suitOf(second),
    gap: high - low,
  };
}

/** Префлоп-сила 0..100 — для защит и тонких решений. */
export function preflopScore(hole: readonly string[]): number {
  const shape = shapeOf(hole);
  if (shape.high === 0) return 0;

  if (shape.pair) return 50 + shape.high * 3;

  let score = shape.high * 2.2 + shape.low * 0.9;
  if (shape.suited) score += 8;
  if (shape.gap === 1) score += 6;
  else if (shape.gap === 2) score += 3;
  if (shape.high === 14) score += 4;
  if (shape.gap > 4) score -= 4;

  return score;
}

/**
 * Открывающий рейз по позиции. Расширение идёт строго от UTG к BTN;
 * мусор не открывается нигде.
 */
export function opensFrom(shape: Shape, position: BotPosition): boolean {
  const { pair, high, low, suited, gap } = shape;
  if (position === 'bb') return false;

  if (pair) {
    if (position === 'utg') return high >= 7;
    if (position === 'hj') return high >= 5;
    return true;
  }

  if (suited) {
    if (position === 'utg') {
      return (
        (high === 14 && low >= 11) ||
        (high === 13 && low >= 11) ||
        (high === 12 && low === 11) ||
        (high === 11 && low === 10)
      );
    }
    if (position === 'hj') {
      return (
        (high === 14 && low >= 10) ||
        (high === 13 && low >= 10) ||
        (high === 12 && low >= 10) ||
        (high === 11 && low >= 10) ||
        (high === 10 && low === 9) ||
        (high === 9 && low === 8)
      );
    }
    if (position === 'co') {
      return (
        (high === 14 && low >= 7) ||
        (high === 13 && low >= 9) ||
        (high === 12 && low >= 9) ||
        (gap <= 2 && high >= 8) ||
        (high === 9 && low === 8) ||
        (high === 8 && low === 7) ||
        (high === 7 && low === 6)
      );
    }
    // BTN и SB: все suited-тузы, suited-бродвеи, коннекторы.
    return high === 14 || high >= 12 || (gap <= 2 && low >= 4) || (gap <= 3 && low >= 8);
  }

  // Разномастные.
  if (position === 'utg') return (high === 14 && low >= 12) || (high === 13 && low === 12);
  if (position === 'hj') {
    return (high === 14 && low >= 11) || (high === 13 && low >= 11) || (high === 12 && low === 11);
  }
  if (position === 'co') {
    return (
      (high === 14 && low >= 10) ||
      (high === 13 && low >= 10) ||
      (high === 12 && low >= 10) ||
      (high === 11 && low === 10)
    );
  }
  if (position === 'btn') {
    return (
      high === 14 ||
      (high >= 13 && low >= 10) ||
      (high === 12 && low >= 10) ||
      (high === 11 && low === 10) ||
      (high === 10 && low === 9) ||
      (high === 9 && low === 8)
    );
  }
  // SB.
  return (
    (high === 14 && low >= 2) ||
    (high === 13 && low >= 10) ||
    (high === 12 && low >= 10) ||
    (high === 11 && low === 10)
  );
}

/** Кандидат на 3-бет: вэлью или блеф с блокерами. */
export function threeBetKind(shape: Shape): 'value' | 'bluff' | null {
  if (shape.pair && shape.high >= 12) return 'value';
  if (shape.high === 14 && shape.low === 13) return 'value';

  if (shape.suited) {
    if (shape.high === 14 && shape.low <= 5) return 'bluff';
    if (shape.high === 13 && shape.low === 12) return 'bluff';
    if (shape.gap <= 2 && shape.low >= 6) return 'bluff';
  }

  return null;
}

interface Strength {
  value: number;
  draw: number;
  category: number;
}

/** Категория лучшей комбинации из семи карт: 0 — старшая, 8 — стрит-флеш. */
function evaluate(hole: readonly string[], board: readonly string[]): Strength {
  const cards = [...hole, ...board];
  if (cards.length < 5) return { value: 0.15, draw: 0, category: 0 };

  const rankCounts = new Map<number, number>();
  const suitCounts = new Map<string, number>();
  const suitRanks = new Map<string, Set<number>>();

  for (const card of cards) {
    const rank = rankOf(card);
    const suit = suitOf(card);
    rankCounts.set(rank, (rankCounts.get(rank) ?? 0) + 1);
    suitCounts.set(suit, (suitCounts.get(suit) ?? 0) + 1);

    const set = suitRanks.get(suit) ?? new Set<number>();
    set.add(rank);
    suitRanks.set(suit, set);
  }

  const ranks = [...rankCounts.keys()].sort((a, b) => a - b);

  const hasStraight = (values: readonly number[]): boolean => {
    const set = new Set(values);
    if (set.has(14)) set.add(1);
    const sorted = [...set].sort((a, b) => a - b);
    let run = 1;
    for (let index = 1; index < sorted.length; index += 1) {
      const current = sorted[index];
      const previous = sorted[index - 1];
      if (current === undefined || previous === undefined) continue;
      run = current === previous + 1 ? run + 1 : 1;
      if (run >= 5) return true;
    }
    return false;
  };

  let flushSuit: string | undefined;
  for (const [suit, count] of suitCounts) {
    if (count >= 5) flushSuit = suit;
  }

  const straightFlush =
    flushSuit !== undefined && hasStraight([...(suitRanks.get(flushSuit) ?? [])]);
  const flush = flushSuit !== undefined;
  const straight = hasStraight(ranks);

  const counts = [...rankCounts.values()].sort((a, b) => b - a);
  const quads = counts[0] === 4;
  const fullHouse = counts[0] === 3 && (counts[1] ?? 0) >= 2;
  const trips = counts[0] === 3;
  const twoPair = counts[0] === 2 && (counts[1] ?? 0) === 2;
  const pair = counts[0] === 2;

  let category = 0;
  if (straightFlush) category = 8;
  else if (quads) category = 7;
  else if (fullHouse) category = 6;
  else if (flush) category = 5;
  else if (straight) category = 4;
  else if (trips) category = 3;
  else if (twoPair) category = 2;
  else if (pair) category = 1;

  const base = [0.16, 0.34, 0.54, 0.7, 0.8, 0.86, 0.92, 0.96, 0.99][category] ?? 0.16;
  let value = base;

  // Топ-пара со своей картой выше средней пары — сильнее.
  if (category === 1 && board.length > 0) {
    const boardHigh = Math.max(...board.map(rankOf));
    const holeHigh = Math.max(...hole.map(rankOf));
    if (holeHigh > boardHigh) value += 0.1;
  }

  // Потенциал дро имеет смысл только до ривера.
  let draw = 0;
  if (board.length >= 3 && board.length < 5) {
    const suitMax = Math.max(...suitCounts.values());
    if (suitMax === 4) draw = 0.55;
    if (hasStraightOpenEnded(ranks)) draw = Math.max(draw, 0.45);
  }

  return { value: Math.min(1, value), draw, category };
}

function hasStraightOpenEnded(ranks: readonly number[]): boolean {
  const set = new Set(ranks);
  if (set.has(14)) set.add(1);
  const sorted = [...set].sort((a, b) => a - b);
  let run = 1;
  for (let index = 1; index < sorted.length; index += 1) {
    const current = sorted[index];
    const previous = sorted[index - 1];
    if (current === undefined || previous === undefined) continue;
    run = current === previous + 1 ? run + 1 : 1;
    if (run === 4) return true;
  }
  return false;
}

/** Сухой борд: мало дро, плохо подходит коллеру. */
export function isDryBoard(board: readonly string[]): boolean {
  if (board.length === 0) return true;
  const suits = new Set(board.map(suitOf));
  const ranks = board.map(rankOf).sort((a, b) => a - b);
  const connected = ranks.some((rank, index) => {
    const next = ranks[index + 1];
    return next !== undefined && next - rank <= 2;
  });
  const highCards = board.filter((card) => rankOf(card) >= 10).length;
  // Радуга без связности и без высоких карт — сухой борд.
  return suits.size === 3 && !connected && highCards <= 1;
}

/** Карта тёрна/ривера усиливает диапазон агрессора (оверкарта, страшная карта). */
function isScareCard(board: readonly string[]): boolean {
  const last = board[board.length - 1];
  if (!last) return false;
  const lastRank = rankOf(last);
  const previous = board.slice(0, -1).map(rankOf);
  const previousHigh = previous.length > 0 ? Math.max(...previous) : 0;
  return lastRank >= 11 && lastRank > previousHigh;
}

function clampRaise(option: BotOption | undefined, target: number): number | undefined {
  if (!option) return undefined;
  const min = option.min ?? 0;
  const max = option.max ?? target;
  if (max <= 0) return undefined;
  return Math.max(min, Math.min(max, Math.round(target)));
}

function pickOption(actions: readonly BotOption[], type: string): BotOption | undefined {
  return actions.find((option) => option.type === type);
}

function act(type: string, amount?: number): PlayerAction {
  return (amount === undefined ? { type } : { type, amount }) as PlayerAction;
}

/** Сайзинг с небольшим разбросом: бот не должен быть предсказуем по размеру. */
function withJitter(fraction: number, random: () => number): number {
  return fraction * (0.9 + random() * 0.2);
}

export function decideBotAction(context: BotContext): PlayerAction | null {
  const random = context.random ?? Math.random;
  const { actions, bigBlind, position } = context;
  const opponents = context.opponents ?? 1;

  const fold = pickOption(actions, 'fold');
  const check = pickOption(actions, 'check');
  const call = pickOption(actions, 'call');
  const raise = pickOption(actions, 'raise') ?? pickOption(actions, 'bet');

  if (actions.length === 0) return null;

  const street = context.board.length === 0 ? 'preflop' : context.stage;
  const shape = shapeOf(context.holeCards);
  const score = preflopScore(context.holeCards);

  if (street === 'preflop') {
    const callAmount = call?.amount ?? 0;
    // Пустой префлоп-банк — блайнды (1.5bb). Всё заметно больше — кто-то открылся.
    const facingRaise = context.potTotal > bigBlind * 2.6;

    if (!facingRaise) {
      // BB не открывает: если до него дошли без рейза, он просто чекает.
      if (position === 'bb') {
        return check ? { type: 'check' } : fold ? { type: 'fold' } : null;
      }

      if (raise && opensFrom(shape, position)) {
        // Сайзинг открытия 2.2–3bb с вариацией.
        const target = bigBlind * (2.2 + random() * 0.6);
        const amount = clampRaise(raise, Math.max(raise.min ?? 0, target));
        if (amount !== undefined) return act(raise.type, amount);
      }

      return check ? { type: 'check' } : fold ? { type: 'fold' } : null;
    }

    // Против рейза: поляризованный 3-бет.
    const kind = threeBetKind(shape);
    const bluffChance =
      position === 'btn' ? 0.45 : position === 'co' ? 0.35 : position === 'sb' ? 0.3 : 0.15;
    const threeBet =
      kind === 'value' || (kind === 'bluff' && random() < bluffChance);

    if (raise && threeBet) {
      const inPosition = position === 'btn' || position === 'co';
      const multiplier = inPosition ? 3.1 : 4;
      const target = Math.max(raise.min ?? 0, callAmount * multiplier);
      const amount = clampRaise(raise, target);
      if (amount !== undefined) return act(raise.type, amount);
    }

    // Защита: диапазон шире в поздних позициях и в блайндах.
    const defendThreshold =
      position === 'bb'
        ? 24
        : position === 'sb'
          ? 30
          : position === 'btn'
            ? 30
            : position === 'co'
              ? 34
              : 40;

    if (score >= defendThreshold && call && callAmount <= bigBlind * 14) {
      return { type: 'call', amount: callAmount };
    }

    // Дешёвый колл по шансам банка.
    const price = callAmount / Math.max(context.potTotal + callAmount, 1);
    if (call && price <= 0.18 && score >= 18) {
      return { type: 'call', amount: callAmount };
    }

    return check ? { type: 'check' } : fold ? { type: 'fold' } : null;
  }

  // ---------------------------------------------------------------- постфлоп
  const strength = evaluate(context.holeCards, context.board);
  const headsUp = opponents <= 1;
  const pot = Math.max(context.potTotal, bigBlind * 2);
  const facingBet = (call?.amount ?? 0) > 0;
  const dry = isDryBoard(context.board);
  const scare = isScareCard(context.board);
  const price = (call?.amount ?? 0) / Math.max(pot + (call?.amount ?? 0), 1);
  const equity = strength.value + strength.draw * 0.45;

  if (!facingBet) {
    if (!raise) return check ? { type: 'check' } : null;

    if (street === 'river') {
      // Вэлью-бет: тонкий с топ-парой, крупный с сильной рукой.
      if (strength.value >= 0.8) {
        const amount = clampRaise(raise, pot * withJitter(0.8, random));
        if (amount !== undefined) return act(raise.type, amount);
      }
      if (strength.value >= 0.34 && headsUp) {
        const amount = clampRaise(raise, pot * withJitter(0.55, random));
        if (amount !== undefined) return act(raise.type, amount);
      }

      // Блеф на ривере: только один на один, с запасом стека и не всегда.
      const canBluff =
        headsUp &&
        context.stack > pot * 1.2 &&
        strength.value < 0.3 &&
        random() < (scare ? 0.32 : 0.22);

      if (canBluff) {
        const amount = clampRaise(raise, pot * withJitter(0.75, random));
        if (amount !== undefined) return act(raise.type, amount);
      }

      return check ? { type: 'check' } : null;
    }

    // Флоп/тёрн: c-bet и баррель.
    if (street === 'flop') {
      if (strength.value >= 0.7) {
        const amount = clampRaise(raise, pot * withJitter(dry ? 0.55 : 0.7, random));
        if (amount !== undefined) return act(raise.type, amount);
      }
      if (strength.draw >= 0.45) {
        const amount = clampRaise(raise, pot * withJitter(0.6, random));
        if (amount !== undefined) return act(raise.type, amount);
      }
      // Воздух: c-bet на сухом борде чаще, на дровяном — реже.
      const airChance = headsUp ? (dry ? 0.7 : 0.42) : 0.15;
      if (strength.value < 0.4 && random() < airChance) {
        const amount = clampRaise(raise, pot * withJitter(dry ? 0.35 : 0.55, random));
        if (amount !== undefined) return act(raise.type, amount);
      }
      return check ? { type: 'check' } : null;
    }

    if (street === 'turn') {
      if (strength.value >= 0.72) {
        const amount = clampRaise(raise, pot * withJitter(0.7, random));
        if (amount !== undefined) return act(raise.type, amount);
      }
      if (strength.draw >= 0.45 && random() < 0.6) {
        const amount = clampRaise(raise, pot * withJitter(0.55, random));
        if (amount !== undefined) return act(raise.type, amount);
      }
      // Баррель на страшной карте, если есть fold equity.
      if (scare && headsUp && strength.value < 0.4 && random() < 0.45) {
        const amount = clampRaise(raise, pot * withJitter(0.65, random));
        if (amount !== undefined) return act(raise.type, amount);
      }
      return check ? { type: 'check' } : null;
    }

    return check ? { type: 'check' } : null;
  }

  // Против ставки: рейз с сильным, чек-рейз со средним, колл по шансам, фолд.
  if (raise && strength.value >= 0.82) {
    const target = Math.max(raise.min ?? 0, pot * 0.9);
    const amount = clampRaise(raise, target);
    if (amount !== undefined) return act(raise.type, amount);
  }

  // Чек-рейз против маленькой ставки: давление на капнутый диапазон.
  if (
    raise &&
    headsUp &&
    price <= 0.28 &&
    (strength.value >= 0.62 || strength.draw >= 0.5) &&
    random() < 0.22
  ) {
    const target = Math.max(raise.min ?? 0, (call?.amount ?? 0) * 3);
    const amount = clampRaise(raise, target);
    if (amount !== undefined) return act(raise.type, amount);
  }

  if (call && equity >= price + 0.04) {
    return { type: 'call', amount: call.amount ?? 0 };
  }

  if (call && strength.draw >= 0.4 && price <= 0.28) {
    return { type: 'call', amount: call.amount ?? 0 };
  }

  return check ? { type: 'check' } : fold ? { type: 'fold' } : null;
}
