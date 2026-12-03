import { findSeatByPlayerId, calculateRoundContributions, collectFoldedPlayers, calculateHandContributions, collectAllInPlayers, deriveLegalOptionsForActor } from './chunk-ENZA3NKL.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { utf8ToBytes, bytesToHex } from '@noble/hashes/utils.js';

// src/core/errors.ts
var EngineError = class extends Error {
  details;
  constructor(message, details) {
    super(message);
    this.name = new.target.name;
    this.details = details;
  }
};
var IllegalIntentError = class extends EngineError {
  constructor(message, context) {
    super(message, { code: "illegal_intent", context });
  }
};
var RuntimeModeViolationError = class extends EngineError {
  constructor(message, context) {
    super(message, { code: "runtime_mode_violation", context });
  }
};
var ReducerInvariantError = class extends EngineError {
  constructor(message, context) {
    super(message, { code: "reducer_invariant", context });
  }
};
var SnapshotIntegrityError = class extends EngineError {
  constructor(message, context) {
    super(message, { code: "snapshot_integrity", context });
  }
};
var ENGINE_VERSION = "engine.v0.phase3";

// src/core/envelopes/envelope-registry.ts
var EnvelopeUpcaster = class {
  constructor(latestVersion) {
    this.latestVersion = latestVersion;
  }
  latestVersion;
  registry = /* @__PURE__ */ new Map();
  register(version, upcaster) {
    this.registry.set(version, upcaster);
  }
  upcast(version, payload) {
    if (version === this.latestVersion) {
      return payload;
    }
    const upcaster = this.registry.get(version);
    if (!upcaster) {
      throw new SnapshotIntegrityError("No upcaster registered for payload", {
        version
      });
    }
    return upcaster(payload);
  }
};

// src/core/envelopes/index.ts
var TURN_EVENT_ENVELOPE_VERSION = 1;
var SNAPSHOT_ENVELOPE_VERSION = 1;
function toTurnEventEnvelope(event) {
  return {
    envelopeVersion: TURN_EVENT_ENVELOPE_VERSION,
    event
  };
}
function fromTurnEventEnvelope(envelope, upcaster) {
  if (envelope.envelopeVersion === TURN_EVENT_ENVELOPE_VERSION) {
    return envelope.event;
  }
  if (!upcaster) {
    throw new SnapshotIntegrityError("Missing upcaster for legacy turn event", {
      version: envelope.envelopeVersion
    });
  }
  return upcaster.upcast(envelope.envelopeVersion, envelope.event);
}
function toSnapshotEnvelope(snapshot) {
  return {
    envelopeVersion: SNAPSHOT_ENVELOPE_VERSION,
    snapshot
  };
}
function fromSnapshotEnvelope(envelope, upcaster) {
  if (envelope.envelopeVersion === SNAPSHOT_ENVELOPE_VERSION) {
    return envelope.snapshot;
  }
  if (!upcaster) {
    throw new SnapshotIntegrityError("Missing upcaster for legacy snapshot", {
      version: envelope.envelopeVersion
    });
  }
  return upcaster.upcast(envelope.envelopeVersion, envelope.snapshot);
}

// src/core/chips.ts
function requireIntegerChips(value, context) {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid chip amount for ${context}: ${value}`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Chips must be integers (${context}); received ${value}`);
  }
  return value;
}
function sumChips(left, right, context) {
  const leftInt = requireIntegerChips(left, `${context} (left)`);
  const rightInt = requireIntegerChips(right, `${context} (right)`);
  return requireIntegerChips(leftInt + rightInt, `${context} (sum)`);
}

// src/core/reducer/pot-ledger.ts
function rebuildPotLedger(options) {
  const {
    contributions,
    foldedPlayers,
    previousRake,
    allInPlayers,
    previousSides
  } = options;
  const normalizedRake = previousRake === void 0 ? 0 : requireIntegerChips(previousRake, "previous rake");
  const working = /* @__PURE__ */ new Map();
  for (const [playerId, amount] of contributions.entries()) {
    const normalizedAmount = requireIntegerChips(
      amount,
      `contribution for ${playerId}`
    );
    if (normalizedAmount > 0) {
      working.set(playerId, normalizedAmount);
    }
  }
  const shouldSimplify = (!allInPlayers || allInPlayers.size === 0) && (!previousSides || previousSides.length === 0);
  if (shouldSimplify) {
    let total = 0;
    for (const amount of working.values()) {
      total = sumChips(total, amount, "pot total");
    }
    const eligiblePlayers = Array.from(working.keys()).filter((playerId) => !foldedPlayers.has(playerId)).sort();
    return {
      main: {
        id: "pot-main-0",
        amount: total,
        eligiblePlayers,
        contributions: Object.fromEntries(working)
      },
      sides: [],
      rake: normalizedRake
    };
  }
  const buckets = [];
  let bucketIndex = 0;
  const allPlayers = Array.from(working.keys());
  while (true) {
    const participants = Array.from(working.entries()).filter(
      ([, amount]) => amount > 0
    );
    if (participants.length === 0) {
      break;
    }
    const firstContribution = participants[0]?.[1];
    if (firstContribution === void 0) {
      break;
    }
    let minContribution = firstContribution;
    for (const [, amount] of participants) {
      if (amount < minContribution) {
        minContribution = amount;
      }
    }
    const minContributionInt = requireIntegerChips(
      minContribution,
      "minimum contribution"
    );
    if (minContributionInt <= 0) {
      break;
    }
    const contributionsRecord = {};
    for (const playerId of allPlayers) {
      contributionsRecord[playerId] = 0;
    }
    let potAmount = 0;
    for (const [playerId, amount] of participants) {
      const nextContribution = (contributionsRecord[playerId] ?? 0) + minContributionInt;
      contributionsRecord[playerId] = requireIntegerChips(
        nextContribution,
        `bucket contribution for ${playerId}`
      );
      potAmount = sumChips(potAmount, minContributionInt, "bucket amount");
      const remaining = amount - minContributionInt;
      if (remaining < 0) {
        throw new Error(
          `Invalid contribution state: ${playerId} underflowed chips`
        );
      }
      const normalizedRemaining = requireIntegerChips(
        remaining,
        `remaining contribution for ${playerId}`
      );
      working.set(playerId, normalizedRemaining);
    }
    const eligiblePlayers = participants.map(([playerId]) => playerId).filter((playerId) => !foldedPlayers.has(playerId)).sort();
    const bucket = {
      id: bucketIndex === 0 ? "pot-main-0" : `pot-side-${bucketIndex}`,
      amount: potAmount,
      eligiblePlayers,
      contributions: contributionsRecord
    };
    buckets.push(bucket);
    bucketIndex += 1;
  }
  if (buckets.length === 0) {
    buckets.push({
      id: "pot-main-0",
      amount: 0,
      eligiblePlayers: [],
      contributions: {}
    });
  }
  const [main, ...sides] = buckets;
  return {
    main,
    sides,
    rake: normalizedRake
  };
}

// src/core/reducer/reduce.ts
function reduce(snapshot, event) {
  const seatLookup = findSeatByPlayerId(snapshot.seating, event.actor);
  if (!seatLookup) {
    throw new ReducerInvariantError("Actor not seated", {
      actor: event.actor
    });
  }
  if (seatLookup.seat.stack !== event.stackBefore) {
    throw new ReducerInvariantError("Event stackBefore mismatch", {
      actor: event.actor,
      expected: seatLookup.seat.stack,
      received: event.stackBefore
    });
  }
  const roundIndex = snapshot.hand.bettingRounds.length - 1;
  if (roundIndex < 0) {
    throw new ReducerInvariantError("No betting rounds available", {});
  }
  const currentRound = snapshot.hand.bettingRounds[roundIndex];
  const roundContributionsBefore = calculateRoundContributions(currentRound);
  const actorContributionBefore = roundContributionsBefore.get(event.actor) ?? 0;
  const actorContributionAfter = actorContributionBefore + event.contribution;
  const roundPot = currentRound.roundPot + event.contribution;
  const previousHighestBet = currentRound.highestBet;
  const highestBet = Math.max(previousHighestBet, actorContributionAfter);
  const isAggressive = isAggressiveAction(
    event,
    actorContributionAfter,
    previousHighestBet
  );
  const updatedRound = {
    ...currentRound,
    turns: [...currentRound.turns, stripCardRevealMetadata(event)],
    roundPot,
    highestBet,
    lastAggressor: isAggressive ? event.actor : currentRound.lastAggressor
  };
  const updatedRounds = snapshot.hand.bettingRounds.slice();
  updatedRounds[roundIndex] = updatedRound;
  let hand = {
    ...snapshot.hand,
    bettingRounds: updatedRounds
  };
  const updatedSeats = snapshot.seating.seats.map(
    (seat) => seat.index === seatLookup.index ? updateSeatStack(seat, event.stackAfter) : seat
  );
  let seating = {
    ...snapshot.seating,
    seats: updatedSeats
  };
  const allInPlayers = deriveAllInPlayers(seating, event);
  const foldedPlayers = collectFoldedPlayers(hand);
  const contributions = calculateHandContributions(snapshot.pots);
  const aggregateContribution = contributions.get(event.actor) ?? 0;
  contributions.set(event.actor, aggregateContribution + event.contribution);
  let pots = rebuildPotLedger({
    contributions,
    foldedPlayers,
    previousRake: snapshot.pots.rake,
    previousSides: snapshot.pots.sides,
    allInPlayers
  });
  const roundContributionsAfter = calculateRoundContributions(updatedRound);
  const actorsThisRound = new Set(updatedRound.turns.filter((turn) => turn.action.type !== 'post-blind' && turn.action.type !== 'post-ante').map((turn) => turn.actor));
  let nextActor = determineNextActor({
    round: updatedRound,
    seating,
    actorsThisRound,
    foldedPlayers,
    allInPlayers,
    roundContributions: roundContributionsAfter
  });
  const resolvedNow = event.timestamp;
  let cards = snapshot.cards;
  let flags = snapshot.flags;
  ({ hand, seating, pots, cards, flags, nextActor } = applyEventMetadata({
    hand,
    seating,
    pots,
    cards,
    flags,
    nextActor,
    timestamp: resolvedNow,
    event
  }));
  const clock = updateClock(snapshot.clock, nextActor, resolvedNow);
  return {
    ...snapshot,
    index: snapshot.index + 1,
    seating,
    hand,
    pots,
    cards,
    flags,
    clock
  };
}
function updateSeatStack(seat, stackAfter) {
  return {
    ...seat,
    stack: stackAfter
  };
}
function determineNextActor(params) {
  const {
    round,
    seating,
    actorsThisRound,
    foldedPlayers,
    allInPlayers,
    roundContributions
  } = params;
  const seatMap = /* @__PURE__ */ new Map();
  for (const seat of seating.seats) {
    seatMap.set(seat.index, seat);
  }
  const latestActor = round.turns.at(-1)?.actor;
  if (!latestActor) {
    return void 0;
  }
  const lastActorIndex = round.turnOrder.findIndex((seatIndex) => {
    const seat = seatMap.get(seatIndex);
    return seat?.occupant?.playerId === latestActor;
  });
  if (lastActorIndex === -1) {
    return void 0;
  }
  for (let offset = 1; offset <= round.turnOrder.length; offset += 1) {
    const seatIndex = round.turnOrder[(lastActorIndex + offset) % round.turnOrder.length];
    if (seatIndex === void 0) {
      continue;
    }
    const seat = seatMap.get(seatIndex);
    const playerId = seat?.occupant?.playerId;
    if (!playerId) {
      continue;
    }
    if (foldedPlayers.has(playerId)) {
      continue;
    }
    if (allInPlayers.has(playerId)) {
      continue;
    }
    const hasActed = actorsThisRound.has(playerId);
    const contribution = roundContributions.get(playerId) ?? 0;
    const owesCall = contribution < round.highestBet;
    if (!hasActed || owesCall) {
      return playerId;
    }
  }
  return void 0;
}
function applyEventMetadata(params) {
  const { event, timestamp } = params;
  const metadata = event.metadata;
  if (!metadata) {
    return params;
  }
  let hand = params.hand;
  let seating = params.seating;
  let pots = params.pots;
  let cards = params.cards;
  let flags = params.flags;
  let nextActor = params.nextActor;
  if (metadata.nextHandStage) {
    hand = ensureBettingRoundForStage(hand, metadata.nextHandStage, seating);
  }
  if (metadata.cardReveals) {
    cards = applyCardReveals(cards, metadata.cardReveals, timestamp);
  }
  if (metadata.personaFlagUpdates) {
    flags = { ...flags, ...metadata.personaFlagUpdates };
  }
  if (metadata.nextHandStage) {
    hand = { ...hand, stage: metadata.nextHandStage };
  }
  if (metadata.showdownSummary) {
    hand = { ...hand, showdown: metadata.showdownSummary };
  }
  if (metadata.payoutSummary) {
    const settlement = applyPayoutSummary(
      metadata.payoutSummary,
      seating,
      pots
    );
    seating = settlement.seating;
    pots = settlement.pots;
    hand = {
      ...hand,
      payouts: metadata.payoutSummary,
      stage: metadata.nextHandStage ?? "settled"
    };
    flags = {
      ...flags,
      showdownLocked: true,
      pendingEliminations: collectPendingEliminations(seating.seats)
    };
    nextActor = void 0;
  }
  if (metadata.nextActorId) {
    nextActor = metadata.nextActorId;
  }
  return {
    hand,
    seating,
    pots,
    cards,
    flags,
    nextActor
  };
}
function ensureBettingRoundForStage(hand, stage, seating) {
  if (!needsBettingRound(stage)) {
    return hand.stage === stage ? hand : { ...hand, stage };
  }
  if (hand.bettingRounds.some((round) => round.stage === stage)) {
    return hand.stage === stage ? hand : { ...hand, stage };
  }
  const turnOrder = deriveTurnOrderForStage(stage, seating, hand);
  const nextRound = {
    stage,
    turnOrder,
    turns: [],
    roundPot: 0,
    highestBet: 0
  };
  return {
    ...hand,
    stage,
    bettingRounds: hand.bettingRounds.concat(nextRound)
  };
}
function needsBettingRound(stage) {
  return stage === "preflop" || stage === "flop" || stage === "turn" || stage === "river";
}
function deriveTurnOrderForStage(stage, seating, hand) {
  const seats = seating.seats;
  if (stage === "preflop") {
    const bigBlindSeatIndex = seats.find(
      (seat) => seat.occupant?.playerId === hand.blinds.bigBlind.playerId
    )?.index;
    if (bigBlindSeatIndex === void 0) {
      return seats.filter((seat) => seat.occupant).map((seat) => seat.index);
    }
    return rotateSeatIndices(seats, bigBlindSeatIndex);
  }
  const firstActorIndex = findNextOccupiedSeatIndex(seats, hand.buttonSeat);
  if (firstActorIndex === null) {
    return [];
  }
  const rotationStart = (firstActorIndex + seats.length - 1) % seats.length;
  return rotateSeatIndices(seats, rotationStart);
}
function rotateSeatIndices(seats, startIndex) {
  const result = [];
  const total = seats.length;
  for (let offset = 1; offset <= total; offset += 1) {
    const index = (startIndex + offset) % total;
    const seat = seats[index];
    if (seat?.occupant) {
      result.push(seat.index);
    }
  }
  return result;
}
function findNextOccupiedSeatIndex(seats, startIndex) {
  const total = seats.length;
  if (total === 0) {
    return null;
  }
  for (let offset = 1; offset <= total; offset += 1) {
    const index = (startIndex + offset + total) % total;
    const seat = seats[index];
    if (seat?.occupant) {
      return index;
    }
  }
  return null;
}
function stripCardRevealMetadata(event) {
  if (!event.metadata?.cardReveals) {
    return event;
  }
  const { cardReveals: _cardReveals, ...metadata } = event.metadata;
  return { ...event, metadata };
}
function applyCardReveals(ledger, reveals, timestamp) {
  const remainingDeck = [...ledger.remainingDeck];
  const burnPile = [...ledger.burnPile];
  let community = { ...ledger.community };
  const revealSchedule = [...ledger.community.revealSchedule];
  let holeCards = { ...ledger.holeCards };
  if (reveals.community) {
    for (const entry of reveals.community) {
      const cards = entry.cards.slice();
      for (const card of cards) {
        removeCardFromDeck(remainingDeck, card);
      }
      const reason = entry.reason ?? "deal";
      revealSchedule.push({
        stage: entry.stage,
        cards,
        timestamp,
        reason
      });
      if (reason === "burn") {
        burnPile.push(...cards);
        continue;
      }
      if (entry.stage === "flop") {
        if (cards.length < 3) {
          throw new ReducerInvariantError("Flop reveal requires three cards", {
            cards
          });
        }
        community = {
          ...community,
          flop: [cards[0], cards[1], cards[2]]
        };
      } else if (entry.stage === "turn") {
        community = { ...community, turn: cards[0] };
      } else if (entry.stage === "river") {
        community = { ...community, river: cards[0] };
      }
    }
  }
  if (reveals.holeCards) {
    holeCards = { ...holeCards };
    for (const [playerId, revealed] of Object.entries(reveals.holeCards)) {
      if (!revealed) continue;
      holeCards[playerId] = revealed.slice();
      for (const card of revealed) {
        removeCardFromDeck(remainingDeck, card);
      }
    }
  }
  community = { ...community, revealSchedule };
  return {
    ...ledger,
    remainingDeck,
    burnPile,
    community,
    holeCards
  };
}
function removeCardFromDeck(deck, card) {
  const index = deck.indexOf(card);
  if (index !== -1) {
    deck.splice(index, 1);
  }
}
function applyPayoutSummary(payout, seating, pots) {
  if (payout.entries.length === 0) {
    return { seating, pots };
  }
  const awards = /* @__PURE__ */ new Map();
  for (const entry of payout.entries) {
    awards.set(entry.playerId, entry.amount);
  }
  const seats = seating.seats.map((seat) => {
    const occupant = seat.occupant;
    if (!occupant) {
      return seat;
    }
    const award = awards.get(occupant.playerId);
    if (award === void 0) {
      return seat;
    }
    const stack = seat.stack + award;
    return {
      ...seat,
      stack,
      status: award > 0 ? "occupied" : seat.status
    };
  });
  const mainContributions = { ...pots.main.contributions };
  for (const key of Object.keys(mainContributions)) {
    mainContributions[key] = 0;
  }
  const sideBuckets = pots.sides.map((bucket) => {
    const contributions = { ...bucket.contributions };
    for (const key of Object.keys(contributions)) {
      contributions[key] = 0;
    }
    return {
      ...bucket,
      amount: 0,
      contributions
    };
  });
  return {
    seating: {
      ...seating,
      seats
    },
    pots: {
      ...pots,
      main: {
        ...pots.main,
        amount: 0,
        contributions: mainContributions
      },
      sides: sideBuckets,
      rake: payout.rake ?? pots.rake
    }
  };
}
function collectPendingEliminations(seats) {
  const pending = /* @__PURE__ */ new Set();
  for (const seat of seats) {
    const occupant = seat.occupant;
    if (!occupant) continue;
    if (seat.stack <= 0) {
      pending.add(occupant.playerId);
    }
  }
  return Array.from(pending);
}
function updateClock(clock, nextActor, timestamp) {
  if (!nextActor) {
    return {
      ...clock,
      currentActor: void 0,
      deadline: void 0
    };
  }
  const hasDeadline = clock.perTurnMs > 0;
  return {
    ...clock,
    currentActor: nextActor,
    deadline: hasDeadline ? timestamp + clock.perTurnMs : void 0
  };
}
function isAggressiveAction(event, actorContributionAfter, previousHighestBet) {
  if (event.action.type === "bet" || event.action.type === "raise") {
    return true;
  }
  if (event.action.type === "all-in") {
    return actorContributionAfter > previousHighestBet;
  }
  return false;
}
function deriveAllInPlayers(seating, event) {
  const result = /* @__PURE__ */ new Set();
  for (const seat of seating.seats) {
    if (seat.occupant && seat.stack === 0) {
      result.add(seat.occupant.playerId);
    }
  }
  const eventSignalsAllIn = event.stackAfter === 0 || event.action.type === "all-in" || event.action.type === "call" && Boolean(event.action.isAllIn) || event.action.type === "bet" && Boolean(event.action.isAllIn) || event.action.type === "raise" && Boolean(event.action.isAllIn);
  if (eventSignalsAllIn) {
    result.add(event.actor);
  }
  return result;
}

// src/persona/baseline.ts
var DEFAULT_TRAITS = {
  aggression: 50,
  tightness: 50,
  bluffIndex: 50,
  riskTolerance: 50
};
var TRAIT_BASELINES = {
  balanced: DEFAULT_TRAITS,
  "tight-aggressive": {
    aggression: 72,
    tightness: 85,
    bluffIndex: 32,
    riskTolerance: 44
  },
  "loose-aggressive": {
    aggression: 88,
    tightness: 28,
    bluffIndex: 82,
    riskTolerance: 78
  },
  "tight-passive": {
    aggression: 34,
    tightness: 82,
    bluffIndex: 18,
    riskTolerance: 30
  },
  "loose-passive": {
    aggression: 42,
    tightness: 24,
    bluffIndex: 26,
    riskTolerance: 36
  },
  exploitative: {
    aggression: 65,
    tightness: 58,
    bluffIndex: 68,
    riskTolerance: 62
  }
};
var TELEMETRY_BASELINE = {
  vpip: 0,
  pfr: 0,
  aggressionFactor: 0,
  showdownRate: 0,
  tiltIndicator: 0
};
function clampPercent(value) {
  if (Number.isNaN(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}
function resolveTraits(style) {
  return TRAIT_BASELINES[style] ?? DEFAULT_TRAITS;
}
function buildFeatureVector(traits) {
  return [
    clampPercent(traits.aggression) / 100,
    clampPercent(traits.tightness) / 100,
    clampPercent(traits.bluffIndex) / 100,
    clampPercent(traits.riskTolerance) / 100
  ];
}
function createPersonaProfile(style, timestamp, options = {}) {
  const traits = resolveTraits(style);
  const aggression = clampPercent(traits.aggression);
  const tightness = clampPercent(traits.tightness);
  const bluffIndex = clampPercent(traits.bluffIndex);
  const riskTolerance = clampPercent(traits.riskTolerance);
  const profile = {
    style,
    aggression,
    tightness,
    bluffIndex,
    riskTolerance,
    adaptation: {
      trackedMetrics: { ...TELEMETRY_BASELINE },
      lastUpdated: options.timestampOverride ?? timestamp,
      featureVector: buildFeatureVector({
        aggression,
        tightness,
        bluffIndex,
        riskTolerance
      })
    }
  };
  if (!options.personaId) {
    return profile;
  }
  return {
    ...profile,
    personaId: options.personaId
  };
}
var HAND_ID_NAMESPACE = "poker-engine:hand";
function formatUuid(bytes) {
  const hex = bytesToHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
function createDeterministicHandId(sessionId, handNumber) {
  const input = `${HAND_ID_NAMESPACE}:${sessionId}:${handNumber.toString(10)}`;
  const hash = sha1(utf8ToBytes(input));
  const bytes = hash.slice(0, 16);
  const versionSource = bytes[6] ?? 0;
  bytes[6] = versionSource & 15 | 80;
  const variantSource = bytes[8] ?? 0;
  bytes[8] = variantSource & 63 | 128;
  return formatUuid(bytes);
}

// src/session/lifecycle.ts
function bootstrapSession(config, seatsConfig, options = {}) {
  const sessionId = options.sessionId ?? "session-1";
  const timestamp = options.timestamp ?? Date.now();
  const runtimeContext = options.runtimeContext ?? {
    mode: "live"
  };
  const seats = buildSeats(config.maxSeats, seatsConfig);
  const buttonIndex = resolveButtonIndex(options.buttonIndex, seats);
  const blindLevel = config.blindSchedule[0] ?? {
    smallBlind: 0,
    bigBlind: 0
  };
  const firstHandNumber = 1;
  const firstSnapshotVersion = 0;
  const hand = buildHandLedger(
    sessionId,
    firstHandNumber,
    config,
    seats,
    buttonIndex,
    blindLevel.smallBlind,
    blindLevel.bigBlind,
    options.deckSeed ?? "deck-seed-1"
  );
  const personas = buildPersonaMatrix(
    config.personaPolicy,
    seats,
    timestamp,
    options.personaSubstitutions
  );
  const deck = [...options.deck ?? []];
  const cards = {
    remainingDeck: deck,
    burnPile: [],
    community: createEmptyCommunityBoard(),
    holeCards: createEmptyHoleCards(seats)
  };
  const potLedger = buildInitialPots(seats);
  const flags = createInitialFlags();
  const withAntes = applyAntes(seats, potLedger, hand, flags);
  const withBlinds = applyBlinds(
    withAntes.seats,
    withAntes.pots,
    hand,
    withAntes.flags
  );
  const bettingRound = createInitialBettingRound(
    hand,
    withBlinds.seats,
    withBlinds.pots
  );
  const updatedHand = {
    ...hand,
    bettingRounds: [bettingRound]
  };
  const clock = createActionClock(
    withBlinds.seats,
    updatedHand,
    options.perTurnMs,
    timestamp
  );
  const snapshot = {
    index: firstSnapshotVersion,
    handNumber: firstHandNumber,
    seating: { dealerButton: updatedHand.buttonSeat, seats: withBlinds.seats },
    hand: updatedHand,
    pots: withBlinds.pots,
    cards,
    personas,
    clock,
    flags: withBlinds.flags
  };
  const initialSnapshot = cloneSnapshot(snapshot);
  const session = {
    id: sessionId,
    config,
    runtimeContext,
    initialSnapshot,
    events: [],
    activeSnapshot: snapshot,
    metrics: createInitialMetrics(),
    channels: resolveChannels(sessionId, options.channels),
    hooks: options.hooks ?? {}
  };
  return session;
}
function applyTurnEvent(session, event) {
  const reduced = reduce(session.activeSnapshot, event);
  return {
    ...session,
    events: session.events.concat(event),
    activeSnapshot: reduced
  };
}
function replayEvents(initialSnapshot, events) {
  let snapshot = cloneSnapshot(initialSnapshot);
  for (const event of events) {
    snapshot = reduce(snapshot, event);
  }
  return snapshot;
}
function resolveSeatTransitionOptions(options) {
  if (!options) return {};
  if ("playerId" in options) {
    return { occupant: options };
  }
  return options;
}
function transitionSeat(session, seatIndex, status, options) {
  const { occupant, stack, rebuyTokens } = resolveSeatTransitionOptions(options);
  const seats = session.activeSnapshot.seating.seats.map((seat) => {
    if (seat.index !== seatIndex) return seat;
    if (status === "open") {
      return {
        index: seat.index,
        status,
        stack: 0
      };
    }
    return {
      ...seat,
      status,
      occupant: occupant ?? seat.occupant,
      stack: stack ?? seat.stack,
      rebuyTokens: rebuyTokens ?? seat.rebuyTokens
    };
  });
  const snapshot = {
    ...session.activeSnapshot,
    seating: { ...session.activeSnapshot.seating, seats }
  };
  return { ...session, activeSnapshot: snapshot };
}
function dealHoleCards(session, playerOrder) {
  const snapshot = session.activeSnapshot;
  const deck = [...snapshot.cards.remainingDeck];
  const holeCards = { ...snapshot.cards.holeCards };
  const dealt = [];
  const cardsPerPlayer = Math.max(
    0,
    session.config.ruleSet.cardDistribution.holeCardsPerPlayer ?? 0
  );
  for (const playerId of playerOrder) {
    if (cardsPerPlayer === 0) {
      holeCards[playerId] = [];
      continue;
    }
    const playerCards = [];
    for (let index = 0; index < cardsPerPlayer; index += 1) {
      const card = deck.shift();
      if (!card) {
        throw new Error("Insufficient cards remaining to complete deal");
      }
      playerCards.push(card);
    }
    holeCards[playerId] = playerCards;
    dealt.push(...playerCards);
  }
  const cards = {
    ...snapshot.cards,
    remainingDeck: deck,
    holeCards
  };
  const updatedSnapshot = {
    ...snapshot,
    cards
  };
  return {
    session: { ...session, activeSnapshot: updatedSnapshot },
    dealtCards: dealt
  };
}
function recoverMisdeal(session, dealt) {
  const snapshot = session.activeSnapshot;
  const clearedHoleCards = Object.fromEntries(
    Object.keys(snapshot.cards.holeCards).map(
      (playerId) => [playerId, null]
    )
  );
  const communityDrawn = snapshot.cards.community.revealSchedule.flatMap(
    (entry) => entry.cards
  );
  const communitySet = new Set(communityDrawn);
  const replenishedHoleCards = dealt.filter((card) => !communitySet.has(card));
  const cards = {
    ...snapshot.cards,
    remainingDeck: [
      ...replenishedHoleCards,
      ...communityDrawn,
      ...snapshot.cards.remainingDeck
    ],
    burnPile: [],
    community: createEmptyCommunityBoard(),
    holeCards: clearedHoleCards
  };
  const updatedSnapshot = {
    ...snapshot,
    cards
  };
  return { ...session, activeSnapshot: updatedSnapshot };
}
var REVEAL_STAGES = ["flop", "turn", "river"];
function resolveDistributionCounts(config, stage) {
  const { cardDistribution, streets } = config.ruleSet;
  const stageIndex = streets.indexOf(stage);
  if (stageIndex === -1) {
    throw new Error(`Stage ${stage} is not part of the configured rule set`);
  }
  const revealIndex = REVEAL_STAGES.indexOf(stage);
  const burnPerStreet = cardDistribution.burnPerStreet ?? [];
  const burn = (() => {
    if (burnPerStreet.length === REVEAL_STAGES.length) {
      return burnPerStreet[revealIndex] ?? 0;
    }
    if (burnPerStreet.length > stageIndex) {
      return burnPerStreet[stageIndex] ?? 0;
    }
    if (burnPerStreet.length > revealIndex) {
      return burnPerStreet[revealIndex] ?? 0;
    }
    return 0;
  })();
  const defaultReveal = stage === "flop" ? 3 : 1;
  const communityReveal = cardDistribution.communityReveal ?? [];
  const reveal = (() => {
    if (communityReveal.length === REVEAL_STAGES.length) {
      return communityReveal[revealIndex] ?? defaultReveal;
    }
    if (communityReveal.length > stageIndex) {
      return communityReveal[stageIndex] ?? defaultReveal;
    }
    if (communityReveal.length > revealIndex) {
      return communityReveal[revealIndex] ?? defaultReveal;
    }
    return defaultReveal;
  })();
  return { burn, reveal };
}
function ensureStageAvailable(community, stage) {
  if (stage === "flop" && community.flop) {
    throw new Error("Flop has already been revealed");
  }
  if (stage === "turn" && community.turn) {
    throw new Error("Turn has already been revealed");
  }
  if (stage === "river" && community.river) {
    throw new Error("River has already been revealed");
  }
}
function cardsMatch(revealed, expected) {
  if (!expected) {
    return true;
  }
  if (revealed.length !== expected.length) {
    return false;
  }
  for (let index = 0; index < revealed.length; index += 1) {
    if (revealed[index] !== expected[index]) {
      return false;
    }
  }
  return true;
}
function applyCommunityDistribution(params) {
  const { ledger, config, stage, timestamp, expectedCards } = params;
  const { burn, reveal } = resolveDistributionCounts(config, stage);
  if (reveal <= 0) {
    throw new Error(`Rule set does not define community cards for ${stage}`);
  }
  ensureStageAvailable(ledger.community, stage);
  const deck = [...ledger.remainingDeck];
  if (deck.length < burn + reveal) {
    throw new Error("Insufficient cards remaining to reveal community cards");
  }
  const burnCards = [];
  for (let index = 0; index < burn; index += 1) {
    const burnCard = deck.shift();
    if (!burnCard) {
      throw new Error("Insufficient cards remaining to burn before reveal");
    }
    burnCards.push(burnCard);
  }
  const revealCards = [];
  for (let index = 0; index < reveal; index += 1) {
    const card = deck.shift();
    if (!card) {
      throw new Error("Insufficient cards remaining to reveal community cards");
    }
    revealCards.push(card);
  }
  if (!cardsMatch(revealCards, expectedCards)) {
    throw new Error("Community cards must match the deck order");
  }
  const revealSchedule = [...ledger.community.revealSchedule];
  if (burnCards.length > 0) {
    revealSchedule.push({
      stage,
      cards: burnCards,
      timestamp,
      reason: "burn"
    });
  }
  revealSchedule.push({
    stage,
    cards: revealCards,
    timestamp,
    reason: params.revealReason ?? "deal"
  });
  if (revealCards.length !== reveal) {
    const expectedDescription = reveal === 1 ? "a single card" : `${reveal} cards`;
    throw new Error(`${stage} reveal must expose ${expectedDescription}`);
  }
  const community = {
    ...ledger.community,
    ...stage === "flop" ? {
      flop: [
        revealCards[0],
        revealCards[1],
        revealCards[2]
      ]
    } : stage === "turn" ? { turn: revealCards[0] } : { river: revealCards[0] },
    revealSchedule
  };
  return {
    ledger: {
      ...ledger,
      remainingDeck: deck,
      burnPile: ledger.burnPile.concat(burnCards),
      community
    },
    revealedCards: revealCards
  };
}
function revealCommunityCards(session, stage, cardsToExpose, timestamp, reason = "deal") {
  const snapshot = session.activeSnapshot;
  const distribution = applyCommunityDistribution({
    ledger: snapshot.cards,
    config: session.config,
    stage,
    timestamp,
    expectedCards: cardsToExpose,
    revealReason: reason
  });
  const updatedSnapshot = {
    ...snapshot,
    cards: distribution.ledger
  };
  return { ...session, activeSnapshot: updatedSnapshot };
}
function muckHand(session, playerId) {
  const snapshot = session.activeSnapshot;
  const holeCards = { ...snapshot.cards.holeCards, [playerId]: null };
  const cards = {
    ...snapshot.cards,
    holeCards
  };
  const updatedSnapshot = {
    ...snapshot,
    cards
  };
  return { ...session, activeSnapshot: updatedSnapshot };
}
function completeHand(session, options = {}) {
  const current = session.activeSnapshot;
  const config = session.config;
  const blindLevel = config.blindSchedule[0] ?? {
    smallBlind: 0,
    bigBlind: 0
  };
  const seats = normalizeLeavingSeats(current.seating.seats);
  const nextButton = findNextOccupiedSeatIndex2(
    seats,
    current.seating.dealerButton
  );
  const buttonSeat = nextButton ?? current.seating.dealerButton;
  const nextHandNumber = current.handNumber + 1;
  const hand = buildHandLedger(
    session.id,
    nextHandNumber,
    config,
    seats,
    buttonSeat,
    blindLevel.smallBlind,
    blindLevel.bigBlind,
    options.deckSeed ?? current.hand.deckSeed
  );
  const pots = buildInitialPots(seats);
  const flags = createInitialFlags();
  const withAntes = applyAntes(seats, pots, hand, flags);
  const withBlinds = applyBlinds(
    withAntes.seats,
    withAntes.pots,
    hand,
    withAntes.flags
  );
  const bettingRound = createInitialBettingRound(
    hand,
    withBlinds.seats,
    withBlinds.pots
  );
  const updatedHand = {
    ...hand,
    bettingRounds: [bettingRound]
  };
  const cards = {
    remainingDeck: [...options.deck ?? current.cards.remainingDeck],
    burnPile: [],
    community: createEmptyCommunityBoard(),
    holeCards: createEmptyHoleCards(seats)
  };
  const clock = createActionClock(
    withBlinds.seats,
    updatedHand,
    session.activeSnapshot.clock.perTurnMs,
    options.timestamp ?? Date.now()
  );
  const snapshot = {
    index: current.index + 1,
    handNumber: nextHandNumber,
    seating: { dealerButton: buttonSeat, seats: withBlinds.seats },
    hand: updatedHand,
    pots: withBlinds.pots,
    cards,
    personas: session.activeSnapshot.personas,
    clock,
    flags: withBlinds.flags
  };
  const metrics = {
    ...session.metrics,
    handsDealt: session.metrics.handsDealt + 1
  };
  return {
    ...session,
    initialSnapshot: cloneSnapshot(snapshot),
    events: [],
    activeSnapshot: snapshot,
    metrics
  };
}
function buildSeats(maxSeats, seatsConfig) {
  const assigned = /* @__PURE__ */ new Map();
  const queue = [];
  for (const config of seatsConfig) {
    if (config.seatIndex !== void 0) {
      assigned.set(config.seatIndex, config);
    } else {
      queue.push(config);
    }
  }
  const seats = [];
  for (let index = 0; index < maxSeats; index += 1) {
    const config = assigned.get(index) ?? queue.shift();
    if (config) {
      seats.push({
        index,
        occupant: {
          playerId: config.playerId,
          displayName: config.displayName ?? config.playerId,
          avatarUrl: config.avatarUrl,
          personaId: config.personaId
        },
        status: config.status ?? "occupied",
        stack: config.stack,
        rebuyTokens: config.rebuyTokens
      });
    } else {
      seats.push({
        index,
        status: "open",
        stack: 0
      });
    }
  }
  if (queue.length > 0) {
    throw new Error("Received more seat configurations than available seats");
  }
  return seats;
}
function resolveButtonIndex(preferred, seats) {
  if (preferred !== void 0) {
    return preferred;
  }
  const occupied = findNextOccupiedSeatIndex2(seats, -1);
  return occupied ?? 0;
}
function buildHandLedger(sessionId, handNumber, config, seats, buttonIndex, smallBlindAmount, bigBlindAmount, deckSeed) {
  const { smallBlindSeat, bigBlindSeat } = resolveBlindSeatIndexes(
    seats,
    buttonIndex
  );
  const handId = createDeterministicHandId(sessionId, handNumber);
  return {
    id: handId,
    stage: "preflop",
    deckSeed,
    buttonSeat: buttonIndex,
    blinds: {
      smallBlind: {
        playerId: smallBlindSeat !== null ? seats[smallBlindSeat]?.occupant?.playerId ?? "unassigned" : "unassigned",
        amount: smallBlindAmount
      },
      bigBlind: {
        playerId: bigBlindSeat !== null ? seats[bigBlindSeat]?.occupant?.playerId ?? "unassigned" : "unassigned",
        amount: bigBlindAmount
      }
    },
    ante: resolveAnte(config, seats),
    bettingRounds: []
  };
}
function resolveBlindSeatIndexes(seats, buttonIndex) {
  const occupiedSeats = seats.filter((seat) => seat.occupant);
  if (occupiedSeats.length === 0) {
    return { smallBlindSeat: null, bigBlindSeat: null };
  }
  const buttonSeatHasPlayer = Boolean(seats[buttonIndex]?.occupant);
  const effectiveButton = buttonSeatHasPlayer ? buttonIndex : findNextOccupiedSeatIndex2(seats, buttonIndex) ?? occupiedSeats[0].index;
  if (occupiedSeats.length === 1) {
    return { smallBlindSeat: effectiveButton, bigBlindSeat: null };
  }
  if (occupiedSeats.length === 2) {
    const otherSeat = findNextOccupiedSeatIndex2(seats, effectiveButton);
    return { smallBlindSeat: effectiveButton, bigBlindSeat: otherSeat };
  }
  const smallBlindSeat = findNextOccupiedSeatIndex2(seats, effectiveButton);
  if (smallBlindSeat === null) {
    return { smallBlindSeat: null, bigBlindSeat: null };
  }
  const bigBlindSeat = findNextOccupiedSeatIndex2(seats, smallBlindSeat);
  return { smallBlindSeat, bigBlindSeat };
}
function resolveAnte(config, seats) {
  const policy = config.antePolicy;
  if (!policy || policy.type === "none") {
    return null;
  }
  if (policy.type === "uniform") {
    const contributors2 = seats.filter((seat) => seat.occupant).map((seat) => seat.occupant.playerId);
    return {
      type: policy.appliesTo,
      amount: policy.amount,
      contributors: contributors2
    };
  }
  const firstLevel = policy.levels[0];
  if (!firstLevel) {
    return {
      type: "everyone",
      amount: 0,
      contributors: seats.filter((seat) => seat.occupant).map((seat) => seat.occupant.playerId)
    };
  }
  const contributors = seats.filter((seat) => seat.occupant).map((seat) => seat.occupant.playerId);
  return {
    type: "everyone",
    amount: firstLevel.amount,
    contributors
  };
}
function buildPersonaMatrix(policy, seats, timestamp, substitutions = {}) {
  const entries = {};
  for (const seat of seats) {
    if (!seat.occupant) continue;
    const playerId = seat.occupant.playerId;
    const style = substitutions[playerId] ?? policy.overrides?.[playerId] ?? policy.defaultStyle ?? policy.fallbackStyle ?? "balanced";
    entries[playerId] = createPersonaProfile(style, timestamp, {
      personaId: seat.occupant.personaId
    });
  }
  return { entries };
}
function createEmptyCommunityBoard() {
  return { revealSchedule: [] };
}
function createEmptyHoleCards(seats) {
  const record = {};
  for (const seat of seats) {
    if (seat.occupant) {
      record[seat.occupant.playerId] = null;
    }
  }
  return record;
}
function buildInitialPots(seats) {
  const contributions = {};
  const eligible = [];
  for (const seat of seats) {
    if (!seat.occupant) continue;
    contributions[seat.occupant.playerId] = 0;
    eligible.push(seat.occupant.playerId);
  }
  return {
    main: {
      id: "main",
      amount: 0,
      eligiblePlayers: eligible,
      contributions
    },
    sides: [],
    rake: 0
  };
}
function createInitialFlags() {
  return {
    showdownLocked: false,
    autoRunout: false,
    pendingEliminations: [],
    rebuyAvailable: false,
    advisoryPending: false,
    recoveryMode: false
  };
}
function applyAntes(seats, pot, hand, flags) {
  const ante = hand.ante;
  if (!ante) {
    return { seats: seats.map(cloneSeat), pots: pot, flags };
  }
  const contributions = { ...pot.main.contributions };
  const pending = new Set(flags.pendingEliminations);
  let postedTotal = 0;
  const updatedSeats = seats.map((seat) => {
    if (!seat.occupant) {
      return cloneSeat(seat);
    }
    if (!ante.contributors.includes(seat.occupant.playerId)) {
      return cloneSeat(seat);
    }
    const contribution = applyContributionToSeat(seat, ante.amount);
    if (contribution.posted > 0) {
      contributions[seat.occupant.playerId] = (contributions[seat.occupant.playerId] ?? 0) + contribution.posted;
      postedTotal += contribution.posted;
      if (contribution.elimination) {
        pending.add(seat.occupant.playerId);
      }
    }
    return contribution.seat;
  });
  const updatedFlags = {
    ...flags,
    pendingEliminations: Array.from(pending)
  };
  const updatedPot = {
    ...pot,
    main: {
      ...pot.main,
      amount: pot.main.amount + postedTotal,
      contributions
    }
  };
  return { seats: updatedSeats, pots: updatedPot, flags: updatedFlags };
}
function applyBlinds(seats, pot, hand, flags) {
  const contributions = { ...pot.main.contributions };
  const pending = new Set(flags.pendingEliminations);
  let postedTotal = 0;
  const updatedSeats = seats.map(cloneSeat);
  const applyPosting = (playerId, amount) => {
    if (amount <= 0) return;
    const index = updatedSeats.findIndex(
      (seat) => seat.occupant?.playerId === playerId
    );
    if (index === -1) return;
    const result = applyContributionToSeat(updatedSeats[index], amount);
    updatedSeats[index] = result.seat;
    contributions[playerId] = (contributions[playerId] ?? 0) + result.posted;
    postedTotal += result.posted;
    if (result.elimination) {
      pending.add(playerId);
    }
  };
  applyPosting(hand.blinds.smallBlind.playerId, hand.blinds.smallBlind.amount);
  applyPosting(hand.blinds.bigBlind.playerId, hand.blinds.bigBlind.amount);
  const updatedFlags = {
    ...flags,
    pendingEliminations: Array.from(pending)
  };
  const updatedPot = {
    ...pot,
    main: {
      ...pot.main,
      amount: pot.main.amount + postedTotal,
      contributions
    }
  };
  return { seats: updatedSeats, pots: updatedPot, flags: updatedFlags };
}
function createInitialBettingRound(hand, seats, pots) {
  const turnOrder = seats.filter((seat) => seat.occupant).map((seat) => seat.index);
  const contributions = Object.values(pots.main.contributions);
  const roundPot = contributions.reduce(
    (total, contribution) => total + contribution,
    0
  );
  const highestBet = contributions.reduce(
    (currentHighest, contribution) => contribution > currentHighest ? contribution : currentHighest,
    0
  );
    const blindTurns = [];
  const postBlind = (blind, tag) => {
    if (!blind || !blind.playerId || blind.amount <= 0) return;
    blindTurns.push({
      id: "blind-" + tag,
      actor: blind.playerId,
      action: { type: "post-blind", amount: blind.amount },
      legalOptions: [],
      stackBefore: blind.amount,
      stackAfter: 0,
      contribution: blind.amount,
      timestamp: 0
    });
  };
  postBlind(hand.blinds && hand.blinds.smallBlind, "sb");
  postBlind(hand.blinds && hand.blinds.bigBlind, "bb");
  return {
    stage: hand.stage,
    turnOrder,
    turns: blindTurns,
    roundPot,
    highestBet
  };
}
function createActionClock(seats, hand, perTurnMs, timestamp) {
  const bankMs = {};
  for (const seat of seats) {
    if (seat.occupant) {
      bankMs[seat.occupant.playerId] = 0;
    }
  }
  const currentActor = resolveNextActorId(seats, hand);
  const configuredPerTurnMs = perTurnMs ?? 3e4;
  const hasDeadline = configuredPerTurnMs > 0;
  return {
    currentActor: currentActor ?? void 0,
    deadline: currentActor && hasDeadline ? timestamp + configuredPerTurnMs : void 0,
    perTurnMs: configuredPerTurnMs,
    bankMs,
    pauses: []
  };
}
function resolveNextActorId(seats, hand) {
  const bigBlindSeatIndex = seats.findIndex(
    (seat) => seat.occupant && seat.occupant.playerId === hand.blinds.bigBlind.playerId
  );
  if (bigBlindSeatIndex === -1) {
    return void 0;
  }
  const nextSeat = findNextOccupiedSeatIndex2(seats, bigBlindSeatIndex);
  if (nextSeat === null) {
    return void 0;
  }
  return seats[nextSeat]?.occupant?.playerId;
}
function findNextOccupiedSeatIndex2(seats, startIndex) {
  const total = seats.length;
  if (total === 0) return null;
  for (let offset = 1; offset <= total; offset += 1) {
    const index = (startIndex + offset + total) % total;
    const seat = seats[index];
    if (seat && seat.occupant) {
      return index;
    }
  }
  return null;
}
function normalizeLeavingSeats(seats) {
  return seats.map((seat) => {
    if (seat.status === "leaving" && seat.stack === 0) {
      return {
        index: seat.index,
        status: "open",
        stack: 0,
        rebuyTokens: seat.rebuyTokens
      };
    }
    return cloneSeat(seat);
  });
}
function cloneSeat(seat) {
  return {
    ...seat,
    occupant: seat.occupant ? { ...seat.occupant } : void 0
  };
}
function applyContributionToSeat(seat, amount) {
  if (!seat.occupant || amount <= 0) {
    return { seat: cloneSeat(seat), posted: 0, elimination: false };
  }
  const posted = Math.min(amount, seat.stack);
  const remaining = seat.stack - posted;
  const elimination = remaining === 0;
  const updatedSeat = {
    ...seat,
    stack: remaining,
    status: elimination ? "leaving" : seat.status
  };
  return {
    seat: updatedSeat,
    posted,
    elimination
  };
}
function createInitialMetrics() {
  return {
    handsDealt: 0,
    potsAwarded: 0,
    averagePot: 0,
    avgIntentLatencyMs: 0,
    maxIntentLatencyMs: 0,
    timeoutsHard: 0,
    recoveries: 0,
    simulationsRun: 0,
    advisoryEquityRequests: 0
  };
}
function resolveChannels(sessionId, overrides) {
  const analytics = {
    provider: "noop",
    streamId: sessionId,
    batching: {
      maxBatch: 100,
      flushMs: 1e3
    }
  };
  const advisory = {
    requestTopic: `advisor:${sessionId}`,
    responseTopic: `advisor:${sessionId}:responses`,
    timeoutMs: 5e3
  };
  const base = {
    realtime: `session:${sessionId}`,
    analytics,
    replay: { transport: "filesystem", retentionHands: 20 },
    advisory
  };
  if (!overrides) {
    return base;
  }
  return {
    realtime: overrides.realtime ?? base.realtime,
    analytics: overrides.analytics ?? base.analytics,
    replay: overrides.replay ?? base.replay,
    advisory: overrides.advisory ?? base.advisory
  };
}
function cloneSnapshot(snapshot) {
  if (typeof structuredClone === "function") {
    return structuredClone(snapshot);
  }
  return JSON.parse(JSON.stringify(snapshot));
}

// src/session/auto-runout.ts
function applyAutoRunout(params) {
  const { snapshot, config, recentEvent, timestamp } = params;
  if (snapshot.flags.autoRunout) {
    return { snapshot };
  }
  const foldedPlayers = collectFoldedPlayers(snapshot.hand);
  const contenders = snapshot.seating.seats.filter((seat) => {
    const playerId = seat.occupant?.playerId;
    if (!playerId) {
      return false;
    }
    if (foldedPlayers.has(playerId)) {
      return false;
    }
    return true;
  });
  if (contenders.length <= 1) {
    return { snapshot };
  }
  const allInPlayers = collectAllInPlayers(snapshot, recentEvent);
  const activePlayers = contenders.filter((seat) => {
    const playerId = seat.occupant.playerId;
    if (allInPlayers.has(playerId)) {
      return false;
    }
    return seat.stack > 0;
  });
  const actor = snapshot.clock.currentActor;
  const actorHasActions = actor ? deriveLegalOptionsForActor(snapshot, actor, {
    sessionConfig: config
  }).some((option) => !option.disabled) : false;
  const shouldRunout = activePlayers.length === 0 || activePlayers.length === 1 && !actorHasActions;
  if (!shouldRunout) {
    return { snapshot };
  }
  const cardsResult = revealRemainingBoard(snapshot.cards, config, timestamp);
  const flags = {
    ...snapshot.flags,
    autoRunout: true
  };
  const clock = {
    ...snapshot.clock,
    currentActor: void 0,
    deadline: void 0
  };
  const updatedSnapshot = {
    ...snapshot,
    cards: cardsResult.ledger,
    flags,
    clock
  };
  const cardReveals = cardsResult.reveals.length > 0 ? { community: cardsResult.reveals } : void 0;
  return {
    snapshot: updatedSnapshot,
    cardReveals
  };
}
function revealRemainingBoard(ledger, config, timestamp) {
  const stages = [
    "flop",
    "turn",
    "river"
  ];
  let workingLedger = ledger;
  const reveals = [];
  for (const stage of stages) {
    const alreadyRevealed = stage === "flop" ? Boolean(workingLedger.community.flop) : stage === "turn" ? Boolean(workingLedger.community.turn) : Boolean(workingLedger.community.river);
    if (alreadyRevealed) {
      continue;
    }
    try {
      const scheduleStart = workingLedger.community.revealSchedule.length;
      const result = applyCommunityDistribution({
        ledger: workingLedger,
        config,
        stage,
        timestamp
      });
      workingLedger = result.ledger;
      const newEntries = result.ledger.community.revealSchedule.slice(scheduleStart);
      for (const entry of newEntries) {
        if (entry.stage === "flop" || entry.stage === "turn" || entry.stage === "river") {
          reveals.push({
            stage: entry.stage,
            cards: entry.cards,
            reason: entry.reason
          });
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isDeckExhausted = message.includes("Insufficient cards remaining");
      if (isDeckExhausted) {
        break;
      }
      throw error;
    }
  }
  return { ledger: workingLedger, reveals };
}

export { ENGINE_VERSION, EnvelopeUpcaster, IllegalIntentError, ReducerInvariantError, RuntimeModeViolationError, SNAPSHOT_ENVELOPE_VERSION, SnapshotIntegrityError, TURN_EVENT_ENVELOPE_VERSION, applyAutoRunout, applyCommunityDistribution, applyTurnEvent, bootstrapSession, completeHand, createPersonaProfile, dealHoleCards, fromSnapshotEnvelope, fromTurnEventEnvelope, muckHand, rebuildPotLedger, recoverMisdeal, reduce, replayEvents, requireIntegerChips, resolveDistributionCounts, revealCommunityCards, toSnapshotEnvelope, toTurnEventEnvelope, transitionSeat };
//# sourceMappingURL=chunk-G7UTOEPN.js.map
//# sourceMappingURL=chunk-G7UTOEPN.js.map