import { TableView, DecisionContextView, HandSummaryView, RuntimeContext, Session } from '../../types/index.js';
import { c as TurnEvent } from '../../events-PQ-v_wwG.js';

interface SessionViewModel {
    readonly table: TableView;
    readonly decision: DecisionContextView;
    readonly summary: HandSummaryView;
    readonly runtime: RuntimeContext;
}
interface ScenarioTimelineEntry {
    readonly index: number;
    readonly event: TurnEvent;
    readonly isCurrent: boolean;
    readonly isFuture: boolean;
}
declare function deriveSessionView(session: Session): SessionViewModel;
declare function deriveScenarioTimeline(session: Session): readonly ScenarioTimelineEntry[];
declare function isInteractiveRuntime(session: Session): boolean;
declare function useSessionView(session: Session | null): SessionViewModel | null;
declare function useScenarioTimeline(session: Session | null): readonly ScenarioTimelineEntry[];
interface ClientSessionAdapter {
    readonly view: SessionViewModel | null;
    readonly timeline: readonly ScenarioTimelineEntry[];
    readonly interactive: boolean;
}
declare function createClientSessionAdapter(session: Session | null): ClientSessionAdapter;

export { type ClientSessionAdapter, type ScenarioTimelineEntry, type SessionViewModel, createClientSessionAdapter, deriveScenarioTimeline, deriveSessionView, isInteractiveRuntime, useScenarioTimeline, useSessionView };
