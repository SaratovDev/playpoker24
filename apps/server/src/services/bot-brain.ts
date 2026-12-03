import type { PlayerAction } from '@club/engine';

/**
 * Мозг бота: агрессивный LAG для 6-max кэша.
 *
 * Реализация следует спецификации §2–§5: широкие опены по позициям,
 * поляризованный 3-бет, высокий c-bet на сухих досках, баррель терна,
 * поляризованный ривер. HUD-статистики у нас нет ни по одному оппоненту,
 * поэтому по §6 работает базовая частота без эксплойт-расширений.
 *
 * Оценка силы руки — собственная эвристика: категория 5–7 карт плюс
 * потенциал дро. Полный солвер здесь не нужен и был бы нечестной игрой.
 */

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
  actions: readonly BotOption[];
  position: 'btn' | 'sb' | 'bb' | 'early' | 'middle';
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

/** Префлоп-сила 0..100: пары, тузы, suitedness, связность. */
export function preflopScore(hole: readonly string[]): number {
  const first = hole[0];
  const second = hole[1];
  if (!first || !second) return 0;

  const high = Math.max(rankOf(first), rankOf(second));
  const low = Math.min(rankOf(first), rankOf(second));
  const suited = suitOf(first) === suitOf(second);
  const gap = high - low;

  if (high === low) {
    // Пары: 22 → 56, AA → 92.
    return 50 + high * 3;
  }

  let score = high * 2.2 + low * 0.9;
  if (suited) score += 8;
  if (gap === 1) score += 6;
  else if (gap === 2) score += 3;
  if (high === 14) score += 4;
  if (gap > 4) score -= 4;

  return score;
}

interface Strength {
  /** 0 — воздух, 1 — натс. */
  value: number;
  /** 0 — без дро, 1 — сильное дро. */
  draw: number;
  category: number;
}

/** Категория лучшей комбинации из семи карт: 0 — старшая, 8 — стрит-флеш. */
function evaluate(hole: readonly string[], board: readonly string[]): Strength {
  const cards = [...hole, ...board];
  if (cards.length < 5) {
    return { value: 0.15, draw: 0, category: 0 };
  }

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
    if (set.has(14)) set.add(1); // туз играет и снизу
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

  // Топ-пара со своей картой выше средней пары.
  if (category === 1 && board.length > 0) {
    const boardHigh = Math.max(...board.map(rankOf));
    const holeHigh = Math.max(...hole.map(rankOf));
    if (holeHigh > boardHigh) value += 0.1;
  }

  // Потенциал дро имеет смысл только на флопе и терне.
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

function isDryBoard(board: readonly string[]): boolean {
  if (board.length === 0) return true;
  const suits = new Set(board.map(suitOf));
  const ranks = board.map(rankOf).sort((a, b) => a - b);
  const twoTone = suits.size <= 2;
  const connected = ranks.some((rank, index) => {
    const next = ranks[index + 1];
    return next !== undefined && next - rank <= 2;
  });
  const highCards = board.filter((card) => rankOf(card) >= 10).length;
  return twoTone && !connected && highCards <= 1;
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

/** Сборка действия: тип из движка приводим к литеральному объединению. */
function act(type: string, amount?: number): PlayerAction {
  return (amount === undefined ? { type } : { type, amount }) as PlayerAction;
}

export function decideBotAction(context: BotContext): PlayerAction | null {
  const random = context.random ?? Math.random;
  const { actions, bigBlind } = context;

  const fold = pickOption(actions, 'fold');
  const check = pickOption(actions, 'check');
  const call = pickOption(actions, 'call');
  const raise = pickOption(actions, 'raise') ?? pickOption(actions, 'bet');

  if (actions.length === 0) return null;

  const street = context.board.length === 0 ? 'preflop' : context.stage;
  const score = preflopScore(context.holeCards);

  if (street === 'preflop') {
    const callAmount = call?.amount ?? 0;

    /**
     * Есть ли перед нами рейз — определяем по размеру банка, а не по сумме
     * колла. Раньше здесь стояло `callAmount > 2 * bb`, и любой опен на
     * 2.5 ББ бот считал «никто не открывался»: он либо делал вид, что
     * открывается первым, либо просто пасовал. Из-за этого каждый рейз
     * человека собирал фолды и раздача заканчивалась префлопом.
     *
     * Пустой префлоп-банк — это блайнды (1.5 ББ). Всё, что заметно больше,
     * значит кто-то уже открылся.
     */
    const facingRaise = context.potTotal > bigBlind * 2.6;

    // Никто не открывался: опен по позиции.
    if (!facingRaise && raise) {
      const openThreshold =
        context.position === 'btn'
          ? 44
          : context.position === 'middle'
            ? 52
            : context.position === 'early'
              ? 58
              : 56;

      if (score >= openThreshold) {
        const target = Math.max(raise.min ?? 0, bigBlind * 2.5);
        const amount = clampRaise(raise, target);
        if (amount !== undefined) return act(raise.type, amount);
      }

      if (check) return { type: 'check' };
      return fold ? { type: 'fold' } : null;
    }

    // Против рейза: поляризованный 3-бет.
    if (facingRaise) {
      const valueThreshold = 82;
      const bluffCandidate = score >= 46 && score <= 62 && random() < 0.25;

      if (raise && (score >= valueThreshold || bluffCandidate)) {
        const target = Math.max(raise.min ?? 0, callAmount * 3);
        const amount = clampRaise(raise, target);
        if (amount !== undefined) return act(raise.type, amount);
      }

      /**
       * Диапазоны защиты. Раньше пороги были 40/52/48/56, и при опене
       * в 2.5 ББ почти весь стол пасовал: игрок забирал блайнды и ни разу
       * не видел флоп. Это же и была причина «раздача закончилась сама».
       */
      const defendThreshold =
        context.position === 'bb'
          ? 26
          : context.position === 'sb'
            ? 36
            : context.position === 'btn'
              ? 34
              : context.position === 'middle'
                ? 40
                : 44;

      if (score >= defendThreshold && call && callAmount <= bigBlind * 12) {
        return { type: 'call', amount: callAmount };
      }

      // Дешёвый колл по шансам банка: даже слабая рука играет, если
      // доплатить нужно немного относительно уже собранного банка.
      const price = callAmount / Math.max(context.potTotal, 1);
      if (call && price <= 0.2 && score >= 20) {
        return { type: 'call', amount: callAmount };
      }

      if (check) return { type: 'check' };
      return fold ? { type: 'fold' } : null;
    }
  }

  // Постфлоп.
  const strength = evaluate(context.holeCards, context.board);
  const total = strength.value + strength.draw * 0.5;
  const dryness = isDryBoard(context.board);
  const facingBet = (call?.amount ?? 0) > 0;
  const pot = Math.max(context.potTotal, bigBlind * 2);

  if (!facingBet) {
    // Ривер: поляризация, никаких «средних» бетов.
    if (street === 'river') {
      if (strength.value >= 0.88 && raise) {
        const amount = clampRaise(raise, pot * 0.85);
        if (amount !== undefined) return act(raise.type, amount);
      }
      if (strength.value <= 0.25 && raise && random() < 0.38) {
        const amount = clampRaise(raise, pot * 0.66);
        if (amount !== undefined) return act(raise.type, amount);
      }
      return check ? { type: 'check' } : null;
    }

    // Флоп/тёрн: value, полублеф, c-bet на сухой доске.
    if (raise) {
      if (strength.value >= 0.72) {
        const amount = clampRaise(raise, pot * 0.66);
        if (amount !== undefined) return act(raise.type, amount);
      }

      if (strength.draw >= 0.45 && random() < 0.7) {
        const amount = clampRaise(raise, pot * 0.5);
        if (amount !== undefined) return act(raise.type, amount);
      }

      if (strength.value < 0.4 && dryness && random() < 0.6) {
        const amount = clampRaise(raise, pot * 0.33);
        if (amount !== undefined) return act(raise.type, amount);
      }
    }

    return check ? { type: 'check' } : null;
  }

  // Против ставки.
  if (strength.value >= 0.82 && raise) {
    const amount = clampRaise(raise, pot * 0.9);
    if (amount !== undefined) return act(raise.type, amount);
  }

  const price = (call?.amount ?? 0) / pot;

  if (total >= 0.55 && price <= 0.6 && call) {
    return { type: 'call', amount: call.amount ?? 0 };
  }

  if (total >= 0.38 && price <= 0.3 && call) {
    return { type: 'call', amount: call.amount ?? 0 };
  }

  // Редкий блеф-рейз на ривере, если у бота есть блокеры.
  if (street === 'river' && strength.value <= 0.2 && raise && random() < 0.08) {
    const amount = clampRaise(raise, pot * 0.8);
    if (amount !== undefined) return act(raise.type, amount);
  }

  if (check) return { type: 'check' };
  return fold ? { type: 'fold' } : null;
}
