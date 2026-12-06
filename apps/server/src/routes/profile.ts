import { z } from 'zod';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { getDb } from '../db/client';
import { handPlayers, hands, ledgerEntries, pokerTables, users } from '../db/schema';
import { authenticate, getAuth } from '../http/auth';
import { parseBody } from '../http/validation';
import { getWallet } from '../services/wallet';

const NicknameParams = z.object({ nickname: z.string().trim().min(1).max(32) });

const HandsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const BANNERS = ['burgundy', 'crimson', 'emerald', 'royal', 'violet'] as const;

const ProfileUpdate = z.object({
  age: z.number().int().min(16).max(120).nullable().optional(),
  about: z.string().trim().max(400).nullable().optional(),
  bannerColor: z.enum(BANNERS).optional(),
});

type Staff = boolean;

function isStaff(role: string): Staff {
  return role === 'admin' || role === 'super_admin';
}

/** Ищет пользователя по нику без учёта регистра: `@Нагибатор` = `@нагибатор`. */
async function findUserByNickname(db: Awaited<ReturnType<typeof getDb>>, nickname: string) {
  const [row] = await db
    .select({
      id: users.id,
      nickname: users.nickname,
      role: users.role,
      status: users.status,
      age: users.age,
      about: users.about,
      bannerColor: users.bannerColor,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(sql`lower(${users.nickname}) = lower(${nickname})`)
    .limit(1);

  return row;
}

/**
 * Публичный профиль и своя страница настроек.
 *
 * Экономика (движение средств) отдаётся только админам: игроку — баланс,
 * руки и статистика, админу — ещё и журнал операций.
 */
export async function profileRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/profile/:nickname', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(NicknameParams, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const target = await findUserByNickname(db, params.nickname);
    if (!target) {
      return reply.code(404).send({ error: 'not_found', message: 'Игрок не найден' });
    }

    const [totals] = await db
      .select({
        count: sql<number>`count(*)::int`,
        net: sql<number>`coalesce(sum(${handPlayers.net}), 0)::int`,
        wins: sql<number>`coalesce(sum(case when ${handPlayers.net} > 0 then 1 else 0 end), 0)::int`,
      })
      .from(handPlayers)
      .where(eq(handPlayers.userId, target.id));

    const wallet = await getWallet(db, target.id);

    // Билеты — часть витрины профиля: по ним видно активность игрока.
    const ticketRows = await db.execute(sql`
      select coalesce(sum(amount), 0)::int as total
        from ticket_entries
       where user_id = ${target.id}
    `);
    const ticketList = (ticketRows as unknown as { rows?: Array<{ total: number }> }).rows;
    const tickets = Number(ticketList?.[0]?.total ?? 0);

    const self = user.id === target.id;

    return {
      profile: {
        nickname: target.nickname,
        role: target.role,
        status: target.status,
        age: target.age,
        about: target.about,
        bannerColor: target.bannerColor,
        createdAt: target.createdAt,
        balance: wallet.balance,
        tickets,
        stats: {
          hands: totals?.count ?? 0,
          net: totals?.net ?? 0,
          wins: totals?.wins ?? 0,
        },
        isSelf: self,
        canSeeEconomy: isStaff(user.role),
      },
    };
  });

  app.get('/api/profile/:nickname/hands', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(NicknameParams, request.params);
    const query = parseBody(HandsQuery, request.query);
    const db = await getDb();

    const target = await findUserByNickname(db, params.nickname);
    if (!target) {
      return reply.code(404).send({ error: 'not_found', message: 'Игрок не найден' });
    }

    const rows = await db
      .select({
        handId: hands.id,
        handNumber: hands.handNumber,
        tableName: pokerTables.name,
        bigBlind: pokerTables.bigBlind,
        startedAt: hands.startedAt,
        pot: hands.pot,
        board: hands.board,
        net: handPlayers.net,
        holeCards: handPlayers.holeCards,
        revealed: handPlayers.revealed,
      })
      .from(handPlayers)
      .innerJoin(hands, eq(handPlayers.handId, hands.id))
      .innerJoin(pokerTables, eq(hands.tableId, pokerTables.id))
      .where(eq(handPlayers.userId, target.id))
      .orderBy(desc(hands.startedAt))
      .limit(query.limit);

    return {
      hands: rows.map((row) => ({
        id: row.handId,
        handNumber: row.handNumber,
        tableName: row.tableName,
        bigBlind: row.bigBlind,
        startedAt: row.startedAt,
        pot: row.pot,
        board: row.board,
        net: row.net,
        // Чужие закрытые карты не отдаём: только вскрытые.
        holeCards: row.revealed ? row.holeCards : null,
      })),
    };
  });

  app.get('/api/profile/:nickname/ledger', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(NicknameParams, request.params);
    const { user } = getAuth(request);

    if (!isStaff(user.role)) {
      return reply.code(403).send({ error: 'forbidden', message: 'История экономики недоступна' });
    }

    const db = await getDb();
    const target = await findUserByNickname(db, params.nickname);
    if (!target) {
      return reply.code(404).send({ error: 'not_found', message: 'Игрок не найден' });
    }

    const entries = await db
      .select({
        id: ledgerEntries.id,
        amount: ledgerEntries.delta,
        balanceAfter: ledgerEntries.balanceAfter,
        reason: ledgerEntries.reason,
        note: ledgerEntries.note,
        createdAt: ledgerEntries.createdAt,
      })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.userId, target.id))
      .orderBy(desc(ledgerEntries.createdAt))
      .limit(100);

    return {
      entries: entries.map((entry) => ({
        id: entry.id,
        amount: entry.amount,
        balanceAfter: entry.balanceAfter,
        reason: entry.reason,
        note: entry.note,
        createdAt: entry.createdAt,
      })),
    };
  });

  app.patch('/api/profile/me', { preHandler: authenticate }, async (request) => {
    const body = parseBody(ProfileUpdate, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const patch: {
      age?: number | null;
      about?: string | null;
      bannerColor?: string;
      updatedAt: Date;
    } = { updatedAt: new Date() };
    if (body.age !== undefined) patch.age = body.age;
    if (body.about !== undefined) patch.about = body.about;
    if (body.bannerColor !== undefined) patch.bannerColor = body.bannerColor;

    await db.update(users).set(patch).where(eq(users.id, user.id));

    return { ok: true };
  });
}
