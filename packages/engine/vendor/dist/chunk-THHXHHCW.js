import { createPersonaProfile, ENGINE_VERSION, requireIntegerChips, RuntimeModeViolationError, bootstrapSession, toSnapshotEnvelope, fromSnapshotEnvelope, fromTurnEventEnvelope, reduce, toTurnEventEnvelope, completeHand, IllegalIntentError, applyAutoRunout, dealHoleCards, applyCommunityDistribution } from './chunk-G7UTOEPN.js';
import { computePersonaAdjustments, selectTelemetryEvent, selectDecisionContext } from './chunk-XXXP5TKL.js';
import { findSeatByPlayerId, deriveRoundComputation, sumPotAmounts, determineLegalOptions, createValidationConfig, deriveLegalOptionsForActor, collectFoldedPlayers, collectAllInPlayers } from './chunk-ENZA3NKL.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';

// src/testing/builders.ts
function createTableSnapshot(options = {}) {
  const players = options.players ?? [
    { id: "player-a", stack: 100 },
    { id: "player-b", stack: 100 }
  ];
  const buttonIndex = options.buttonIndex ?? 0;
  const seats = players.map((player, index) => ({
    index,
    occupant: createPlayerRef(player),
    status: "occupied",
    stack: player.stack
  }));
  const seating = {
    dealerButton: buttonIndex,
    seats
  };
  const bettingRound = {
    stage: options.handStage ?? "preflop",
    turnOrder: seats.map((seat) => seat.index),
    turns: [],
    roundPot: 0,
    highestBet: 0
  };
  const hand = {
    id: options.handId ?? "hand-1",
    stage: options.handStage ?? "preflop",
    deckSeed: "seed-1",
    buttonSeat: buttonIndex,
    blinds: {
      smallBlind: { playerId: players[0]?.id ?? "player-a", amount: 1 },
      bigBlind: { playerId: players[1]?.id ?? "player-b", amount: 2 }
    },
    ante: null,
    bettingRounds: [bettingRound]
  };
  const pots = {
    main: {
      id: "main",
      amount: 0,
      eligiblePlayers: players.map((player) => player.id),
      contributions: createEmptyRecord(players)
    },
    sides: [],
    rake: 0
  };
  const cards = {
    remainingDeck: [],
    burnPile: [],
    community: {
      revealSchedule: []
    },
    holeCards: createNullHoleCards(players)
  };
  const personas = {
    entries: createPersonaMatrix(players)
  };
  const clock = {
    currentActor: players[0]?.id,
    deadline: void 0,
    perTurnMs: 0,
    bankMs: createNumberRecord(players, 0),
    pauses: []
  };
  const flags = {
    showdownLocked: false,
    autoRunout: false,
    pendingEliminations: [],
    rebuyAvailable: false,
    advisoryPending: false,
    recoveryMode: false
  };
  return {
    index: 1,
    handNumber: 1,
    seating,
    hand,
    pots,
    cards,
    personas,
    clock,
    flags
  };
}
function createTurnIntent(partial = {}) {
  return {
    id: partial.id ?? "intent-1",
    actor: partial.actor ?? "player-a",
    requested: partial.requested ?? { type: "check" },
    amount: partial.amount,
    issuedAt: partial.issuedAt ?? Date.now(),
    origin: partial.origin ?? "ui",
    latencyMs: partial.latencyMs,
    expectedSnapshotVersion: partial.expectedSnapshotVersion
  };
}
function createPlayerRef(player) {
  return {
    playerId: player.id,
    displayName: player.displayName ?? player.id
  };
}
function createEmptyRecord(players) {
  const record = {};
  for (const player of players) {
    record[player.id] = 0;
  }
  return record;
}
function createNullHoleCards(players) {
  const record = {};
  for (const player of players) {
    record[player.id] = null;
  }
  return record;
}
function createPersonaMatrix(players) {
  const entries = {};
  const timestamp = Date.now();
  for (const player of players) {
    entries[player.id] = createPersonaProfile("balanced", timestamp);
  }
  return entries;
}
function createNumberRecord(players, initial) {
  const record = {};
  for (const player of players) {
    record[player.id] = initial;
  }
  return record;
}

// src/testing/session-store.ts
function createSessionStore(initialSessions = []) {
  const registry = /* @__PURE__ */ new Map();
  function freezeSession(session) {
    const clone = {
      ...session,
      config: cloneValue(session.config),
      runtimeContext: cloneValue(session.runtimeContext),
      initialSnapshot: cloneValue(session.initialSnapshot),
      events: session.events.map((event) => cloneValue(event)),
      activeSnapshot: cloneValue(session.activeSnapshot),
      metrics: cloneValue(session.metrics),
      channels: cloneValue(session.channels),
      hooks: cloneHooks(session.hooks)
    };
    deepFreeze(clone);
    return clone;
  }
  function ensureSession(session) {
    const existing = registry.get(session.id);
    if (existing) {
      return existing;
    }
    const frozen = freezeSession(session);
    registry.set(frozen.id, frozen);
    return frozen;
  }
  function saveSession(session) {
    const frozen = freezeSession(session);
    registry.set(frozen.id, frozen);
    return frozen;
  }
  function getSession(id) {
    return registry.get(id);
  }
  function listSessions() {
    return Array.from(registry.values());
  }
  function reset() {
    registry.clear();
  }
  function hydrate(sessions) {
    for (const session of sessions) {
      ensureSession(session);
    }
  }
  hydrate(initialSessions);
  return {
    saveSession,
    getSession,
    listSessions,
    reset,
    hydrate
  };
}
function cloneValue(value) {
  try {
    return structuredClone(value);
  } catch {
    return deepClone(value);
  }
}
function deepClone(input, seen = /* @__PURE__ */ new WeakMap()) {
  if (input === null) {
    return input;
  }
  const type = typeof input;
  if (type !== "object" && type !== "function") {
    return input;
  }
  if (type === "function") {
    return input;
  }
  const objectInput = input;
  const cached = seen.get(objectInput);
  if (cached !== void 0) {
    return cached;
  }
  if (objectInput instanceof Date) {
    return new Date(objectInput.getTime());
  }
  if (objectInput instanceof RegExp) {
    return new RegExp(objectInput);
  }
  if (objectInput instanceof Map) {
    const mapClone = /* @__PURE__ */ new Map();
    seen.set(objectInput, mapClone);
    for (const [key, value] of objectInput) {
      mapClone.set(deepClone(key, seen), deepClone(value, seen));
    }
    return mapClone;
  }
  if (objectInput instanceof Set) {
    const setClone = /* @__PURE__ */ new Set();
    seen.set(objectInput, setClone);
    for (const value of objectInput) {
      setClone.add(deepClone(value, seen));
    }
    return setClone;
  }
  if (Array.isArray(objectInput)) {
    const arrayClone = new Array(objectInput.length);
    seen.set(objectInput, arrayClone);
    for (let index = 0; index < objectInput.length; index += 1) {
      arrayClone[index] = deepClone(objectInput[index], seen);
    }
    return arrayClone;
  }
  const prototype = Object.getPrototypeOf(objectInput);
  const objectClone = Object.create(prototype);
  seen.set(objectInput, objectClone);
  for (const key of Reflect.ownKeys(objectInput)) {
    const descriptor = Object.getOwnPropertyDescriptor(objectInput, key);
    if (!descriptor) {
      continue;
    }
    if ("value" in descriptor) {
      const valueDescriptor = { ...descriptor };
      valueDescriptor.value = deepClone(descriptor.value, seen);
      Object.defineProperty(objectClone, key, valueDescriptor);
      continue;
    }
    Object.defineProperty(objectClone, key, descriptor);
  }
  return objectClone;
}
function cloneHooks(sessionHooks) {
  if (!sessionHooks) {
    return {};
  }
  const cloned = {};
  for (const stage of Object.keys(sessionHooks)) {
    const registration = sessionHooks[stage];
    if (registration === void 0) {
      continue;
    }
    cloned[stage] = cloneHookCollection(registration);
  }
  return cloned;
}
function cloneHookCollection(collection) {
  if (collection === void 0) {
    return collection;
  }
  if (Array.isArray(collection)) {
    return collection.map((entry) => cloneValue(entry));
  }
  return cloneValue(collection);
}
function deepFreeze(value, seen = /* @__PURE__ */ new WeakSet()) {
  if (!isFreezableObject(value)) {
    return value;
  }
  if (seen.has(value)) {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) {
      continue;
    }
    const entry = descriptor.value;
    if (entry === void 0 || typeof entry === "function") {
      continue;
    }
    deepFreeze(entry, seen);
  }
  Object.freeze(value);
  return value;
}
function isFreezableObject(value) {
  return typeof value === "object" && value !== null;
}

// src/testing/logger.ts
function createTestLogger(category) {
  const entries = [];
  function write(severity, message, context) {
    const entry = {
      timestamp: Date.now(),
      severity,
      category,
      message,
      context
    };
    entries.push(freezeEntry(entry));
  }
  return {
    info(message, context) {
      write("info", message, context);
    },
    warn(message, context) {
      write("warn", message, context);
    },
    error(message, context) {
      write("error", message, context);
    },
    flush() {
      const snapshot = entries.splice(0, entries.length);
      return snapshot;
    },
    snapshot() {
      return entries.slice();
    }
  };
}
function freezeEntry(entry) {
  const frozenContext = entry.context ? deepFreeze2({ ...entry.context }) : void 0;
  const frozen = {
    ...entry,
    context: frozenContext
  };
  return deepFreeze2(frozen);
}
function deepFreeze2(value) {
  if (value === null) {
    return value;
  }
  if (typeof value !== "object") {
    return value;
  }
  if (Object.isFrozen(value)) {
    return value;
  }
  Object.freeze(value);
  if (Array.isArray(value)) {
    for (const entry of value) {
      deepFreeze2(entry);
    }
    return value;
  }
  const record = value;
  for (const key of Object.keys(record)) {
    const entry = record[key];
    if (entry === void 0) {
      continue;
    }
    deepFreeze2(entry);
  }
  return value;
}

// src/core/intent/validate-intent.ts
var DEFAULT_ENGINE_CONFIG = {
  bettingStructure: "no-limit",
  bigBlind: 0,
  smallBlind: 0
};
function validateIntent(snapshot, intent, options) {
  const seatingLookup = findSeatByPlayerId(snapshot.seating, intent.actor);
  if (!seatingLookup) {
    return {
      kind: "rejected",
      reason: `Player ${intent.actor} is not seated`,
      recovery: {
        advise: "retry"
      }
    };
  }
  if (intent.expectedSnapshotVersion !== void 0 && intent.expectedSnapshotVersion !== snapshot.index) {
    return {
      kind: "rejected",
      reason: "version-mismatch",
      recovery: { advise: "retry" }
    };
  }
  const currentRound = snapshot.hand.bettingRounds.at(-1);
  if (!currentRound) {
    return {
      kind: "rejected",
      reason: "No active betting round",
      recovery: { advise: "retry" }
    };
  }
  if (snapshot.clock.currentActor !== intent.actor) {
    return {
      kind: "rejected",
      reason: "not-actors-turn",
      recovery: {
        advise: "retry"
      }
    };
  }
  const config = resolveValidationConfig(snapshot, options?.config);
  const computation = deriveRoundComputation(currentRound);
  // Блайнды уже в банке, но не в списке ходов круга — иначе доплата считается
  // с нуля и колл переплачивает на размер блайнда.
  const playerContribution = computation.contributions.get(intent.actor) ?? 0;
  const highestContribution = computation.highestContribution;
  const callAmount = Math.max(0, highestContribution - playerContribution);
  const stackBefore = seatingLookup.seat.stack;
  const totalPot = sumPotAmounts(snapshot.pots);
  const legalOptions = determineLegalOptions({
    config,
    context: {
      callAmount,
      highestContribution,
      lastRaiseSize: computation.lastAggressiveRaise,
      playerContribution,
      remainingStack: stackBefore,
      totalPot,
      raisesThisRound: computation.raisesThisRound,
      lastActedHighestContribution: computation.lastActedHighestContribution.get(intent.actor)
    }
  });
  const event = buildEvent({
    intent,
    legalOptions,
    playerContribution,
    stackBefore,
    callAmount,
    highestContribution
  });
  if (!event) {
    return {
      kind: "rejected",
      reason: "illegal-action",
      recovery: { advise: "retry" }
    };
  }
  return {
    kind: "accepted",
    event
  };
}
function resolveValidationConfig(snapshot, overrides) {
  const smallBlindAmount = snapshot.hand.blinds.smallBlind.amount ?? 0;
  const bigBlindAmount = snapshot.hand.blinds.bigBlind.amount ?? 0;
  return {
    ...DEFAULT_ENGINE_CONFIG,
    bigBlind: overrides?.bigBlind ?? bigBlindAmount,
    smallBlind: overrides?.smallBlind ?? smallBlindAmount,
    bettingStructure: overrides?.bettingStructure ?? DEFAULT_ENGINE_CONFIG.bettingStructure,
    minRaiseIncrement: overrides?.minRaiseIncrement ?? bigBlindAmount,
    maxRaisesPerRound: overrides?.maxRaisesPerRound,
    ruleSet: overrides?.ruleSet
  };
}
function buildEvent(params) {
  const {
    intent,
    legalOptions,
    stackBefore,
    playerContribution,
    callAmount,
    highestContribution
  } = params;
  const action = intent.requested;
  const options = legalOptions.options;
  const duplicatedOptions = options.map((option) => ({ ...option }));
  switch (action.type) {
    case "fold": {
      if (!hasOption(options, "fold")) {
        return void 0;
      }
      return makeBaseEvent({
        intent,
        stackBefore,
        stackAfter: stackBefore,
        contribution: 0,
        legalOptions: duplicatedOptions,
        action: { type: "fold" }
      });
    }
    case "check": {
      if (!hasOption(options, "check")) {
        return void 0;
      }
      return makeBaseEvent({
        intent,
        stackBefore,
        stackAfter: stackBefore,
        contribution: 0,
        legalOptions: duplicatedOptions,
        action: { type: "check" }
      });
    }
    case "call": {
      const option = getOption(options, "call");
      if (!option) {
        const cannotCover = callAmount > stackBefore && stackBefore > 0;
        if (!cannotCover) {
          return void 0;
        }
        const contribution = stackBefore;
        const stackAfter2 = 0;
        return makeBaseEvent({
          intent,
          stackBefore,
          stackAfter: stackAfter2,
          contribution,
          legalOptions: duplicatedOptions,
          action: {
            type: "call",
            amount: contribution,
            isAllIn: true
          }
        });
      }
      const amount = Math.min(option.amount, stackBefore);
      const stackAfter = stackBefore - amount;
      return makeBaseEvent({
        intent,
        stackBefore,
        stackAfter,
        contribution: amount,
        legalOptions: duplicatedOptions,
        action: {
          type: "call",
          amount,
          isAllIn: stackAfter === 0
        }
      });
    }
    case "bet": {
      const option = getOption(options, "bet");
      if (!option || action.amount === void 0) {
        return void 0;
      }
      if (action.amount < option.min || action.amount > option.max) {
        return void 0;
      }
      if (action.amount > stackBefore) {
        return void 0;
      }
      const contribution = action.amount;
      const stackAfter = stackBefore - contribution;
      return makeBaseEvent({
        intent,
        stackBefore,
        stackAfter,
        contribution,
        legalOptions: duplicatedOptions,
        action: {
          type: "bet",
          amount: contribution,
          isAllIn: stackAfter === 0
        }
      });
    }
    case "raise": {
      const option = getOption(options, "raise");
      if (!option) {
        if (highestContribution === 0) {
          const betOption = getOption(options, "bet");
          if (!betOption) {
            return void 0;
          }
          const target2 = resolveRaiseTarget({
            action,
            playerContribution,
            callAmount
          });
          const contribution2 = target2 - playerContribution;
          if (contribution2 < betOption.min || contribution2 > betOption.max || contribution2 > stackBefore) {
            return void 0;
          }
          const stackAfter2 = stackBefore - contribution2;
          return makeBaseEvent({
            intent,
            stackBefore,
            stackAfter: stackAfter2,
            contribution: contribution2,
            legalOptions: duplicatedOptions,
            action: {
              type: "bet",
              amount: contribution2,
              isAllIn: stackAfter2 === 0
            }
          });
        }
        return void 0;
      }
      const target = resolveRaiseTarget({
        action,
        playerContribution,
        callAmount
      });
      if (target <= highestContribution) {
        return void 0;
      }
      const totalAvailable = playerContribution + stackBefore;
      const violatesMinRaise = target < option.min && totalAvailable >= option.min;
      if (violatesMinRaise || target > option.max) {
        return void 0;
      }
      const contribution = target - playerContribution;
      if (contribution > stackBefore) {
        return void 0;
      }
      const stackAfter = stackBefore - contribution;
      return makeBaseEvent({
        intent,
        stackBefore,
        stackAfter,
        contribution,
        legalOptions: duplicatedOptions,
        action: {
          type: "raise",
          amount: contribution,
          to: target,
          isAllIn: stackAfter === 0
        }
      });
    }
    case "all-in": {
      if (stackBefore <= 0) {
        return void 0;
      }
      const allInTarget = playerContribution + stackBefore;
      const contribution = stackBefore;
      const stackAfter = 0;
      const becomesRaise = allInTarget > highestContribution;
      const coercedAction = becomesRaise ? {
        type: "raise",
        amount: contribution,
        to: allInTarget,
        isAllIn: true
      } : {
        type: "call",
        amount: contribution,
        isAllIn: true
      };
      const isAllowed = hasOption(options, "all-in") || (becomesRaise ? Boolean(getOption(options, "raise")) : Boolean(getOption(options, "call")));
      if (!isAllowed) {
        return void 0;
      }
      return makeBaseEvent({
        intent,
        stackBefore,
        stackAfter,
        contribution,
        legalOptions: duplicatedOptions,
        action: coercedAction
      });
    }
    default:
      return void 0;
  }
}
function resolveRaiseTarget(params) {
  const { action, playerContribution, callAmount } = params;
  if (action.to !== void 0) {
    return action.to;
  }
  if (action.amount !== void 0) {
    return action.amount;
  }
  return playerContribution + callAmount;
}
function makeBaseEvent(params) {
  const {
    intent,
    stackBefore,
    stackAfter,
    contribution,
    action,
    legalOptions
  } = params;
  const metadata = {
    engineVersion: ENGINE_VERSION,
    availableActionsAtDecision: legalOptions,
    ...intent.latencyMs !== void 0 ? { networkLatencyMs: intent.latencyMs } : {},
    ...intent.origin === "ai" ? { advisorSnapshotId: intent.id } : {}
  };
  return {
    id: intent.id,
    actor: intent.actor,
    action,
    legalOptions,
    stackBefore,
    stackAfter,
    contribution,
    timestamp: intent.issuedAt,
    metadata
  };
}
function hasOption(options, type) {
  return options.some((option) => option.type === type);
}
function getOption(options, type) {
  return options.find(
    (option) => option.type === type
  );
}

// src/evaluation/showdown-evaluator.ts
var RANK_ORDER = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "T",
  "J",
  "Q",
  "K",
  "A"
];
var RANK_WEIGHTS = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14
};
var CATEGORY_WEIGHTS = {
  "high-card": 0,
  pair: 1,
  "two-pair": 2,
  "three-of-a-kind": 3,
  straight: 4,
  flush: 5,
  "full-house": 6,
  "four-of-a-kind": 7,
  "straight-flush": 8
};
var SHOWDOWN_EVALUATOR_ID = "engine.v0.auto-settlement";
function evaluateShowdown(snapshot) {
  const board = collectBoard(snapshot);
  if (board.length < 3) {
    return null;
  }
  const contenders = collectEligiblePlayers(snapshot);
  if (contenders.size === 0) {
    return null;
  }
  const evaluations = [];
  for (const playerId of contenders) {
    const holeCards = snapshot.cards.holeCards[playerId];
    if (!holeCards || holeCards.length === 0) {
      continue;
    }
    const parsedHole = holeCards.filter((card) => Boolean(card)).map(parseCard);
    if (parsedHole.length === 0) {
      continue;
    }
    const parsedBoard = board.map(parseCard);
    const evaluation = evaluateBestCombination(parsedHole, parsedBoard);
    if (!evaluation) {
      continue;
    }
    evaluations.push({
      playerId,
      rankClass: evaluation.rankClass,
      rankValue: computeRankValue(
        evaluation.rankClass,
        evaluation.primaryRanks
      ),
      bestFive: evaluation.combination.map((card) => card.face),
      kickers: evaluation.kickers.map((card) => card.face)
    });
  }
  if (evaluations.length === 0) {
    return null;
  }
  evaluations.sort((left, right) => {
    if (left.rankValue !== right.rankValue) {
      return right.rankValue - left.rankValue;
    }
    return compareCardFaces(right.kickers, left.kickers);
  });
  return {
    evaluatedHands: evaluations,
    board,
    evaluatorId: SHOWDOWN_EVALUATOR_ID
  };
}
function collectBoard(snapshot) {
  const community = snapshot.cards.community;
  const board = [];
  if (community.flop) {
    board.push(...community.flop);
  }
  if (community.turn) {
    board.push(community.turn);
  }
  if (community.river) {
    board.push(community.river);
  }
  return board;
}
function collectEligiblePlayers(snapshot) {
  const eligible = /* @__PURE__ */ new Set();
  for (const playerId of snapshot.pots.main.eligiblePlayers) {
    eligible.add(playerId);
  }
  for (const side of snapshot.pots.sides) {
    for (const playerId of side.eligiblePlayers) {
      eligible.add(playerId);
    }
  }
  return eligible;
}
function parseCard(card) {
  const rankCandidate = card.charAt(0);
  const suitCandidate = card.charAt(1);
  if (!isRank(rankCandidate) || !isSuit(suitCandidate)) {
    throw new Error(`Invalid card: ${card}`);
  }
  return {
    rank: rankCandidate,
    suit: suitCandidate,
    weight: RANK_WEIGHTS[rankCandidate],
    face: card
  };
}
function isRank(candidate) {
  return RANK_ORDER.includes(candidate);
}
function isSuit(candidate) {
  return candidate === "c" || candidate === "d" || candidate === "h" || candidate === "s";
}
function evaluateBestCombination(hole, board) {
  const candidates = [...hole, ...board];
  if (candidates.length < 5) {
    return null;
  }
  let best = null;
  const indices = [...Array(candidates.length).keys()];
  const choose = (start, chosen) => {
    if (chosen.length === 5) {
      const picked = chosen.map((index) => candidates[index]);
      const evaluation = evaluateCombination(picked);
      if (!evaluation) {
        return;
      }
      if (!best) {
        best = evaluation;
        return;
      }
      const comparison = compareEvaluations(evaluation, best);
      if (comparison > 0) {
        best = evaluation;
      }
      return;
    }
    for (let index = start; index < indices.length; index += 1) {
      choose(index + 1, [...chosen, indices[index]]);
    }
  };
  choose(0, []);
  return best;
}
function evaluateCombination(cards) {
  const sorted = [...cards].sort((left, right) => right.weight - left.weight);
  const counts = countRanks(sorted);
  const rankGroups = Array.from(counts.entries()).sort((left, right) => {
    if (left[1] !== right[1]) {
      return right[1] - left[1];
    }
    return RANK_WEIGHTS[right[0]] - RANK_WEIGHTS[left[0]];
  });
  const flushSuit = detectFlush(sorted);
  const straightHigh = detectStraight(sorted);
  if (flushSuit) {
    const flushCards = sorted.filter((card) => card.suit === flushSuit);
    const straightFlushHigh = detectStraight(flushCards);
    if (straightFlushHigh !== null) {
      const combination = selectStraightCombination(
        flushCards,
        straightFlushHigh
      );
      return {
        rankClass: "straight-flush",
        primaryRanks: [straightFlushHigh],
        combination,
        kickers: []
      };
    }
  }
  const quad = rankGroups.find((entry) => entry[1] === 4);
  if (quad) {
    const quadRank = RANK_WEIGHTS[quad[0]];
    const remainder = sorted.filter((card) => card.rank !== quad[0]);
    const kicker = remainder[0];
    const combination = [...sorted].filter((card) => card.rank === quad[0]).concat(kicker ? [kicker] : []).slice(0, 5);
    return {
      rankClass: "four-of-a-kind",
      primaryRanks: [quadRank, kicker?.weight ?? 0],
      combination,
      kickers: kicker ? [kicker] : []
    };
  }
  const triple = rankGroups.find((entry) => entry[1] === 3);
  const pair = rankGroups.find(
    (entry) => entry[1] === 2 && entry[0] !== triple?.[0]
  );
  if (triple && pair) {
    const tripCards = sorted.filter((card) => card.rank === triple[0]).slice(0, 3);
    const pairCards = sorted.filter((card) => card.rank === pair[0]).slice(0, 2);
    return {
      rankClass: "full-house",
      primaryRanks: [RANK_WEIGHTS[triple[0]], RANK_WEIGHTS[pair[0]]],
      combination: [...tripCards, ...pairCards],
      kickers: []
    };
  }
  if (flushSuit) {
    const flushCards = sorted.filter((card) => card.suit === flushSuit).slice(0, 5);
    return {
      rankClass: "flush",
      primaryRanks: flushCards.map((card) => card.weight),
      combination: flushCards,
      kickers: []
    };
  }
  if (straightHigh !== null) {
    const straightCards = selectStraightCombination(sorted, straightHigh);
    return {
      rankClass: "straight",
      primaryRanks: [straightHigh],
      combination: straightCards,
      kickers: []
    };
  }
  if (triple) {
    const tripRank = triple[0];
    const tripCards = sorted.filter((card) => card.rank === tripRank).slice(0, 3);
    const kickers = sorted.filter((card) => card.rank !== tripRank).slice(0, 2);
    return {
      rankClass: "three-of-a-kind",
      primaryRanks: [
        RANK_WEIGHTS[tripRank],
        ...kickers.map((card) => card.weight)
      ],
      combination: [...tripCards, ...kickers],
      kickers
    };
  }
  const pairs = rankGroups.filter((entry) => entry[1] === 2);
  if (pairs.length >= 2) {
    const [highPair, lowPair] = pairs.slice(0, 2).sort((left, right) => RANK_WEIGHTS[right[0]] - RANK_WEIGHTS[left[0]]);
    if (!highPair || !lowPair) {
      return null;
    }
    const remaining = sorted.filter(
      (card) => card.rank !== highPair[0] && card.rank !== lowPair[0]
    );
    const kicker = remaining[0];
    const combination = [
      ...sorted.filter((card) => card.rank === highPair[0]).slice(0, 2),
      ...sorted.filter((card) => card.rank === lowPair[0]).slice(0, 2),
      ...kicker ? [kicker] : []
    ].slice(0, 5);
    return {
      rankClass: "two-pair",
      primaryRanks: [
        RANK_WEIGHTS[highPair[0]],
        RANK_WEIGHTS[lowPair[0]],
        kicker?.weight ?? 0
      ],
      combination,
      kickers: kicker ? [kicker] : []
    };
  }
  if (pairs.length === 1) {
    const [pairEntry] = pairs;
    if (!pairEntry) {
      return null;
    }
    const pairCards = sorted.filter((card) => card.rank === pairEntry[0]).slice(0, 2);
    const remaining = sorted.filter((card) => card.rank !== pairEntry[0]).slice(0, 3);
    const combination = [...pairCards, ...remaining];
    return {
      rankClass: "pair",
      primaryRanks: [
        RANK_WEIGHTS[pairEntry[0]],
        ...remaining.map((card) => card.weight)
      ],
      combination,
      kickers: remaining
    };
  }
  const highCards = sorted.slice(0, 5);
  return {
    rankClass: "high-card",
    primaryRanks: highCards.map((card) => card.weight),
    combination: highCards,
    kickers: highCards.slice(1)
  };
}
function countRanks(cards) {
  const counts = /* @__PURE__ */ new Map();
  for (const card of cards) {
    counts.set(card.rank, (counts.get(card.rank) ?? 0) + 1);
  }
  return counts;
}
function detectFlush(cards) {
  const suitCounts = /* @__PURE__ */ new Map();
  for (const card of cards) {
    suitCounts.set(card.suit, (suitCounts.get(card.suit) ?? 0) + 1);
  }
  for (const [suit, count] of suitCounts) {
    if (count >= 5) {
      return suit;
    }
  }
  return null;
}
function detectStraight(cards) {
  const distinct = Array.from(new Set(cards.map((card) => card.weight))).sort(
    (left, right) => right - left
  );
  if (distinct.length < 5) {
    return null;
  }
  for (let index = 0; index <= distinct.length - 5; index += 1) {
    const slice = distinct.slice(index, index + 5);
    if (isSequential(slice)) {
      return slice[0];
    }
  }
  const hasWheel = distinct.includes(14) && [2, 3, 4, 5].every((rank) => distinct.includes(rank));
  if (hasWheel) {
    return 5;
  }
  return null;
}
function isSequential(ranks) {
  for (let index = 1; index < ranks.length; index += 1) {
    if (ranks[index - 1] - ranks[index] !== 1) {
      return false;
    }
  }
  return true;
}
function selectStraightCombination(cards, straightHigh) {
  const straightCards = selectStraightCards(cards, straightHigh);
  if (straightCards.length === 5) {
    return straightCards;
  }
  return cards.slice(0, 5);
}
function selectStraightCards(cards, straightHigh) {
  const uniqueByRank = /* @__PURE__ */ new Map();
  for (const card of cards) {
    if (!uniqueByRank.has(card.weight)) {
      uniqueByRank.set(card.weight, card);
    }
  }
  if (straightHigh === 5 && uniqueByRank.has(14)) {
    const needed = [5, 4, 3, 2, 14];
    return needed.map((weight) => uniqueByRank.get(weight)).filter((card) => Boolean(card));
  }
  const collected = [];
  for (let weight = straightHigh; weight > straightHigh - 5; weight -= 1) {
    const card = uniqueByRank.get(weight);
    if (!card) {
      return [];
    }
    collected.push(card);
  }
  return collected;
}
function compareEvaluations(left, right) {
  if (left.rankClass !== right.rankClass) {
    const leftCategory = CATEGORY_WEIGHTS[left.rankClass];
    const rightCategory = CATEGORY_WEIGHTS[right.rankClass];
    return leftCategory > rightCategory ? 1 : -1;
  }
  for (let index = 0; index < Math.max(left.primaryRanks.length, right.primaryRanks.length); index += 1) {
    const leftValue = left.primaryRanks[index] ?? 0;
    const rightValue = right.primaryRanks[index] ?? 0;
    if (leftValue === rightValue) {
      continue;
    }
    return leftValue > rightValue ? 1 : -1;
  }
  return compareCardFaces(
    left.kickers.map((card) => card.face),
    right.kickers.map((card) => card.face)
  );
}
function compareCardFaces(left, right) {
  const toWeights = (cards) => cards.map((card) => RANK_WEIGHTS[card[0]] ?? 0);
  const leftWeights = toWeights(left);
  const rightWeights = toWeights(right);
  for (let index = 0; index < Math.max(leftWeights.length, rightWeights.length); index += 1) {
    const leftValue = leftWeights[index] ?? 0;
    const rightValue = rightWeights[index] ?? 0;
    if (leftValue === rightValue) {
      continue;
    }
    return leftValue > rightValue ? 1 : -1;
  }
  return 0;
}
function computeRankValue(rankClass, primaryRanks) {
  const base = CATEGORY_WEIGHTS[rankClass] ?? 0;
  const encoded = primaryRanks.reduce(
    (accumulator, value) => accumulator * 15 + value,
    0
  );
  return base * 1e6 + encoded;
}

// src/hooks/invoke.ts
async function invokeHooks(registration, payload, session) {
  const hooks = normalizeHooks(registration);
  for (const hook of hooks) {
    await hook.handler(payload, session);
  }
}
async function invokeEngineHooks(hooks, stage, payload, session) {
  const registration = hooks[stage];
  await invokeHooks(registration, payload, session);
}
function normalizeHooks(registration) {
  if (!registration) {
    return [];
  }
  const hooks = Array.isArray(registration) ? [...registration] : [registration];
  hooks.sort((a, b) => {
    if (a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return a.id.localeCompare(b.id);
  });
  return hooks;
}

// src/reducer/settle-pots.ts
function settlePots(snapshot, summary) {
  const evaluations = mapEvaluations(summary);
  const payoutAccumulator = /* @__PURE__ */ new Map();
  const buckets = [snapshot.pots.main, ...snapshot.pots.sides];
  for (const bucket of buckets) {
    const bucketAmount = requireIntegerChips(
      bucket.amount,
      `pot ${bucket.id} amount`
    );
    if (bucketAmount <= 0) continue;
    const contenders = bucket.eligiblePlayers.filter(
      (playerId) => playerId in evaluations
    );
    if (contenders.length === 0) {
      refundBucketToContributors(payoutAccumulator, bucket);
      continue;
    }
    const winners = determineWinners(contenders, evaluations);
    if (winners.length === 0) {
      throw new Error(
        `settlePots: pot ${bucket.id} has evaluated contenders but no winner`
      );
    }
    const baseShare = Math.trunc(bucketAmount / winners.length);
    const normalizedBaseShare = requireIntegerChips(
      baseShare,
      `base share for pot ${bucket.id}`
    );
    const remainder = requireIntegerChips(
      bucketAmount - normalizedBaseShare * winners.length,
      `remainder for pot ${bucket.id}`
    );
    for (const winner of winners) {
      incrementPayout(
        payoutAccumulator,
        winner,
        normalizedBaseShare,
        bucket.id
      );
    }
    if (remainder > 0) {
      const ordered = orderWinnersByPosition(snapshot.seating, winners);
      const recipients = ordered.length > 0 ? ordered : winners;
      for (let index = 0; index < remainder; index += 1) {
        const recipient = recipients[index % recipients.length];
        incrementPayout(payoutAccumulator, recipient, 1, bucket.id);
      }
    }
  }
  const entries = Array.from(payoutAccumulator.entries()).map(
    ([playerId, payload]) => ({
      playerId,
      amount: requireIntegerChips(payload.amount, `payout for ${playerId}`),
      potIds: Array.from(payload.potIds)
    })
  );
  entries.sort((left, right) => left.playerId.localeCompare(right.playerId));
  return {
    entries,
    rake: requireIntegerChips(snapshot.pots.rake, "pot rake")
  };
}
function mapEvaluations(summary) {
  const map = {};
  for (const hand of summary.evaluatedHands) {
    map[hand.playerId] = hand;
  }
  return map;
}
function determineWinners(contenders, evaluations) {
  let best;
  const winners = [];
  for (const playerId of contenders) {
    const evaluation = evaluations[playerId];
    if (!evaluation) continue;
    if (!best) {
      best = evaluation;
      winners.push(playerId);
      continue;
    }
    const comparison = compareEvaluations2(evaluation, best);
    if (comparison > 0) {
      winners.length = 0;
      winners.push(playerId);
      best = evaluation;
    } else if (comparison === 0) {
      winners.push(playerId);
    }
  }
  return winners;
}
function compareEvaluations2(left, right) {
  if (left.rankValue !== right.rankValue) {
    return left.rankValue > right.rankValue ? 1 : -1;
  }
  const leftKickers = toRankSequence(left.kickers);
  const rightKickers = toRankSequence(right.kickers);
  const length = Math.max(leftKickers.length, rightKickers.length);
  for (let index = 0; index < length; index += 1) {
    const leftValue = leftKickers[index] ?? 0;
    const rightValue = rightKickers[index] ?? 0;
    if (leftValue === rightValue) continue;
    return leftValue > rightValue ? 1 : -1;
  }
  return 0;
}
function toRankSequence(cards) {
  return cards.map((card) => rankWeight(card[0]));
}
var rankWeights = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  T: 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14
};
function rankWeight(rank) {
  return rankWeights[rank];
}
function refundBucketToContributors(accumulator, bucket) {
  for (const [playerId, amount] of Object.entries(bucket.contributions)) {
    const normalized = requireIntegerChips(amount, `refund for ${playerId}`);
    if (normalized > 0) {
      incrementPayout(accumulator, playerId, normalized, bucket.id);
    }
  }
}
function incrementPayout(accumulator, playerId, amount, potId) {
  const normalizedAmount = requireIntegerChips(
    amount,
    `payout increment for ${playerId}`
  );
  if (normalizedAmount <= 0) return;
  const existing = accumulator.get(playerId);
  if (existing) {
    existing.amount = requireIntegerChips(
      existing.amount + normalizedAmount,
      `payout total for ${playerId}`
    );
    existing.potIds.add(potId);
    return;
  }
  accumulator.set(playerId, {
    amount: normalizedAmount,
    potIds: /* @__PURE__ */ new Set([potId])
  });
}
function orderWinnersByPosition(seating, winners) {
  if (winners.length === 0) {
    return [];
  }
  const winnerSet = new Set(winners);
  const ordered = [];
  const seatCount = seating.seats.length;
  const start = seating.dealerButton;
  for (let offset = 1; offset <= seatCount; offset += 1) {
    const index = (start + offset) % seatCount;
    const seat = seating.seats[index];
    if (seat?.occupant && winnerSet.has(seat.occupant.playerId)) {
      ordered.push(seat.occupant.playerId);
    }
  }
  for (const winner of winners) {
    if (!winnerSet.has(winner)) continue;
    if (!ordered.includes(winner)) {
      ordered.push(winner);
    }
  }
  return ordered;
}

// src/telemetry/metrics.ts
function updateSessionMetrics(metrics, payload, context) {
  const potDelta = payload.potDelta ?? 0;
  const personaAdjustments = payload.personaAdjustments ?? [];
  const latency = payload.latencyMs ?? 0;
  const potsAwardedIncrement = potDelta > 0 ? 1 : 0;
  const totalPotValue = metrics.averagePot * metrics.potsAwarded + Math.max(potDelta, 0);
  const updatedPotsAwarded = metrics.potsAwarded + potsAwardedIncrement;
  const averagePot = updatedPotsAwarded === 0 ? metrics.averagePot : totalPotValue / updatedPotsAwarded;
  const totalLatency = metrics.avgIntentLatencyMs * context.intentSamples + latency;
  const intentSamples = context.intentSamples + 1;
  const avgIntentLatencyMs = intentSamples === 0 ? 0 : totalLatency / intentSamples;
  const maxIntentLatencyMs = Math.max(metrics.maxIntentLatencyMs, latency);
  const advisoryEquityRequests = metrics.advisoryEquityRequests + personaAdjustments.length;
  return {
    metrics: {
      ...metrics,
      potsAwarded: updatedPotsAwarded,
      averagePot,
      avgIntentLatencyMs,
      maxIntentLatencyMs,
      advisoryEquityRequests
    },
    context: { intentSamples }
  };
}

// src/telemetry/runtime-dispatch.ts
function createRuntimeDispatchMetadata(context, eventIndex) {
  switch (context.mode) {
    case "replay":
      return {
        mode: context.mode,
        eventIndex,
        replay: {
          timelineIndex: context.timelineIndex,
          isPlaying: context.isPlaying,
          speed: context.speed
        }
      };
    case "simulation":
      return {
        mode: context.mode,
        eventIndex,
        simulation: {
          simulationId: context.simulationId,
          handsToRun: context.handsToRun,
          handsCompleted: context.handsCompleted
        }
      };
    case "scenario":
      return {
        mode: context.mode,
        eventIndex,
        scenario: {
          scenarioId: context.scenarioId,
          isCompleted: context.isCompleted,
          viewingIndex: context.viewingIndex
        }
      };
    case "live":
    default:
      return {
        mode: context.mode,
        eventIndex
      };
  }
}
function createRuntimeDispatchBus() {
  const sinks = /* @__PURE__ */ new Map();
  function register(sink) {
    sinks.set(sink.id, sink);
    return () => {
      sinks.delete(sink.id);
    };
  }
  async function dispatch(envelopes) {
    const deliveries = [];
    for (const sink of sinks.values()) {
      if (envelopes.telemetry && sink.onTelemetry) {
        deliveries.push(Promise.resolve(sink.onTelemetry(envelopes.telemetry)));
      }
      if (envelopes.replay && sink.onReplay) {
        deliveries.push(Promise.resolve(sink.onReplay(envelopes.replay)));
      }
      if (envelopes.advisory && sink.onAdvisory) {
        deliveries.push(Promise.resolve(sink.onAdvisory(envelopes.advisory)));
      }
    }
    if (deliveries.length === 0) {
      return;
    }
    await Promise.all(deliveries);
  }
  function sinkCount() {
    return sinks.size;
  }
  return { register, dispatch, sinkCount };
}
function createInMemoryBufferSink(options = {}) {
  const limit = options.limit ?? 1e3;
  const buffer = {
    telemetry: [],
    replay: [],
    advisory: []
  };
  function push(collection, entry) {
    collection.push(entry);
    if (collection.length > limit) {
      collection.shift();
    }
  }
  const sink = {
    id: options.id ?? "runtime-dispatch-buffer",
    onTelemetry: (payload) => {
      push(buffer.telemetry, payload);
    },
    onReplay: (payload) => {
      push(buffer.replay, payload);
    },
    onAdvisory: (payload) => {
      push(buffer.advisory, payload);
    }
  };
  return { sink, buffer };
}
function createConsoleSink(options = {}) {
  const logger = options.logger ?? console;
  return {
    id: options.id ?? "runtime-dispatch-console",
    onTelemetry: (payload) => {
      logger.log("[telemetry]", payload.metadata.mode, payload.event);
    },
    onReplay: (payload) => {
      logger.log("[replay]", payload.metadata.mode, payload.event.event.id);
    },
    onAdvisory: (payload) => {
      const descriptor = payload.simulation ? `${payload.simulation.context.actor ?? "unknown"}@${payload.simulation.resultChannel}` : "no-simulation";
      logger.warn("[advisory]", payload.metadata.mode, descriptor);
    }
  };
}
function createCallbackSink(options) {
  return {
    id: options.id,
    onTelemetry: options.telemetry,
    onReplay: options.replay,
    onAdvisory: options.advisory
  };
}
function attachDispatchBus(bus, channels) {
  return bus.dispatch(channels);
}

// src/session/runtime-guards.ts
function hasRuntimeContext(target) {
  return target.runtimeContext !== void 0;
}
function resolveContext(target) {
  return hasRuntimeContext(target) ? target.runtimeContext : target;
}
function violation(context, action, expected, extra = {}) {
  const allowed = expected.join(", ");
  const message = `Cannot ${action} while session is in ${context.mode} mode. Expected one of: ${allowed}.`;
  throw new RuntimeModeViolationError(message, {
    action,
    allowedModes: expected,
    actualMode: context.mode,
    ...extra
  });
}
function assertRuntimeModes(target, modes, action) {
  const context = resolveContext(target);
  if (!modes.includes(context.mode)) {
    violation(context, action, modes);
  }
  return context;
}
function assertLivePlay(target, action = "mutate session state") {
  const context = resolveContext(target);
  if (context.mode !== "live") {
    violation(context, action, ["live"]);
  }
  return context;
}
function assertReplayTimeline(target, action = "control replay timeline", options = {}) {
  const context = resolveContext(target);
  if (context.mode !== "replay") {
    violation(context, action, ["replay"]);
  }
  if (options.eventCount !== void 0 && (context.timelineIndex < 0 || context.timelineIndex > options.eventCount)) {
    violation(context, action, ["replay"], {
      timelineIndex: context.timelineIndex,
      eventCount: options.eventCount
    });
  }
  return context;
}
function assertScenarioPlayback(target, action = "review scenario history", options = {}) {
  const context = resolveContext(target);
  if (context.mode !== "scenario") {
    violation(context, action, ["scenario"]);
  }
  if (context.viewingIndex === null) {
    violation(context, action, ["scenario"], {
      viewingIndex: context.viewingIndex,
      reason: "scenario-aligned-with-live"
    });
  }
  if (options.eventCount !== void 0 && (context.viewingIndex < 0 || context.viewingIndex > options.eventCount)) {
    violation(context, action, ["scenario"], {
      viewingIndex: context.viewingIndex,
      eventCount: options.eventCount
    });
  }
  return context;
}
function assertScenarioInteractive(target, action = "submit scenario intent") {
  const context = resolveContext(target);
  if (context.mode !== "scenario") {
    violation(context, action, ["scenario"]);
  }
  if (context.isCompleted) {
    violation(context, action, ["scenario"], {
      state: "completed"
    });
  }
  if (context.viewingIndex !== null) {
    violation(context, action, ["scenario"], {
      viewingIndex: context.viewingIndex
    });
  }
  return context;
}
function assertSimulationControl(target, action = "control simulation runtime") {
  const context = resolveContext(target);
  if (context.mode !== "simulation") {
    violation(context, action, ["simulation"]);
  }
  if (context.handsCompleted > context.handsToRun) {
    violation(context, action, ["simulation"], {
      handsCompleted: context.handsCompleted,
      handsToRun: context.handsToRun
    });
  }
  return context;
}
function createRuntimeModeViolation(target, action, modes, extra = {}) {
  const context = resolveContext(target);
  const allowed = modes.join(", ");
  const message = `Cannot ${action} while session is in ${context.mode} mode. Expected one of: ${allowed}.`;
  return new RuntimeModeViolationError(message, {
    action,
    allowedModes: modes,
    actualMode: context.mode,
    ...extra
  });
}

// src/session/session-manager.ts
var ULID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
var ULID_TIME_LENGTH = 10;
var ULID_RANDOM_LENGTH = 16;
var ULID_RANDOM_BYTES = 10;
var ULID_TIME_MAX = 281474976710655;
function defaultNow() {
  return Date.now();
}
function autoAdvanceHandStage(baseSession, events, snapshot, config, timestamp) {
  if (!config.autoAdvance) {
    return { snapshot };
  }
  let workingSnapshot = snapshot;
  let aggregatedMetadata;
  const maxIterations = Math.max(1, config.ruleSet.streets.length);
  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    const nextStage = resolveNextStage(workingSnapshot.hand.stage, config);
    if (!nextStage) {
      break;
    }
    const sessionView2 = {
      ...baseSession,
      events,
      activeSnapshot: workingSnapshot
    };
    const decision = selectDecisionContext(sessionView2);
    if (decision.playersLeftToAct.length > 0 || decision.availableActions.length > 0) {
      break;
    }
    const activePlayers = resolveActivePlayers(workingSnapshot);
    if (activePlayers.size <= 1) {
      break;
    }
    const advanced = advanceSnapshotToStage(
      workingSnapshot,
      config,
      nextStage,
      timestamp
    );
    if (!advanced || advanced.snapshot.hand.stage === workingSnapshot.hand.stage) {
      break;
    }
    if (advanced.metadata) {
      aggregatedMetadata = mergeMetadataPartials(
        aggregatedMetadata,
        advanced.metadata
      );
    }
    workingSnapshot = advanced.snapshot;
  }
  const sessionView = {
    ...baseSession,
    events,
    activeSnapshot: workingSnapshot
  };
  const settledSnapshot = settleHandWhenSinglePlayerRemains(workingSnapshot);
  if (settledSnapshot !== workingSnapshot) {
    const settledSessionView = {
      ...sessionView,
      activeSnapshot: settledSnapshot
    };
    const finalSnapshot2 = autoSettleShowdown(
      settledSessionView,
      settledSnapshot
    );
    return {
      snapshot: finalSnapshot2,
      metadata: aggregatedMetadata
    };
  }
  const finalSnapshot = autoSettleShowdown(sessionView, workingSnapshot);
  return {
    snapshot: finalSnapshot,
    metadata: aggregatedMetadata
  };
}
function autoSettleShowdown(session, snapshot) {
  if (snapshot.hand.stage !== "showdown") {
    return snapshot;
  }
  if (snapshot.hand.payouts) {
    return snapshot;
  }
  const decision = selectDecisionContext({
    ...session,
    activeSnapshot: snapshot
  });
  if (decision.playersLeftToAct.length > 0 || decision.availableActions.length > 0) {
    return snapshot;
  }
  const summary = evaluateShowdown(snapshot);
  if (!summary) {
    return snapshot;
  }
  const payout = settlePots(snapshot, summary);
  const settled = applyAutomaticPayout(snapshot, payout);
  return {
    ...settled,
    hand: {
      ...settled.hand,
      showdown: summary
    }
  };
}
function resolveNextStage(stage, config) {
  const streets = config.ruleSet.streets;
  const index = streets.indexOf(stage);
  if (index === -1) {
    return null;
  }
  return streets[index + 1] ?? null;
}
function resolveActivePlayers(snapshot) {
  const folded = collectFoldedPlayers(snapshot.hand);
  const pending = new Set(snapshot.flags.pendingEliminations);
  const active = /* @__PURE__ */ new Set();
  for (const seat of snapshot.seating.seats) {
    const playerId = seat.occupant?.playerId;
    if (!playerId) {
      continue;
    }
    if (seat.status !== "occupied") {
      continue;
    }
    if (folded.has(playerId) || pending.has(playerId)) {
      continue;
    }
    active.add(playerId);
  }
  return active;
}
function settleHandWhenSinglePlayerRemains(snapshot) {
  if (snapshot.hand.stage === "settled") {
    return snapshot;
  }
  const activePlayers = Array.from(resolveActivePlayers(snapshot));
  if (activePlayers.length !== 1) {
    return snapshot;
  }
  const [winner] = activePlayers;
  if (!winner) {
    return snapshot;
  }
  const payout = buildSinglePlayerPayout(snapshot, winner);
  return applyAutomaticPayout(snapshot, payout);
}
function buildSinglePlayerPayout(snapshot, playerId) {
  const buckets = [snapshot.pots.main, ...snapshot.pots.sides];
  let total = 0;
  const potIds = /* @__PURE__ */ new Set();
  for (const bucket of buckets) {
    if (bucket.amount <= 0) {
      continue;
    }
    total += bucket.amount;
    potIds.add(bucket.id);
  }
  return {
    entries: total > 0 ? [
      {
        playerId,
        amount: total,
        potIds: Array.from(potIds)
      }
    ] : [],
    rake: snapshot.pots.rake
  };
}
function applyAutomaticPayout(snapshot, payout) {
  const awards = /* @__PURE__ */ new Map();
  for (const entry of payout.entries) {
    awards.set(entry.playerId, entry.amount);
  }
  const seats = snapshot.seating.seats.map((seat) => {
    const occupant = seat.occupant;
    if (!occupant) {
      return seat;
    }
    const award = awards.get(occupant.playerId);
    if (!award || award === 0) {
      return seat;
    }
    return {
      ...seat,
      stack: seat.stack + award,
      status: "occupied"
    };
  });
  const mainContributions = { ...snapshot.pots.main.contributions };
  for (const key of Object.keys(mainContributions)) {
    mainContributions[key] = 0;
  }
  const sideBuckets = snapshot.pots.sides.map((bucket) => {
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
  const pendingEliminations = collectPendingEliminationsFromSeats(seats);
  return {
    ...snapshot,
    index: snapshot.index + 1,
    seating: { ...snapshot.seating, seats },
    pots: {
      ...snapshot.pots,
      main: {
        ...snapshot.pots.main,
        amount: 0,
        contributions: mainContributions
      },
      sides: sideBuckets,
      rake: payout.rake ?? snapshot.pots.rake
    },
    hand: {
      ...snapshot.hand,
      stage: "settled",
      payouts: payout
    },
    flags: {
      ...snapshot.flags,
      showdownLocked: true,
      pendingEliminations
    },
    clock: {
      ...snapshot.clock,
      currentActor: void 0,
      deadline: void 0
    }
  };
}
function collectPendingEliminationsFromSeats(seats) {
  const pending = /* @__PURE__ */ new Set();
  for (const seat of seats) {
    const occupant = seat.occupant;
    if (!occupant) {
      continue;
    }
    if (seat.stack <= 0) {
      pending.add(occupant.playerId);
    }
  }
  return Array.from(pending);
}
function advanceSnapshotToStage(snapshot, config, nextStage, timestamp) {
  const revealStage = toCommunityStage(nextStage);
  let cards = snapshot.cards;
  const reveals = [];
  if (revealStage && !isCommunityStageRevealed(snapshot.cards.community, revealStage)) {
    try {
      const scheduleStart = cards.community.revealSchedule.length;
      const result = applyCommunityDistribution({
        ledger: cards,
        config,
        stage: revealStage,
        timestamp
      });
      cards = result.ledger;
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
      if (!isDeckExhaustedError(error)) {
        return null;
      }
    }
  }
  const folded = collectFoldedPlayers(snapshot.hand);
  const allIn = collectAllInPlayers(snapshot);
  const pending = new Set(snapshot.flags.pendingEliminations);
  const inactive = mergeInactivePlayers(folded, allIn, pending);
  const turnOrder = deriveTurnOrderForStage(
    nextStage,
    snapshot.seating.seats,
    snapshot.hand,
    inactive
  );
  const existingRoundIndex = snapshot.hand.bettingRounds.findIndex(
    (round) => round.stage === nextStage
  );
  const bettingRounds = snapshot.hand.bettingRounds.map(
    (round) => ({ ...round })
  );
  const requiresBettingRound = nextStage === "preflop" || nextStage === "flop" || nextStage === "turn" || nextStage === "river";
  if (requiresBettingRound) {
    const baseRound = {
      stage: nextStage,
      turnOrder,
      turns: [],
      roundPot: 0,
      highestBet: 0
    };
    if (existingRoundIndex === -1) {
      bettingRounds.push(baseRound);
    } else {
      bettingRounds[existingRoundIndex] = baseRound;
    }
  }
  const nextActorId = requiresBettingRound ? resolveOpeningActor(turnOrder, snapshot.seating.seats) : void 0;
  const perTurnMs = snapshot.clock.perTurnMs;
  const hasDeadline = perTurnMs > 0;
  const clock = {
    ...snapshot.clock,
    currentActor: nextActorId,
    deadline: nextActorId && hasDeadline ? timestamp + perTurnMs : void 0
  };
  const hand = {
    ...snapshot.hand,
    stage: nextStage,
    bettingRounds
  };
  const advancedSnapshot = {
    ...snapshot,
    index: snapshot.index + 1,
    hand,
    cards,
    clock
  };
  const metadata = reveals.length > 0 ? {
    cardReveals: { community: reveals }
  } : void 0;
  return {
    snapshot: advancedSnapshot,
    metadata
  };
}
function toCommunityStage(stage) {
  if (stage === "flop" || stage === "turn" || stage === "river") {
    return stage;
  }
  return null;
}
function isCommunityStageRevealed(community, stage) {
  if (stage === "flop") {
    return Boolean(community.flop);
  }
  if (stage === "turn") {
    return Boolean(community.turn);
  }
  return Boolean(community.river);
}
function isDeckExhaustedError(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("Insufficient cards");
}
function mergeInactivePlayers(folded, allIn, pending) {
  const inactive = /* @__PURE__ */ new Set();
  for (const id of folded) inactive.add(id);
  for (const id of allIn) inactive.add(id);
  for (const id of pending) inactive.add(id);
  return inactive;
}
function deriveTurnOrderForStage(stage, seats, hand, inactivePlayers) {
  const eligible = seats.filter((seat) => {
    const playerId = seat.occupant?.playerId;
    if (!playerId) {
      return false;
    }
    if (seat.status !== "occupied") {
      return false;
    }
    return !inactivePlayers.has(playerId);
  });
  if (eligible.length === 0) {
    return [];
  }
  if (stage === "preflop") {
    const bigBlindSeat = seats.find(
      (seat) => seat.occupant?.playerId === hand.blinds.bigBlind.playerId
    );
    if (!bigBlindSeat) {
      return eligible.map((seat) => seat.index);
    }
    return rotateSeatIndices(seats, bigBlindSeat.index, inactivePlayers);
  }
  const startIndex = findNextOccupiedSeatIndex(
    seats,
    hand.buttonSeat,
    inactivePlayers
  );
  if (startIndex === null) {
    return [];
  }
  const rotationStart = (startIndex + seats.length - 1) % (seats.length === 0 ? 1 : seats.length);
  return rotateSeatIndices(seats, rotationStart, inactivePlayers);
}
function rotateSeatIndices(seats, startIndex, inactivePlayers) {
  const result = [];
  const total = seats.length;
  for (let offset = 1; offset <= total; offset += 1) {
    const index = (startIndex + offset) % total;
    const seat = seats[index];
    const playerId = seat?.occupant?.playerId;
    if (!playerId) {
      continue;
    }
    if (seat.status !== "occupied") {
      continue;
    }
    if (inactivePlayers.has(playerId)) {
      continue;
    }
    result.push(index);
  }
  return result;
}
function findNextOccupiedSeatIndex(seats, startIndex, inactivePlayers) {
  const total = seats.length;
  for (let offset = 1; offset <= total; offset += 1) {
    const index = (startIndex + offset) % total;
    const seat = seats[index];
    const playerId = seat?.occupant?.playerId;
    if (!playerId) {
      continue;
    }
    if (seat.status !== "occupied") {
      continue;
    }
    if (inactivePlayers.has(playerId)) {
      continue;
    }
    return index;
  }
  return null;
}
function resolveOpeningActor(turnOrder, seats) {
  for (const index of turnOrder) {
    const seat = seats[index];
    const playerId = seat?.occupant?.playerId;
    if (playerId && seat?.status === "occupied") {
      return playerId;
    }
  }
  return void 0;
}
var SessionManager = class _SessionManager {
  now;
  idFactory;
  state;
  mutex = Promise.resolve();
  async withLock(fn) {
    const previous = this.mutex;
    let release = () => void 0;
    const next = new Promise((resolve) => {
      release = resolve;
    });
    this.mutex = previous.then(() => next);
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }
  runExclusive(fn) {
    return this.withLock(fn);
  }
  constructor(session, options, eventLog = [], telemetry = { intentSamples: 0 }, checkpoints = /* @__PURE__ */ new Map()) {
    this.now = options.now ?? defaultNow;
    this.idFactory = options.idFactory ?? (() => session.id);
    this.state = {
      session,
      eventLog,
      telemetry,
      checkpoints
    };
  }
  static create(config, seats, options = {}) {
    const session = bootstrapSession(config, seats, {
      ...options,
      hooks: options.hooks
    });
    const initialSnapshot = toSnapshotEnvelope(session.activeSnapshot);
    const checkpoints = /* @__PURE__ */ new Map();
    checkpoints.set(session.events.length, initialSnapshot);
    return new _SessionManager(
      session,
      options,
      [],
      { intentSamples: 0 },
      checkpoints
    );
  }
  static resume(payload, options = {}) {
    const snapshot = fromSnapshotEnvelope(
      payload.initialSnapshot,
      options.snapshotUpcaster
    );
    const events = payload.events.map(
      (entry) => fromTurnEventEnvelope(entry, options.turnEventUpcaster)
    );
    const now = options.now ?? defaultNow;
    const base = {
      id: payload.sessionId,
      config: payload.config,
      runtimeContext: payload.runtimeContext,
      initialSnapshot: snapshot,
      events: [],
      activeSnapshot: snapshot,
      metrics: payload.metrics,
      channels: payload.channels,
      hooks: payload.hooks ?? {}
    };
    const appliedEvents = [];
    let activeSnapshot = snapshot;
    for (const event of events) {
      appliedEvents.push(event);
      activeSnapshot = _SessionManager.replayEvent(
        base,
        appliedEvents,
        activeSnapshot,
        event,
        now()
      );
    }
    const session = {
      id: payload.sessionId,
      config: payload.config,
      runtimeContext: payload.runtimeContext,
      initialSnapshot: snapshot,
      events,
      activeSnapshot,
      metrics: payload.metrics,
      channels: payload.channels,
      hooks: payload.hooks ?? {}
    };
    _SessionManager.assertResumeContext(session.runtimeContext, events.length);
    const manager = new _SessionManager(
      session,
      options,
      payload.events.slice(),
      { intentSamples: 0 }
    );
    manager.state.checkpoints.set(0, payload.initialSnapshot);
    manager.state.checkpoints.set(
      events.length,
      toSnapshotEnvelope(activeSnapshot)
    );
    return manager;
  }
  get session() {
    return this.state.session;
  }
  get eventLog() {
    return this.state.eventLog.slice();
  }
  async applyIntent(intent, options = {}) {
    return this.runExclusive(async () => {
      const { session } = this.state;
      const hookErrors = [];
      this.assertIntentAcceptance(intent);
      await this.safeInvokeHook("beforeIntent", intent, session, hookErrors);
      const baseValidationConfig = createValidationConfig(
        session.activeSnapshot,
        session.config
      );
      const mergedValidationConfig = options.validationConfig ? {
        ...baseValidationConfig,
        ...options.validationConfig
      } : baseValidationConfig;
      const validationOptions = { config: mergedValidationConfig };
      const validation = intent.requested.type === "timeout" ? this.acceptTimeoutIntent(intent) : validateIntent(session.activeSnapshot, intent, validationOptions);
      await this.safeInvokeHook(
        "afterValidation",
        validation,
        session,
        hookErrors
      );
      if (validation.kind !== "accepted") {
        return {
          validation,
          session,
          hookErrors,
          channels: {}
        };
      }
      let event = this.prepareEvent(validation.event);
      const potBefore = sumPotAmounts(session.activeSnapshot.pots);
      const reduced = reduce(session.activeSnapshot, event);
      const postReduceResult = this.postReduce(reduced, event, session.config);
      let workingSnapshot = postReduceResult.snapshot;
      let metadataPatch = postReduceResult.metadata;
      const eventsAfterEvent = session.events.concat(event);
      const stageAdvanceResult = autoAdvanceHandStage(
        session,
        eventsAfterEvent,
        workingSnapshot,
        session.config,
        this.now()
      );
      workingSnapshot = stageAdvanceResult.snapshot;
      metadataPatch = mergeMetadataPartials(
        metadataPatch,
        stageAdvanceResult.metadata
      );
      if (metadataPatch) {
        event = {
          ...event,
          metadata: mergeTurnMetadata(event.metadata, metadataPatch)
        };
      }
      const updatedEvents = session.events.concat(event);
      const potAfter = sumPotAmounts(workingSnapshot.pots);
      const personaAdjustments = computePersonaAdjustments(
        session.activeSnapshot.personas,
        workingSnapshot.personas
      );
      const updatedSession = {
        ...session,
        events: updatedEvents,
        activeSnapshot: workingSnapshot
      };
      const telemetryResult = updateSessionMetrics(
        session.metrics,
        {
          potDelta: potAfter - potBefore,
          latencyMs: intent.latencyMs,
          personaAdjustments
        },
        this.state.telemetry
      );
      let metrics = telemetryResult.metrics;
      if (event.action.type === "timeout" && event.action.fallback === "fold") {
        metrics = {
          ...metrics,
          timeoutsHard: metrics.timeoutsHard + 1
        };
      }
      let sessionDraft = {
        ...updatedSession,
        metrics
      };
      const simulationRequest = this.resolveSimulationRequest(sessionDraft);
      if (simulationRequest) {
        sessionDraft = {
          ...sessionDraft,
          metrics: {
            ...sessionDraft.metrics,
            advisoryEquityRequests: sessionDraft.metrics.advisoryEquityRequests + 1
          }
        };
      }
      const sessionWithMetrics = sessionDraft;
      const eventEnvelope = toTurnEventEnvelope(event);
      const snapshotEnvelope = toSnapshotEnvelope(workingSnapshot);
      const eventIndex = updatedEvents.length - 1;
      const dispatchMetadata = createRuntimeDispatchMetadata(
        sessionWithMetrics.runtimeContext,
        eventIndex >= 0 ? eventIndex : void 0
      );
      const telemetryEvent = selectTelemetryEvent(sessionWithMetrics, event, {
        snapshotBefore: session.activeSnapshot,
        snapshotAfter: workingSnapshot,
        potBefore,
        potAfter,
        eventIndex: eventIndex >= 0 ? eventIndex : void 0,
        personaAdjustments,
        latencyMs: intent.latencyMs
      });
      this.state = {
        session: sessionWithMetrics,
        eventLog: this.state.eventLog.concat(eventEnvelope),
        checkpoints: this.persistCheckpoint(
          updatedEvents.length,
          snapshotEnvelope
        ),
        telemetry: telemetryResult.context
      };
      await this.safeInvokeHook(
        "afterReduction",
        sessionWithMetrics.activeSnapshot,
        sessionWithMetrics,
        hookErrors
      );
      if (simulationRequest) {
        await this.safeInvokeHook(
          "simulationRequested",
          simulationRequest,
          sessionWithMetrics,
          hookErrors
        );
      }
      if (sessionWithMetrics.activeSnapshot.hand.stage === "showdown" && sessionWithMetrics.hooks.handCompleted) {
        await this.safeInvokeHook(
          "handCompleted",
          sessionWithMetrics.activeSnapshot.hand,
          sessionWithMetrics,
          hookErrors
        );
      }
      const channels = simulationRequest ? {
        telemetry: {
          channel: sessionWithMetrics.channels.analytics,
          event: telemetryEvent,
          metadata: dispatchMetadata
        },
        replay: {
          channel: sessionWithMetrics.channels.replay,
          event: eventEnvelope,
          snapshot: snapshotEnvelope,
          metadata: dispatchMetadata
        },
        advisory: {
          channel: sessionWithMetrics.channels.advisory,
          simulation: simulationRequest,
          metadata: dispatchMetadata
        }
      } : {
        telemetry: {
          channel: sessionWithMetrics.channels.analytics,
          event: telemetryEvent,
          metadata: dispatchMetadata
        },
        replay: {
          channel: sessionWithMetrics.channels.replay,
          event: eventEnvelope,
          snapshot: snapshotEnvelope,
          metadata: dispatchMetadata
        }
      };
      return {
        validation,
        session: sessionWithMetrics,
        eventEnvelope,
        snapshotEnvelope,
        hookErrors,
        channels
      };
    });
  }
  async advanceHand(deck) {
    return this.withLock(() => {
      this.assertMutableSession("advance hand");
      const session = this.state.session;
      const settledSnapshot = settleHandWhenSinglePlayerRemains(
        session.activeSnapshot
      );
      const withSettlement = settledSnapshot === session.activeSnapshot ? session : { ...session, activeSnapshot: settledSnapshot };
      const next = completeHand(withSettlement, {
        deck,
        timestamp: this.now()
      });
      const envelope = toSnapshotEnvelope(next.activeSnapshot);
      const checkpoints = /* @__PURE__ */ new Map();
      checkpoints.set(0, toSnapshotEnvelope(next.initialSnapshot));
      checkpoints.set(next.events.length, envelope);
      this.state = {
        session: next,
        eventLog: [],
        telemetry: this.state.telemetry,
        checkpoints
      };
      return {
        session: next,
        snapshotEnvelope: envelope
      };
    });
  }
  async rewindTo(eventIndex) {
    return this.withLock(() => {
      this.assertTimelineControl("rewind session");
      if (eventIndex < 0) {
        throw new IllegalIntentError("Event index must be non-negative");
      }
      const { snapshot: checkpointSnapshot, index: start } = this.locateCheckpoint(eventIndex);
      const replaySegment = this.state.session.events.slice(start, eventIndex);
      const appliedEvents = this.state.session.events.slice(0, start);
      let replayed = checkpointSnapshot;
      for (const event of replaySegment) {
        appliedEvents.push(event);
        replayed = _SessionManager.replayEvent(
          this.state.session,
          appliedEvents,
          replayed,
          event,
          this.now()
        );
      }
      const restoredEvents = this.state.session.events.slice(0, start).concat(replaySegment);
      const metrics = {
        ...this.state.session.metrics,
        recoveries: this.state.session.metrics.recoveries + 1
      };
      const session = {
        ...this.state.session,
        events: restoredEvents,
        activeSnapshot: replayed,
        metrics
      };
      this.state = {
        ...this.state,
        session,
        eventLog: this.state.eventLog.slice(0, eventIndex)
      };
      return session;
    });
  }
  async replaceFrom(eventIndex, envelopes) {
    return this.withLock(() => {
      this.assertTimelineControl("replace session timeline");
      if (eventIndex < 0 || eventIndex > this.state.session.events.length) {
        throw new IllegalIntentError("Event index out of range", {
          index: eventIndex
        });
      }
      const prefixEvents = this.state.session.events.slice(0, eventIndex);
      const replayedEvents = [];
      let baseSnapshot = this.state.session.initialSnapshot;
      for (const event of prefixEvents) {
        replayedEvents.push(event);
        baseSnapshot = _SessionManager.replayEvent(
          this.state.session,
          replayedEvents,
          baseSnapshot,
          event,
          this.now()
        );
      }
      const events = envelopes.map((entry) => fromTurnEventEnvelope(entry));
      const mergedEvents = prefixEvents.concat(events);
      let activeSnapshot = baseSnapshot;
      const checkpoints = new Map(
        [...this.state.checkpoints.entries()].filter(
          ([index]) => index < eventIndex
        )
      );
      checkpoints.set(eventIndex, toSnapshotEnvelope(baseSnapshot));
      let checkpointIndex = eventIndex;
      for (const event of events) {
        checkpointIndex += 1;
        replayedEvents.push(event);
        activeSnapshot = _SessionManager.replayEvent(
          this.state.session,
          replayedEvents,
          activeSnapshot,
          event,
          this.now()
        );
        checkpoints.set(checkpointIndex, toSnapshotEnvelope(activeSnapshot));
      }
      const session = {
        ...this.state.session,
        events: mergedEvents,
        activeSnapshot
      };
      this.state = {
        ...this.state,
        session,
        eventLog: this.state.eventLog.slice(0, eventIndex).concat(envelopes),
        checkpoints
      };
      return session;
    });
  }
  updateRuntimeContext(context) {
    const session = {
      ...this.state.session,
      runtimeContext: context
    };
    this.state = { ...this.state, session };
    return session;
  }
  enterReplay(timelineIndex) {
    const index = timelineIndex ?? Math.max(0, this.state.session.events.length - 1);
    const context = {
      mode: "replay",
      timelineIndex: index,
      isPlaying: false,
      speed: 1
    };
    return this.updateRuntimeContext(context);
  }
  exitReplay() {
    return this.updateRuntimeContext({ mode: "live" });
  }
  startSimulation(simulationId, handsToRun) {
    const context = {
      mode: "simulation",
      simulationId,
      handsToRun,
      handsCompleted: 0
    };
    return this.updateRuntimeContext(context);
  }
  trackSimulationProgress(handsCompleted) {
    const context = this.state.session.runtimeContext;
    if (context.mode !== "simulation") {
      return this.state.session;
    }
    const updatedContext = {
      ...context,
      handsCompleted
    };
    let metrics = this.state.session.metrics;
    if (handsCompleted >= context.handsToRun) {
      metrics = {
        ...metrics,
        simulationsRun: metrics.simulationsRun + 1
      };
    }
    const session = {
      ...this.state.session,
      runtimeContext: updatedContext,
      metrics
    };
    this.state = { ...this.state, session };
    return session;
  }
  completeScenario() {
    const context = this.state.session.runtimeContext;
    if (context.mode !== "scenario") {
      return this.state.session;
    }
    return this.updateRuntimeContext({
      ...context,
      isCompleted: true
    });
  }
  resetScenarioView() {
    const context = this.state.session.runtimeContext;
    if (context.mode !== "scenario") {
      return this.state.session;
    }
    return this.updateRuntimeContext({
      ...context,
      viewingIndex: null
    });
  }
  async closeSession() {
    return this.withLock(() => {
      const replayContext = {
        mode: "replay",
        timelineIndex: this.state.session.events.length,
        isPlaying: false,
        speed: 1
      };
      return this.updateRuntimeContext(replayContext);
    });
  }
  resolveSimulationRequest(session) {
    if (session.runtimeContext.mode !== "live") {
      return void 0;
    }
    const policy = session.config.simulationPolicy;
    if (!policy) {
      return void 0;
    }
    if (!session.hooks.simulationRequested) {
      return void 0;
    }
    const decision = selectDecisionContext(session);
    if (!decision.actor) {
      return void 0;
    }
    const iterations = Math.max(1, policy.maxIterations);
    return {
      context: decision,
      policy,
      iterations,
      resultChannel: session.channels.advisory.responseTopic
    };
  }
  prepareEvent(event) {
    const session = this.state.session;
    const counter = session.events.length + 1;
    const handNumber = session.activeSnapshot.handNumber;
    const timestamp = Number.isFinite(event.timestamp) ? Math.trunc(event.timestamp) : this.now();
    return {
      ...event,
      id: this.idFactoryForEvent(session.id, handNumber, counter, timestamp)
    };
  }
  idFactoryForEvent(sessionId, handNumber, counter, timestamp) {
    const entropy = this.idFactory();
    return createDeterministicUlid({
      sessionId,
      handNumber,
      counter,
      timestamp,
      entropy
    });
  }
  // Replays one persisted event through the same reduce, post-reduce, and
  // auto-advance pipeline that live intents go through. Every code path that
  // rebuilds snapshots from the log (resume, rewindTo, replaceFrom) must use
  // this, or replayed timelines miss street advancement and settlement.
  // `events` is the full event list up to and including `event`.
  static replayEvent(base, events, snapshot, event, timestamp) {
    const reduced = reduce(snapshot, event);
    const postReduceResult = _SessionManager.runPostReduce(
      reduced,
      event,
      base.config
    );
    const advanced = autoAdvanceHandStage(
      { ...base, events, activeSnapshot: postReduceResult.snapshot },
      events,
      postReduceResult.snapshot,
      base.config,
      timestamp
    );
    return advanced.snapshot;
  }
  static runPostReduce(snapshot, event, config) {
    const runout = applyAutoRunout({
      snapshot,
      config,
      recentEvent: event,
      timestamp: event.timestamp
    });
    const metadata = runout.cardReveals ? { cardReveals: runout.cardReveals } : void 0;
    return {
      snapshot: runout.snapshot,
      metadata
    };
  }
  postReduce(snapshot, event, config) {
    return _SessionManager.runPostReduce(snapshot, event, config);
  }
  persistCheckpoint(eventCount, envelope) {
    const checkpoints = new Map(this.state.checkpoints);
    checkpoints.set(eventCount, envelope);
    return checkpoints;
  }
  locateCheckpoint(eventIndex) {
    const checkpoints = [...this.state.checkpoints.entries()].sort(
      (a, b) => a[0] - b[0]
    );
    let chosenIndex = 0;
    let chosen = checkpoints[0]?.[1];
    for (const [index, snapshot] of checkpoints) {
      if (index <= eventIndex) {
        chosen = snapshot;
        chosenIndex = index;
      } else {
        break;
      }
    }
    if (!chosen) {
      return { index: 0, snapshot: this.state.session.initialSnapshot };
    }
    return { index: chosenIndex, snapshot: fromSnapshotEnvelope(chosen) };
  }
  async safeInvokeHook(stage, payload, session, accumulator) {
    try {
      await invokeEngineHooks(session.hooks, stage, payload, session);
    } catch (error) {
      accumulator.push({ stage, cause: error });
    }
  }
  assertIntentAcceptance(intent) {
    const context = this.state.session.runtimeContext;
    if (context.mode === "simulation") {
      if (intent.origin === "automation" || intent.origin === "ai") {
        assertSimulationControl(context, "apply simulation intent");
        return;
      }
      throw createRuntimeModeViolation(
        context,
        "apply turn intent",
        ["simulation"],
        {
          origin: intent.origin
        }
      );
    }
    this.assertMutableSession("apply turn intent");
  }
  assertMutableSession(action) {
    const context = this.state.session.runtimeContext;
    if (context.mode === "live") {
      return;
    }
    if (context.mode === "scenario") {
      assertScenarioInteractive(context, action);
      return;
    }
    if (context.mode === "simulation") {
      assertSimulationControl(context, action);
      return;
    }
    throw createRuntimeModeViolation(context, action, [
      "live",
      "scenario",
      "simulation"
    ]);
  }
  assertTimelineControl(action) {
    const context = this.state.session.runtimeContext;
    if (context.mode === "replay") {
      assertReplayTimeline(context, action, {
        eventCount: this.state.session.events.length
      });
      return;
    }
    if (context.mode === "scenario") {
      const eventCount = this.state.session.events.length;
      if (context.viewingIndex !== null && (context.viewingIndex < 0 || context.viewingIndex > eventCount)) {
        throw createRuntimeModeViolation(context, action, ["scenario"], {
          viewingIndex: context.viewingIndex,
          eventCount
        });
      }
      return;
    }
    throw createRuntimeModeViolation(context, action, ["replay", "scenario"]);
  }
  static assertResumeContext(context, eventCount) {
    if (context.mode === "replay") {
      assertReplayTimeline(context, "resume session", { eventCount });
      return;
    }
    if (context.mode === "scenario") {
      if (context.viewingIndex !== null && (context.viewingIndex < 0 || context.viewingIndex > eventCount)) {
        throw createRuntimeModeViolation(
          context,
          "resume session",
          ["scenario"],
          {
            viewingIndex: context.viewingIndex,
            eventCount
          }
        );
      }
      if (context.isCompleted && context.viewingIndex === null) {
        throw createRuntimeModeViolation(
          context,
          "resume session",
          ["scenario"],
          {
            state: "completed"
          }
        );
      }
      return;
    }
    if (context.mode === "simulation") {
      assertSimulationControl(context, "resume session");
    }
  }
  acceptTimeoutIntent(intent) {
    const snapshot = this.state.session.activeSnapshot;
    const seatLookup = findSeatByPlayerId(snapshot.seating, intent.actor);
    if (!seatLookup) {
      return {
        kind: "rejected",
        reason: "timeout-actor-missing",
        recovery: { advise: "retry" }
      };
    }
    if (snapshot.clock.currentActor !== intent.actor) {
      return {
        kind: "rejected",
        reason: "not-actors-turn",
        recovery: { advise: "retry" }
      };
    }
    const legalOptions = deriveLegalOptionsForActor(snapshot, intent.actor, {
      sessionConfig: this.state.session.config
    });
    const event = {
      id: intent.id,
      actor: intent.actor,
      action: intent.requested,
      legalOptions,
      stackBefore: seatLookup.seat.stack,
      stackAfter: seatLookup.seat.stack,
      contribution: 0,
      timestamp: intent.issuedAt,
      metadata: {
        engineVersion: ENGINE_VERSION,
        availableActionsAtDecision: legalOptions,
        ...intent.latencyMs !== void 0 ? { networkLatencyMs: intent.latencyMs } : {}
      }
    };
    return {
      kind: "accepted",
      event
    };
  }
};
function mergeTurnMetadata(base, delta) {
  const baseMetadata = base ?? {
    engineVersion: ENGINE_VERSION,
    availableActionsAtDecision: []
  };
  const mergedCardReveals = mergeCardRevealMetadata(
    base?.cardReveals,
    delta.cardReveals
  );
  const mergedPersonaFlags = mergePersonaFlagUpdates(
    base?.personaFlagUpdates,
    delta.personaFlagUpdates
  );
  let partial = {
    ...delta,
    availableActionsAtDecision: delta.availableActionsAtDecision ?? baseMetadata.availableActionsAtDecision
  };
  if (mergedCardReveals) {
    partial = {
      ...partial,
      cardReveals: mergedCardReveals
    };
  } else if (delta.cardReveals === void 0 && baseMetadata.cardReveals) {
    partial = {
      ...partial,
      cardReveals: baseMetadata.cardReveals
    };
  }
  if (mergedPersonaFlags) {
    partial = {
      ...partial,
      personaFlagUpdates: mergedPersonaFlags
    };
  } else if (delta.personaFlagUpdates === void 0 && baseMetadata.personaFlagUpdates) {
    partial = {
      ...partial,
      personaFlagUpdates: baseMetadata.personaFlagUpdates
    };
  }
  return {
    ...baseMetadata,
    ...partial
  };
}
function mergeMetadataPartials(base, incoming) {
  if (!incoming) {
    return base;
  }
  if (!base) {
    return incoming;
  }
  const cardReveals = mergeCardRevealMetadata(
    base.cardReveals,
    incoming.cardReveals
  );
  const personaFlags = mergePersonaFlagUpdates(
    base.personaFlagUpdates,
    incoming.personaFlagUpdates
  );
  const cardRevealsEntry = cardReveals ?? (incoming.cardReveals === void 0 ? base.cardReveals : incoming.cardReveals);
  const personaEntry = personaFlags ?? (incoming.personaFlagUpdates === void 0 ? base.personaFlagUpdates : incoming.personaFlagUpdates);
  return {
    ...base,
    ...incoming,
    ...cardRevealsEntry ? { cardReveals: cardRevealsEntry } : {},
    ...personaEntry ? { personaFlagUpdates: personaEntry } : {}
  };
}
function mergeCardRevealMetadata(base, incoming) {
  if (!incoming) {
    return base;
  }
  if (!base) {
    return incoming;
  }
  const communityEntries = [
    ...base.community ?? [],
    ...incoming.community ?? []
  ];
  const combinedHoleCards = {
    ...base.holeCards ?? {}
  };
  if (incoming.holeCards) {
    for (const [playerId, cards] of Object.entries(incoming.holeCards)) {
      if (cards && cards.length > 0) {
        combinedHoleCards[playerId] = cards;
      }
    }
  }
  const holeCardEntries = Object.entries(combinedHoleCards).filter(
    ([, cards]) => Boolean(cards && cards.length > 0)
  );
  if (communityEntries.length === 0 && holeCardEntries.length === 0) {
    return void 0;
  }
  const metadata = {
    ...communityEntries.length > 0 ? { community: communityEntries } : {},
    ...holeCardEntries.length > 0 ? {
      holeCards: holeCardEntries.reduce((acc, [playerId, cards]) => {
        if (cards) {
          acc[playerId] = cards;
        }
        return acc;
      }, {})
    } : {}
  };
  return metadata;
}
function mergePersonaFlagUpdates(base, incoming) {
  if (!incoming) {
    return base;
  }
  if (!base) {
    return incoming;
  }
  return { ...base, ...incoming };
}
function createDeterministicUlid(context) {
  const timeComponent = encodeTimeComponent(context.timestamp);
  const randomComponent = encodeRandomComponent(deriveEntropyBytes(context));
  return `${timeComponent}${randomComponent}`;
}
function encodeTimeComponent(timestamp) {
  let value = Math.max(0, Math.trunc(timestamp));
  if (value > ULID_TIME_MAX) {
    value = ULID_TIME_MAX;
  }
  const chars = new Array(ULID_TIME_LENGTH);
  for (let index = ULID_TIME_LENGTH - 1; index >= 0; index -= 1) {
    const charIndex = value % 32;
    chars[index] = ULID_ALPHABET.charAt(charIndex);
    value = Math.floor(value / 32);
  }
  return chars.join("");
}
function encodeRandomComponent(bytes) {
  const chars = new Array(ULID_RANDOM_LENGTH);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const byte of bytes) {
    buffer = buffer << 8 | byte;
    bits += 8;
    while (bits >= 5 && index < ULID_RANDOM_LENGTH) {
      bits -= 5;
      const charIndex = buffer >> bits & 31;
      chars[index] = ULID_ALPHABET.charAt(charIndex);
      index += 1;
      buffer &= (1 << bits) - 1;
    }
  }
  if (index < ULID_RANDOM_LENGTH && bits > 0) {
    const charIndex = buffer << 5 - bits & 31;
    chars[index] = ULID_ALPHABET.charAt(charIndex);
    index += 1;
  }
  while (index < ULID_RANDOM_LENGTH) {
    chars[index] = ULID_ALPHABET.charAt(0);
    index += 1;
  }
  return chars.join("");
}
function deriveEntropyBytes(context) {
  const payload = [
    context.sessionId,
    context.handNumber.toString(10),
    context.counter.toString(10),
    Math.trunc(context.timestamp).toString(10),
    context.entropy
  ].join(":");
  const hash = sha256(utf8ToBytes(payload));
  return hash.slice(0, ULID_RANDOM_BYTES);
}

// src/simulation/intent-utils.ts
function createIntentFromOption(actor, option, session) {
  const id = `${actor}-${session.events.length + 1}-${option.type}`;
  const issuedAt = Date.now();
  const base = {
    id,
    actor,
    issuedAt,
    origin: "automation",
    expectedSnapshotVersion: session.activeSnapshot.index
  };
  const round = session.activeSnapshot.hand.bettingRounds.at(-1);
  const computation = round ? deriveRoundComputation(round) : void 0;
  const currentContribution = computation?.contributions.get(actor) ?? 0;
  const currentHighest = computation?.highestContribution ?? 0;
  switch (option.type) {
    case "fold":
      return { ...base, requested: { type: "fold" } };
    case "check":
      return { ...base, requested: { type: "check" } };
    case "call":
      return {
        ...base,
        requested: { type: "call", amount: option.amount }
      };
    case "bet": {
      const wager = option.min;
      return {
        ...base,
        requested: { type: "bet", amount: wager }
      };
    }
    case "raise": {
      const amount = option.min;
      const to = currentContribution + amount;
      return {
        ...base,
        requested: { type: "raise", amount, to }
      };
    }
    case "all-in": {
      const targetTotal = Math.max(option.amount, currentContribution);
      const amount = Math.max(0, targetTotal - currentContribution);
      const newTotal = currentContribution + amount;
      const from = currentHighest === 0 ? "bet" : newTotal > currentHighest ? "raise" : "call";
      return {
        ...base,
        requested: {
          type: "all-in",
          amount,
          from
        }
      };
    }
    default:
      return { ...base, requested: { type: "fold" } };
  }
}
function finalizeIntent(intent, session, decision) {
  const id = intent.id ?? `${decision.actor ?? "actor"}-${session.events.length}`;
  return {
    ...intent,
    id,
    origin: intent.origin ?? "automation",
    issuedAt: intent.issuedAt ?? Date.now(),
    expectedSnapshotVersion: intent.expectedSnapshotVersion ?? session.activeSnapshot.index
  };
}
function countActivePlayers(session) {
  return session.activeSnapshot.seating.seats.reduce((total, seat) => {
    if (seat.status === "occupied" && seat.occupant) {
      return total + 1;
    }
    return total;
  }, 0);
}
function weightForOption(option, activePlayers) {
  const playerFactor = Math.max(0, activePlayers - 2);
  const passiveBoost = 1 + playerFactor * 0.5;
  const aggressivePenalty = 1 + playerFactor * 0.35;
  const shovePenalty = 1 + playerFactor * 0.6;
  switch (option.type) {
    case "fold":
    case "check":
    case "call":
      return passiveBoost;
    case "bet":
    case "raise":
      return Math.max(0.05, 1 / aggressivePenalty);
    case "all-in":
      return Math.max(0.05, 1 / shovePenalty);
    default:
      return 1;
  }
}
function selectBiasedOption(decision, session, rng) {
  const available = decision.availableActions.filter(
    (option) => !option.disabled
  );
  if (available.length === 0) {
    return void 0;
  }
  const activePlayers = countActivePlayers(session);
  const weights = available.map(
    (option) => weightForOption(option, activePlayers)
  );
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  if (totalWeight <= 0) {
    return available[0];
  }
  let threshold = rng() * totalWeight;
  for (let index = 0; index < available.length; index += 1) {
    const option = available[index];
    const weight = weights[index];
    threshold -= weight;
    if (threshold <= 0) {
      return option;
    }
  }
  return available[available.length - 1];
}

// src/simulation/random-state-blind-utils.ts
function isCallOption(option) {
  return option.type === "call" && typeof option.amount === "number";
}
function findCurrentBettingRound(snapshot) {
  const stage = snapshot.hand.stage;
  for (let index = snapshot.hand.bettingRounds.length - 1; index >= 0; index -= 1) {
    const round = snapshot.hand.bettingRounds[index];
    if (!round) {
      continue;
    }
    if (round.stage === stage) {
      return round;
    }
  }
  return null;
}
function resolvePostedBlindAmount(snapshot, actor) {
  if (snapshot.hand.stage !== "preflop") {
    return 0;
  }
  const { smallBlind, bigBlind, straddles } = snapshot.hand.blinds;
  const commitments = [smallBlind, bigBlind, ...straddles ?? []];
  for (const commitment of commitments) {
    if (commitment.playerId === actor && !commitment.isDead && typeof commitment.amount === "number") {
      return commitment.amount;
    }
  }
  return 0;
}
function normalizeCallOptionForDisplay(option, postedAmount) {
  if (!isCallOption(option) || postedAmount <= 0) {
    return option;
  }
  const adjusted = Math.max(0, option.amount - postedAmount);
  if (adjusted === option.amount) {
    return option;
  }
  return { ...option, amount: adjusted };
}
function normalizeCallOptionForApi(option, snapshot, actor) {
  if (!isCallOption(option)) {
    return option;
  }
  const currentRound = findCurrentBettingRound(snapshot);
  const highestBet = currentRound?.highestBet ?? 0;
  if (highestBet > 0 && option.amount >= highestBet) {
    return option;
  }
  const posted = resolvePostedBlindAmount(snapshot, actor);
  if (posted <= 0) {
    return option;
  }
  const adjusted = option.amount + posted;
  if (adjusted === option.amount) {
    return option;
  }
  return { ...option, amount: adjusted };
}

// src/simulation/random-state-defaults.ts
var DEFAULT_RANDOM_STATE_CONFIG = {
  tableVariant: "texas-holdem",
  bettingStructure: "no-limit",
  maxSeats: 6,
  startingStack: 100,
  blindSchedule: [{ level: 1, smallBlind: 1, bigBlind: 2 }],
  antePolicy: void 0,
  personaPolicy: { defaultStyle: "balanced" },
  ruleSet: {
    streets: ["preflop", "flop", "turn", "river", "showdown"],
    postingOrder: ["small-blind", "big-blind"],
    minRaisePolicy: "double-last-bet",
    showdownOrdering: "high-card",
    cardDistribution: {
      holeCardsPerPlayer: 2,
      burnPerStreet: [1, 1, 1],
      communityReveal: [0, 3, 1, 1]
    }
  },
  evaluationPolicy: {
    engine: "lookup-table",
    evaluatorId: "default",
    supportsHiLo: false,
    cacheSize: 1024
  },
  simulationPolicy: void 0,
  autoAdvance: true
};
var DEFAULT_RANDOM_STATE_SEATS = [
  { playerId: "alice", seatIndex: 0, stack: 100 },
  { playerId: "bob", seatIndex: 1, stack: 100 },
  { playerId: "carol", seatIndex: 2, stack: 100 },
  { playerId: "dave", seatIndex: 3, stack: 100 },
  { playerId: "erin", seatIndex: 4, stack: 100 },
  { playerId: "frank", seatIndex: 5, stack: 100 }
];

// src/simulation/random-state-generator.ts
var DEFAULT_RANDOM_STATE_STEPS = { min: 1, max: 6 };
var DEFAULT_INTENT_POLICY = async (decision, session, rng) => {
  if (!decision.actor) {
    return null;
  }
  const choice = selectBiasedOption(decision, session, rng);
  if (!choice) {
    return null;
  }
  return createIntentFromOption(decision.actor, choice, session);
};
async function generateRandomState(options = {}) {
  const config = options.config ?? DEFAULT_RANDOM_STATE_CONFIG;
  const seats = options.seats ?? DEFAULT_RANDOM_STATE_SEATS;
  const rng = options.random ?? Math.random;
  const policy = options.intentPolicy ?? DEFAULT_INTENT_POLICY;
  const targetSteps = resolveStepTarget(options.steps, rng);
  const manager = SessionManager.create(config, seats, {
    ...options.managerOptions,
    deck: options.managerOptions?.deck ?? createShuffledDeck(rng)
  });
  const applied = await applyRandomTransitions(
    manager,
    targetSteps,
    policy,
    rng
  );
  return createSummary(manager, applied);
}
async function advanceRandomState(state, options = {}) {
  const rng = options.random ?? Math.random;
  const policy = options.intentPolicy ?? DEFAULT_INTENT_POLICY;
  const targetSteps = resolveStepTarget(options.steps, rng);
  const manager = resumeManager(state, options.resumeOptions);
  const applied = await applyRandomTransitions(
    manager,
    targetSteps,
    policy,
    rng
  );
  return createSummary(manager, applied);
}
async function applyOptionToState(state, actor, option, options = {}) {
  const manager = resumeManager(state, options.resumeOptions);
  const decision = selectDecisionContext(manager.session);
  if (!decision.actor || decision.actor !== actor) {
    throw new Error("The provided actor is not the current decision maker.");
  }
  const normalizedOption = normalizeCallOptionForApi(
    option,
    manager.session.activeSnapshot,
    actor
  );
  const legal = findMatchingOption(normalizedOption, decision.availableActions);
  if (!legal || legal.disabled) {
    throw new Error("The provided option is not legal for the current actor.");
  }
  const intent = createIntentFromOption(actor, legal, manager.session);
  const prepared = finalizeIntent(intent, manager.session, decision);
  await manager.applyIntent(prepared);
  return createSummary(manager, 1);
}
function resumeManager(state, options) {
  return SessionManager.resume(
    {
      sessionId: state.id,
      config: state.config,
      runtimeContext: state.runtimeContext,
      initialSnapshot: state.initialSnapshot,
      events: state.events,
      metrics: state.metrics,
      channels: state.channels,
      hooks: {}
    },
    options
  );
}
async function applyRandomTransitions(manager, steps, policy, rng) {
  let applied = 0;
  while (applied < steps) {
    const decision = selectDecisionContext(manager.session);
    if (!decision.actor) {
      break;
    }
    const candidate = await policy(decision, manager.session, rng);
    if (!candidate) {
      break;
    }
    const intent = finalizeIntent(candidate, manager.session, decision);
    await manager.applyIntent(intent);
    applied += 1;
  }
  return applied;
}
function createSummary(manager, appliedSteps) {
  const session = ensureHoleCards(manager.session);
  const decision = selectDecisionContext(session);
  const normalizedDecision = normalizeDecisionForBlinds(
    decision,
    session.activeSnapshot
  );
  return {
    session: serializeSession(session, manager.eventLog),
    decision: normalizedDecision,
    stepsApplied: appliedSteps
  };
}
function normalizeDecisionForBlinds(decision, snapshot) {
  if (!decision.actor) {
    return decision;
  }
  const posted = resolvePostedBlindAmount(snapshot, decision.actor);
  if (posted <= 0 || decision.availableActions.length === 0) {
    return decision;
  }
  const adjustedActions = decision.availableActions.map(
    (action) => normalizeCallOptionForDisplay(action, posted)
  );
  return {
    ...decision,
    availableActions: adjustedActions
  };
}
function createShuffledDeck(random) {
  const deck = createStandardDeck();
  shuffleInPlace(deck, random);
  return deck;
}
function createStandardDeck() {
  const ranks = [
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "T",
    "J",
    "Q",
    "K",
    "A"
  ];
  const suits = ["c", "d", "h", "s"];
  const deck = [];
  for (const suit of suits) {
    for (const rank of ranks) {
      deck.push(`${rank}${suit}`);
    }
  }
  return deck;
}
function shuffleInPlace(values, random) {
  for (let index = values.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    const current = values[index];
    const candidate = values[swapIndex];
    if (current === void 0 || candidate === void 0) {
      continue;
    }
    values[index] = candidate;
    values[swapIndex] = current;
  }
}
function serializeSession(session, events) {
  return {
    id: session.id,
    config: session.config,
    runtimeContext: session.runtimeContext,
    initialSnapshot: toSnapshotEnvelope(session.initialSnapshot),
    activeSnapshot: session.activeSnapshot,
    metrics: session.metrics,
    channels: session.channels,
    events
  };
}
function resolveStepTarget(range, rng) {
  const min = Math.max(
    0,
    Math.floor(range?.min ?? DEFAULT_RANDOM_STATE_STEPS.min ?? 0)
  );
  const resolvedMax = range?.max ?? DEFAULT_RANDOM_STATE_STEPS.max ?? min;
  const max = Math.max(min, Math.floor(resolvedMax));
  if (max === min) {
    return max;
  }
  const span = max - min + 1;
  return min + Math.floor(rng() * span);
}
function findMatchingOption(requested, available) {
  return available.find((candidate) => isSameOption(candidate, requested));
}
function isSameOption(a, b) {
  if (a.type !== b.type) {
    return false;
  }
  switch (a.type) {
    case "fold":
    case "check":
      return true;
    case "call":
      return a.amount === b.amount;
    case "bet":
    case "raise":
      return a.min === b.min && a.max === b.max && a.increment === b.increment;
    case "all-in":
      return a.amount === b.amount;
    default:
      return false;
  }
}
function ensureHoleCards(session) {
  const perPlayer = session.config.ruleSet.cardDistribution.holeCardsPerPlayer ?? 0;
  if (perPlayer <= 0) {
    return session;
  }
  const seats = session.activeSnapshot.seating.seats;
  if (seats.length === 0) {
    return session;
  }
  const order = resolveHoleCardOrder(
    seats,
    session.activeSnapshot.hand.buttonSeat
  );
  if (order.length === 0) {
    return session;
  }
  const needsDeal = order.some((playerId) => {
    const cards = session.activeSnapshot.cards.holeCards[playerId];
    return !cards || cards.length < perPlayer;
  });
  let working = session;
  if (needsDeal) {
    working = dealHoleCards(session, order).session;
  }
  const initialNeedsUpdate = order.some((playerId) => {
    const cards = working.initialSnapshot.cards.holeCards[playerId];
    return !cards || cards.length < perPlayer;
  });
  if (!needsDeal && !initialNeedsUpdate) {
    return working;
  }
  const snapshot = working.activeSnapshot;
  let initialSnapshot = working.initialSnapshot;
  if (initialNeedsUpdate) {
    const initialClone = cloneSnapshot(working.initialSnapshot);
    const cardsClone = cloneSnapshot(snapshot).cards;
    initialSnapshot = {
      ...initialClone,
      cards: cardsClone
    };
  }
  return {
    ...working,
    initialSnapshot
  };
}
function resolveHoleCardOrder(seats, buttonIndex) {
  if (seats.length === 0) {
    return [];
  }
  const order = [];
  let index = buttonIndex;
  for (let offset = 0; offset < seats.length; offset += 1) {
    index = (index + 1) % seats.length;
    const seat = seats[index];
    if (!seat || seat.status !== "occupied") {
      continue;
    }
    const occupant = seat.occupant;
    if (!occupant) {
      continue;
    }
    order.push(occupant.playerId);
  }
  return order;
}
function cloneSnapshot(snapshot) {
  if (typeof structuredClone === "function") {
    return structuredClone(snapshot);
  }
  return JSON.parse(JSON.stringify(snapshot));
}

// src/testing/random-state-headless-runner.ts
var PLAYER_COUNT_RANGE = {
  min: 2,
  max: DEFAULT_RANDOM_STATE_SEATS.length
};
async function runHeadlessRandomState(options = {}) {
  const random = options.random ?? Math.random;
  const providedSeats = options.seats?.length ? options.seats.map((seat, index) => ({
    ...seat,
    seatIndex: seat.seatIndex ?? index
  })) : void 0;
  const seatCount = clamp(
    providedSeats?.length ?? options.seatCount ?? PLAYER_COUNT_RANGE.max,
    PLAYER_COUNT_RANGE.min,
    PLAYER_COUNT_RANGE.max
  );
  const seats = providedSeats?.slice(0, seatCount) ?? buildSeatConfiguration(seatCount);
  const decisionMode = options.decisionMode ?? "policy";
  const stepRange = normalizeStepRange(options.stepRange);
  const maxSteps = Math.max(0, Math.floor(options.steps ?? 10));
  let summary = await generateRandomState({
    seats,
    random,
    managerOptions: options.runtimeContext ? { runtimeContext: options.runtimeContext } : void 0
  });
  const log = [{ kind: "generate", summary }];
  for (let index = 0; index < maxSteps; index += 1) {
    const { decision } = summary;
    const actionable = decision.availableActions.filter(
      (option) => !option.disabled
    );
    if (decision.actor && actionable.length > 0 && decisionMode !== "policy") {
      const option = selectOption(actionable, decisionMode, random);
      summary = await applyOptionToState(
        summary.session,
        decision.actor,
        option
      );
      log.push({
        kind: "apply",
        actor: decision.actor,
        option,
        availableOptions: actionable,
        summary
      });
      continue;
    }
    summary = await advanceRandomState(summary.session, {
      random,
      steps: stepRange
    });
    log.push({ kind: "advance", summary });
    if (summary.stepsApplied <= 0) {
      break;
    }
  }
  return { log, initial: log[0].summary, final: summary };
}
function selectOption(options, mode, random) {
  if (options.length === 0) {
    throw new Error("No options available for selection.");
  }
  if (mode === "first-legal") {
    return options[0];
  }
  const index = Math.floor(random() * options.length);
  return options[index] ?? options[0];
}
function buildSeatConfiguration(count) {
  return DEFAULT_RANDOM_STATE_SEATS.slice(0, count).map((seat, index) => ({
    ...seat,
    seatIndex: index
  }));
}
function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
function normalizeStepRange(stepRange) {
  if (!stepRange) {
    return { min: 1, max: 1 };
  }
  const min = Math.max(0, Math.floor(stepRange.min ?? 1));
  const max = Math.max(min, Math.floor(stepRange.max ?? min));
  return { min, max };
}
function createSeededRandom(seed) {
  let state = normalizeSeed(seed);
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}
function normalizeSeed(seed) {
  if (!Number.isFinite(seed)) {
    return 1234567890;
  }
  const normalized = Math.floor(Math.abs(seed)) % 4294967296;
  return normalized === 0 ? 1234567890 : normalized;
}

export { DEFAULT_RANDOM_STATE_CONFIG, DEFAULT_RANDOM_STATE_SEATS, SessionManager, advanceRandomState, applyOptionToState, assertLivePlay, assertReplayTimeline, assertRuntimeModes, assertScenarioInteractive, assertScenarioPlayback, assertSimulationControl, attachDispatchBus, createCallbackSink, createConsoleSink, createInMemoryBufferSink, createIntentFromOption, createRuntimeDispatchBus, createRuntimeDispatchMetadata, createRuntimeModeViolation, createSeededRandom, createSessionStore, createTableSnapshot, createTestLogger, createTurnIntent, finalizeIntent, generateRandomState, invokeEngineHooks, invokeHooks, normalizeCallOptionForApi, normalizeCallOptionForDisplay, resolvePostedBlindAmount, runHeadlessRandomState, selectBiasedOption, settlePots, updateSessionMetrics, validateIntent };
export { evaluateShowdown, applyAutomaticPayout };

//# sourceMappingURL=chunk-THHXHHCW.js.map
//# sourceMappingURL=chunk-THHXHHCW.js.map