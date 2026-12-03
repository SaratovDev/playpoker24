import { S as SessionBootstrapOptions, a as SeatBootstrapConfig } from './lifecycle-C9MD3lGl.js';
import { R as RuntimeMode, T as TurnEventEnvelope, j as SnapshotEnvelope, h as TableSnapshot, k as Upcaster, B as BettingStructure, l as Chips, P as PlayerOption, M as Milliseconds, c as TurnEvent, V as ValidationResult, U as UUID, m as TurnIntent, a as Card } from './events-PQ-v_wwG.js';
import { Session, SimulationRequest, TelemetryEventView, RuntimeContext, RuleSetDescriptor, EngineHooks, SessionConfig, SessionMetrics } from './types/index.js';

interface RuntimeDispatchMetadata {
    readonly mode: RuntimeMode;
    readonly eventIndex?: number;
    readonly replay?: {
        readonly timelineIndex: number;
        readonly isPlaying: boolean;
        readonly speed: number;
    };
    readonly simulation?: {
        readonly simulationId: string;
        readonly handsToRun: number;
        readonly handsCompleted: number;
    };
    readonly scenario?: {
        readonly scenarioId: string;
        readonly isCompleted: boolean;
        readonly viewingIndex: number | null;
    };
}
interface TelemetryDispatchEnvelope {
    readonly channel: Session['channels']['analytics'];
    readonly event: TelemetryEventView;
    readonly metadata: RuntimeDispatchMetadata;
}
interface ReplayDispatchEnvelope {
    readonly channel: Session['channels']['replay'];
    readonly event: TurnEventEnvelope;
    readonly snapshot: SnapshotEnvelope<TableSnapshot>;
    readonly metadata: RuntimeDispatchMetadata;
}
interface AdvisoryDispatchEnvelope {
    readonly channel: Session['channels']['advisory'];
    readonly simulation?: SimulationRequest;
    readonly metadata: RuntimeDispatchMetadata;
}
interface ChannelDispatches {
    readonly telemetry?: TelemetryDispatchEnvelope;
    readonly replay?: ReplayDispatchEnvelope;
    readonly advisory?: AdvisoryDispatchEnvelope;
}
interface RuntimeDispatchSink {
    readonly id: string;
    readonly onTelemetry?: (payload: TelemetryDispatchEnvelope) => void | Promise<void>;
    readonly onReplay?: (payload: ReplayDispatchEnvelope) => void | Promise<void>;
    readonly onAdvisory?: (payload: AdvisoryDispatchEnvelope) => void | Promise<void>;
}
interface RuntimeDispatchBus {
    register: (sink: RuntimeDispatchSink) => () => void;
    dispatch: (envelopes: ChannelDispatches) => Promise<void>;
    sinkCount: () => number;
}
interface RuntimeDispatchBuffer {
    readonly telemetry: TelemetryDispatchEnvelope[];
    readonly replay: ReplayDispatchEnvelope[];
    readonly advisory: AdvisoryDispatchEnvelope[];
}
interface BufferSinkOptions {
    readonly id?: string;
    readonly limit?: number;
}
interface ConsoleSinkOptions {
    readonly id?: string;
    readonly logger?: Pick<typeof console, 'log' | 'warn'>;
}
type RuntimeDispatchHandler<T> = (payload: T) => void | Promise<void>;
declare function createRuntimeDispatchMetadata(context: RuntimeContext, eventIndex?: number): RuntimeDispatchMetadata;
declare function createRuntimeDispatchBus(): RuntimeDispatchBus;
declare function createInMemoryBufferSink(options?: BufferSinkOptions): {
    sink: RuntimeDispatchSink;
    buffer: RuntimeDispatchBuffer;
};
declare function createConsoleSink(options?: ConsoleSinkOptions): RuntimeDispatchSink;
interface CallbackSinkOptions {
    readonly id: string;
    readonly telemetry?: RuntimeDispatchHandler<TelemetryDispatchEnvelope>;
    readonly replay?: RuntimeDispatchHandler<ReplayDispatchEnvelope>;
    readonly advisory?: RuntimeDispatchHandler<AdvisoryDispatchEnvelope>;
}
declare function createCallbackSink(options: CallbackSinkOptions): RuntimeDispatchSink;
declare function attachDispatchBus(bus: RuntimeDispatchBus, channels: ChannelDispatches): Promise<void>;

declare class EnvelopeUpcaster<TTarget> {
    private readonly latestVersion;
    private readonly registry;
    constructor(latestVersion: number);
    register(version: number, upcaster: Upcaster<TTarget>): void;
    upcast(version: number, payload: unknown): TTarget;
}

interface ValidationConfig {
    readonly bettingStructure: BettingStructure;
    readonly bigBlind: Chips;
    readonly smallBlind: Chips;
    readonly minRaiseIncrement?: Chips;
    readonly maxRaisesPerRound?: number;
    readonly ruleSet?: RuleSetDescriptor;
}
interface ValidationTelemetry {
    readonly enabled: boolean;
    readonly logValidationMs?: boolean;
}
interface ValidationOptions {
    readonly now?: Milliseconds;
    readonly config: ValidationConfig;
    readonly telemetry?: ValidationTelemetry;
}
interface LegalOptionContext {
    readonly playerContribution: Chips;
    readonly highestContribution: Chips;
    readonly callAmount: Chips;
    readonly remainingStack: Chips;
    readonly lastRaiseSize: Chips;
    readonly totalPot: Chips;
    readonly raisesThisRound?: number;
    /**
     * Highest table contribution at the moment this actor last voluntarily
     * acted in the current round; undefined when they have not acted yet
     * (blind and ante posts do not count as acting). Used to decide whether
     * a short all-in has reopened the betting for them.
     */
    readonly lastActedHighestContribution?: Chips;
}
interface LegalOptionsResult {
    readonly options: readonly PlayerOption[];
    readonly minRaiseTo: Chips;
    readonly maxRaiseTo: Chips;
}
declare function buildStandardOptions(configs: LegalOptionConfig): readonly PlayerOption[];
interface LegalOptionConfig {
    readonly canFold: boolean;
    readonly canCheck: boolean;
    readonly callAmount: Chips;
    readonly callAvailable: boolean;
    readonly betWindow?: {
        readonly mode: 'bet';
        readonly min: Chips;
        readonly max: Chips;
        readonly increment: Chips;
    } | {
        readonly mode: 'raise';
        readonly min: Chips;
        readonly max: Chips;
        readonly increment: Chips;
    };
    readonly allInAmount?: Chips;
}

type SessionManagerHooks = EngineHooks;
interface SessionManagerOptions {
    readonly now?: () => Milliseconds;
    readonly idFactory?: () => string;
}
interface CreateSessionOptions extends SessionBootstrapOptions, SessionManagerOptions {
    readonly hooks?: SessionManagerHooks;
}
interface ResumeSessionOptions extends SessionManagerOptions {
    readonly turnEventUpcaster?: EnvelopeUpcaster<TurnEvent>;
    readonly snapshotUpcaster?: EnvelopeUpcaster<TableSnapshot>;
}
interface ApplyIntentOptions {
    readonly validationConfig?: Partial<ValidationConfig>;
}
interface HookError {
    readonly stage: keyof EngineHooks;
    readonly cause: unknown;
}
interface ApplyIntentResult {
    readonly validation: ValidationResult;
    readonly session: Session;
    readonly eventEnvelope?: TurnEventEnvelope;
    readonly snapshotEnvelope?: SnapshotEnvelope<TableSnapshot>;
    readonly hookErrors: readonly HookError[];
    readonly channels: ChannelDispatches;
}
interface AdvanceHandResult {
    readonly session: Session;
    readonly snapshotEnvelope: SnapshotEnvelope<TableSnapshot>;
}
declare class SessionManager {
    private readonly now;
    private readonly idFactory;
    private state;
    private mutex;
    private withLock;
    private runExclusive;
    private constructor();
    static create(config: SessionConfig, seats: readonly SeatBootstrapConfig[], options?: CreateSessionOptions): SessionManager;
    static resume(payload: {
        readonly sessionId: UUID;
        readonly config: SessionConfig;
        readonly runtimeContext: RuntimeContext;
        readonly initialSnapshot: SnapshotEnvelope<TableSnapshot>;
        readonly events: readonly TurnEventEnvelope[];
        readonly metrics: SessionMetrics;
        readonly channels: Session['channels'];
        readonly hooks?: SessionManagerHooks;
    }, options?: ResumeSessionOptions): SessionManager;
    get session(): Session;
    get eventLog(): readonly TurnEventEnvelope[];
    applyIntent(intent: TurnIntent, options?: ApplyIntentOptions): Promise<ApplyIntentResult>;
    advanceHand(deck?: readonly Card[]): Promise<AdvanceHandResult>;
    rewindTo(eventIndex: number): Promise<Session>;
    replaceFrom(eventIndex: number, envelopes: readonly TurnEventEnvelope[]): Promise<Session>;
    updateRuntimeContext(context: RuntimeContext): Session;
    enterReplay(timelineIndex?: number): Session;
    exitReplay(): Session;
    startSimulation(simulationId: string, handsToRun: number): Session;
    trackSimulationProgress(handsCompleted: number): Session;
    completeScenario(): Session;
    resetScenarioView(): Session;
    closeSession(): Promise<Session>;
    private resolveSimulationRequest;
    private prepareEvent;
    private idFactoryForEvent;
    private static replayEvent;
    private static runPostReduce;
    private postReduce;
    private persistCheckpoint;
    private locateCheckpoint;
    private safeInvokeHook;
    private assertIntentAcceptance;
    private assertMutableSession;
    private assertTimelineControl;
    private static assertResumeContext;
    private acceptTimeoutIntent;
}

interface SessionRepository {
    readonly get: (sessionId: UUID) => Promise<Session | undefined> | Session | undefined;
    readonly set: (session: Session) => Promise<void> | void;
    readonly persistInitialSession?: (params: SessionInitialPersistenceParams) => Promise<void> | void;
    readonly appendTurnEvent?: (params: SessionTurnEventPersistenceParams) => Promise<void> | void;
    readonly replaceEventsFromIndex?: (params: SessionReplaceEventsParams) => Promise<void> | void;
    readonly closeSessionRecord?: (session: Session) => Promise<void> | void;
}
interface SessionInitialPersistenceParams {
    readonly session: Session;
    readonly snapshotEnvelope: SnapshotEnvelope<TableSnapshot>;
}
interface SessionTurnEventPersistenceParams {
    readonly session: Session;
    readonly eventEnvelope: TurnEventEnvelope;
    readonly snapshotEnvelope: SnapshotEnvelope<TableSnapshot>;
    readonly eventIndex: number;
}
interface SessionReplaceEventsParams {
    readonly session: Session;
    readonly eventIndex: number;
    readonly eventEnvelopes: readonly TurnEventEnvelope[];
    readonly snapshotEnvelopes: readonly SnapshotEnvelope<TableSnapshot>[];
}
interface ServerSessionAdapterOptions {
    readonly repository: SessionRepository;
    readonly dispatchBus?: RuntimeDispatchBus;
    readonly managerOptions?: SessionManagerOptions;
    readonly resumeOptions?: ResumeSessionOptions;
}
interface ServerSessionAdapter {
    readonly dispatchBus?: RuntimeDispatchBus;
    readonly createSession: (config: SessionConfig, seats: readonly SeatBootstrapConfig[], options?: CreateSessionOptions) => Promise<Session>;
    readonly resumeSession: (session: Session, options?: ResumeSessionOptions) => Promise<Session>;
    readonly applyTurnIntent: (sessionId: UUID, intent: TurnIntent, options?: ApplyIntentOptions) => Promise<ApplyIntentResult>;
    readonly advanceHand: (sessionId: UUID, deck?: readonly Card[]) => Promise<AdvanceHandResult>;
    readonly rewindTo: (sessionId: UUID, eventIndex: number) => Promise<Session>;
    readonly replaceFrom: (sessionId: UUID, eventIndex: number, envelopes: readonly TurnEventEnvelope[]) => Promise<Session>;
    readonly closeSession: (sessionId: UUID) => Promise<Session>;
    readonly getSession: (sessionId: UUID) => Promise<Session | undefined>;
}
declare function createServerSessionAdapter(options: ServerSessionAdapterOptions): ServerSessionAdapter;

export { type AdvanceHandResult as A, type BufferSinkOptions as B, type CreateSessionOptions as C, createCallbackSink as D, EnvelopeUpcaster as E, createConsoleSink as F, createInMemoryBufferSink as G, type HookError as H, createRuntimeDispatchBus as I, createRuntimeDispatchMetadata as J, createServerSessionAdapter as K, type LegalOptionsResult as L, type RuntimeDispatchSink as R, type SessionRepository as S, type TelemetryDispatchEnvelope as T, type ValidationConfig as V, type RuntimeDispatchBuffer as a, type RuntimeDispatchBus as b, type ResumeSessionOptions as c, type ValidationOptions as d, type LegalOptionContext as e, type AdvisoryDispatchEnvelope as f, type ApplyIntentOptions as g, type ApplyIntentResult as h, type CallbackSinkOptions as i, type ChannelDispatches as j, type ConsoleSinkOptions as k, type LegalOptionConfig as l, type ReplayDispatchEnvelope as m, type RuntimeDispatchHandler as n, type RuntimeDispatchMetadata as o, type ServerSessionAdapter as p, type ServerSessionAdapterOptions as q, type SessionInitialPersistenceParams as r, SessionManager as s, type SessionManagerHooks as t, type SessionManagerOptions as u, type SessionReplaceEventsParams as v, type SessionTurnEventPersistenceParams as w, type ValidationTelemetry as x, attachDispatchBus as y, buildStandardOptions as z };
