// src/core/utils/snapshot.ts
function findSeatByPlayerId(seating, playerId) {
  for (const seat of seating.seats) {
    if (seat.occupant?.playerId === playerId) {
      return { seat, index: seat.index };
    }
  }
  return void 0;
}
function calculateRoundContributions(round) {
  const result = /* @__PURE__ */ new Map();
  for (const turn of round.turns) {
    const previous = result.get(turn.actor) ?? 0;
    result.set(turn.actor, previous + turn.contribution);
  }
  return result;
}
function calculateHandContributions(ledger) {
  const result = /* @__PURE__ */ new Map();
  aggregateBucket(result, ledger.main);
  for (const bucket of ledger.sides) {
    aggregateBucket(result, bucket);
  }
  return result;
}
function aggregateBucket(target, bucket) {
  for (const [playerId, amount] of Object.entries(bucket.contributions)) {
    const running = target.get(playerId) ?? 0;
    target.set(playerId, running + amount);
  }
}
function collectFoldedPlayers(hand) {
  const folded = /* @__PURE__ */ new Set();
  for (const round of hand.bettingRounds) {
    for (const turn of round.turns) {
      if (turn.action.type === "fold") {
        folded.add(turn.actor);
      }
      if (turn.action.type === "timeout" && turn.action.fallback === "fold") {
        folded.add(turn.actor);
      }
    }
  }
  return folded;
}
function collectAllInPlayers(snapshot, recentEvent) {
  const allIn = /* @__PURE__ */ new Set();
  for (const seat of snapshot.seating.seats) {
    if (seat.occupant && seat.stack === 0) {
      allIn.add(seat.occupant.playerId);
    }
  }
  if (recentEvent) {
    const { action, stackAfter } = recentEvent;
    if (stackAfter === 0) {
      allIn.add(recentEvent.actor);
    }
    if (action.type === "all-in") {
      allIn.add(recentEvent.actor);
    }
    if ((action.type === "call" || action.type === "bet" || action.type === "raise") && Boolean(action.isAllIn)) {
      allIn.add(recentEvent.actor);
    }
  }
  return allIn;
}
function sumPotAmounts(ledger) {
  let total = ledger.main.amount + ledger.rake;
  for (const side of ledger.sides) {
    total += side.amount;
  }
  return total;
}
function deriveTurnOrderActors(round, seating) {
  const actorBySeat = /* @__PURE__ */ new Map();
  for (const seat of seating.seats) {
    if (seat.occupant) {
      actorBySeat.set(seat.index, seat.occupant.playerId);
    }
  }
  return round.turnOrder.map((seatIndex) => actorBySeat.get(seatIndex)).filter((playerId) => Boolean(playerId));
}

// src/core/intent/round-context.ts
function deriveRoundComputation(round) {
  const contributions = calculateRoundContributions(round);
  const metrics = analyzeTurns(round.turns);
  const highestContribution = Math.max(
    round.highestBet,
    metrics.highestContribution
  );
  return {
    round,
    contributions,
    highestContribution,
    lastAggressiveRaise: metrics.lastAggressiveRaise,
    raisesThisRound: metrics.raisesThisRound,
    lastActedHighestContribution: metrics.lastActedHighestContribution
  };
}
function analyzeTurns(turns) {
  let runningRaiseSize = 0;
  let highestContribution = 0;
  const contributions = /* @__PURE__ */ new Map();
  const lastActedHighestContribution = /* @__PURE__ */ new Map();
  let raisesThisRound = 0;
  for (const turn of turns) {
    const prior = contributions.get(turn.actor) ?? 0;
    const updated = prior + turn.contribution;
    contributions.set(turn.actor, updated);
    const isBlindPost = turn.action.type === "post-blind" || turn.action.type === "post-ante";
    const isRaiseAction = turn.action.type === "bet" || turn.action.type === "raise" || turn.action.type === "all-in" && (turn.action.from === "bet" || turn.action.from === "raise");
    const increased = updated > highestContribution;
    if (increased) {
      const delta = updated - highestContribution;
      highestContribution = updated;
      if (!isBlindPost && delta >= runningRaiseSize) {
        runningRaiseSize = delta;
      }
    }
    if (!isBlindPost && isRaiseAction && increased) {
      raisesThisRound += 1;
    }
    if (!isBlindPost && turn.action.type !== "resume") {
      lastActedHighestContribution.set(turn.actor, highestContribution);
    }
  }
  return {
    lastAggressiveRaise: runningRaiseSize,
    highestContribution,
    raisesThisRound,
    lastActedHighestContribution
  };
}

// src/core/intent/types.ts
function buildStandardOptions(configs) {
  const { canFold, canCheck, callAmount, callAvailable, betWindow } = configs;
  const options = [];
  if (canFold) {
    options.push({ type: "fold" });
  }
  if (canCheck) {
    options.push({ type: "check" });
  }
  if (callAvailable) {
    options.push({ type: "call", amount: callAmount });
  }
  if (betWindow) {
    if (betWindow.mode === "bet") {
      options.push({
        type: "bet",
        min: betWindow.min,
        max: betWindow.max,
        increment: betWindow.increment
      });
    } else {
      options.push({
        type: "raise",
        min: betWindow.min,
        max: betWindow.max,
        increment: betWindow.increment
      });
    }
  }
  if (configs.allInAmount) {
    options.push({ type: "all-in", amount: configs.allInAmount });
  }
  return options;
}

// src/core/intent/policy-utils.ts
function resolveMinRaisePolicy(structure, ruleSet) {
  if (ruleSet?.minRaisePolicy) {
    return ruleSet.minRaisePolicy;
  }
  return structure === "fixed-limit" ? "fixed-increment" : "double-last-bet";
}
function resolveMaxRaisePolicy(structure, ruleSet) {
  if (ruleSet?.maxRaisePolicy) {
    return ruleSet.maxRaisePolicy;
  }
  return structure === "pot-limit" ? "pot" : "all-in";
}

// src/core/intent/legal-options.ts
function determineLegalOptions(input) {
  const { config, context } = input;
  const {
    callAmount,
    highestContribution,
    lastRaiseSize,
    playerContribution,
    remainingStack,
    totalPot,
    raisesThisRound = 0,
    lastActedHighestContribution
  } = context;
  const minPolicy = resolveMinRaisePolicy(
    config.bettingStructure,
    config.ruleSet
  );
  const maxPolicy = resolveMaxRaisePolicy(
    config.bettingStructure,
    config.ruleSet
  );
  const baseIncrement = Math.max(
    config.minRaiseIncrement ?? config.bigBlind,
    1
  );
  const effectiveStack = playerContribution + remainingStack;
  const callableAmount = Math.min(callAmount, remainingStack);
  const allInTo = playerContribution + remainingStack;
  const canCheck = callAmount === 0;
  const canFold = true;
  const callAvailable = callAmount > 0 && remainingStack >= callAmount;
  const minimumRaiseSize = resolveMinimumRaiseSize({
    minPolicy,
    baseIncrement,
    lastRaiseSize
  });
  const reopenAllowed = lastActedHighestContribution === void 0 || highestContribution - lastActedHighestContribution >= minimumRaiseSize;
  const raisesRemaining = resolveRaisesRemaining(
    config.maxRaisesPerRound,
    raisesThisRound
  );
  const limitResult = minPolicy === "fixed-increment" ? deriveFixedLimitWindow({
    highestContribution,
    baseIncrement,
    effectiveStack,
    raisesRemaining
  }) : void 0;
  const rawMinRaiseTo = limitResult?.minRaiseTo ?? deriveMinRaiseTarget({
    highestContribution,
    minimumRaiseSize,
    baseIncrement,
    bigBlind: config.bigBlind
  });
  let minRaiseTo = rawMinRaiseTo;
  if (minRaiseTo > effectiveStack) {
    minRaiseTo = effectiveStack;
  }
  const rawMaxRaiseTo = limitResult?.maxRaiseTo ?? deriveMaxRaiseTo({
    maxPolicy,
    callAmount,
    playerContribution,
    remainingStack,
    totalPot
  });
  let maxRaiseTo = Math.min(rawMaxRaiseTo, effectiveStack);
  maxRaiseTo = Math.max(maxRaiseTo, minRaiseTo);
  const structureAllowsGenericWindow = config.bettingStructure !== "fixed-limit";
  const policyAllowsGenericWindow = structureAllowsGenericWindow && minPolicy !== "fixed-increment";
  const hasRaiseCapacity = maxRaiseTo > highestContribution;
  const minAffordable = minRaiseTo <= effectiveStack;
  const shouldDeriveGenericWindow = reopenAllowed && !limitResult?.window && raisesRemaining > 0 && policyAllowsGenericWindow && hasRaiseCapacity && minAffordable;
  const betWindow = reopenAllowed ? limitResult?.window ?? (shouldDeriveGenericWindow ? deriveBetWindow({
    highestContribution,
    minRaiseTo,
    maxRaiseTo,
    baseIncrement,
    callAmount
  }) : void 0) : void 0;
  const allInAvailable = remainingStack > 0 && (reopenAllowed || allInTo <= highestContribution);
  const configPayload = {
    canFold,
    canCheck,
    callAmount: callableAmount,
    callAvailable,
    betWindow,
    allInAmount: allInAvailable ? allInTo : void 0
  };
  return {
    options: buildStandardOptions(configPayload),
    minRaiseTo,
    maxRaiseTo
  };
}
function resolveRaisesRemaining(maxRaisesPerRound, raisesThisRound) {
  if (maxRaisesPerRound === void 0) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.max(maxRaisesPerRound - raisesThisRound, 0);
}
function deriveFixedLimitWindow(params) {
  const {
    highestContribution,
    baseIncrement,
    effectiveStack,
    raisesRemaining
  } = params;
  const increment = Math.max(baseIncrement, 1);
  if (raisesRemaining <= 0) {
    const target = highestContribution === 0 ? increment : highestContribution;
    return {
      minRaiseTo: target,
      maxRaiseTo: target,
      window: void 0
    };
  }
  const requiredContribution = highestContribution === 0 ? increment : highestContribution + increment;
  if (effectiveStack < requiredContribution) {
    return {
      minRaiseTo: requiredContribution,
      maxRaiseTo: requiredContribution,
      window: void 0
    };
  }
  const window = highestContribution === 0 ? {
    mode: "bet",
    min: requiredContribution,
    max: requiredContribution,
    increment
  } : {
    mode: "raise",
    min: requiredContribution,
    max: requiredContribution,
    increment
  };
  return {
    minRaiseTo: requiredContribution,
    maxRaiseTo: requiredContribution,
    window
  };
}
function resolveMinimumRaiseSize(params) {
  const { minPolicy, baseIncrement, lastRaiseSize } = params;
  if (minPolicy === "fixed-increment") {
    return baseIncrement;
  }
  return Math.max(lastRaiseSize || baseIncrement, baseIncrement);
}
function deriveMinRaiseTarget(params) {
  const { highestContribution, minimumRaiseSize, baseIncrement, bigBlind } = params;
  if (highestContribution === 0) {
    return Math.max(baseIncrement, bigBlind, minimumRaiseSize);
  }
  return highestContribution + minimumRaiseSize;
}
function deriveMaxRaiseTo(params) {
  const {
    maxPolicy,
    callAmount,
    playerContribution,
    remainingStack,
    totalPot
  } = params;
  const stackCap = playerContribution + remainingStack;
  if (maxPolicy === "pot") {
    const potCeiling = playerContribution + callAmount + totalPot + callAmount;
    return Math.min(potCeiling, stackCap);
  }
  return stackCap;
}
function deriveBetWindow(params) {
  const {
    highestContribution,
    minRaiseTo,
    maxRaiseTo,
    baseIncrement,
    callAmount
  } = params;
  if (maxRaiseTo <= highestContribution) {
    return void 0;
  }
  const increment = Math.max(baseIncrement, 1);
  if (highestContribution === 0) {
    const min2 = Math.max(minRaiseTo, increment);
    const max2 = maxRaiseTo - callAmount;
    if (max2 < min2) {
      return void 0;
    }
    return {
      mode: "bet",
      min: min2,
      max: max2,
      increment
    };
  }
  const min = Math.max(minRaiseTo, highestContribution + increment);
  const max = maxRaiseTo;
  if (max < min) {
    return void 0;
  }
  return {
    mode: "raise",
    min,
    max,
    increment
  };
}

// src/session/legal-options.ts
function createValidationConfig(snapshot, sessionConfig) {
  const blinds = snapshot.hand.blinds;
  const currentRound = snapshot.hand.bettingRounds.at(-1);
  const bettingStructure = sessionConfig?.bettingStructure ?? "no-limit";
  const baseBigBlind = blinds.bigBlind.amount;
  const minRaiseIncrement = deriveMinRaiseIncrement({
    bettingStructure,
    ruleSet: sessionConfig?.ruleSet,
    bigBlind: baseBigBlind,
    currentStage: currentRound?.stage ?? snapshot.hand.stage
  });
  return {
    bettingStructure,
    bigBlind: blinds.bigBlind.amount,
    smallBlind: blinds.smallBlind.amount,
    minRaiseIncrement,
    maxRaisesPerRound: deriveMaxRaisesPerRound({
      bettingStructure,
      ruleSet: sessionConfig?.ruleSet
    }),
    ruleSet: sessionConfig?.ruleSet
  };
}
function deriveLegalOptionsForActor(snapshot, actor, options = {}) {
  if (snapshot.hand.stage === "showdown" || snapshot.hand.stage === "settled") {
    return [];
  }
  if (!actor) {
    return [];
  }
  const round = snapshot.hand.bettingRounds.at(-1);
  if (!round) {
    return [];
  }
  const seatLookup = findSeatByPlayerId(snapshot.seating, actor);
  if (!seatLookup) {
    return [];
  }
    const computation = deriveRoundComputation(round);
const playerContribution = computation.contributions.get(actor) ?? 0;
  const callAmount = Math.max(
    0,
    computation.highestContribution - playerContribution
  );
  const foldedPlayers = collectFoldedPlayers(snapshot.hand);
  const pendingEliminations = new Set(snapshot.flags.pendingEliminations);
  const allInPlayers = collectAllInPlayers(snapshot);
  const opponents = snapshot.seating.seats.filter((seat) => {
    const occupant = seat.occupant;
    if (!occupant) {
      return false;
    }
    if (occupant.playerId === actor) {
      return false;
    }
    if (foldedPlayers.has(occupant.playerId)) {
      return false;
    }
    if (pendingEliminations.has(occupant.playerId)) {
      return false;
    }
    return true;
  });
  const hasOpponentWithChips = opponents.some((seat) => {
    const occupant = seat.occupant;
    if (!occupant) {
      return false;
    }
    if (allInPlayers.has(occupant.playerId)) {
      return false;
    }
    return seat.stack > 0;
  });
  if (opponents.length > 0 && !hasOpponentWithChips && callAmount === 0) {
    return [];
  }
  const totalPot = sumPotAmounts(snapshot.pots);
  const resolvedBettingStructure = options.overrides?.bettingStructure ?? options.sessionConfig?.bettingStructure ?? "no-limit";
  const resolvedRuleSet = options.overrides?.ruleSet ?? options.sessionConfig?.ruleSet;
  const resolvedSmallBlind = options.overrides?.smallBlind ?? snapshot.hand.blinds.smallBlind.amount;
  const resolvedBigBlind = options.overrides?.bigBlind ?? snapshot.hand.blinds.bigBlind.amount;
  const resolvedMinRaiseIncrement = options.overrides?.minRaiseIncrement ?? deriveMinRaiseIncrement({
    bettingStructure: resolvedBettingStructure,
    ruleSet: resolvedRuleSet,
    bigBlind: resolvedBigBlind,
    currentStage: round.stage
  });
  const resolvedMaxRaisesPerRound = options.overrides?.maxRaisesPerRound ?? deriveMaxRaisesPerRound({
    bettingStructure: resolvedBettingStructure,
    ruleSet: resolvedRuleSet
  });
  const config = {
    bettingStructure: resolvedBettingStructure,
    smallBlind: resolvedSmallBlind,
    bigBlind: resolvedBigBlind,
    minRaiseIncrement: resolvedMinRaiseIncrement,
    maxRaisesPerRound: resolvedMaxRaisesPerRound,
    ruleSet: resolvedRuleSet
  };
  const computed = determineLegalOptions({
    config,
    context: {
      callAmount,
      highestContribution: computation.highestContribution,
      lastRaiseSize: computation.lastAggressiveRaise,
      playerContribution,
      remainingStack: seatLookup.seat.stack,
      totalPot,
      raisesThisRound: computation.raisesThisRound,
      lastActedHighestContribution: computation.lastActedHighestContribution.get(actor)
    }
  });
  return computed.options;
}
function deriveMinRaiseIncrement(config) {
  const baseIncrement = Math.max(config.bigBlind, 1);
  const policy = resolveMinRaisePolicy(config.bettingStructure, config.ruleSet);
  if (policy !== "fixed-increment") {
    return baseIncrement;
  }
  const isLateStreet = config.currentStage === "turn" || config.currentStage === "river";
  return isLateStreet ? baseIncrement * 2 : baseIncrement;
}
function deriveMaxRaisesPerRound(config) {
  const minPolicy = resolveMinRaisePolicy(
    config.bettingStructure,
    config.ruleSet
  );
  if (minPolicy !== "fixed-increment") {
    return void 0;
  }
  const maxPolicy = resolveMaxRaisePolicy(
    config.bettingStructure,
    config.ruleSet
  );
  if (maxPolicy === "pot") {
    return void 0;
  }
  return 4;
}

export { buildStandardOptions, calculateHandContributions, calculateRoundContributions, collectAllInPlayers, collectFoldedPlayers, createValidationConfig, deriveLegalOptionsForActor, deriveRoundComputation, deriveTurnOrderActors, determineLegalOptions, findSeatByPlayerId, sumPotAmounts };
//# sourceMappingURL=chunk-ENZA3NKL.js.map
//# sourceMappingURL=chunk-ENZA3NKL.js.map