/**
 * Часы турнира.
 *
 * Уровни идут по стенным часам, а не по раздачам. Блайнды применяются со
 * следующей раздачи: внутри руки менять их нельзя, иначе игрок окажется в
 * одной руке с двумя разными блайндами.
 */
export interface TournamentLevel {
  level: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
}

export interface ClockState {
  tournamentId: string;
  startedAt: number;
  levelSeconds: number;
  levels: TournamentLevel[];
  breakAfterLevel: number;
  breakSeconds: number;
}

export interface LevelSnapshot {
  level: number;
  smallBlind: number;
  bigBlind: number;
  ante: number;
  /** Идёт перерыв. */
  onBreak: boolean;
  /** Сколько секунд осталось до смены уровня или конца перерыва. */
  secondsLeft: number;
  /** Турнир дошёл до последнего уровня. */
  finished: boolean;
}

const clocks = new Map<string, ClockState>();

export function startClock(
  state: Omit<ClockState, 'startedAt'> & { startedAt?: number },
): void {
  clocks.set(state.tournamentId, {
    ...state,
    startedAt: state.startedAt ?? Date.now(),
  });
}

export function stopClock(tournamentId: string): void {
  clocks.delete(tournamentId);
}

export function hasClock(tournamentId: string): boolean {
  return clocks.has(tournamentId);
}

/** Текущий уровень и остаток времени. */
export function levelAt(state: ClockState, now = Date.now()): LevelSnapshot {
  let elapsed = Math.max(0, Math.floor((now - state.startedAt) / 1000));
  const breakAfter = state.breakAfterLevel > 0 ? state.breakAfterLevel : Number.POSITIVE_INFINITY;

  for (const level of state.levels) {
    const duration = state.levelSeconds;
    if (elapsed < duration) {
      return {
        level: level.level,
        smallBlind: level.smallBlind,
        bigBlind: level.bigBlind,
        ante: level.ante,
        onBreak: false,
        secondsLeft: duration - elapsed,
        finished: false,
      };
    }
    elapsed -= duration;

    if (level.level === breakAfter && state.breakSeconds > 0) {
      if (elapsed < state.breakSeconds) {
        return {
          level: level.level,
          smallBlind: level.smallBlind,
          bigBlind: level.bigBlind,
          ante: level.ante,
          onBreak: true,
          secondsLeft: state.breakSeconds - elapsed,
          finished: false,
        };
      }
      elapsed -= state.breakSeconds;
    }
  }

  const last = state.levels.at(-1);
  return {
    level: last?.level ?? 1,
    smallBlind: last?.smallBlind ?? 0,
    bigBlind: last?.bigBlind ?? 0,
    ante: last?.ante ?? 0,
    onBreak: false,
    secondsLeft: 0,
    finished: true,
  };
}

/** Текущий уровень турнира или null, если часы не запущены. */
export function currentLevel(tournamentId: string): LevelSnapshot | null {
  const state = clocks.get(tournamentId);
  if (!state) return null;
  return levelAt(state);
}
