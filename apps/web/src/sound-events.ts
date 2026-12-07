import type { TableStatePayload } from './api';

/**
 * Чистая логика звука: какие события произошли между двумя состояниями стола.
 *
 * Здесь нет DOM и React — только сравнение снимков. Благодаря этому логику
 * можно проверить тестом, а не слухом: раньше смена улицы давала сразу карту
 * и «фишки в банк», и звуки накладывались.
 */

export type SoundName =
  | 'card-deal'
  | 'chip-bet'
  | 'chip-collect'
  | 'check'
  | 'fold'
  | 'win-hand'
  | 'lose-hand'
  | 'your-turn'
  | 'timer-tick'
  | 'achievement'
  | 'all-in'
  | 'raise'
  | 'join-table'
  | 'leave-table'
  | 'ui-click'
  | 'rebuy'
  | 'message';

export interface SoundSnapshot {
  handId: string | null;
  boardCards: number;
  /** Последнее действие каждого игрока: `тип:сумма`. */
  actions: Record<string, string>;
  lastHandId: string | null;
}

const ACTION_SOUND: Record<string, { name: SoundName; priority: number }> = {
  check: { name: 'check', priority: 20 },
  call: { name: 'chip-bet', priority: 40 },
  bet: { name: 'chip-bet', priority: 45 },
  raise: { name: 'raise', priority: 50 },
  fold: { name: 'fold', priority: 35 },
  'all-in': { name: 'all-in', priority: 80 },
};

/** Снимок состояния для сравнения. */
export function snapshotOf(state: TableStatePayload): SoundSnapshot {
  const view = state.view;
  const actions: Record<string, string> = {};
  for (const seat of view.seats) {
    if (!seat.userId || !seat.lastAction) continue;
    actions[seat.userId] = `${seat.lastAction.type}:${seat.lastAction.amount ?? 0}`;
  }

  return {
    handId: view.inHand ? (state.lastHand?.handId ?? null) : null,
    boardCards:
      (view.board.flop?.length ?? 0) + (view.board.turn ? 1 : 0) + (view.board.river ? 1 : 0),
    actions,
    lastHandId: !view.inHand && state.lastHand ? state.lastHand.handId : null,
  };
}

/**
 * Что играть при переходе между двумя состояниями.
 * Возвращает одно имя — самое важное событие, или null.
 */
export function diffSounds(
  before: SoundSnapshot,
  state: TableStatePayload,
  userId: string,
): SoundName | null {
  const view = state.view;
  const now = snapshotOf(state);
  const pending: Array<{ name: SoundName; priority: number }> = [];

  const handWinner = Boolean(state.lastHand?.winners?.some((winner) => winner.userId === userId));

  // Конец раздачи — главный звук.
  if (now.lastHandId && before.lastHandId !== now.lastHandId) {
    pending.push({ name: handWinner ? 'win-hand' : 'lose-hand', priority: 100 });
  }

  // Новая раздача или новая улица: звучит только карта.
  if (view.inHand && now.handId && before.handId !== now.handId) {
    pending.push({ name: 'card-deal', priority: 60 });
  }
  if (view.inHand && now.boardCards > before.boardCards) {
    pending.push({ name: 'card-deal', priority: 60 });
  }

  // Действия игроков: смотрим, у кого изменилось последнее действие.
  for (const seat of view.seats) {
    if (!seat.userId) continue;
    const current = now.actions[seat.userId];
    if (!current || current === before.actions[seat.userId]) continue;

    const type = current.split(':')[0] ?? '';
    const mapped = ACTION_SOUND[type];
    if (mapped) pending.push(mapped);
  }

  if (pending.length === 0) return null;
  pending.sort((left, right) => right.priority - left.priority);
  return pending[0]!.name;
}
