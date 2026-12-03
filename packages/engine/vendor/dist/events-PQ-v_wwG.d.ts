type UUID = string;
type PlayerId = string;
type PersonaId = string;
type SeatIndex = number;
type Chips = number;
type Stack = Chips;
type Timestamp = number;
type Milliseconds = number;
type DeckSeed = string;
type CardRank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
type CardSuit = 'c' | 'd' | 'h' | 's';
type Card = `${CardRank}${CardSuit}`;
type HandStage = 'deal' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'settled';
type TableVariant = 'texas-holdem';
type BettingStructure = 'no-limit' | 'pot-limit' | 'fixed-limit';
type PersonaArchetype = 'balanced' | 'tight-aggressive' | 'loose-aggressive' | 'tight-passive' | 'loose-passive' | 'exploitative';
type ActionOrigin = 'ui' | 'ai' | 'automation';
type ValidationWarningCode = 'timeout_soft' | 'misclick_protection' | 'auto_muck';
type PauseReason = 'manual' | 'technical' | 'network' | 'moderation' | 'dealer-action';
type SimulationTrigger = 'preflop' | 'postflop' | 'river' | 'showdown';
type AnalyticsProvider = 'supabase' | 'segment' | 'noop';
type ReplayTransport = 'redis' | 's3' | 'filesystem';
type RuntimeMode = 'live' | 'replay' | 'simulation' | 'scenario';

interface PersonaMatrix {
    readonly entries: Record<PlayerId, PersonaProfile>;
}
interface PersonaProfile {
    readonly personaId?: PersonaId;
    readonly style: PersonaArchetype;
    readonly aggression: number;
    readonly tightness: number;
    readonly bluffIndex: number;
    readonly riskTolerance: number;
    readonly adaptation: PersonaAdaptation;
}
interface PersonaAdaptation {
    readonly trackedMetrics: PersonaTelemetry;
    readonly lastUpdated: Timestamp;
    readonly featureVector: readonly number[];
    readonly notes?: string;
}
interface PersonaTelemetry {
    readonly vpip: number;
    readonly pfr: number;
    readonly aggressionFactor: number;
    readonly showdownRate: number;
    readonly tiltIndicator?: number;
}

interface TableSnapshot {
    readonly index: number;
    readonly handNumber: number;
    readonly seating: SeatingChart;
    readonly hand: HandLedger;
    readonly pots: PotLedger;
    readonly cards: CardLedger;
    readonly personas: PersonaMatrix;
    readonly clock: ActionClock;
    readonly flags: HandFlags;
}
interface SeatingChart {
    readonly dealerButton: SeatIndex;
    readonly seats: readonly Seat[];
}
interface Seat {
    readonly index: SeatIndex;
    readonly occupant?: PlayerRef;
    readonly status: SeatStatus;
    readonly stack: Stack;
    readonly rebuyTokens?: number;
}
type SeatStatus = 'open' | 'reserved' | 'occupied' | 'leaving';
interface PlayerRef {
    readonly playerId: PlayerId;
    readonly displayName: string;
    readonly avatarUrl?: string;
    readonly personaId?: string;
}
interface HandLedger {
    readonly id: string;
    readonly stage: HandStage;
    readonly deckSeed: DeckSeed;
    readonly buttonSeat: SeatIndex;
    readonly blinds: BlindPosting;
    readonly ante: AntePosting | null;
    readonly bettingRounds: readonly BettingRound[];
    readonly showdown?: ShowdownSummary;
    readonly payouts?: PayoutSummary;
}
interface BlindPosting {
    readonly smallBlind: BlindCommitment;
    readonly bigBlind: BlindCommitment;
    readonly straddles?: readonly BlindCommitment[];
}
interface BlindCommitment {
    readonly playerId: PlayerId;
    readonly amount: Chips;
    readonly isDead?: boolean;
}
interface AntePosting {
    readonly type: 'everyone' | 'button' | 'big-blind';
    readonly amount: Chips;
    readonly contributors: readonly PlayerId[];
}
interface BettingRound {
    readonly stage: HandStage;
    readonly turnOrder: readonly SeatIndex[];
    readonly turns: readonly TurnEvent[];
    readonly roundPot: Chips;
    readonly highestBet: Chips;
    readonly lastAggressor?: PlayerId;
}
interface ShowdownSummary {
    readonly evaluatedHands: readonly EvaluatedHand[];
    readonly board: readonly Card[];
    readonly evaluatorId: string;
    readonly equities?: readonly EquityBreakdown[];
}
interface EvaluatedHand {
    readonly playerId: PlayerId;
    readonly rankClass: string;
    readonly rankValue: number;
    readonly bestFive: readonly Card[];
    readonly kickers: readonly Card[];
}
interface EquityBreakdown {
    readonly playerId: PlayerId;
    readonly winPct: number;
    readonly tiePct: number;
    readonly lossPct: number;
    readonly iterations: number;
}
interface PayoutSummary {
    readonly entries: readonly PayoutEntry[];
    readonly rake?: Chips;
}
interface PayoutEntry {
    readonly playerId: PlayerId;
    readonly amount: Chips;
    readonly potIds: readonly string[];
}
interface PotLedger {
    readonly main: PotBucket;
    readonly sides: readonly PotBucket[];
    readonly rake: Chips;
}
interface PotBucket {
    readonly id: string;
    readonly amount: Chips;
    readonly eligiblePlayers: readonly PlayerId[];
    readonly contributions: Record<PlayerId, Chips>;
}
interface CardLedger {
    readonly remainingDeck: readonly Card[];
    readonly burnPile: readonly Card[];
    readonly community: CommunityBoard;
    readonly holeCards: Record<PlayerId, readonly Card[] | null>;
}
interface CommunityBoard {
    readonly flop?: readonly [Card, Card, Card];
    readonly turn?: Card;
    readonly river?: Card;
    readonly revealSchedule: readonly RevealEvent[];
}
interface RevealEvent {
    readonly stage: HandStage;
    readonly cards: readonly Card[];
    readonly timestamp: Timestamp;
    readonly reason: 'deal' | 'burn' | 'expose' | 'rollback';
}
interface ActionClock {
    readonly currentActor?: PlayerId;
    readonly deadline?: Timestamp;
    readonly perTurnMs: Milliseconds;
    readonly bankMs: Record<PlayerId, Milliseconds>;
    readonly pauses: readonly PauseWindow[];
}
interface PauseWindow {
    readonly reason: PauseReason;
    readonly startedAt: Timestamp;
    readonly resumedAt?: Timestamp;
}
interface HandFlags {
    readonly showdownLocked: boolean;
    readonly autoRunout: boolean;
    readonly pendingEliminations: readonly PlayerId[];
    readonly rebuyAvailable: boolean;
    readonly advisoryPending: boolean;
    readonly recoveryMode: boolean;
}

type PlayerAction = {
    readonly type: 'fold';
} | {
    readonly type: 'check';
} | {
    readonly type: 'call';
    readonly amount: Chips;
    readonly isAllIn?: boolean;
} | {
    readonly type: 'bet';
    readonly amount: Chips;
    readonly isAllIn?: boolean;
} | {
    readonly type: 'raise';
    readonly amount: Chips;
    readonly to?: Chips;
    readonly isAllIn?: boolean;
} | {
    readonly type: 'all-in';
    readonly amount: Chips;
    readonly from: 'bet' | 'call' | 'raise';
} | {
    readonly type: 'post-blind';
    readonly blind: 'small' | 'big' | 'straddle';
    readonly amount: Chips;
} | {
    readonly type: 'post-ante';
    readonly amount: Chips;
} | {
    readonly type: 'timeout';
    readonly fallback: 'fold' | 'check';
} | {
    readonly type: 'resume';
};
type PlayerOption = {
    readonly type: 'fold';
    readonly disabled?: boolean;
} | {
    readonly type: 'check';
    readonly disabled?: boolean;
} | {
    readonly type: 'call';
    readonly amount: Chips;
    readonly disabled?: boolean;
} | {
    readonly type: 'bet';
    readonly min: Chips;
    readonly max: Chips;
    readonly increment: Chips;
    readonly disabled?: boolean;
} | {
    readonly type: 'raise';
    readonly min: Chips;
    readonly max: Chips;
    readonly increment: Chips;
    readonly disabled?: boolean;
} | {
    readonly type: 'all-in';
    readonly amount: Chips;
    readonly disabled?: boolean;
};
interface TurnEvent {
    readonly id: string;
    readonly actor: PlayerId;
    readonly action: PlayerAction;
    readonly legalOptions: readonly PlayerOption[];
    readonly stackBefore: Chips;
    readonly stackAfter: Chips;
    readonly contribution: Chips;
    readonly timestamp: Timestamp;
    readonly metadata?: TurnMetadata;
}
interface CommunityRevealMetadata {
    readonly stage: Extract<HandStage, 'flop' | 'turn' | 'river'>;
    readonly cards: readonly Card[];
    readonly reason?: RevealEvent['reason'];
}
interface CardRevealMetadata {
    readonly community?: readonly CommunityRevealMetadata[];
    readonly holeCards?: Partial<Record<PlayerId, readonly Card[]>>;
}
interface TurnMetadata {
    readonly advisorSnapshotId?: string;
    readonly misclickProtection?: boolean;
    readonly networkLatencyMs?: Milliseconds;
    readonly validationMs?: Milliseconds;
    readonly engineVersion: string;
    readonly availableActionsAtDecision: readonly PlayerOption[];
    readonly retryCount?: number;
    readonly nextHandStage?: HandStage;
    readonly nextActorId?: PlayerId;
    readonly showdownSummary?: ShowdownSummary;
    readonly payoutSummary?: PayoutSummary;
    readonly cardReveals?: CardRevealMetadata;
    readonly personaFlagUpdates?: Partial<HandFlags>;
}
interface TurnIntent {
    readonly id: string;
    readonly actor: PlayerId;
    readonly requested: PlayerAction;
    readonly amount?: Chips;
    readonly issuedAt: Timestamp;
    readonly origin: ActionOrigin;
    readonly latencyMs?: Milliseconds;
    readonly expectedSnapshotVersion?: number;
}
type ValidationResult = {
    readonly kind: 'accepted';
    readonly event: TurnEvent;
    readonly warnings?: readonly ValidationWarning[];
} | {
    readonly kind: 'rejected';
    readonly reason: string;
    readonly recovery?: RecoveryDirective;
};
interface ValidationWarning {
    readonly code: ValidationWarningCode;
    readonly message: string;
}
interface RecoveryDirective {
    readonly advise: 'retry' | 'stand_pat' | 'auto_fold';
    readonly substitution?: PlayerId;
}
interface TurnEventEnvelope {
    readonly envelopeVersion: number;
    readonly event: TurnEvent;
}
interface SnapshotEnvelope<TSnapshot = unknown> {
    readonly envelopeVersion: number;
    readonly snapshot: TSnapshot;
}
type Upcaster<TTarget> = (legacy: unknown) => TTarget;

export type { PlayerRef as $, ActionClock as A, BettingStructure as B, CardRevealMetadata as C, CardRank as D, EquityBreakdown as E, CardSuit as F, CommunityBoard as G, HandStage as H, CommunityRevealMetadata as I, DeckSeed as J, EvaluatedHand as K, HandFlags as L, Milliseconds as M, PauseReason as N, PauseWindow as O, PlayerOption as P, PayoutEntry as Q, RuntimeMode as R, SeatStatus as S, TurnEventEnvelope as T, UUID as U, ValidationResult as V, PersonaAdaptation as W, PersonaArchetype as X, PersonaId as Y, PersonaMatrix as Z, PersonaTelemetry as _, Card as a, RecoveryDirective as a0, ReplayTransport as a1, RevealEvent as a2, SimulationTrigger as a3, Stack as a4, TableVariant as a5, TurnMetadata as a6, ValidationWarning as a7, ValidationWarningCode as a8, PlayerAction as b, TurnEvent as c, Timestamp as d, PlayerId as e, PersonaProfile as f, CardLedger as g, TableSnapshot as h, Seat as i, SnapshotEnvelope as j, Upcaster as k, Chips as l, TurnIntent as m, ShowdownSummary as n, PayoutSummary as o, BettingRound as p, PotBucket as q, PotLedger as r, SeatIndex as s, HandLedger as t, SeatingChart as u, ActionOrigin as v, AnalyticsProvider as w, AntePosting as x, BlindCommitment as y, BlindPosting as z };
