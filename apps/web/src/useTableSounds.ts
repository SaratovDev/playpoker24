import { useEffect, useRef } from 'react';
import type { TableStatePayload } from './api';
import { playSound } from './sound';

/**
 * Звуковое сопровождение стола.
 *
 * Сервер присылает только состояние, без списка действий, поэтому события
 * выводим из разницы состояний: банк вырос — ставка, карт стало больше —
 * раздача, ход перешёл — ваш ход и так далее. Это дешево и не требует
 * менять протокол.
 */
export function useTableSounds(params: {
  state: TableStatePayload | null;
  userId: string;
}): void {
  const { state, userId } = params;

  const previous = useRef<{
    handId: string | null;
    pot: number;
    boardCards: number;
    folded: number;
    stacks: Record<string, number>;
    actor: string | null;
    inHand: boolean;
    handWinner: boolean;
    lastHandId: string | null;
  } | null>(null);

  useEffect(() => {
    if (!state) return;

    const view = state.view;
    const handId = view.inHand ? (state.lastHand?.handId ?? null) : null;
    const boardCards =
      (view.board.flop?.length ?? 0) + (view.board.turn ? 1 : 0) + (view.board.river ? 1 : 0);
    const folded = view.seats.filter((seat) => seat.isFolded).length;
    const stacks: Record<string, number> = {};
    for (const seat of view.seats) {
      if (seat.userId) stacks[seat.userId] = seat.stack;
    }

    const lastHand = state.lastHand;
    const handWinner = Boolean(lastHand?.winners?.some((winner) => winner.userId === userId));
    const finishedId = !view.inHand && lastHand ? lastHand.handId : null;

    const before = previous.current;
    previous.current = {
      handId,
      pot: view.potTotal,
      boardCards,
      folded,
      stacks,
      actor: view.actor,
      inHand: view.inHand,
      handWinner,
      lastHandId: finishedId,
    };

    if (!before) return;

    // Новая раздача началась.
    if (view.inHand && before.handId !== handId && handId) {
      playSound('card-deal');
    }

    // Открылись общие карты.
    if (view.inHand && boardCards > before.boardCards) {
      playSound('card-deal');
    }

    // Ставки: банк вырос.
    if (view.inHand && view.potTotal > before.pot) {
      const growth = view.potTotal - before.pot;
      playSound(growth >= view.table.bigBlind * 3 ? 'raise' : 'chip-bet');
    }

    // Кто-то сбросил карты.
    if (view.inHand && folded > before.folded) {
      playSound('fold');
    }

    // Олл-ин: у кого-то стек обнулился в раздаче.
    if (view.inHand) {
      for (const [playerId, stack] of Object.entries(stacks)) {
        const was = before.stacks[playerId] ?? 0;
        if (was > 0 && stack === 0) {
          playSound('all-in');
          break;
        }
      }
    }

    // Ход перешёл к нам.
    if (view.inHand && view.actor === userId && before.actor !== userId) {
      playSound('your-turn');
    }

    // Ход завершился без ставки — значит, чек.
    if (
      view.inHand &&
      before.inHand &&
      before.actor &&
      view.actor !== before.actor &&
      view.potTotal === before.pot
    ) {
      playSound('check');
    }

    // Раздача закончилась: победа или поражение.
    if (finishedId && before.lastHandId !== finishedId) {
      playSound(handWinner ? 'win-hand' : 'lose-hand');
      if (handWinner) playSound('chip-collect');
    }
  }, [state, userId]);
}

/** Тиканье на последних секундах своего хода. */
export function useTurnTicker(params: {
  state: TableStatePayload | null;
  userId: string;
}): void {
  const { state, userId } = params;
  const lastTick = useRef(0);

  useEffect(() => {
    if (!state?.view.inHand || state.view.actor !== userId || !state.deadline) return;

    const timer = window.setInterval(() => {
      const left = (state.deadline ?? 0) - Date.now();
      if (left <= 0) return;
      if (left <= 5000 && Date.now() - lastTick.current >= 900) {
        lastTick.current = Date.now();
        playSound('timer-tick');
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [state?.view.actor, state?.view.inHand, state?.deadline, userId]);
}
