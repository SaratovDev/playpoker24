import type { FastifyInstance } from 'fastify';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../db/client';
import { handPlayers, hands, pokerTables, users } from '../db/schema';
import { authenticate, getAuth } from '../http/auth';
import { parseBody } from '../http/validation';

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  tableId: z.string().uuid().optional(),
  result: z.enum(['all', 'win', 'lose']).default('all'),
});

const HandParams = z.object({ handId: z.string().uuid() });

const RANK_LABEL: Record<string, string> = {
  'high-card': 'High card',
  pair: 'Pair',
  'two-pair': 'Two pair',
  'three-of-a-kind': 'Three of a kind',
  straight: 'Straight',
  flush: 'Flush',
  'full-house': 'Full house',
  'four-of-a-kind': 'Four of a kind',
  'straight-flush': 'Straight flush',
  'royal-flush': 'Royal flush',
};

/** Строка журнала: конверт движка вокруг события хода. */
interface StoredEvent {
  readonly event_index: number;
  readonly payload?: {
    readonly event?: {
      readonly actor?: string;
      readonly action?: { readonly type?: string; readonly amount?: number };
      readonly contribution?: number;
    };
  };
}

/**
 * История рук игрока.
 *
 * Список и разбор одной руки. Чужие карманные карты показываем только тем,
 * кто действительно вскрылся: иначе история стала бы способом подсмотреть.
 */
export async function handRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/hands', { preHandler: authenticate }, async (request) => {
    const query = parseBody(ListQuery, request.query);
    const { user } = getAuth(request);
    const db = await getDb();

    const filters = [eq(handPlayers.userId, user.id)];
    if (query.tableId) filters.push(eq(hands.tableId, query.tableId));
    if (query.result === 'win') filters.push(sql`${handPlayers.net} > 0`);
    if (query.result === 'lose') filters.push(sql`${handPlayers.net} < 0`);

    const rows = await db
      .select({
        handId: hands.id,
        handNumber: hands.handNumber,
        tableName: pokerTables.name,
        smallBlind: pokerTables.smallBlind,
        bigBlind: pokerTables.bigBlind,
        startedAt: hands.startedAt,
        pot: hands.pot,
        rake: hands.rake,
        board: hands.board,
        net: handPlayers.net,
        holeCards: handPlayers.holeCards,
        seatIndex: handPlayers.seatIndex,
      })
      .from(handPlayers)
      .innerJoin(hands, eq(handPlayers.handId, hands.id))
      .innerJoin(pokerTables, eq(hands.tableId, pokerTables.id))
      .where(and(...filters))
      .orderBy(desc(hands.startedAt))
      .limit(query.limit)
      .offset(query.offset);

    const [totals] = await db
      .select({
        count: sql<number>`count(*)::int`,
        net: sql<number>`coalesce(sum(${handPlayers.net}), 0)::int`,
        wins: sql<number>`coalesce(sum(case when ${handPlayers.net} > 0 then 1 else 0 end), 0)::int`,
        losses: sql<number>`coalesce(sum(case when ${handPlayers.net} < 0 then 1 else 0 end), 0)::int`,
      })
      .from(handPlayers)
      .where(eq(handPlayers.userId, user.id));

    const [biggest] = await db
      .select({
        pot: sql<number>`coalesce(max(${hands.pot}), 0)::int`,
        rake: sql<number>`coalesce(sum(${hands.rake}), 0)::int`,
      })
      .from(handPlayers)
      .innerJoin(hands, eq(handPlayers.handId, hands.id))
      .where(eq(handPlayers.userId, user.id));

    return {
      hands: rows.map((row) => ({
        id: row.handId,
        handNumber: row.handNumber,
        tableName: row.tableName,
        smallBlind: row.smallBlind,
        bigBlind: row.bigBlind,
        startedAt: row.startedAt,
        pot: row.pot,
        rake: row.rake,
        board: row.board,
        net: row.net,
        holeCards: row.holeCards,
      })),
      stats: {
        hands: totals?.count ?? 0,
        net: totals?.net ?? 0,
        wins: totals?.wins ?? 0,
        losses: totals?.losses ?? 0,
        biggestPot: biggest?.pot ?? 0,
        totalRake: biggest?.rake ?? 0,
      },
      paging: { limit: query.limit, offset: query.offset },
    };
  });

  app.get('/api/hands/:handId', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(HandParams, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const [hand] = await db
      .select({
        id: hands.id,
        handNumber: hands.handNumber,
        tableName: pokerTables.name,
        smallBlind: pokerTables.smallBlind,
        bigBlind: pokerTables.bigBlind,
        startedAt: hands.startedAt,
        endedAt: hands.endedAt,
        pot: hands.pot,
        rake: hands.rake,
        board: hands.board,
      })
      .from(hands)
      .innerJoin(pokerTables, eq(hands.tableId, pokerTables.id))
      .where(eq(hands.id, params.handId))
      .limit(1);

    if (!hand) {
      return reply.code(404).send({ error: 'not_found', message: 'Рука не найдена' });
    }

    const participants = await db
      .select({
        userId: handPlayers.userId,
        nickname: users.nickname,
        seatIndex: handPlayers.seatIndex,
        net: handPlayers.net,
        holeCards: handPlayers.holeCards,
        revealed: handPlayers.revealed,
      })
      .from(handPlayers)
      .innerJoin(users, eq(handPlayers.userId, users.id))
      .where(eq(handPlayers.handId, params.handId));

    const mine = participants.find((entry) => entry.userId === user.id);
    if (!mine) {
      return reply.code(403).send({ error: 'forbidden', message: 'Вы не участвовали в этой руке' });
    }

    // Чужие карты — только если соперник вскрылся.
    const players = participants
      .map((entry) => ({
        userId: entry.userId,
        nickname: entry.nickname,
        seatIndex: entry.seatIndex,
        net: entry.net,
        isSelf: entry.userId === user.id,
        holeCards: entry.userId === user.id || entry.revealed ? entry.holeCards : null,
        revealed: entry.revealed,
      }))
      .sort((a, b) => a.seatIndex - b.seatIndex);

    const events = await db.execute(
      sql`select event_index, payload from hand_events where hand_id = ${params.handId} order by event_index`,
    );

    return {
      hand: {
        id: hand.id,
        handNumber: hand.handNumber,
        tableName: hand.tableName,
        smallBlind: hand.smallBlind,
        bigBlind: hand.bigBlind,
        startedAt: hand.startedAt,
        endedAt: hand.endedAt,
        pot: hand.pot,
        rake: hand.rake,
        board: hand.board,
      },
      players,
      myNet: mine.net,
      actions: (events.rows as unknown as StoredEvent[]).map((row) => ({
        index: row.event_index,
        actor: row.payload?.event?.actor ?? null,
        type: row.payload?.event?.action?.type ?? null,
        amount: row.payload?.event?.action?.amount ?? null,
        contribution: row.payload?.event?.contribution ?? null,
      })),
      rankLabels: RANK_LABEL,
    };
  });
}
