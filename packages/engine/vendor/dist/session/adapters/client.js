import { selectHandSummary, selectDecisionContext, selectTableView } from '../../chunk-XXXP5TKL.js';
import '../../chunk-ENZA3NKL.js';
import { useMemo } from 'react';

var EMPTY_TIMELINE = [];
function deriveSessionView(session) {
  return {
    table: selectTableView(session),
    decision: selectDecisionContext(session),
    summary: selectHandSummary(session),
    runtime: session.runtimeContext
  };
}
function deriveScenarioTimeline(session) {
  const events = session.events;
  if (events.length === 0) {
    return [];
  }
  const pointer = resolveTimelinePointer(session.runtimeContext, events.length);
  const effectivePointer = pointer === null ? null : Math.min(pointer, events.length - 1);
  return events.map((event, index) => ({
    index,
    event,
    isCurrent: effectivePointer === null ? index === events.length - 1 : index === effectivePointer,
    isFuture: effectivePointer === null ? false : index > effectivePointer
  }));
}
function isInteractiveRuntime(session) {
  const context = session.runtimeContext;
  if (context.mode === "live") {
    return true;
  }
  if (context.mode === "scenario") {
    return !context.isCompleted && context.viewingIndex === null;
  }
  return false;
}
function useSessionView(session) {
  return useSessionMemo(session, null, deriveSessionView);
}
function useScenarioTimeline(session) {
  return useSessionMemo(session, EMPTY_TIMELINE, deriveScenarioTimeline);
}
function createClientSessionAdapter(session) {
  const view = session ? deriveSessionView(session) : null;
  return {
    view,
    timeline: session ? deriveScenarioTimeline(session) : [],
    interactive: session ? isInteractiveRuntime(session) : false
  };
}
function resolveTimelinePointer(context, eventCount) {
  switch (context.mode) {
    case "replay":
      return Math.min(Math.max(context.timelineIndex, 0), eventCount);
    case "scenario":
      return context.viewingIndex;
    default:
      return null;
  }
}
function resolveRuntimeSignature(context) {
  switch (context.mode) {
    case "replay":
      return [
        context.mode,
        context.timelineIndex,
        context.isPlaying,
        context.speed
      ].join(":");
    case "simulation":
      return [
        context.mode,
        context.simulationId,
        context.handsToRun,
        context.handsCompleted
      ].join(":");
    case "scenario":
      return [
        context.mode,
        context.scenarioId,
        context.isCompleted,
        context.viewingIndex
      ].join(":");
    case "live":
    default:
      return context.mode;
  }
}
function useSessionMemo(session, fallback, projector) {
  const snapshotIndex = session?.activeSnapshot.index;
  const runtimeSignature = session ? resolveRuntimeSignature(session.runtimeContext) : null;
  const eventCount = session?.events.length ?? 0;
  return useMemo(() => {
    if (!session) {
      return fallback;
    }
    return projector(session);
  }, [
    session,
    snapshotIndex,
    runtimeSignature,
    eventCount,
    fallback,
    projector
  ]);
}

export { createClientSessionAdapter, deriveScenarioTimeline, deriveSessionView, isInteractiveRuntime, useScenarioTimeline, useSessionView };
//# sourceMappingURL=client.js.map
//# sourceMappingURL=client.js.map