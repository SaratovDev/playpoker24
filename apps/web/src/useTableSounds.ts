import { useEffect, useRef } from 'react';
import type { TableStatePayload } from './api';
import { diffSounds, snapshotOf, type SoundSnapshot } from './sound-events';
import { playSound } from './sound';

/**
 * Звуковое сопровождение стола.
 *
 * Действия берём из `seat.lastAction` — сервер уже отдаёт последнее действие
 * игрока в руке. Главное правило: **одно обновление — один звук**, иначе
 * карта и собранная ставка звучат одновременно и получается каша.
 */

export function useTableSounds(params: {
  state: TableStatePayload | null;
  userId: string;
}): void {
  const { state, userId } = params;
  const previous = useRef<SoundSnapshot | null>(null);

  useEffect(() => {
    if (!state) return;

    const before = previous.current;
    previous.current = snapshotOf(state);
    if (!before) return;

    const sound = diffSounds(before, state, userId);

    // Отладка: localStorage 'club.sound.debug' = '1'.
    if (window.localStorage.getItem('club.sound.debug') === '1') {
      console.log('[sound]', sound ?? '—');
    }

    if (sound) playSound(sound);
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
