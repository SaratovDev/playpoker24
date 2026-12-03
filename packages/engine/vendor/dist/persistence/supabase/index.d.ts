import { SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import { T as TurnEventEnvelope, j as SnapshotEnvelope, h as TableSnapshot, U as UUID } from '../../events-PQ-v_wwG.js';
import { SessionConfig, RuntimeContext, SessionMetrics, SessionChannels, EngineHooks, Session } from '../../types/index.js';
import { S as SessionRepository, R as RuntimeDispatchSink } from '../../server-C18Lgu1G.js';
import '../../lifecycle-C9MD3lGl.js';

/**
 * Minimal, self-contained schema types for the Supabase persistence adapter.
 *
 * This describes only the two tables the adapter actually reads and writes —
 * `engine_hands` (one row per hand, holding the initial snapshot envelope) and
 * `engine_hand_events` (the append-only event log). It follows the shape that
 * `@supabase/supabase-js` generates with `supabase gen types typescript`, so
 * `SupabaseClient<Database>` type-checks against a real generated schema too.
 *
 * Run the adapter against your own database by creating these tables (or by
 * widening the client generic if your schema differs).
 */
type Json = string | number | boolean | null | {
    [key: string]: Json | undefined;
} | Json[];
interface Database {
    public: {
        Tables: {
            engine_hands: {
                Row: {
                    id: string;
                    initial_snapshot: Json;
                };
                Insert: {
                    id: string;
                    initial_snapshot: Json;
                };
                Update: {
                    id?: string;
                    initial_snapshot?: Json;
                };
                Relationships: [];
            };
            engine_hand_events: {
                Row: {
                    id: string;
                    engine_hand_id: string;
                    event_index: number;
                    occurred_at: string;
                    payload: Json;
                };
                Insert: {
                    id?: string;
                    engine_hand_id: string;
                    event_index: number;
                    occurred_at?: string;
                    payload: Json;
                };
                Update: {
                    id?: string;
                    engine_hand_id?: string;
                    event_index?: number;
                    occurred_at?: string;
                    payload?: Json;
                };
                Relationships: [];
            };
        };
        Views: Record<string, never>;
        Functions: Record<string, never>;
        Enums: Record<string, never>;
        CompositeTypes: Record<string, never>;
    };
}

interface EngineHandEventPayload {
    readonly event: TurnEventEnvelope;
    readonly snapshot: SnapshotEnvelope<TableSnapshot>;
}
interface EngineHandEventRecord {
    readonly id: string;
    readonly engineHandId: string;
    readonly eventIndex: number;
    readonly occurredAt: string;
    readonly eventEnvelope: TurnEventEnvelope;
    readonly snapshotEnvelope: SnapshotEnvelope<TableSnapshot>;
}
interface EngineHandSnapshotRecord {
    readonly handId: string;
    readonly snapshotEnvelope: SnapshotEnvelope<TableSnapshot>;
}
interface EngineHandStoreLoadResult {
    readonly snapshot: EngineHandSnapshotRecord;
    readonly events: readonly EngineHandEventRecord[];
}
interface AppendEngineHandEventParams {
    readonly handId: string;
    readonly eventIndex: number;
    readonly eventEnvelope: TurnEventEnvelope;
    readonly snapshotEnvelope: SnapshotEnvelope<TableSnapshot>;
}
interface ReplaceEngineHandEventLogParams {
    readonly handId: string;
    readonly events: readonly {
        readonly eventIndex: number;
        readonly eventEnvelope: TurnEventEnvelope;
        readonly snapshotEnvelope: SnapshotEnvelope<TableSnapshot>;
    }[];
}
interface SupabaseEngineHandStoreOptions {
    readonly client: SupabaseClient<Database>;
}
interface SupabaseEngineHandStore {
    readonly load: (handId: string) => Promise<EngineHandStoreLoadResult | undefined>;
    readonly persistInitialSnapshot: (record: EngineHandSnapshotRecord) => Promise<void>;
    readonly appendEvent: (params: AppendEngineHandEventParams) => Promise<EngineHandEventRecord>;
    readonly deleteEventById: (eventId: string) => Promise<void>;
    readonly replaceEventLog: (params: ReplaceEngineHandEventLogParams) => Promise<void>;
    readonly deleteHand: (handId: string) => Promise<void>;
}
declare class SupabasePersistenceError extends Error {
    readonly context?: Record<string, unknown>;
    constructor(message: string, options?: {
        cause?: unknown;
        context?: Record<string, unknown>;
    });
}
declare function createSupabaseEngineHandStore(options: SupabaseEngineHandStoreOptions): SupabaseEngineHandStore;

interface SessionDefinition {
    readonly config: SessionConfig;
    readonly runtimeContext: RuntimeContext;
    readonly metrics: SessionMetrics;
    readonly channels: SessionChannels;
    readonly hooks?: EngineHooks;
}
interface SupabaseSessionRepositoryOptions {
    readonly client: SupabaseClient<Database>;
    readonly loadSessionDefinition: (sessionId: UUID) => Promise<SessionDefinition | undefined>;
    readonly persistSessionDefinition?: (session: Session) => Promise<void>;
    readonly handStore?: SupabaseEngineHandStore;
}
declare function createSupabaseSessionRepository(options: SupabaseSessionRepositoryOptions): SessionRepository;

interface SupabaseRealtimeClient {
    readonly channel: (name: string, options?: {
        config?: {
            broadcast?: {
                ack?: boolean;
            };
        };
    }) => RealtimeChannel;
}
interface SupabaseRealtimeSinkOptions {
    readonly client: SupabaseRealtimeClient;
    readonly channelName: string;
    readonly id?: string;
    readonly eventPrefix?: string;
}
declare class SupabaseRealtimeError extends Error {
    readonly context?: Record<string, unknown>;
    constructor(message: string, options?: {
        cause?: unknown;
        context?: Record<string, unknown>;
    });
}
declare function createSupabaseRealtimeSink(options: SupabaseRealtimeSinkOptions): RuntimeDispatchSink;

export { type AppendEngineHandEventParams, type Database, type EngineHandEventPayload, type EngineHandEventRecord, type EngineHandSnapshotRecord, type EngineHandStoreLoadResult, type Json, type ReplaceEngineHandEventLogParams, type SessionDefinition, type SupabaseEngineHandStore, type SupabaseEngineHandStoreOptions, SupabasePersistenceError, type SupabaseRealtimeClient, SupabaseRealtimeError, type SupabaseRealtimeSinkOptions, type SupabaseSessionRepositoryOptions, createSupabaseEngineHandStore, createSupabaseRealtimeSink, createSupabaseSessionRepository };
