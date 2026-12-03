import { createRuntimeDispatchBus, createInMemoryBufferSink, selectBiasedOption, createIntentFromOption, SessionManager, finalizeIntent } from './chunk-THHXHHCW.js';
export { DEFAULT_RANDOM_STATE_CONFIG, DEFAULT_RANDOM_STATE_SEATS, SessionManager, advanceRandomState, applyOptionToState, assertLivePlay, assertReplayTimeline, assertRuntimeModes, assertScenarioInteractive, assertScenarioPlayback, assertSimulationControl, attachDispatchBus, createCallbackSink, createConsoleSink, createInMemoryBufferSink, createRuntimeDispatchBus, createRuntimeDispatchMetadata, createRuntimeModeViolation, createSeededRandom, createSessionStore, createTableSnapshot, createTestLogger, createTurnIntent, generateRandomState, invokeEngineHooks, invokeHooks, normalizeCallOptionForApi, normalizeCallOptionForDisplay, resolvePostedBlindAmount, runHeadlessRandomState, settlePots, updateSessionMetrics, validateIntent } from './chunk-THHXHHCW.js';
import { toTurnEventEnvelope, toSnapshotEnvelope, IllegalIntentError, reduce, applyAutoRunout } from './chunk-G7UTOEPN.js';
export { ENGINE_VERSION, EnvelopeUpcaster, IllegalIntentError, ReducerInvariantError, RuntimeModeViolationError, SNAPSHOT_ENVELOPE_VERSION, SnapshotIntegrityError, TURN_EVENT_ENVELOPE_VERSION, applyCommunityDistribution, applyTurnEvent, bootstrapSession, completeHand, dealHoleCards, fromSnapshotEnvelope, fromTurnEventEnvelope, muckHand, rebuildPotLedger, recoverMisdeal, reduce, replayEvents, resolveDistributionCounts, revealCommunityCards, toSnapshotEnvelope, toTurnEventEnvelope, transitionSeat } from './chunk-G7UTOEPN.js';
import { selectDecisionContext } from './chunk-XXXP5TKL.js';
export { computePersonaAdjustments, selectDecisionContext, selectHandSummary, selectSimulationView, selectTableView, selectTelemetryEvent } from './chunk-XXXP5TKL.js';
export { buildStandardOptions, calculateHandContributions, calculateRoundContributions, collectAllInPlayers, collectFoldedPlayers, createValidationConfig, deriveLegalOptionsForActor, deriveRoundComputation, deriveTurnOrderActors, determineLegalOptions, findSeatByPlayerId, sumPotAmounts } from './chunk-ENZA3NKL.js';

// src/evaluation/showdown-validation.ts
var STANDARD_RANK_CLASSES = /* @__PURE__ */ new Set([
  "high-card",
  "pair",
  "two-pair",
  "three-of-a-kind",
  "straight",
  "flush",
  "full-house",
  "four-of-a-kind",
  "straight-flush"
]);
function validateShowdownAgainstPolicy(showdown, policy) {
  if (!showdown) {
    return { ok: false, issues: ["missing-showdown-summary"] };
  }
  const issues = [];
  if (showdown.evaluatorId !== policy.evaluatorId) {
    issues.push("evaluator-mismatch");
  }
  for (const hand of showdown.evaluatedHands) {
    if (!STANDARD_RANK_CLASSES.has(hand.rankClass)) {
      issues.push(`unknown-rank:${hand.rankClass}`);
    }
    if (hand.rankValue < 0) {
      issues.push(`invalid-rank-value:${hand.playerId}`);
    }
    if (hand.bestFive.length !== 5) {
      issues.push(`invalid-best-five:${hand.playerId}`);
    }
  }
  if (showdown.board.length < 3) {
    issues.push("insufficient-board-cards");
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, issues: [] };
}
function validateEquityBreakdown(showdown, tolerance = 0.5) {
  if (!showdown.equities || showdown.equities.length === 0) {
    return { ok: false, issues: ["missing-equity-breakdown"] };
  }
  const issues = [];
  let referenceIterations = null;
  for (const entry of showdown.equities) {
    const total = entry.winPct + entry.tiePct + entry.lossPct;
    if (Math.abs(total - 100) > tolerance) {
      issues.push(`equity-sum-out-of-range:${entry.playerId}`);
    }
    if (entry.iterations <= 0) {
      issues.push(`invalid-iterations:${entry.playerId}`);
    }
    if (referenceIterations === null) {
      referenceIterations = entry.iterations;
    } else if (referenceIterations !== entry.iterations) {
      issues.push("iteration-mismatch");
    }
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, issues: [] };
}
function sumEquityPercentages(entries) {
  let total = 0;
  for (const entry of entries) {
    total += entry.winPct + entry.tiePct + entry.lossPct;
  }
  return total;
}

// src/evaluation/auto-muck.ts
function partitionShowdownByVisibility(showdown, payouts, autoMuckPlayers) {
  const winners = /* @__PURE__ */ new Set();
  if (payouts) {
    for (const entry of payouts.entries) {
      if (entry.amount > 0) {
        winners.add(entry.playerId);
      }
    }
  }
  const autoMuckSet = new Set(autoMuckPlayers);
  const revealed = [];
  const hidden = [];
  for (const hand of showdown.evaluatedHands) {
    if (winners.has(hand.playerId)) {
      revealed.push(hand);
      continue;
    }
    if (autoMuckSet.has(hand.playerId)) {
      hidden.push(hand.playerId);
      continue;
    }
    revealed.push(hand);
  }
  return { revealed, hidden };
}

// src/clock/action-clock.ts
function advanceActionClock(clock, actor, now) {
  if (clock.currentActor !== actor) {
    return { clock, usedBankMs: 0, exhausted: false };
  }
  if (clock.perTurnMs <= 0) {
    if (clock.deadline === void 0) {
      return { clock, usedBankMs: 0, exhausted: false };
    }
    return {
      clock: { ...clock, deadline: void 0 },
      usedBankMs: 0,
      exhausted: false
    };
  }
  const activePause = clock.pauses.find(
    (pause) => pause.resumedAt === void 0
  );
  if (activePause) {
    return { clock, usedBankMs: 0, exhausted: false };
  }
  const deadline = clock.deadline;
  if (deadline === void 0) {
    return {
      clock: {
        ...clock,
        deadline: now + clock.perTurnMs
      },
      usedBankMs: 0,
      exhausted: false
    };
  }
  if (now <= deadline) {
    return {
      clock: {
        ...clock,
        deadline: now + clock.perTurnMs
      },
      usedBankMs: 0,
      exhausted: false
    };
  }
  const pausedDuration = computePausedDuration(clock.pauses, deadline, now);
  const overtime = Math.max(0, now - deadline - pausedDuration);
  if (overtime === 0) {
    return {
      clock: {
        ...clock,
        deadline: now + clock.perTurnMs
      },
      usedBankMs: 0,
      exhausted: false
    };
  }
  const availableBank = clock.bankMs[actor] ?? 0;
  const usedBankMs = Math.min(availableBank, overtime);
  const exhausted = overtime > availableBank;
  const updatedBank = {
    ...clock.bankMs,
    [actor]: Math.max(0, availableBank - overtime)
  };
  return {
    clock: {
      ...clock,
      bankMs: updatedBank,
      deadline: exhausted ? void 0 : now + clock.perTurnMs
    },
    usedBankMs,
    exhausted
  };
}
function startDealerPause(clock, now) {
  const pause = {
    reason: "dealer-action",
    startedAt: now
  };
  return { ...clock, pauses: clock.pauses.concat(pause) };
}
function endDealerPause(clock, now) {
  const updatedPauses = [];
  let resolved = false;
  for (const pause of clock.pauses) {
    if (!resolved && pause.reason === "dealer-action" && pause.resumedAt === void 0) {
      updatedPauses.push({ ...pause, resumedAt: now });
      resolved = true;
    } else {
      updatedPauses.push(pause);
    }
  }
  return { ...clock, pauses: updatedPauses };
}
function computePausedDuration(pauses, from, to) {
  let total = 0;
  for (const pause of pauses) {
    if (pause.resumedAt === void 0) {
      continue;
    }
    const overlapStart = Math.max(from, pause.startedAt);
    const overlapEnd = Math.min(to, pause.resumedAt);
    if (overlapEnd > overlapStart) {
      total += overlapEnd - overlapStart;
    }
  }
  return total;
}

// src/replay/queue.ts
function appendReplayEntry(queue, entry, retentionHands) {
  const filtered = queue.filter((existing) => existing.id !== entry.id);
  const next = [...filtered, entry];
  next.sort((a, b) => {
    if (a.recordedAt !== b.recordedAt) {
      return a.recordedAt - b.recordedAt;
    }
    return a.id.localeCompare(b.id);
  });
  if (retentionHands <= 0) {
    return next;
  }
  return next.slice(-retentionHands);
}

// src/session/adapters/server.ts
function createServerSessionAdapter(options) {
  const managers = /* @__PURE__ */ new Map();
  async function persist(session) {
    await Promise.resolve(options.repository.set(session));
  }
  async function persistInitial(session) {
    const snapshotEnvelope = toSnapshotEnvelope(session.initialSnapshot);
    if (options.repository.persistInitialSession) {
      await Promise.resolve(
        options.repository.persistInitialSession({
          session,
          snapshotEnvelope
        })
      );
      return;
    }
    await persist(session);
  }
  async function appendTurnEvent(params) {
    if (options.repository.appendTurnEvent) {
      await Promise.resolve(options.repository.appendTurnEvent(params));
      return;
    }
    await persist(params.session);
  }
  async function replaceEventsFromIndex(params) {
    if (options.repository.replaceEventsFromIndex) {
      await Promise.resolve(options.repository.replaceEventsFromIndex(params));
      return;
    }
    await persist(params.session);
  }
  async function closeSessionRecord(session) {
    if (options.repository.closeSessionRecord) {
      await Promise.resolve(options.repository.closeSessionRecord(session));
      return;
    }
    await persist(session);
  }
  function deriveSnapshotEnvelopes(session, startIndex = 0) {
    let workingSnapshot = session.initialSnapshot;
    const envelopes = [];
    session.events.forEach((event, index) => {
      const reduced = reduce(workingSnapshot, event);
      const runout = applyAutoRunout({
        snapshot: reduced,
        config: session.config,
        recentEvent: event,
        timestamp: event.timestamp
      });
      workingSnapshot = runout.snapshot;
      if (index >= startIndex) {
        envelopes.push(toSnapshotEnvelope(runout.snapshot));
      }
    });
    return envelopes;
  }
  async function loadSession(sessionId) {
    const existing = managers.get(sessionId);
    if (existing) {
      return existing;
    }
    const stored = await Promise.resolve(options.repository.get(sessionId));
    if (!stored) {
      throw new IllegalIntentError("Session not found", { sessionId });
    }
    const manager = SessionManager.resume(
      {
        sessionId: stored.id,
        config: stored.config,
        runtimeContext: stored.runtimeContext,
        initialSnapshot: toSnapshotEnvelope(stored.initialSnapshot),
        events: stored.events.map((event) => toTurnEventEnvelope(event)),
        metrics: stored.metrics,
        channels: stored.channels,
        hooks: stored.hooks
      },
      options.resumeOptions
    );
    managers.set(stored.id, manager);
    return manager;
  }
  async function dispatch(envelopes) {
    if (!options.dispatchBus) {
      return;
    }
    await options.dispatchBus.dispatch(envelopes);
  }
  async function createSession(config, seats, callOptions = {}) {
    const manager = SessionManager.create(config, seats, {
      ...options.managerOptions,
      ...callOptions
    });
    managers.set(manager.session.id, manager);
    await persistInitial(manager.session);
    return manager.session;
  }
  async function resumeSession(session, callOptions = {}) {
    const manager = SessionManager.resume(
      {
        sessionId: session.id,
        config: session.config,
        runtimeContext: session.runtimeContext,
        initialSnapshot: toSnapshotEnvelope(session.initialSnapshot),
        events: session.events.map((event) => toTurnEventEnvelope(event)),
        metrics: session.metrics,
        channels: session.channels,
        hooks: session.hooks
      },
      { ...options.resumeOptions, ...callOptions }
    );
    managers.set(session.id, manager);
    await persist(manager.session);
    return manager.session;
  }
  async function applyTurnIntent(sessionId, intent, callOptions = {}) {
    const manager = await loadSession(sessionId);
    const revertPayload = {
      sessionId: manager.session.id,
      config: manager.session.config,
      runtimeContext: manager.session.runtimeContext,
      initialSnapshot: toSnapshotEnvelope(manager.session.initialSnapshot),
      events: manager.eventLog.slice(),
      metrics: manager.session.metrics,
      channels: manager.session.channels,
      hooks: manager.session.hooks
    };
    const result = await manager.applyIntent(intent, callOptions);
    if (result.eventEnvelope && result.snapshotEnvelope) {
      try {
        await appendTurnEvent({
          session: manager.session,
          eventEnvelope: result.eventEnvelope,
          snapshotEnvelope: result.snapshotEnvelope,
          eventIndex: manager.session.events.length - 1
        });
      } catch (error) {
        const restoredManager = SessionManager.resume(
          {
            sessionId: revertPayload.sessionId,
            config: revertPayload.config,
            runtimeContext: revertPayload.runtimeContext,
            initialSnapshot: revertPayload.initialSnapshot,
            events: revertPayload.events,
            metrics: revertPayload.metrics,
            channels: revertPayload.channels,
            hooks: revertPayload.hooks
          },
          options.resumeOptions
        );
        managers.set(sessionId, restoredManager);
        throw error;
      }
    } else {
      await persist(manager.session);
    }
    await dispatch(result.channels);
    return result;
  }
  async function advanceHand(sessionId, deck) {
    const manager = await loadSession(sessionId);
    const result = await manager.advanceHand(deck);
    await persistInitial(manager.session);
    return result;
  }
  async function rewindTo(sessionId, eventIndex) {
    const manager = await loadSession(sessionId);
    const session = await manager.rewindTo(eventIndex);
    const eventEnvelopes = session.events.slice(eventIndex).map((event) => toTurnEventEnvelope(event));
    const snapshotEnvelopes = deriveSnapshotEnvelopes(session, eventIndex);
    await replaceEventsFromIndex({
      session,
      eventIndex,
      eventEnvelopes,
      snapshotEnvelopes
    });
    return session;
  }
  async function replaceFrom(sessionId, eventIndex, envelopes) {
    const manager = await loadSession(sessionId);
    const session = await manager.replaceFrom(eventIndex, envelopes);
    const eventEnvelopes = session.events.slice(eventIndex).map((event) => toTurnEventEnvelope(event));
    const snapshotEnvelopes = deriveSnapshotEnvelopes(session, eventIndex);
    await replaceEventsFromIndex({
      session,
      eventIndex,
      eventEnvelopes,
      snapshotEnvelopes
    });
    return session;
  }
  async function closeSession(sessionId) {
    const manager = await loadSession(sessionId);
    const session = await manager.closeSession();
    await closeSessionRecord(session);
    return session;
  }
  async function getSession(sessionId) {
    const manager = managers.get(sessionId);
    if (manager) {
      return manager.session;
    }
    return Promise.resolve(options.repository.get(sessionId));
  }
  return {
    dispatchBus: options.dispatchBus,
    createSession,
    resumeSession,
    applyTurnIntent,
    advanceHand,
    rewindTo,
    replaceFrom,
    closeSession,
    getSession
  };
}

// src/simulation/runner.ts
function createSimulationRunner(options) {
  const bus = options.dispatchBus ?? createRuntimeDispatchBus();
  const { sink, buffer } = createInMemoryBufferSink({
    id: "simulation-buffer"
  });
  bus.register(sink);
  const rng = options.random ?? Math.random;
  const policy = options.intentPolicy ?? defaultIntentPolicy;
  const checkpointEvery = Math.max(1, options.checkpointEvery ?? 25);
  async function run() {
    const manager = SessionManager.create(options.config, options.seats, {
      ...options.managerOptions
    });
    manager.startSimulation(`simulation-${Date.now()}`, options.hands);
    const checkpoints = [];
    let intentsApplied = 0;
    let handsCompleted = 0;
    while (handsCompleted < options.hands) {
      const decision = selectDecisionContext(manager.session);
      if (!decision.actor) {
        if (isHandResolved(manager.session, decision)) {
          handsCompleted += 1;
          manager.trackSimulationProgress(handsCompleted);
          if (handsCompleted % checkpointEvery === 0) {
            checkpoints.push(createCheckpoint(manager.session));
          }
          if (handsCompleted >= options.hands) {
            break;
          }
          await manager.advanceHand();
          continue;
        }
        break;
      }
      const candidate = await policy(decision, manager.session, rng);
      if (!candidate) {
        break;
      }
      const intent = prepareIntent(candidate, manager.session, decision);
      const outcome = await manager.applyIntent(intent);
      intentsApplied += 1;
      await bus.dispatch(outcome.channels);
      if (outcome.session.activeSnapshot.hand.stage === "showdown") {
        handsCompleted += 1;
        manager.trackSimulationProgress(handsCompleted);
        if (handsCompleted % checkpointEvery === 0) {
          checkpoints.push(createCheckpoint(manager.session));
        }
        if (handsCompleted < options.hands) {
          await manager.advanceHand();
        }
      }
    }
    return {
      finalSession: manager.session,
      handsCompleted,
      intentsApplied,
      checkpoints,
      dispatches: buffer
    };
  }
  return {
    run,
    bus,
    buffer
  };
}
async function defaultIntentPolicy(decision, session, rng) {
  if (!decision.actor) {
    return null;
  }
  const choice = selectBiasedOption(decision, session, rng);
  if (!choice) {
    return null;
  }
  return createIntentFromOption(decision.actor, choice, session);
}
var prepareIntent = finalizeIntent;
function createCheckpoint(session) {
  return {
    handNumber: session.activeSnapshot.handNumber,
    eventCount: session.events.length,
    snapshot: toSnapshotEnvelope(session.activeSnapshot)
  };
}
function isHandResolved(session, decision) {
  const snapshot = session.activeSnapshot;
  if (snapshot.hand.stage === "showdown") {
    return true;
  }
  if (decision.availableActions.length === 0) {
    return true;
  }
  const eligible = /* @__PURE__ */ new Set();
  for (const player of snapshot.pots.main.eligiblePlayers) {
    eligible.add(player);
  }
  for (const pot of snapshot.pots.sides) {
    for (const player of pot.eligiblePlayers) {
      eligible.add(player);
    }
  }
  return eligible.size <= 1;
}

// src/utils/random-state-guards.ts
var FIXTURE_ORIGINS = [
  "headed-ui",
  "headless-script",
  "test-suite",
  "manual"
];
function isRecord(value) {
  return typeof value === "object" && value !== null;
}
function isSnapshotEnvelope(value) {
  return isRecord(value) && typeof value.envelopeVersion === "number" && "snapshot" in value;
}
function isSerializableSessionState(value) {
  if (!isRecord(value)) {
    return false;
  }
  const {
    id,
    config,
    runtimeContext,
    initialSnapshot,
    activeSnapshot,
    metrics,
    channels,
    events
  } = value;
  return typeof id === "string" && config !== void 0 && runtimeContext !== void 0 && isSnapshotEnvelope(initialSnapshot) && activeSnapshot !== void 0 && metrics !== void 0 && channels !== void 0 && Array.isArray(events);
}
function isRandomStateSummary(value) {
  if (!isRecord(value)) {
    return false;
  }
  const { session, decision, stepsApplied } = value;
  if (!isSerializableSessionState(session)) {
    return false;
  }
  if (!isRecord(decision) || typeof stepsApplied !== "number") {
    return false;
  }
  return typeof decision.handStage === "string";
}
function isUniversalPokerStateFixture(value) {
  if (!isRecord(value)) {
    return false;
  }
  const { id, description, origin, payload } = value;
  if (typeof id !== "string" || typeof description !== "string" || typeof origin !== "string" || !FIXTURE_ORIGINS.includes(origin)) {
    return false;
  }
  return isRandomStateSummary(payload);
}

// src/utils/random-state-fixture.ts
function formatFixtureTimestamp(date) {
  return date.toISOString().toLowerCase().replace(/[-:]/g, "").replace(/\.\d{3}z$/, "z");
}
function buildFixtureId(origin, createdAt) {
  return `${origin}-${formatFixtureTimestamp(createdAt)}`;
}

// src/utils/position-labels.ts
var POSITION_TEMPLATES = {
  2: ["BTN/SB", "BB"],
  3: ["BTN", "SB", "BB"],
  4: ["BTN", "SB", "BB", "UTG"],
  5: ["BTN", "SB", "BB", "UTG", "CO"],
  6: ["BTN", "SB", "BB", "UTG", "HJ", "CO"],
  7: ["BTN", "SB", "BB", "UTG", "MP", "HJ", "CO"],
  8: ["BTN", "SB", "BB", "UTG", "UTG+1", "MP", "HJ", "CO"],
  9: ["BTN", "SB", "BB", "UTG", "UTG+1", "UTG+2", "LJ", "HJ", "CO"],
  10: ["BTN", "SB", "BB", "UTG", "UTG+1", "UTG+2", "MP", "LJ", "HJ", "CO"]
};
function deriveSeatPositionLabels(snapshot) {
  const occupiedSeats = snapshot.seating.seats.filter((seat) => seat?.occupant);
  const template = POSITION_TEMPLATES[occupiedSeats.length] ?? [];
  const lookup = /* @__PURE__ */ new Map();
  if (occupiedSeats.length === 0) {
    return lookup;
  }
  const buttonSeat = snapshot.hand.buttonSeat ?? snapshot.seating.dealerButton;
  const totalSeats = snapshot.seating.seats.length;
  let templateIndex = 0;
  for (let step = 0; step < totalSeats && templateIndex < occupiedSeats.length; step += 1) {
    const seatIndex = (buttonSeat + step) % totalSeats;
    const seat = snapshot.seating.seats[seatIndex];
    if (!seat?.occupant) {
      continue;
    }
    const label = template[templateIndex] ?? `Seat ${seat.index + 1}`;
    lookup.set(seatIndex, label);
    templateIndex += 1;
  }
  return lookup;
}
function derivePlayerPositionLabel(snapshot, playerId) {
  const lookup = deriveSeatPositionLabels(snapshot);
  const seat = snapshot.seating.seats.find(
    (entry) => entry.occupant?.playerId === playerId
  );
  if (!seat) {
    return null;
  }
  return lookup.get(seat.index) ?? null;
}

export { advanceActionClock, appendReplayEntry, buildFixtureId, createServerSessionAdapter, createSimulationRunner, derivePlayerPositionLabel, deriveSeatPositionLabels, endDealerPause, formatFixtureTimestamp, isRandomStateSummary, isRecord, isSerializableSessionState, isSnapshotEnvelope, isUniversalPokerStateFixture, partitionShowdownByVisibility, startDealerPause, sumEquityPercentages, validateEquityBreakdown, validateShowdownAgainstPolicy };
//# sourceMappingURL=index.js.map
export { evaluateShowdown, applyAutomaticPayout } from './chunk-THHXHHCW.js';
export { applyAutoRunout } from './chunk-G7UTOEPN.js';
//# sourceMappingURL=index.js.map