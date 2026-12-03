import { toSnapshotEnvelope, reduce, applyAutoRunout, toTurnEventEnvelope } from '../../chunk-G7UTOEPN.js';
import '../../chunk-ENZA3NKL.js';

// src/persistence/supabase/engine-hand-store.ts
var SupabasePersistenceError = class extends Error {
  context;
  constructor(message, options) {
    super(message);
    if (options?.cause) {
      this.cause = options.cause;
    }
    this.context = options?.context;
    this.name = "SupabasePersistenceError";
  }
};
function createSupabaseEngineHandStore(options) {
  const client = options.client;
  async function load(handId) {
    const snapshot = await fetchSnapshot(handId);
    if (!snapshot) {
      return void 0;
    }
    const events = await fetchEvents(handId);
    return { snapshot, events };
  }
  async function persistInitialSnapshot(record) {
    const payload = toJson(record.snapshotEnvelope);
    const response = await client.from("engine_hands").upsert({
      id: record.handId,
      initial_snapshot: payload
    }).select("*").single();
    if (response.error) {
      throw new SupabasePersistenceError(
        "Failed to persist engine hand snapshot.",
        {
          cause: response.error,
          context: { handId: record.handId }
        }
      );
    }
  }
  async function appendEvent(params) {
    const payload = {
      event: params.eventEnvelope,
      snapshot: params.snapshotEnvelope
    };
    const clonedPayload = toJson(payload);
    const response = await client.from("engine_hand_events").insert({
      engine_hand_id: params.handId,
      event_index: params.eventIndex,
      payload: clonedPayload
    }).select("*").single();
    if (response.error || !response.data) {
      throw new SupabasePersistenceError(
        "Failed to append engine hand event.",
        {
          cause: response.error,
          context: { handId: params.handId, eventIndex: params.eventIndex }
        }
      );
    }
    return mapEventRow(response.data);
  }
  async function deleteEventById(eventId) {
    const response = await client.from("engine_hand_events").delete().eq("id", eventId);
    if (response.error) {
      throw new SupabasePersistenceError(
        "Failed to delete engine hand event.",
        {
          cause: response.error,
          context: { eventId }
        }
      );
    }
  }
  async function replaceEventLog(params) {
    const existing = await fetchEventRows(params.handId);
    const cleanup = async () => {
      await client.from("engine_hand_events").delete().eq("engine_hand_id", params.handId);
      if (existing.length === 0) {
        return;
      }
      const restored = existing.map((row) => ({
        engine_hand_id: row.engine_hand_id,
        event_index: row.event_index,
        payload: toJson(row.payload),
        id: row.id,
        occurred_at: row.occurred_at
      }));
      const restoreResponse = await client.from("engine_hand_events").insert(restored).select();
      if (restoreResponse.error) {
        throw new SupabasePersistenceError(
          "Failed to restore prior engine hand events.",
          {
            cause: restoreResponse.error,
            context: { handId: params.handId }
          }
        );
      }
    };
    const inserts = params.events.map((entry) => ({
      engine_hand_id: params.handId,
      event_index: entry.eventIndex,
      payload: toJson({
        event: entry.eventEnvelope,
        snapshot: entry.snapshotEnvelope
      })
    }));
    try {
      await client.from("engine_hand_events").delete().eq("engine_hand_id", params.handId);
      if (inserts.length === 0) {
        return;
      }
      const response = await client.from("engine_hand_events").insert(inserts).select();
      if (response.error) {
        throw response.error;
      }
    } catch (error) {
      try {
        await cleanup();
      } catch (cleanupError) {
        throw new SupabasePersistenceError(
          "Failed to restore engine hand events after error.",
          {
            cause: cleanupError,
            context: { handId: params.handId, originalError: error }
          }
        );
      }
      throw new SupabasePersistenceError(
        "Failed to replace engine hand events.",
        {
          cause: error,
          context: { handId: params.handId }
        }
      );
    }
  }
  async function deleteHand(handId) {
    const response = await client.from("engine_hands").delete().eq("id", handId);
    if (response.error) {
      throw new SupabasePersistenceError("Failed to delete engine hand.", {
        cause: response.error,
        context: { handId }
      });
    }
  }
  async function fetchSnapshot(handId) {
    const response = await client.from("engine_hands").select("*").eq("id", handId).single();
    if (response.error) {
      if (response.status === 406 || response.status === 404) {
        return void 0;
      }
      throw new SupabasePersistenceError(
        "Failed to load engine hand snapshot.",
        {
          cause: response.error,
          context: { handId }
        }
      );
    }
    const envelope = parseSnapshotEnvelope(
      handId,
      response.data?.initial_snapshot
    );
    return {
      handId,
      snapshotEnvelope: envelope
    };
  }
  async function fetchEvents(handId) {
    const response = await fetchEventRows(handId);
    return response.map(mapEventRow);
  }
  async function fetchEventRows(handId) {
    const response = await client.from("engine_hand_events").select("*").eq("engine_hand_id", handId).order("event_index", { ascending: true });
    if (response.error) {
      throw new SupabasePersistenceError("Failed to load engine hand events.", {
        cause: response.error,
        context: { handId }
      });
    }
    return response.data ?? [];
  }
  return {
    load,
    persistInitialSnapshot,
    appendEvent,
    deleteEventById,
    replaceEventLog,
    deleteHand
  };
}
function cloneJson(value) {
  return structuredClone(value);
}
function toJson(value) {
  return cloneJson(value);
}
function mapEventRow(row) {
  const payload = parseEventPayload(row.engine_hand_id, row.id, row.payload);
  return {
    id: row.id,
    engineHandId: row.engine_hand_id,
    eventIndex: row.event_index,
    occurredAt: row.occurred_at,
    eventEnvelope: payload.event,
    snapshotEnvelope: payload.snapshot
  };
}
function parseSnapshotEnvelope(handId, raw) {
  if (!isRecord(raw)) {
    throw new SupabasePersistenceError(
      "Engine hand snapshot payload malformed.",
      {
        context: { handId }
      }
    );
  }
  const envelopeVersion = raw.envelopeVersion;
  const snapshot = raw.snapshot;
  if (typeof envelopeVersion !== "number" || !isRecord(snapshot)) {
    throw new SupabasePersistenceError(
      "Engine hand snapshot payload malformed.",
      {
        context: { handId }
      }
    );
  }
  const typedSnapshot = snapshot;
  if (typeof typedSnapshot.index !== "number") {
    throw new SupabasePersistenceError(
      "Engine hand snapshot payload malformed.",
      {
        context: { handId }
      }
    );
  }
  return {
    envelopeVersion,
    snapshot: typedSnapshot
  };
}
function parseEventPayload(handId, rowId, raw) {
  if (!isRecord(raw)) {
    throw new SupabasePersistenceError("Engine hand event payload malformed.", {
      context: { handId, rowId }
    });
  }
  const eventEnvelope = raw.event;
  const snapshotEnvelope = raw.snapshot;
  if (!isRecord(eventEnvelope) || !isRecord(snapshotEnvelope)) {
    throw new SupabasePersistenceError("Engine hand event payload malformed.", {
      context: { handId, rowId }
    });
  }
  const eventVersion = eventEnvelope.envelopeVersion;
  const event = eventEnvelope.event;
  const snapshotVersion = snapshotEnvelope.envelopeVersion;
  const snapshot = snapshotEnvelope.snapshot;
  if (typeof eventVersion !== "number" || !isRecord(event) || typeof snapshotVersion !== "number" || !isRecord(snapshot)) {
    throw new SupabasePersistenceError("Engine hand event payload malformed.", {
      context: { handId, rowId }
    });
  }
  const typedSnapshot = snapshot;
  if (typeof typedSnapshot.index !== "number") {
    throw new SupabasePersistenceError("Engine hand event payload malformed.", {
      context: { handId, rowId }
    });
  }
  const eventEnvelopeTyped = {
    envelopeVersion: eventVersion,
    event
  };
  const snapshotEnvelopeTyped = {
    envelopeVersion: snapshotVersion,
    snapshot: typedSnapshot
  };
  return {
    event: eventEnvelopeTyped,
    snapshot: snapshotEnvelopeTyped
  };
}
function isRecord(value) {
  return typeof value === "object" && value !== null;
}

// src/persistence/supabase/session-repository.ts
function createSupabaseSessionRepository(options) {
  const handStore = options.handStore ?? createSupabaseEngineHandStore({
    client: options.client
  });
  async function get(sessionId) {
    const definition = await options.loadSessionDefinition(sessionId);
    if (!definition) {
      return void 0;
    }
    const persisted = await handStore.load(sessionId);
    if (!persisted) {
      return void 0;
    }
    return resumeSessionFromStorage(sessionId, definition, persisted);
  }
  async function set(session) {
    const snapshotRecord = {
      handId: session.id,
      snapshotEnvelope: toSnapshotEnvelope(session.initialSnapshot)
    };
    await handStore.persistInitialSnapshot(snapshotRecord);
    const events = deriveSessionEventEntries(session);
    await handStore.replaceEventLog({ handId: session.id, events });
    await persistDefinition(session);
  }
  async function persistInitialSession(params) {
    await handStore.persistInitialSnapshot({
      handId: params.session.id,
      snapshotEnvelope: params.snapshotEnvelope
    });
    await persistDefinition(params.session);
  }
  async function appendTurnEvent(params) {
    const appendParams = {
      handId: params.session.id,
      eventIndex: params.eventIndex,
      eventEnvelope: params.eventEnvelope,
      snapshotEnvelope: params.snapshotEnvelope
    };
    const appendedEvent = await handStore.appendEvent(appendParams);
    try {
      await persistDefinition(params.session);
    } catch (persistError) {
      try {
        await handStore.deleteEventById(appendedEvent.id);
      } catch (cleanupError) {
        const rollbackError = new Error(
          "Failed to roll back engine hand event after session definition persistence error."
        );
        rollbackError.cause = {
          persistError,
          cleanupError
        };
        throw rollbackError;
      }
      throw persistError;
    }
  }
  async function replaceEventsFromIndex(params) {
    const events = deriveSessionEventEntries(params.session);
    await handStore.replaceEventLog({ handId: params.session.id, events });
    await persistDefinition(params.session);
  }
  async function closeSessionRecord(session) {
    await persistDefinition(session);
  }
  async function persistDefinition(session) {
    if (!options.persistSessionDefinition) {
      return;
    }
    await options.persistSessionDefinition(session);
  }
  return {
    get,
    set,
    persistInitialSession,
    appendTurnEvent,
    replaceEventsFromIndex,
    closeSessionRecord
  };
}
function resumeSessionFromStorage(sessionId, definition, persisted) {
  const initialSnapshotEnvelope = persisted.snapshot.snapshotEnvelope;
  const events = persisted.events.map((event) => event.eventEnvelope.event);
  const activeSnapshotEnvelope = persisted.events.length ? persisted.events[persisted.events.length - 1].snapshotEnvelope : initialSnapshotEnvelope;
  const session = {
    id: sessionId,
    config: definition.config,
    runtimeContext: definition.runtimeContext,
    initialSnapshot: initialSnapshotEnvelope.snapshot,
    events,
    activeSnapshot: activeSnapshotEnvelope.snapshot,
    metrics: definition.metrics,
    channels: definition.channels,
    hooks: definition.hooks ?? {}
  };
  return session;
}
function deriveSessionEventEntries(session) {
  const entries = [];
  let workingSnapshot = session.initialSnapshot;
  session.events.forEach((event, index) => {
    const reduced = reduce(workingSnapshot, event);
    const runout = applyAutoRunout({
      snapshot: reduced,
      config: session.config,
      recentEvent: event,
      timestamp: event.timestamp
    });
    workingSnapshot = runout.snapshot;
    entries.push({
      eventIndex: index,
      eventEnvelope: toTurnEventEnvelope(event),
      snapshotEnvelope: toSnapshotEnvelope(runout.snapshot)
    });
  });
  return entries;
}

// src/persistence/supabase/realtime-sink.ts
var SupabaseRealtimeError = class extends Error {
  context;
  constructor(message, options) {
    super(message);
    if (options?.cause) {
      this.cause = options.cause;
    }
    this.context = options?.context;
    this.name = "SupabaseRealtimeError";
  }
};
function createSupabaseRealtimeSink(options) {
  const channel = options.client.channel(options.channelName, {
    config: { broadcast: { ack: true } }
  });
  const prefix = options.eventPrefix ?? "poker-engine";
  const sinkId = options.id ?? `supabase-realtime-${options.channelName}`;
  let subscriptionPromise = null;
  let isSubscribed = false;
  async function ensureSubscribed() {
    if (isSubscribed) {
      return;
    }
    if (!subscriptionPromise) {
      subscriptionPromise = new Promise((resolve, reject) => {
        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") {
            isSubscribed = true;
            resolve();
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            reject(
              new SupabaseRealtimeError(
                "Failed to subscribe to realtime channel.",
                {
                  context: { status, channel: options.channelName }
                }
              )
            );
          }
        });
      });
    }
    await subscriptionPromise;
  }
  async function broadcast(type, payload) {
    await ensureSubscribed();
    const result = await channel.send({
      type: "broadcast",
      event: `${prefix}.${type}`,
      payload
    });
    if (typeof result === "object" && result !== null) {
      const status = result.status;
      if (status && status !== "ok") {
        throw new SupabaseRealtimeError(
          "Failed to broadcast realtime payload.",
          {
            context: { type, status, channel: options.channelName }
          }
        );
      }
    }
  }
  return {
    id: sinkId,
    onTelemetry: async (payload) => {
      await broadcast("telemetry", payload);
    },
    onReplay: async (payload) => {
      await broadcast("replay", payload);
    },
    onAdvisory: async (payload) => {
      await broadcast("advisory", payload);
    }
  };
}

export { SupabasePersistenceError, SupabaseRealtimeError, createSupabaseEngineHandStore, createSupabaseRealtimeSink, createSupabaseSessionRepository };
//# sourceMappingURL=index.js.map
//# sourceMappingURL=index.js.map