import { E as EquityBreakdown, n as ShowdownSummary, o as PayoutSummary, A as ActionClock, j as SnapshotEnvelope, h as TableSnapshot, T as TurnEventEnvelope, c as TurnEvent, e as PlayerId, l as Chips, R as RuntimeMode, m as TurnIntent, P as PlayerOption, V as ValidationResult, p as BettingRound, q as PotBucket, r as PotLedger, i as Seat, s as SeatIndex, t as HandLedger, u as SeatingChart } from './events-PQ-v_wwG.js';
export { v as ActionOrigin, w as AnalyticsProvider, x as AntePosting, B as BettingStructure, y as BlindCommitment, z as BlindPosting, a as Card, g as CardLedger, D as CardRank, C as CardRevealMetadata, F as CardSuit, G as CommunityBoard, I as CommunityRevealMetadata, J as DeckSeed, K as EvaluatedHand, L as HandFlags, H as HandStage, M as Milliseconds, N as PauseReason, O as PauseWindow, Q as PayoutEntry, W as PersonaAdaptation, X as PersonaArchetype, Y as PersonaId, Z as PersonaMatrix, f as PersonaProfile, _ as PersonaTelemetry, b as PlayerAction, $ as PlayerRef, a0 as RecoveryDirective, a1 as ReplayTransport, a2 as RevealEvent, S as SeatStatus, a3 as SimulationTrigger, a4 as Stack, a5 as TableVariant, d as Timestamp, a6 as TurnMetadata, U as UUID, k as Upcaster, a7 as ValidationWarning, a8 as ValidationWarningCode } from './events-PQ-v_wwG.js';
import { EvaluationPolicy, EngineHooks, Session, HookRegistration, PersonaAdjustmentView, SessionMetrics, SessionConfig, DecisionContextView, HandSummaryView, SimulationView, TableView, TelemetryEventView, RuntimeContext } from './types/index.js';
export { AdvisorBridge, AnalyticsEndpoint, AnteLevel, AntePolicy, BlindLevel, DistributionRule, HookCollection, PersonaPolicy, ReplayQueue, RuleSetDescriptor, SessionChannels, SimulationHookDescriptor, SimulationPolicy, SimulationRequest } from './types/index.js';
import { S as StepRangeConfig, a as SerializableSessionState, R as RandomStateSummary, U as UniversalPokerStateFixture, P as PokerStateFixtureOrigin } from './index-C2rX0Ks1.js';
export { H as HeadlessDecisionMode, b as HeadlessRandomStateAction, c as HeadlessRandomStateOptions, d as HeadlessRandomStateResult, e as SessionStore, T as TestLogEntry, f as TestLogSeverity, g as TestLogger, h as createSeededRandom, i as createSessionStore, j as createTableSnapshot, k as createTestLogger, l as createTurnIntent, r as runHeadlessRandomState } from './index-C2rX0Ks1.js';
import { E as EnvelopeUpcaster, V as ValidationConfig, a as RuntimeDispatchBuffer, b as RuntimeDispatchBus, C as CreateSessionOptions, c as ResumeSessionOptions, L as LegalOptionsResult, d as ValidationOptions, e as LegalOptionContext } from './server-C18Lgu1G.js';
export { A as AdvanceHandResult, f as AdvisoryDispatchEnvelope, g as ApplyIntentOptions, h as ApplyIntentResult, B as BufferSinkOptions, i as CallbackSinkOptions, j as ChannelDispatches, k as ConsoleSinkOptions, H as HookError, l as LegalOptionConfig, m as ReplayDispatchEnvelope, n as RuntimeDispatchHandler, o as RuntimeDispatchMetadata, R as RuntimeDispatchSink, p as ServerSessionAdapter, q as ServerSessionAdapterOptions, r as SessionInitialPersistenceParams, s as SessionManager, t as SessionManagerHooks, u as SessionManagerOptions, v as SessionReplaceEventsParams, S as SessionRepository, w as SessionTurnEventPersistenceParams, T as TelemetryDispatchEnvelope, x as ValidationTelemetry, y as attachDispatchBus, z as buildStandardOptions, D as createCallbackSink, F as createConsoleSink, G as createInMemoryBufferSink, I as createRuntimeDispatchBus, J as createRuntimeDispatchMetadata, K as createServerSessionAdapter } from './server-C18Lgu1G.js';
import { a as SeatBootstrapConfig } from './lifecycle-C9MD3lGl.js';
export { D as DealResult, H as HandResetOptions, S as SessionBootstrapOptions, b as applyCommunityDistribution, c as applyTurnEvent, d as bootstrapSession, e as completeHand, f as dealHoleCards, m as muckHand, r as recoverMisdeal, g as replayEvents, h as resolveDistributionCounts, i as revealCommunityCards, t as transitionSeat } from './lifecycle-C9MD3lGl.js';

interface ShowdownValidationResult {
    readonly ok: boolean;
    readonly issues: readonly string[];
}
declare function validateShowdownAgainstPolicy(showdown: ShowdownSummary | undefined, policy: EvaluationPolicy): ShowdownValidationResult;
interface EquityValidationResult {
    readonly ok: boolean;
    readonly issues: readonly string[];
}
declare function validateEquityBreakdown(showdown: ShowdownSummary, tolerance?: number): EquityValidationResult;
declare function sumEquityPercentages(entries: readonly EquityBreakdown[]): number;

interface AutoMuckResult {
    readonly revealed: readonly ShowdownSummary['evaluatedHands'][number][];
    readonly hidden: readonly string[];
}
declare function partitionShowdownByVisibility(showdown: ShowdownSummary, payouts: PayoutSummary | undefined, autoMuckPlayers: readonly string[]): AutoMuckResult;

interface ClockAdvanceResult {
    readonly clock: ActionClock;
    readonly usedBankMs: number;
    readonly exhausted: boolean;
}
declare function advanceActionClock(clock: ActionClock, actor: string, now: number): ClockAdvanceResult;
declare function startDealerPause(clock: ActionClock, now: number): ActionClock;
declare function endDealerPause(clock: ActionClock, now: number): ActionClock;

type HookList<TPayload> = HookRegistration<TPayload> | readonly HookRegistration<TPayload>[] | undefined;
declare function invokeHooks<TPayload>(registration: HookList<TPayload>, payload: TPayload, session: Session): Promise<void>;
declare function invokeEngineHooks(hooks: EngineHooks, stage: keyof EngineHooks, payload: unknown, session: Session): Promise<void>;

interface TelemetryPayload {
    readonly potDelta?: number;
    readonly latencyMs?: number;
    readonly personaAdjustments?: readonly PersonaAdjustmentView[];
}
interface TelemetryUpdateContext {
    readonly intentSamples: number;
}
interface TelemetryUpdateResult {
    readonly metrics: SessionMetrics;
    readonly context: TelemetryUpdateContext;
}
declare function updateSessionMetrics(metrics: SessionMetrics, payload: TelemetryPayload, context: TelemetryUpdateContext): TelemetryUpdateResult;

interface ReplayQueueEntry {
    readonly id: string;
    readonly recordedAt: number;
    readonly payloadVersion: number;
}
declare function appendReplayEntry(queue: readonly ReplayQueueEntry[], entry: ReplayQueueEntry, retentionHands: number): readonly ReplayQueueEntry[];

declare const TURN_EVENT_ENVELOPE_VERSION = 1;
declare const SNAPSHOT_ENVELOPE_VERSION = 1;

declare function toTurnEventEnvelope(event: TurnEvent): TurnEventEnvelope;
declare function fromTurnEventEnvelope(envelope: TurnEventEnvelope | {
    envelopeVersion: number;
    event: unknown;
}, upcaster?: EnvelopeUpcaster<TurnEvent>): TurnEvent;
declare function toSnapshotEnvelope(snapshot: TableSnapshot): SnapshotEnvelope<TableSnapshot>;
declare function fromSnapshotEnvelope(envelope: SnapshotEnvelope | {
    envelopeVersion: number;
    snapshot: unknown;
}, upcaster?: EnvelopeUpcaster<TableSnapshot>): TableSnapshot;

declare function createValidationConfig(snapshot: TableSnapshot, sessionConfig?: SessionConfig): ValidationConfig;
declare function deriveLegalOptionsForActor(snapshot: TableSnapshot, actor: PlayerId | undefined, options?: {
    readonly sessionConfig?: SessionConfig;
    readonly overrides?: Partial<ValidationConfig>;
}): TableSnapshot['hand']['bettingRounds'][number]['turns'][number]['legalOptions'];

interface TelemetryEventBuildContext {
    readonly snapshotBefore: TableSnapshot;
    readonly snapshotAfter?: TableSnapshot;
    readonly potBefore?: Chips;
    readonly potAfter?: Chips;
    readonly eventIndex?: number;
    readonly personaAdjustments?: readonly PersonaAdjustmentView[];
    readonly latencyMs?: number;
}
declare function computePersonaAdjustments(before: TableSnapshot['personas'], after: TableSnapshot['personas']): PersonaAdjustmentView[];
declare const selectTableView: (session: Session) => TableView;
declare const selectDecisionContext: (session: Session) => DecisionContextView;
declare const selectHandSummary: (session: Session) => HandSummaryView;
declare function selectTelemetryEvent(session: Session, event: TurnEvent, context?: TelemetryEventBuildContext): TelemetryEventView;
declare const selectSimulationView: (session: Session) => SimulationView;

interface EngineErrorDetails {
    readonly code: string;
    readonly context?: Record<string, unknown>;
}
declare abstract class EngineError extends Error {
    readonly details: EngineErrorDetails;
    constructor(message: string, details: EngineErrorDetails);
}
declare class IllegalIntentError extends EngineError {
    constructor(message: string, context?: Record<string, unknown>);
}
declare class RuntimeModeViolationError extends EngineError {
    constructor(message: string, context?: Record<string, unknown>);
}
declare class ReducerInvariantError extends EngineError {
    constructor(message: string, context?: Record<string, unknown>);
}
declare class SnapshotIntegrityError extends EngineError {
    constructor(message: string, context?: Record<string, unknown>);
}
type EngineErrorType = IllegalIntentError | RuntimeModeViolationError | ReducerInvariantError | SnapshotIntegrityError;
declare const ENGINE_VERSION = "engine.v0.phase3";

type GuardTarget = Session | RuntimeContext;
type LiveRuntimeContext = Extract<RuntimeContext, {
    mode: 'live';
}>;
type ReplayRuntimeContext = Extract<RuntimeContext, {
    mode: 'replay';
}>;
type SimulationRuntimeContext = Extract<RuntimeContext, {
    mode: 'simulation';
}>;
type ScenarioRuntimeContext = Extract<RuntimeContext, {
    mode: 'scenario';
}>;
declare function assertRuntimeModes(target: GuardTarget, modes: readonly RuntimeMode[], action: string): RuntimeContext;
declare function assertLivePlay(target: GuardTarget, action?: string): LiveRuntimeContext;
interface ReplayTimelineOptions {
    readonly eventCount?: number;
}
declare function assertReplayTimeline(target: GuardTarget, action?: string, options?: ReplayTimelineOptions): ReplayRuntimeContext;
interface ScenarioPlaybackOptions {
    readonly eventCount?: number;
}
declare function assertScenarioPlayback(target: GuardTarget, action?: string, options?: ScenarioPlaybackOptions): ScenarioRuntimeContext;
declare function assertScenarioInteractive(target: GuardTarget, action?: string): ScenarioRuntimeContext;
declare function assertSimulationControl(target: GuardTarget, action?: string): SimulationRuntimeContext;
declare function createRuntimeModeViolation(target: GuardTarget, action: string, modes: readonly RuntimeMode[], extra?: Record<string, unknown>): RuntimeModeViolationError;

interface SimulationRunnerConfig {
    readonly config: SessionConfig;
    readonly seats: readonly SeatBootstrapConfig[];
    readonly hands: number;
    readonly intentPolicy?: SimulationIntentPolicy;
    readonly random?: () => number;
    readonly managerOptions?: CreateSessionOptions;
    readonly dispatchBus?: RuntimeDispatchBus;
    readonly checkpointEvery?: number;
}
interface SimulationRunner {
    readonly run: () => Promise<SimulationRunResult>;
    readonly bus: RuntimeDispatchBus;
    readonly buffer: RuntimeDispatchBuffer;
}
type SimulationIntentPolicy = (decision: DecisionContextView, session: Session, rng: () => number) => TurnIntent | null | Promise<TurnIntent | null>;
interface SimulationCheckpoint {
    readonly handNumber: number;
    readonly eventCount: number;
    readonly snapshot: SnapshotEnvelope<TableSnapshot>;
}
interface SimulationRunResult {
    readonly finalSession: Session;
    readonly handsCompleted: number;
    readonly intentsApplied: number;
    readonly checkpoints: readonly SimulationCheckpoint[];
    readonly dispatches: RuntimeDispatchBuffer;
}
declare function createSimulationRunner(options: SimulationRunnerConfig): SimulationRunner;

declare const DEFAULT_RANDOM_STATE_CONFIG: SessionConfig;
declare const DEFAULT_RANDOM_STATE_SEATS: readonly SeatBootstrapConfig[];

interface RandomStateGeneratorOptions {
    readonly config?: SessionConfig;
    readonly seats?: readonly SeatBootstrapConfig[];
    readonly steps?: StepRangeConfig;
    readonly random?: () => number;
    readonly intentPolicy?: SimulationIntentPolicy;
    readonly managerOptions?: CreateSessionOptions;
}
interface AdvanceRandomStateOptions {
    readonly steps?: StepRangeConfig;
    readonly random?: () => number;
    readonly intentPolicy?: SimulationIntentPolicy;
    readonly resumeOptions?: ResumeSessionOptions;
}
interface ApplyOptionToStateOptions {
    readonly resumeOptions?: ResumeSessionOptions;
}
declare function generateRandomState(options?: RandomStateGeneratorOptions): Promise<RandomStateSummary>;
declare function advanceRandomState(state: SerializableSessionState, options?: AdvanceRandomStateOptions): Promise<RandomStateSummary>;
declare function applyOptionToState(state: SerializableSessionState, actor: PlayerId, option: PlayerOption, options?: ApplyOptionToStateOptions): Promise<RandomStateSummary>;

type OptionWithAmount = {
    readonly type: PlayerOption['type'];
    readonly amount?: number;
};
declare function resolvePostedBlindAmount(snapshot: TableSnapshot, actor: PlayerId): Chips;
declare function normalizeCallOptionForDisplay<TOption extends OptionWithAmount>(option: TOption, postedAmount: Chips): TOption;
declare function normalizeCallOptionForApi<TOption extends OptionWithAmount>(option: TOption, snapshot: TableSnapshot, actor: PlayerId): TOption;

interface ResolvedValidationContext {
    readonly config: ValidationConfig;
    readonly legalOptions: LegalOptionsResult;
    readonly stackBefore: number;
    readonly callAmount: number;
    readonly playerContribution: number;
    readonly highestContribution: number;
}
declare function validateIntent(snapshot: TableSnapshot, intent: TurnIntent, options?: Partial<ValidationOptions>): ValidationResult;

interface LegalOptionsInput {
    readonly config: ValidationConfig;
    readonly context: LegalOptionContext;
}
declare function determineLegalOptions(input: LegalOptionsInput): LegalOptionsResult;

interface RoundComputation {
    readonly round: BettingRound;
    readonly contributions: Map<PlayerId, Chips>;
    readonly highestContribution: Chips;
    readonly lastAggressiveRaise: Chips;
    readonly raisesThisRound: number;
    /**
     * For each player who has voluntarily acted this round (blind and ante
     * posts do not count), the table's highest contribution at the moment of
     * their most recent action. Legal-option derivation compares this against
     * the current highest contribution to decide whether betting has been
     * reopened for them: a short all-in that adds less than a full raise on
     * top of what a player already responded to leaves them call/fold only.
     */
    readonly lastActedHighestContribution: Map<PlayerId, Chips>;
}
declare function deriveRoundComputation(round: BettingRound): RoundComputation;

declare function reduce(snapshot: TableSnapshot, event: TurnEvent): TableSnapshot;

interface PotLedgerOptions {
    readonly contributions: Map<PlayerId, Chips>;
    readonly foldedPlayers: Set<PlayerId>;
    readonly allInPlayers?: Set<PlayerId>;
    readonly previousRake?: Chips;
    readonly previousSides?: readonly PotBucket[];
}
declare function rebuildPotLedger(options: PotLedgerOptions): PotLedger;

/**
 * Describes a seat located by player identifier within a seating chart.
 * @property seat The full seat record containing occupant and stack information.
 * @property index The zero-based position of the seat within the seating chart.
 */
interface SeatLookupEntry {
    readonly seat: Seat;
    readonly index: SeatIndex;
}
/**
 * Finds the seat occupied by a specific player within the seating chart.
 * @param seating Table seating arrangement containing the available seats.
 * @param playerId Identifier of the player whose seat should be located.
 * @returns A lookup entry with the seat and its index, or undefined if the player is not seated.
 */
declare function findSeatByPlayerId(seating: SeatingChart, playerId: PlayerId): SeatLookupEntry | undefined;
/**
 * Aggregates chip contributions for a betting round, grouped by acting player.
 * @param round The betting round whose turns should be totaled.
 * @returns A map keyed by player identifier with the chips each player contributed during the round.
 */
declare function calculateRoundContributions(round: BettingRound): Map<PlayerId, Chips>;
/**
 * Aggregates chip contributions across the entire hand, including main and side pots.
 * @param ledger Ledger describing the current pot state for the hand.
 * @returns A map of each player's cumulative contributions for the hand.
 */
declare function calculateHandContributions(ledger: PotLedger): Map<PlayerId, Chips>;
/**
 * Collects identifiers for every player who folded or timed out to a fold during the hand.
 * @param hand Ledger describing the sequence of betting rounds and turns for the hand.
 * @returns A set of player identifiers who are no longer active because they folded.
 */
declare function collectFoldedPlayers(hand: HandLedger): Set<PlayerId>;
/**
 * Determines which players are all-in based on the latest snapshot and optional recent event.
 * @param snapshot Current table snapshot containing seating and stack information.
 * @param recentEvent Optional most recent turn event to capture just-occurred all-in actions.
 * @returns A set of player identifiers whose stacks are fully committed.
 */
declare function collectAllInPlayers(snapshot: TableSnapshot, recentEvent?: TurnEvent): Set<PlayerId>;
/**
 * Sums all chip amounts held in the main and side pots.
 * @param ledger Ledger capturing the current state of the main and side pots.
 * @returns The total chips currently in play across all pots, including rake.
 */
declare function sumPotAmounts(ledger: PotLedger): Chips;
/**
 * Resolves the acting player sequence for a betting round based on the seating arrangement.
 * @param round Betting round containing the order of seat indices that should act.
 * @param seating Seating chart that maps seat indices to occupying players.
 * @returns An ordered list of player identifiers for the round, excluding empty seats.
 */
declare function deriveTurnOrderActors(round: BettingRound, seating: SeatingChart): PlayerId[];

declare function isRecord(value: unknown): value is Record<string, unknown>;
declare function isSnapshotEnvelope<T>(value: unknown): value is SnapshotEnvelope<T>;
declare function isSerializableSessionState(value: unknown): value is SerializableSessionState;
declare function isRandomStateSummary(value: unknown): value is RandomStateSummary;
declare function isUniversalPokerStateFixture(value: unknown): value is UniversalPokerStateFixture;

declare function formatFixtureTimestamp(date: Date): string;
declare function buildFixtureId(origin: PokerStateFixtureOrigin, createdAt: Date): string;

declare function deriveSeatPositionLabels(snapshot: TableSnapshot): Map<SeatIndex, string>;
declare function derivePlayerPositionLabel(snapshot: TableSnapshot, playerId: PlayerId): string | null;

declare function settlePots(snapshot: TableSnapshot, summary: ShowdownSummary): PayoutSummary;
declare function evaluateShowdown(snapshot: TableSnapshot): ShowdownSummary | null;
declare function applyAutoRunout(params: {
  snapshot: TableSnapshot;
  config: SessionConfig;
  recentEvent?: TurnEvent;
  timestamp: number;
}): { snapshot: TableSnapshot; cardReveals?: unknown };
declare function applyAutomaticPayout(snapshot: TableSnapshot, payout: PayoutSummary): TableSnapshot;

export { ActionClock, type AdvanceRandomStateOptions, type ApplyOptionToStateOptions, type AutoMuckResult, BettingRound, Chips, type ClockAdvanceResult, CreateSessionOptions, DEFAULT_RANDOM_STATE_CONFIG, DEFAULT_RANDOM_STATE_SEATS, ENGINE_VERSION, type EngineErrorDetails, type EngineErrorType, EngineHooks, EnvelopeUpcaster, EquityBreakdown, type EquityValidationResult, EvaluationPolicy, HandLedger, HookRegistration, IllegalIntentError, LegalOptionContext, type LegalOptionsInput, LegalOptionsResult, PayoutSummary, PlayerId, PlayerOption, PokerStateFixtureOrigin, PotBucket, PotLedger, type PotLedgerOptions, type RandomStateGeneratorOptions, RandomStateSummary, ReducerInvariantError, type ReplayQueueEntry, type ReplayTimelineOptions, type ResolvedValidationContext, ResumeSessionOptions, type RoundComputation, RuntimeContext, RuntimeDispatchBuffer, RuntimeDispatchBus, RuntimeMode, RuntimeModeViolationError, SNAPSHOT_ENVELOPE_VERSION, type ScenarioPlaybackOptions, Seat, SeatBootstrapConfig, SeatIndex, type SeatLookupEntry, SeatingChart, SerializableSessionState, Session, SessionConfig, SessionMetrics, ShowdownSummary, type ShowdownValidationResult, type SimulationCheckpoint, type SimulationIntentPolicy, type SimulationRunResult, type SimulationRunner, type SimulationRunnerConfig, SnapshotEnvelope, SnapshotIntegrityError, StepRangeConfig, TURN_EVENT_ENVELOPE_VERSION, TableSnapshot, type TelemetryEventBuildContext, type TelemetryPayload, type TelemetryUpdateContext, type TelemetryUpdateResult, TurnEvent, TurnEventEnvelope, TurnIntent, UniversalPokerStateFixture, ValidationConfig, ValidationOptions, ValidationResult, advanceActionClock, advanceRandomState, appendReplayEntry, applyOptionToState, assertLivePlay, assertReplayTimeline, assertRuntimeModes, assertScenarioInteractive, assertScenarioPlayback, assertSimulationControl, buildFixtureId, calculateHandContributions, calculateRoundContributions, collectAllInPlayers, collectFoldedPlayers, computePersonaAdjustments, createRuntimeModeViolation, createSimulationRunner, createValidationConfig, deriveLegalOptionsForActor, derivePlayerPositionLabel, deriveRoundComputation, deriveSeatPositionLabels, deriveTurnOrderActors, determineLegalOptions, endDealerPause, findSeatByPlayerId, formatFixtureTimestamp, fromSnapshotEnvelope, fromTurnEventEnvelope, generateRandomState, invokeEngineHooks, invokeHooks, isRandomStateSummary, isRecord, isSerializableSessionState, isSnapshotEnvelope, isUniversalPokerStateFixture, normalizeCallOptionForApi, normalizeCallOptionForDisplay, partitionShowdownByVisibility, rebuildPotLedger, reduce, resolvePostedBlindAmount, selectDecisionContext, selectHandSummary, selectSimulationView, selectTableView, selectTelemetryEvent, settlePots, evaluateShowdown, applyAutomaticPayout, applyAutoRunout, startDealerPause, sumEquityPercentages, sumPotAmounts, toSnapshotEnvelope, toTurnEventEnvelope, updateSessionMetrics, validateEquityBreakdown, validateIntent, validateShowdownAgainstPolicy };
