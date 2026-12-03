/**
 * Пять уровней игры по винрейту.
 *
 * Винрейт — доля выигранных рук. Границы подобраны под кэш 6-max:
 * около 35% игрок теряет на рейке, 45–55% — рабочая норма,
 * выше 65% на длинной дистанции держат единицы.
 */
export type RankId = 'very_low' | 'low' | 'medium' | 'high' | 'monster';

export interface Rank {
  id: RankId;
  /** Короткая подпись на шкале. */
  label: string;
  /** Полное название для карточки. */
  title: string;
  /** Нижняя граница винрейта, %. */
  min: number;
  /** Верхняя граница, не включая. */
  max: number;
  /** Цвет уровня. */
  color: string;
  /** Одна строка о стиле игры. */
  note: string;
}

export const RANKS: readonly Rank[] = [
  {
    id: 'very_low',
    title: 'Very Low',
    label: 'V. Low',
    min: 0,
    max: 35,
    color: '#ff5252',
    note: 'теряет на рейке',
  },
  {
    id: 'low',
    title: 'Low',
    label: 'Low',
    min: 35,
    max: 45,
    color: '#ff9800',
    note: 'играет в минус',
  },
  {
    id: 'medium',
    title: 'Medium',
    label: 'Med',
    min: 45,
    max: 55,
    color: '#ffeb3b',
    note: 'ровная базовая линия',
  },
  {
    id: 'high',
    title: 'High',
    label: 'High',
    min: 55,
    max: 65,
    color: '#00e676',
    note: 'наказывает ошибки',
  },
  {
    id: 'monster',
    title: 'Monster',
    label: 'Monster',
    min: 65,
    max: 100,
    color: '#b388ff',
    note: 'давит на всех улицах',
  },
];

export function rankFor(winRate: number): Rank {
  const clamped = Math.max(0, Math.min(100, winRate));
  for (let index = RANKS.length - 1; index >= 0; index -= 1) {
    const rank = RANKS[index]!;
    if (clamped >= rank.min) return rank;
  }
  return RANKS[0]!;
}

export function nextRank(winRate: number): Rank | null {
  const current = rankFor(winRate);
  const index = RANKS.findIndex((rank) => rank.id === current.id);
  return RANKS[index + 1] ?? null;
}
