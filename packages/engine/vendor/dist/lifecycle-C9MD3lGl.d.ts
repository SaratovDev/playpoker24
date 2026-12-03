import { U as UUID, d as Timestamp, a as Card, e as PlayerId, f as PersonaProfile, S as SeatStatus, g as CardLedger, H as HandStage, c as TurnEvent, h as TableSnapshot, i as Seat } from './events-PQ-v_wwG.js';
import { RuntimeContext, SessionChannels, EngineHooks, Session, SessionConfig } from './types/index.js';

interface SeatBootstrapConfig {
    readonly playerId: PlayerId;
    readonly stack: number;
    readonly displayName?: string;
    readonly avatarUrl?: string;
    readonly personaId?: string;
    readonly seatIndex?: number;
    readonly status?: SeatStatus;
    readonly rebuyTokens?: number;
}
interface SessionBootstrapOptions {
    readonly sessionId?: UUID;
    readonly runtimeContext?: RuntimeContext;
    readonly timestamp?: Timestamp;
    readonly buttonIndex?: number;
    readonly perTurnMs?: number;
    readonly deck?: readonly Card[];
    readonly deckSeed?: string;
    readonly personaSubstitutions?: Record<PlayerId, PersonaProfile['style']>;
    readonly channels?: Partial<SessionChannels>;
    readonly hooks?: EngineHooks;
}
interface DealResult {
    readonly session: Session;
    readonly dealtCards: readonly Card[];
}
interface HandResetOptions {
    readonly deck?: readonly Card[];
    readonly deckSeed?: string;
    readonly timestamp?: Timestamp;
}
declare function bootstrapSession(config: SessionConfig, seatsConfig: readonly SeatBootstrapConfig[], options?: SessionBootstrapOptions): Session;
declare function applyTurnEvent(session: Session, event: TurnEvent): Session;
declare function replayEvents(initialSnapshot: TableSnapshot, events: readonly TurnEvent[]): TableSnapshot;
type SeatTransitionOptions = {
    readonly occupant?: Seat['occupant'];
    readonly stack?: number;
    readonly rebuyTokens?: number;
} | Seat['occupant'];
declare function transitionSeat(session: Session, seatIndex: number, status: SeatStatus, options?: SeatTransitionOptions): Session;
declare function dealHoleCards(session: Session, playerOrder: readonly PlayerId[]): DealResult;
declare function recoverMisdeal(session: Session, dealt: readonly Card[]): Session;
type CommunityStage = Extract<HandStage, 'flop' | 'turn' | 'river'>;
interface CommunityDistributionParams {
    readonly ledger: CardLedger;
    readonly config: SessionConfig;
    readonly stage: CommunityStage;
    readonly timestamp: Timestamp;
    readonly expectedCards?: readonly Card[];
    readonly revealReason?: 'deal' | 'burn' | 'expose' | 'rollback';
}
interface CommunityDistributionResult {
    readonly ledger: CardLedger;
    readonly revealedCards: readonly Card[];
}
declare function resolveDistributionCounts(config: SessionConfig, stage: CommunityStage): {
    burn: number;
    reveal: number;
};
declare function applyCommunityDistribution(params: CommunityDistributionParams): CommunityDistributionResult;
declare function revealCommunityCards(session: Session, stage: Extract<HandStage, 'flop' | 'turn' | 'river'>, cardsToExpose: readonly Card[], timestamp: Timestamp, reason?: 'deal' | 'burn' | 'expose' | 'rollback'): Session;
declare function muckHand(session: Session, playerId: PlayerId): Session;
declare function completeHand(session: Session, options?: HandResetOptions): Session;

export { type DealResult as D, type HandResetOptions as H, type SessionBootstrapOptions as S, type SeatBootstrapConfig as a, applyCommunityDistribution as b, applyTurnEvent as c, bootstrapSession as d, completeHand as e, dealHoleCards as f, replayEvents as g, resolveDistributionCounts as h, revealCommunityCards as i, muckHand as m, recoverMisdeal as r, transitionSeat as t };
