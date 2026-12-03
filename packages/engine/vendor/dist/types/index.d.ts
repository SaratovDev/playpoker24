import { l as Chips, H as HandStage, a3 as SimulationTrigger, e as PlayerId, P as PlayerOption, b as PlayerAction, M as Milliseconds, R as RuntimeMode, d as Timestamp, a6 as TurnMetadata, f as PersonaProfile, t as HandLedger, J as DeckSeed, a as Card, G as CommunityBoard, s as SeatIndex, S as SeatStatus, h as TableSnapshot, r as PotLedger, A as ActionClock, L as HandFlags, U as UUID, a5 as TableVariant, B as BettingStructure, X as PersonaArchetype, c as TurnEvent, w as AnalyticsProvider, a1 as ReplayTransport, m as TurnIntent, V as ValidationResult } from '../events-PQ-v_wwG.js';
export { v as ActionOrigin, x as AntePosting, p as BettingRound, y as BlindCommitment, z as BlindPosting, g as CardLedger, D as CardRank, C as CardRevealMetadata, F as CardSuit, I as CommunityRevealMetadata, E as EquityBreakdown, K as EvaluatedHand, N as PauseReason, O as PauseWindow, Q as PayoutEntry, o as PayoutSummary, W as PersonaAdaptation, Y as PersonaId, Z as PersonaMatrix, _ as PersonaTelemetry, $ as PlayerRef, q as PotBucket, a0 as RecoveryDirective, a2 as RevealEvent, i as Seat, u as SeatingChart, n as ShowdownSummary, j as SnapshotEnvelope, a4 as Stack, T as TurnEventEnvelope, k as Upcaster, a7 as ValidationWarning, a8 as ValidationWarningCode } from '../events-PQ-v_wwG.js';

interface BlindLevel {
    readonly level: number;
    readonly smallBlind: Chips;
    readonly bigBlind: Chips;
    readonly durationMinutes?: number;
    readonly ante?: Chips;
}
type AntePolicy = {
    readonly type: 'none';
} | {
    readonly type: 'uniform';
    readonly amount: Chips;
    readonly appliesTo: 'everyone' | 'button' | 'big-blind';
} | {
    readonly type: 'progressive';
    readonly levels: readonly AnteLevel[];
};
interface AnteLevel {
    readonly level: number;
    readonly amount: Chips;
}
interface RuleSetDescriptor {
    readonly streets: readonly HandStage[];
    readonly postingOrder: readonly ('small-blind' | 'big-blind' | 'straddle' | 'ante')[];
    readonly minRaisePolicy: 'double-last-bet' | 'fixed-increment' | 'pot-limit';
    readonly maxRaisePolicy?: 'pot' | 'all-in';
    readonly cardDistribution: DistributionRule;
    readonly showdownOrdering: 'high-card' | 'lowball' | 'hi-lo';
}
interface DistributionRule {
    readonly holeCardsPerPlayer: number;
    readonly burnPerStreet: readonly number[];
    readonly communityReveal: readonly number[];
}
interface EvaluationPolicy {
    readonly engine: 'lookup-table' | 'monte-carlo' | 'hybrid';
    readonly evaluatorId: string;
    readonly supportsHiLo: boolean;
    readonly cacheSize: number;
}
interface SimulationPolicy {
    readonly maxIterations: number;
    readonly convergenceEpsilon: number;
    readonly supportsPartialInformation: boolean;
    readonly scenarioHooks?: readonly SimulationHookDescriptor[];
}
interface SimulationHookDescriptor {
    readonly id: string;
    readonly trigger: SimulationTrigger;
    readonly payloadSchema: Record<string, unknown>;
}

interface TableSeatView {
    readonly seatIndex: SeatIndex;
    readonly status: SeatStatus;
    readonly playerId?: PlayerId;
    readonly displayName?: string;
    readonly stack: Chips;
    readonly contribution: Chips;
    readonly isActive: boolean;
    readonly isAllIn: boolean;
}
interface TableView {
    readonly handNumber: number;
    readonly dealerButton: SeatIndex;
    readonly seats: readonly TableSeatView[];
    readonly board: BoardView;
    readonly potTotal: Chips;
    readonly pots: PotLedger;
    readonly handStage: HandStage;
    readonly currentActor?: PlayerId;
    readonly availableActions: readonly PlayerOption[];
    readonly clock: ActionClock;
    readonly flags: HandFlags;
}
interface BoardView {
    readonly flop?: readonly Card[];
    readonly turn?: Card;
    readonly river?: Card;
    readonly revealSchedule: TableSnapshot['cards']['community']['revealSchedule'];
}
interface DecisionContextView {
    readonly handNumber: number;
    readonly actor?: PlayerId;
    readonly handStage: HandStage;
    readonly potSize: Chips;
    readonly effectiveStack: Chips;
    readonly playersLeftToAct: readonly PlayerId[];
    readonly availableActions: readonly PlayerOption[];
}
interface HandSummaryView {
    readonly handNumber: number;
    readonly winners: readonly PayoutView[];
    readonly pendingEliminations: readonly PlayerId[];
    readonly showdown?: HandLedger['showdown'];
}
interface PayoutView {
    readonly playerId: PlayerId;
    readonly amount: Chips;
    readonly potIds: readonly string[];
}
interface PersonaSnapshotView {
    readonly personaId?: PersonaProfile['personaId'];
    readonly style: PersonaProfile['style'];
    readonly aggression: PersonaProfile['aggression'];
    readonly tightness: PersonaProfile['tightness'];
    readonly bluffIndex: PersonaProfile['bluffIndex'];
    readonly riskTolerance: PersonaProfile['riskTolerance'];
    readonly trackedMetrics: PersonaProfile['adaptation']['trackedMetrics'];
    readonly featureVector: PersonaProfile['adaptation']['featureVector'];
    readonly lastUpdated: Timestamp;
    readonly notes?: PersonaProfile['adaptation']['notes'];
}
interface PersonaAdjustmentView {
    readonly playerId: PlayerId;
    readonly before?: PersonaSnapshotView;
    readonly after: PersonaSnapshotView;
}
interface TelemetryClockView {
    readonly currentActor?: PlayerId;
    readonly deadline?: Timestamp;
    readonly perTurnMs: Milliseconds;
    readonly bankMs: Record<PlayerId, Milliseconds>;
}
interface TelemetryEventView {
    readonly sessionId: string;
    readonly eventId: string;
    readonly eventIndex?: number;
    readonly handNumber: number;
    readonly handStage: HandStage;
    readonly snapshotVersion: number;
    readonly actor: PlayerId;
    readonly action: PlayerAction;
    readonly stackBefore: Chips;
    readonly stackAfter: Chips;
    readonly contribution: Chips;
    readonly potBefore: Chips;
    readonly potTotal: Chips;
    readonly potDelta: Chips;
    readonly latencyMs?: Milliseconds;
    readonly runtimeMode: RuntimeMode;
    readonly occurredAt: Timestamp;
    readonly metadata?: TurnMetadata;
    readonly legalOptions: readonly PlayerOption[];
    readonly availableActionsAtDecision: readonly PlayerOption[];
    readonly personaAdjustments: readonly PersonaAdjustmentView[];
    readonly clock: TelemetryClockView;
    readonly handFlags: {
        readonly showdownLocked: boolean;
        readonly autoRunout: boolean;
        readonly advisoryPending: boolean;
    };
}
interface SimulationView {
    readonly handNumber: number;
    readonly deckSeed: DeckSeed;
    readonly remainingDeck: readonly Card[];
    readonly community: CommunityBoard;
    readonly seatStacks: Record<PlayerId, Chips>;
    readonly ruleSet: SessionConfig['ruleSet'];
    readonly personas: readonly PersonaDigestView[];
}
interface PersonaDigestView {
    readonly playerId: PlayerId;
    readonly profile: PersonaProfile;
}

interface Session {
    readonly id: UUID;
    readonly config: SessionConfig;
    readonly runtimeContext: RuntimeContext;
    readonly initialSnapshot: TableSnapshot;
    readonly events: readonly TurnEvent[];
    readonly activeSnapshot: TableSnapshot;
    readonly metrics: SessionMetrics;
    readonly channels: SessionChannels;
    readonly hooks: EngineHooks;
}
interface SessionConfig {
    readonly tableVariant: TableVariant;
    readonly bettingStructure: BettingStructure;
    readonly maxSeats: 2 | 6 | 9;
    readonly startingStack: Chips;
    readonly blindSchedule: readonly BlindLevel[];
    readonly antePolicy?: AntePolicy;
    readonly personaPolicy: PersonaPolicy;
    readonly ruleSet: RuleSetDescriptor;
    readonly evaluationPolicy: EvaluationPolicy;
    readonly simulationPolicy?: SimulationPolicy;
    readonly autoAdvance: boolean;
}
interface PersonaPolicy {
    readonly defaultStyle: PersonaArchetype;
    readonly fallbackStyle?: PersonaArchetype;
    readonly overrides?: Record<PlayerId, PersonaArchetype>;
}
type RuntimeContext = {
    readonly mode: Extract<RuntimeMode, 'live'>;
} | {
    readonly mode: Extract<RuntimeMode, 'replay'>;
    readonly timelineIndex: number;
    readonly isPlaying: boolean;
    readonly speed: number;
} | {
    readonly mode: Extract<RuntimeMode, 'simulation'>;
    readonly simulationId: string;
    readonly handsToRun: number;
    readonly handsCompleted: number;
} | {
    readonly mode: Extract<RuntimeMode, 'scenario'>;
    readonly scenarioId: string;
    readonly isCompleted: boolean;
    readonly viewingIndex: number | null;
};
interface SessionMetrics {
    readonly handsDealt: number;
    readonly potsAwarded: number;
    readonly averagePot: number;
    readonly avgIntentLatencyMs: Milliseconds;
    readonly maxIntentLatencyMs: Milliseconds;
    readonly timeoutsHard: number;
    readonly recoveries: number;
    readonly simulationsRun: number;
    readonly advisoryEquityRequests: number;
}
interface SessionChannels {
    readonly realtime: string;
    readonly analytics: AnalyticsEndpoint;
    readonly replay: ReplayQueue;
    readonly advisory: AdvisorBridge;
}
interface AnalyticsEndpoint {
    readonly provider: AnalyticsProvider;
    readonly streamId: string;
    readonly batching: {
        readonly maxBatch: number;
        readonly flushMs: Milliseconds;
    };
}
interface ReplayQueue {
    readonly transport: ReplayTransport;
    readonly retentionHands: number;
}
interface AdvisorBridge {
    readonly requestTopic: string;
    readonly responseTopic: string;
    readonly timeoutMs: Milliseconds;
}
type HookCollection<TPayload> = HookRegistration<TPayload> | readonly HookRegistration<TPayload>[];
interface EngineHooks {
    readonly beforeIntent?: HookCollection<TurnIntent>;
    readonly afterValidation?: HookCollection<ValidationResult>;
    readonly afterReduction?: HookCollection<TableSnapshot>;
    readonly handCompleted?: HookCollection<TableSnapshot['hand']>;
    readonly simulationRequested?: HookCollection<SimulationRequest>;
}
interface HookRegistration<TPayload> {
    readonly id: string;
    readonly priority: number;
    readonly handler: (payload: TPayload, session: Session) => void | Promise<void>;
}
interface SimulationRequest {
    readonly context: DecisionContextView;
    readonly policy: SimulationPolicy;
    readonly iterations: number;
    readonly resultChannel: string;
}

export { ActionClock, type AdvisorBridge, type AnalyticsEndpoint, AnalyticsProvider, type AnteLevel, type AntePolicy, BettingStructure, type BlindLevel, type BoardView, Card, Chips, CommunityBoard, type DecisionContextView, DeckSeed, type DistributionRule, type EngineHooks, type EvaluationPolicy, HandFlags, HandLedger, HandStage, type HandSummaryView, type HookCollection, type HookRegistration, Milliseconds, type PayoutView, type PersonaAdjustmentView, PersonaArchetype, type PersonaDigestView, type PersonaPolicy, PersonaProfile, type PersonaSnapshotView, PlayerAction, PlayerId, PlayerOption, PotLedger, type ReplayQueue, ReplayTransport, type RuleSetDescriptor, type RuntimeContext, RuntimeMode, SeatIndex, SeatStatus, type Session, type SessionChannels, type SessionConfig, type SessionMetrics, type SimulationHookDescriptor, type SimulationPolicy, type SimulationRequest, SimulationTrigger, type SimulationView, type TableSeatView, TableSnapshot, TableVariant, type TableView, type TelemetryClockView, type TelemetryEventView, Timestamp, TurnEvent, TurnIntent, TurnMetadata, UUID, ValidationResult };
