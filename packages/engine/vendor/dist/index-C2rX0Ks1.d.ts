import { t as HandLedger, h as TableSnapshot, m as TurnIntent, U as UUID, j as SnapshotEnvelope, T as TurnEventEnvelope, P as PlayerOption } from './events-PQ-v_wwG.js';
import { Session, SessionConfig, RuntimeContext, SessionMetrics, SessionChannels, DecisionContextView } from './types/index.js';
import { a as SeatBootstrapConfig } from './lifecycle-C9MD3lGl.js';

interface PlayerConfig {
    readonly id: string;
    readonly stack: number;
    readonly displayName?: string;
}
interface SnapshotBuilderOptions {
    readonly handId?: string;
    readonly handStage?: HandLedger['stage'];
    readonly players?: readonly PlayerConfig[];
    readonly buttonIndex?: number;
}
declare function createTableSnapshot(options?: SnapshotBuilderOptions): TableSnapshot;
declare function createTurnIntent(partial?: Partial<TurnIntent>): TurnIntent;

interface SessionStore {
    readonly saveSession: (session: Session) => Session;
    readonly getSession: (sessionId: Session['id']) => Session | undefined;
    readonly listSessions: () => readonly Session[];
    readonly reset: () => void;
    readonly hydrate: (sessions: Iterable<Session>) => void;
}
declare function createSessionStore(initialSessions?: Iterable<Session>): SessionStore;

type TestLogSeverity = 'info' | 'warn' | 'error';
interface TestLogEntry<TContext extends Record<string, unknown> = Record<string, unknown>> {
    readonly timestamp: number;
    readonly severity: TestLogSeverity;
    readonly category: string;
    readonly message: string;
    readonly context?: TContext;
}
interface TestLogger<TContext extends Record<string, unknown> = Record<string, unknown>> {
    readonly info: (message: string, context?: TContext) => void;
    readonly warn: (message: string, context?: TContext) => void;
    readonly error: (message: string, context?: TContext) => void;
    readonly flush: () => readonly TestLogEntry<TContext>[];
    readonly snapshot: () => readonly TestLogEntry<TContext>[];
}
declare function createTestLogger<TContext extends Record<string, unknown> = Record<string, unknown>>(category: string): TestLogger<TContext>;

interface SerializableSessionState {
    readonly id: UUID;
    readonly config: SessionConfig;
    readonly runtimeContext: RuntimeContext;
    readonly initialSnapshot: SnapshotEnvelope<TableSnapshot>;
    readonly activeSnapshot: TableSnapshot;
    readonly metrics: SessionMetrics;
    readonly channels: SessionChannels;
    readonly events: readonly TurnEventEnvelope[];
}
interface RandomStateSummary {
    readonly session: SerializableSessionState;
    readonly decision: DecisionContextView;
    readonly stepsApplied: number;
}
type PokerStateFixtureOrigin = 'headed-ui' | 'headless-script' | 'test-suite' | 'manual';
interface UniversalPokerStateFixture {
    readonly id: string;
    readonly description: string;
    readonly origin: PokerStateFixtureOrigin;
    readonly payload: RandomStateSummary;
}
interface StepRangeConfig {
    readonly min?: number;
    readonly max?: number;
}

type HeadlessDecisionMode = 'policy' | 'uniform' | 'first-legal';
interface HeadlessRandomStateOptions {
    readonly seatCount?: number;
    readonly steps?: number;
    readonly stepRange?: {
        min?: number;
        max?: number;
    };
    readonly decisionMode?: HeadlessDecisionMode;
    readonly random?: () => number;
    readonly runtimeContext?: RuntimeContext;
    readonly seats?: readonly SeatBootstrapConfig[];
}
type HeadlessRandomStateAction = {
    readonly kind: 'generate';
    readonly summary: RandomStateSummary;
} | {
    readonly kind: 'apply';
    readonly summary: RandomStateSummary;
    readonly actor: string;
    readonly option: PlayerOption;
    readonly availableOptions: readonly PlayerOption[];
} | {
    readonly kind: 'advance';
    readonly summary: RandomStateSummary;
};
interface HeadlessRandomStateResult {
    readonly log: readonly HeadlessRandomStateAction[];
    readonly initial: RandomStateSummary;
    readonly final: RandomStateSummary;
}
declare function runHeadlessRandomState(options?: HeadlessRandomStateOptions): Promise<HeadlessRandomStateResult>;
declare function createSeededRandom(seed: number): () => number;

export { type HeadlessDecisionMode as H, type PokerStateFixtureOrigin as P, type RandomStateSummary as R, type StepRangeConfig as S, type TestLogEntry as T, type UniversalPokerStateFixture as U, type SerializableSessionState as a, type HeadlessRandomStateAction as b, type HeadlessRandomStateOptions as c, type HeadlessRandomStateResult as d, type SessionStore as e, type TestLogSeverity as f, type TestLogger as g, createSeededRandom as h, createSessionStore as i, createTableSnapshot as j, createTestLogger as k, createTurnIntent as l, runHeadlessRandomState as r };
