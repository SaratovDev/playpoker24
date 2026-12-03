// src/format/formatters.ts
function formatOptionLabel(option) {
  switch (option.type) {
    case "fold":
      return "Fold";
    case "check":
      return "Check";
    case "call":
      return option.amount === 0 ? "Check" : `Call ${option.amount}`;
    case "bet":
      return `Bet ${option.min}`;
    case "raise":
      return `Raise ${option.min}`;
    case "all-in":
      return `All-in ${option.amount}`;
    default:
      return "Action";
  }
}
function formatCards(cards) {
  if (!cards || cards.length === 0) {
    return "\u2014";
  }
  return cards.join(" ");
}
function formatDeckSummary(cards) {
  if (cards.length === 0) {
    return "Empty";
  }
  if (cards.length <= 12) {
    return cards.join(" ");
  }
  const preview = cards.slice(0, 12).join(" ");
  return `${preview} \u2026 (${cards.length} cards)`;
}
function formatFrequency(value) {
  if (!Number.isFinite(value)) {
    return "\u2014";
  }
  const normalized = Math.min(Math.max(value, 0), 1);
  const percentage = normalized * 100;
  const decimals = percentage >= 10 ? 1 : 2;
  return `${percentage.toFixed(decimals)}%`;
}
function formatPlayerAction(action) {
  switch (action.type) {
    case "fold":
      return "folds";
    case "check":
      return "checks";
    case "call":
      return `calls ${action.amount}`;
    case "bet":
      return `${action.isAllIn ? "shoves" : "bets"} ${action.amount}`;
    case "raise": {
      const raiseTarget = action.to ? ` to ${action.to}` : "";
      return `${action.isAllIn ? "raises all-in" : "raises"} ${action.amount}${raiseTarget}`;
    }
    case "all-in":
      return `moves all-in (${action.from}) for ${action.amount}`;
    case "post-blind":
      return `posts ${action.blind} blind ${action.amount}`;
    case "post-ante":
      return `posts ante ${action.amount}`;
    case "timeout":
      return `times out (defaults to ${action.fallback})`;
    case "resume":
      return "resumes play";
    default:
      return "acts";
  }
}
function describeCardReveals(metadata, playerNameById) {
  if (!metadata) {
    return null;
  }
  const segments = [];
  metadata.community?.forEach((entry) => {
    segments.push(`${entry.stage}: ${formatCards(entry.cards)}`);
  });
  if (metadata.holeCards) {
    Object.entries(metadata.holeCards).forEach(([playerId, cards]) => {
      if (!cards || cards.length === 0) {
        return;
      }
      const name = playerNameById.get(playerId) ?? playerId;
      segments.push(`${name} shows ${formatCards(cards)}`);
    });
  }
  return segments.length > 0 ? segments.join(" \u2022 ") : null;
}
function formatTimelineTimestamp(timestamp) {
  if (typeof timestamp === "number" && Number.isFinite(timestamp)) {
    return new Date(timestamp).toLocaleTimeString(void 0, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }
  if (typeof timestamp === "string" && timestamp.length > 0) {
    return timestamp;
  }
  return null;
}
function buildTimelineEntries(events, playerNameById) {
  return events.map((envelope, index) => {
    const event = envelope.event;
    const actor = playerNameById.get(event.actor) ?? event.actor;
    const actionSummary = formatPlayerAction(event.action);
    const stageTransition = event.metadata?.nextHandStage ? `\u2192 ${event.metadata.nextHandStage}` : null;
    const revealSummary = describeCardReveals(
      event.metadata?.cardReveals,
      playerNameById
    );
    const timestampLabel = formatTimelineTimestamp(event.timestamp);
    const details = [
      `${actor} ${actionSummary}`,
      stageTransition ? `(${stageTransition})` : null,
      revealSummary ? `\u2022 ${revealSummary}` : null
    ].filter(Boolean).join(" ");
    return {
      id: event.id,
      label: `#${index + 1}`,
      timestamp: timestampLabel,
      details
    };
  });
}

export { buildTimelineEntries, describeCardReveals, formatCards, formatDeckSummary, formatFrequency, formatOptionLabel, formatPlayerAction, formatTimelineTimestamp };
//# sourceMappingURL=index.js.map
//# sourceMappingURL=index.js.map