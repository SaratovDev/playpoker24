/**
 * Обёртка над poker-engine-ts.
 *
 * Версия движка зафиксирована (0.1.3). Это единственная точка, где движок
 * импортируется: если понадобится патч или замена, правится только этот файл.
 *
 * Движок заброшен апстримом (последний релиз — июль 2026), поэтому обновляться
 * вслепую нельзя: сначала прогоняем наши тесты Этапа 3.
 */

import {
  ENGINE_VERSION,
  SessionManager,
  selectDecisionContext,
  selectTableView,
} from '../vendor/dist/index.js';
import type {
  Card,
  SeatBootstrapConfig,
  SessionConfig,
} from '../vendor/dist/index.js';

export * from '../vendor/dist/index.js';

/** Базовая конфигурация стола клуба: NLHE, no-limit, рейк в движок не входит. */
export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  tableVariant: 'texas-holdem',
  bettingStructure: 'no-limit',
  maxSeats: 9,
  startingStack: 1000,
  blindSchedule: [{ level: 1, smallBlind: 5, bigBlind: 10 }],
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

const SMOKE_SEATS: readonly SeatBootstrapConfig[] = [
  { playerId: 'seat-a', seatIndex: 0, stack: 1000, displayName: 'Seat A' },
  { playerId: 'seat-b', seatIndex: 1, stack: 1000, displayName: 'Seat B' },
];

/** Фиксированная колода для детерминированной проверки: без повторов. */
export const SMOKE_DECK: readonly Card[] = [
  'As', 'Ks', 'Qs', 'Js', 'Ts', '9s', '8s', '7s', '6s', '5s', '4s', '3s',
];

export interface EngineSmokeResult {
  readonly engineVersion: string;
  readonly stage: string;
  readonly potTotal: number;
  readonly seats: number;
  readonly currentActor: string | undefined;
  readonly eventCount: number;
}

/**
 * Проверка, что движок импортируется и поднимает сессию.
 * Используется в `/health` и в проверках Этапа 0.
 */
export function engineSmokeTest(): EngineSmokeResult {
  const manager = SessionManager.create(DEFAULT_SESSION_CONFIG, SMOKE_SEATS, {
    deck: SMOKE_DECK,
  });
  const view = selectTableView(manager.session);
  const decision = selectDecisionContext(manager.session);

  return {
    engineVersion: ENGINE_VERSION,
    stage: manager.session.activeSnapshot.hand.stage,
    potTotal: view.potTotal,
    seats: view.seats.length,
    currentActor: decision.actor,
    eventCount: manager.eventLog.length,
  };
}
