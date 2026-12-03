import { randomInt } from 'node:crypto';
import type { Card } from '@club/engine';

const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
const SUITS = ['c', 'd', 'h', 's'] as const;

/** Полная колода 52 карты в детерминированном порядке. */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const rank of RANKS) {
    for (const suit of SUITS) {
      deck.push(`${rank}${suit}`);
    }
  }
  return deck;
}

/**
 * Перемешивание Фишера—Йетса.
 *
 * По умолчанию используется криптографический генератор Node. Это не
 * сертифицированный RNG для реальных денег, но для клуба на фишках —
 * обязательный минимум: Math.random не подходит даже близко.
 */
export function shuffle<T>(values: readonly T[], random?: () => number): T[] {
  const result = [...values];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = random
      ? Math.floor(random() * (index + 1))
      : randomInt(index + 1);
    const current = result[index];
    const candidate = result[swapIndex];
    if (current === undefined || candidate === undefined) continue;
    result[index] = candidate;
    result[swapIndex] = current;
  }
  return result;
}

export function shuffledDeck(random?: () => number): Card[] {
  return shuffle(createDeck(), random);
}

/** Детерминированный ГПСЧ для тестов: один и тот же сид — одна и та же раздача. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
