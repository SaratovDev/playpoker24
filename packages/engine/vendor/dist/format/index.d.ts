import { T as TurnEventEnvelope, C as CardRevealMetadata, a as Card, P as PlayerOption, b as PlayerAction } from '../events-PQ-v_wwG.js';

declare function formatOptionLabel(option: PlayerOption): string;
declare function formatCards(cards: readonly string[] | readonly [string, string, string] | null | undefined): string;
declare function formatDeckSummary(cards: readonly Card[]): string;
declare function formatFrequency(value: number): string;
declare function formatPlayerAction(action: PlayerAction): string;
declare function describeCardReveals(metadata: CardRevealMetadata | undefined, playerNameById: Map<string, string>): string | null;
declare function formatTimelineTimestamp(timestamp: unknown): string | null;
interface TimelineEntry {
    readonly id: string;
    readonly label: string;
    readonly timestamp: string | null;
    readonly details: string;
}
declare function buildTimelineEntries(events: readonly TurnEventEnvelope[], playerNameById: Map<string, string>): TimelineEntry[];

export { type TimelineEntry, buildTimelineEntries, describeCardReveals, formatCards, formatDeckSummary, formatFrequency, formatOptionLabel, formatPlayerAction, formatTimelineTimestamp };
