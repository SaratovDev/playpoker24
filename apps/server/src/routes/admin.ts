import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { auditLog, handPlayers, hands, ledgerEntries, pokerTables, rakeEntries, tableSeats, ticketEntries, users, wallets } from '../db/schema';
import { getDb } from '../db/client';
import { getAuth, requireAdmin, requireSuperAdmin } from '../http/auth';
import { badRequest } from '../lib/errors';
import { getStartBalance, setShopMode, setStartBalance } from '../services/settings';
import {
  RESET_CONFIRM,
  resetAchievements,
  resetEverything,
  resetHandStats,
  resetWallets,
} from '../services/reset';
import { parseBody } from '../http/validation';
import { writeAudit } from '../services/audit';
import { deletePlayer } from '../services/account';
import { listBackups, runBackupCycle } from '../services/backup';
import { disconnectRealtimeUser } from '../realtime';
import { createInvites, listInvites } from '../services/invites';
import { setRegistrationMode } from '../services/settings';
import {
  credit,
  debit,
  findUsersForCashier,
  getWallet,
  listLedger,
  requireUser,
} from '../services/wallet';

const CreateInvitesBody = z.object({
  count: z.coerce.number().int().min(1).max(50).default(1),
  expiresInDays: z.coerce.number().int().min(1).max(365).nullable().optional(),
  note: z.string().trim().max(200).optional(),
});

const RegistrationModeBody = z.object({
  mode: z.enum(['invite', 'open']),
});

const UserId = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Некорректный идентификатор игрока',
  );

const CashierBody = z.object({
  userId: UserId,
  amount: z.coerce.number().int().positive().max(1_000_000_000),
  note: z.string().trim().max(200).optional(),
});

const CreditBody = CashierBody.extend({
  reason: z.enum(['club_purchase', 'admin_adjustment']).default('club_purchase'),
});

const UsersQuery = z.object({
  query: z.string().trim().max(64).default(''),
});

/**
 * Эмиссия по дням за последние `days` дней.
 *
 * «Кошельки» — накопленная сумма проводок (сходится с балансами),
 * «создано» — сколько фишек реально вошло в клуб за день (покупки, бонусы,
 * призы), «рейк» — сколько выведено из игры.
 */
async function emissionByDay(
  db: Awaited<ReturnType<typeof getDb>>,
  days: number,
): Promise<Array<{ day: string; wallets: number; created: number; rake: number }>> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const sinceDay = new Date(since.getTime() - (since.getTime() % (24 * 60 * 60 * 1000)));

  const daily = await db
    .select({
      day: sql<string>`to_char(${ledgerEntries.createdAt}, 'YYYY-MM-DD')`,
      delta: sql<number>`coalesce(sum(${ledgerEntries.delta}), 0)::int`,
      created: sql<number>`coalesce(sum(case when ${ledgerEntries.reason} in ('club_purchase', 'admin_adjustment', 'rating_prize', 'bonus', 'tournament_prize') then ${ledgerEntries.delta} else 0 end), 0)::int`,
    })
    .from(ledgerEntries)
    .where(gte(ledgerEntries.createdAt, since))
    .groupBy(sql`to_char(${ledgerEntries.createdAt}, 'YYYY-MM-DD')`)
    .orderBy(sql`to_char(${ledgerEntries.createdAt}, 'YYYY-MM-DD') asc`);

  const [base] = await db
    .select({ total: sql<number>`coalesce(sum(${ledgerEntries.delta}), 0)::int` })
    .from(ledgerEntries)
    .where(sql`${ledgerEntries.createdAt} < ${sinceDay}`);

  const rakeDaily = await db
    .select({
      day: sql<string>`to_char(${rakeEntries.createdAt}, 'YYYY-MM-DD')`,
      amount: sql<number>`coalesce(sum(${rakeEntries.amount}), 0)::int`,
    })
    .from(rakeEntries)
    .where(gte(rakeEntries.createdAt, since))
    .groupBy(sql`to_char(${rakeEntries.createdAt}, 'YYYY-MM-DD')`);

  const rakeByDay = new Map(rakeDaily.map((row) => [row.day, Number(row.amount)]));
  let running = Number(base?.total ?? 0);

  return daily.map((row) => {
    running += Number(row.delta);
    return {
      day: row.day,
      wallets: running,
      created: Number(row.created),
      rake: rakeByDay.get(row.day) ?? 0,
    };
  });
}

/** Топ игроков по фишкам: сколько на кошельке, сколько за столом, сколько сидят. */
async function topPlayers(
  db: Awaited<ReturnType<typeof getDb>>,
  limit: number,
): Promise<
  Array<{
    userId: string;
    nickname: string;
    balance: number;
    stack: number;
    tableName: string | null;
    sittingMinutes: number;
    tickets: number;
    hands: number;
  }>
> {
  // Один игрок может сидеть за несколькими столами — берём самый большой стек,
  // иначе строка дублируется и топ «прыгает».
  const holders = await db
    .select({
      userId: users.id,
      nickname: users.nickname,
      balance: wallets.balance,
    })
    .from(users)
    .innerJoin(wallets, eq(wallets.userId, users.id))
    .orderBy(sql`${wallets.balance} desc`)
    .limit(limit);

  if (holders.length === 0) return [];

  const ids = holders.map((row) => row.userId);

  const seats = await db
    .select({
      userId: tableSeats.userId,
      stack: tableSeats.stack,
      tableName: pokerTables.name,
      joinedAt: tableSeats.joinedAt,
    })
    .from(tableSeats)
    .innerJoin(pokerTables, eq(pokerTables.id, tableSeats.tableId))
    .where(sql`${tableSeats.userId} in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);

  const bestSeat = new Map<
    string,
    { stack: number; tableName: string; joinedAt: Date | null }
  >();
  for (const seat of seats) {
    const stack = Number(seat.stack ?? 0);
    const current = bestSeat.get(seat.userId);
    if (!current || stack > current.stack) {
      bestSeat.set(seat.userId, {
        stack,
        tableName: seat.tableName,
        joinedAt: seat.joinedAt,
      });
    }
  }

  const ticketsRows = await db
    .select({
      userId: ticketEntries.userId,
      total: sql<number>`coalesce(sum(${ticketEntries.amount}), 0)::int`,
    })
    .from(ticketEntries)
    .groupBy(ticketEntries.userId);
  const tickets = new Map(ticketsRows.map((row) => [row.userId, Number(row.total)]));

  const handsRows = await db
    .select({
      userId: handPlayers.userId,
      total: sql<number>`count(*)::int`,
    })
    .from(handPlayers)
    .innerJoin(hands, eq(hands.id, handPlayers.handId))
    .where(sql`${hands.endedAt} >= now() - interval '7 days'`)
    .groupBy(handPlayers.userId);
  const handsByUser = new Map(handsRows.map((row) => [row.userId, Number(row.total)]));

  const now = Date.now();

  return holders.map((row) => {
    const seat = bestSeat.get(row.userId);
    return {
      userId: row.userId,
      nickname: row.nickname,
      balance: Number(row.balance ?? 0),
      stack: seat?.stack ?? 0,
      tableName: seat?.tableName ?? null,
      sittingMinutes: seat?.joinedAt
        ? Math.round((now - new Date(seat.joinedAt).getTime()) / 60000)
        : 0,
      tickets: tickets.get(row.userId) ?? 0,
      hands: handsByUser.get(row.userId) ?? 0,
    };
  });
}

/** Билеты по источникам: активность, рейтинг, ручная выдача, магазин. */
async function ticketsBySource(
  db: Awaited<ReturnType<typeof getDb>>,
): Promise<Array<{ reason: string; count: number; total: number }>> {
  const rows = await db
    .select({
      reason: ticketEntries.reason,
      count: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${ticketEntries.amount}), 0)::int`,
    })
    .from(ticketEntries)
    .groupBy(ticketEntries.reason)
    .orderBy(sql`coalesce(sum(${ticketEntries.amount}), 0) desc`);

  return rows.map((row) => ({
    reason: row.reason,
    count: Number(row.count),
    total: Number(row.total),
  }));
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  /** Полный лог рейка: суммы, дни, столы и последние списания. */
  app.get('/api/admin/rake', { preHandler: requireSuperAdmin }, async (request) => {
    const query = parseBody(
      z.object({
        days: z.coerce.number().int().min(1).max(3650).default(30),
        from: z.string().optional(),
        to: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(40),
      }),
      request.query,
    );
    const db = await getDb();
    const since = query.from
      ? new Date(`${query.from}T00:00:00`)
      : new Date(Date.now() - query.days * 24 * 60 * 60 * 1000);
    const until = query.to ? new Date(`${query.to}T23:59:59`) : null;
    const rangeFilter = until
      ? and(gte(rakeEntries.createdAt, since), lte(rakeEntries.createdAt, until))
      : gte(rakeEntries.createdAt, since);

    const daily = await db
      .select({
        day: sql<string>`to_char(${rakeEntries.createdAt}, 'YYYY-MM-DD')`,
        amount: sql<number>`coalesce(sum(${rakeEntries.amount}), 0)::int`,
        hands: sql<number>`count(*)::int`,
      })
      .from(rakeEntries)
      .where(gte(rakeEntries.createdAt, since))
      .groupBy(sql`to_char(${rakeEntries.createdAt}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${rakeEntries.createdAt}, 'YYYY-MM-DD') asc`);

    const [totals] = await db
      .select({
        amount: sql<number>`coalesce(sum(${rakeEntries.amount}), 0)::int`,
        hands: sql<number>`count(*)::int`,
        capped: sql<number>`coalesce(sum(case when ${rakeEntries.capped} then 1 else 0 end), 0)::int`,
        noFlop: sql<number>`coalesce(sum(case when ${rakeEntries.sawFlop} then 0 else 1 end), 0)::int`,
        pot: sql<number>`coalesce(sum(${rakeEntries.pot}), 0)::int`,
      })
      .from(rakeEntries)
      .where(rangeFilter);

    const byTable = await db
      .select({
        tableId: rakeEntries.tableId,
        name: pokerTables.name,
        amount: sql<number>`coalesce(sum(${rakeEntries.amount}), 0)::int`,
        hands: sql<number>`count(*)::int`,
      })
      .from(rakeEntries)
      .innerJoin(pokerTables, eq(rakeEntries.tableId, pokerTables.id))
      .where(rangeFilter)
      .groupBy(rakeEntries.tableId, pokerTables.name)
      .orderBy(sql`coalesce(sum(${rakeEntries.amount}), 0) desc`)
      .limit(10);

    const recent = await db
      .select({
        id: rakeEntries.id,
        handId: rakeEntries.handId,
        tableName: pokerTables.name,
        pot: rakeEntries.pot,
        amount: rakeEntries.amount,
        capped: rakeEntries.capped,
        sawFlop: rakeEntries.sawFlop,
        createdAt: rakeEntries.createdAt,
      })
      .from(rakeEntries)
      .innerJoin(pokerTables, eq(rakeEntries.tableId, pokerTables.id))
      .orderBy(desc(rakeEntries.createdAt))
      .limit(query.limit);

    const [allTime] = await db
      .select({
        amount: sql<number>`coalesce(sum(${rakeEntries.amount}), 0)::int`,
        hands: sql<number>`count(*)::int`,
      })
      .from(rakeEntries);

    return {
      days: query.days,
      range: { from: since.toISOString(), to: (until ?? new Date()).toISOString() },
      allTime: { amount: allTime?.amount ?? 0, hands: allTime?.hands ?? 0 },
      totals: {
        amount: totals?.amount ?? 0,
        hands: totals?.hands ?? 0,
        capped: totals?.capped ?? 0,
        noFlop: totals?.noFlop ?? 0,
        pot: totals?.pot ?? 0,
      },
      daily,
      byTable,
      recent,
    };
  });
  /** Все игроки клуба: баланс, роль, когда пришли. */
  app.get('/api/admin/players', { preHandler: requireSuperAdmin }, async (request) => {
    const query = parseBody(
      z.object({
        search: z.string().trim().max(64).default(''),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
      request.query,
    );
    const db = await getDb();

    const rows = await db
      .select({
        id: users.id,
        nickname: users.nickname,
        role: users.role,
        status: users.status,
        verificationStatus: users.verificationStatus,
        createdAt: users.createdAt,
        balance: wallets.balance,
      })
      .from(users)
      .leftJoin(wallets, eq(wallets.userId, users.id))
      .where(
        query.search.length > 0
          ? sql`${users.nickname} ilike ${'%' + query.search + '%'}`
          : sql`true`,
      )
      .orderBy(desc(users.createdAt))
      .limit(query.limit);

    const seatedRows = await db
      .select({ userId: tableSeats.userId })
      .from(tableSeats);
    const seated = new Set(seatedRows.map((row) => row.userId));

    const ticketRows = await db
      .select({
        userId: ticketEntries.userId,
        total: sql<number>`coalesce(sum(${ticketEntries.amount}), 0)::int`,
      })
      .from(ticketEntries)
      .groupBy(ticketEntries.userId);
    const tickets = new Map(ticketRows.map((row) => [row.userId, Number(row.total)]));

    return {
      players: rows.map((row) => ({
        id: row.id,
        nickname: row.nickname,
        role: row.role,
        status: row.status,
        verificationStatus: row.verificationStatus,
        createdAt: row.createdAt,
        balance: row.balance ?? 0,
        seated: seated.has(row.id),
        // Билеты нужны админу: без них не проверить магазин и награды.
        tickets: tickets.get(row.id) ?? 0,
      })),
    };
  });

  /** Журнал действий администраторов. */
  app.get('/api/admin/audit', { preHandler: requireSuperAdmin }, async (request) => {
    const query = parseBody(
      z.object({
        limit: z.coerce.number().int().min(1).max(200).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      request.query,
    );
    const db = await getDb();

    const rows = await db
      .select({
        id: auditLog.id,
        action: auditLog.action,
        targetType: auditLog.targetType,
        targetId: auditLog.targetId,
        payload: auditLog.payload,
        createdAt: auditLog.createdAt,
        actor: users.nickname,
      })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.actorId, users.id))
      .orderBy(desc(auditLog.createdAt))
      .limit(query.limit)
      .offset(query.offset);

    return { entries: rows };
  });

  /** Оборот и рейк по дням: что клуб заработал за период. */
  app.get('/api/admin/report', { preHandler: requireSuperAdmin }, async (request) => {
    const query = parseBody(
      z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }),
      request.query,
    );
    const db = await getDb();
    const since = new Date(Date.now() - query.days * 24 * 60 * 60 * 1000);

    const daily = await db
      .select({
        day: sql<string>`to_char(${hands.startedAt}, 'YYYY-MM-DD')`,
        hands: sql<number>`count(*)::int`,
        pot: sql<number>`coalesce(sum(${hands.pot}), 0)::int`,
        rake: sql<number>`coalesce(sum(${hands.rake}), 0)::int`,
      })
      .from(hands)
      .where(gte(hands.startedAt, since))
      .groupBy(sql`to_char(${hands.startedAt}, 'YYYY-MM-DD')`)
      .orderBy(sql`to_char(${hands.startedAt}, 'YYYY-MM-DD') asc`);

    const [totals] = await db
      .select({
        hands: sql<number>`count(*)::int`,
        pot: sql<number>`coalesce(sum(${hands.pot}), 0)::int`,
        rake: sql<number>`coalesce(sum(${hands.rake}), 0)::int`,
      })
      .from(hands)
      .where(gte(hands.startedAt, since));

    const [players] = await db
      .select({ active: sql<number>`count(distinct ${handPlayers.userId})::int` })
      .from(handPlayers)
      .innerJoin(hands, eq(handPlayers.handId, hands.id))
      .where(gte(hands.startedAt, since));

    // Экономика клуба: сколько фишек лежит на кошельках, сколько стоит на
    // столах и сколько всего выпущено. Журнал проводок — контрольная сумма.
    const [walletSum] = await db
      .select({ total: sql<number>`coalesce(sum(${wallets.balance}), 0)::int` })
      .from(wallets);
    const [seatSum] = await db
      .select({ total: sql<number>`coalesce(sum(${tableSeats.stack}), 0)::int` })
      .from(tableSeats)
      .where(eq(tableSeats.status, 'occupied'));
    const [ticketSum] = await db
      .select({ total: sql<number>`coalesce(sum(${ticketEntries.amount}), 0)::int` })
      .from(ticketEntries);
    const [ledgerSum] = await db
      .select({ total: sql<number>`coalesce(sum(${ledgerEntries.delta}), 0)::int` })
      .from(ledgerEntries);

    const onWallets = Number(walletSum?.total ?? 0);
    const onTables = Number(seatSum?.total ?? 0);

    return {
      days: query.days,
      daily,
      totals: {
        hands: totals?.hands ?? 0,
        pot: totals?.pot ?? 0,
        rake: totals?.rake ?? 0,
        players: players?.active ?? 0,
      },
      economy: {
        /** Лежит на кошельках игроков. */
        wallets: onWallets,
        /** Стоит на столах в виде стеков. */
        onTables,
        /** Всего выпущено: кошельки + столы. */
        total: onWallets + onTables,
        /** Контрольная сумма журнала проводок. */
        ledger: Number(ledgerSum?.total ?? 0),
        /** Билеты активности. */
        tickets: Number(ticketSum?.total ?? 0),
      },
      emission: await emissionByDay(db, 30),
      topPlayers: await topPlayers(db, 10),
      ticketsBySource: await ticketsBySource(db),
    };
  });

  /** Смена роли игрока. Только супер-админ. */
  app.patch('/api/admin/users/:userId/role', { preHandler: requireSuperAdmin }, async (request) => {
    const params = parseBody(z.object({ userId: UserId }), request.params);
    const body = parseBody(z.object({ role: z.enum(['player', 'dealer', 'admin', 'super_admin']) }), request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const target = await requireUser(db, params.userId);
    if (target.id === user.id) {
      return { userId: params.userId, role: body.role, note: 'свою роль менять нельзя' };
    }

    await db.update(users).set({ role: body.role }).where(eq(users.id, params.userId));
    await writeAudit(db, {
      actorId: user.id,
      action: 'user.role',
      targetType: 'user',
      targetId: params.userId,
      payload: { role: body.role },
      ip: request.ip,
    });

    return { userId: params.userId, role: body.role };
  });
  /**
   * Блокировка игрока. Заблокированный не входит в клуб, но история и
   * баланс остаются: деньги не исчезают, доступ закрывается.
   */
  app.patch('/api/admin/users/:userId/status', { preHandler: requireSuperAdmin }, async (request) => {
    const params = parseBody(z.object({ userId: UserId }), request.params);
    const body = parseBody(z.object({ status: z.enum(['active', 'blocked']) }), request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const target = await requireUser(db, params.userId);
    if (target.id === user.id) {
      return { userId: params.userId, status: body.status, note: 'себя блокировать нельзя' };
    }

    await db
      .update(users)
      .set({ status: body.status, updatedAt: new Date() })
      .where(eq(users.id, params.userId));

    // Блокировка должна закрыть и открытые websocket-сессии.
    if (body.status === 'blocked') disconnectRealtimeUser(params.userId);

    await writeAudit(db, {
      actorId: user.id,
      action: 'user.status',
      targetType: 'user',
      targetId: params.userId,
      payload: { status: body.status },
      ip: request.ip,
    });

    return { userId: params.userId, status: body.status };
  });

  /**
   * Выдача билетов: бонус за активность, компенсация или тест магазина.
   * Пишется в журнал билетов с причиной `adjust`, чтобы было видно, откуда взялись.
   */
  app.post('/api/admin/tickets/grant', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(
      z.object({
        userId: UserId,
        amount: z.coerce.number().int().min(1).max(100_000),
        note: z.string().trim().max(200).optional(),
      }),
      request.body,
    );
    const { user } = getAuth(request);
    const db = await getDb();

    await requireUser(db, body.userId);

    await db.insert(ticketEntries).values({
      userId: body.userId,
      amount: body.amount,
      reason: 'adjust',
      note: body.note ?? `выдача администратором ${user.nickname}`,
    });

    await writeAudit(db, {
      actorId: user.id,
      action: 'tickets.grant',
      targetType: 'user',
      targetId: body.userId,
      payload: { amount: body.amount, note: body.note ?? null },
      ip: request.ip,
    });

    return { ok: true, amount: body.amount };
  });

  app.post('/api/admin/invites', { preHandler: requireAdmin }, async (request, reply) => {
    const body = parseBody(CreateInvitesBody, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const invites = await createInvites(db, {
      creatorId: user.id,
      count: body.count,
      expiresInDays: body.expiresInDays ?? null,
      note: body.note,
    });

    await writeAudit(db, {
      actorId: user.id,
      action: 'invite.create',
      targetType: 'invite',
      payload: { count: body.count, expiresInDays: body.expiresInDays ?? null },
      ip: request.ip,
    });

    return reply.code(201).send({ invites });
  });

  app.get('/api/admin/invites', { preHandler: requireAdmin }, async () => {
    const db = await getDb();
    return { invites: await listInvites(db, 100) };
  });

  /** Поиск игрока для кассы. */
  app.get('/api/admin/users', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(UsersQuery, request.query);
    const db = await getDb();
    if (body.query.length === 0) return { users: [] };
    return { users: await findUsersForCashier(db, body.query) };
  });

  /** Покупка фишек в клубе: админ начисляет вручную, каждая операция в журнале. */
  app.post('/api/admin/wallet/credit', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(CreditBody, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const target = await requireUser(db, body.userId);
    const wallet = await credit(db, {
      userId: body.userId,
      amount: body.amount,
      reason: body.reason,
      adminId: user.id,
      note: body.note ?? null,
    });

    await writeAudit(db, {
      actorId: user.id,
      action: 'wallet.credit',
      targetType: 'user',
      targetId: body.userId,
      payload: { amount: body.amount, reason: body.reason, balance: wallet.balance },
      ip: request.ip,
    });

    return { wallet, user: target };
  });

  /** Списание: только корректировка с обязательным комментарием. */
  app.post('/api/admin/wallet/debit', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(CashierBody, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const target = await requireUser(db, body.userId);
    const wallet = await debit(db, {
      userId: body.userId,
      amount: body.amount,
      reason: 'admin_adjustment',
      adminId: user.id,
      note: body.note ?? null,
    });

    await writeAudit(db, {
      actorId: user.id,
      action: 'wallet.debit',
      targetType: 'user',
      targetId: body.userId,
      payload: { amount: body.amount, balance: wallet.balance },
      ip: request.ip,
    });

    return { wallet, user: target };
  });

  app.get('/api/admin/users/:userId/wallet', { preHandler: requireSuperAdmin }, async (request) => {
    const params = parseBody(
      z.object({ userId: UserId }),
      request.params,
    );
    const db = await getDb();
    const target = await requireUser(db, params.userId);

    return {
      user: target,
      wallet: await getWallet(db, params.userId),
      entries: await listLedger(db, params.userId, 50),
    };
  });

  /**
   * Переключатель открытой регистрации. Только супер-админ:
   * это решение о политике доступа к клубу, а не рутинная операция.
   */
  app.patch(
    '/api/admin/settings/registration-mode',
    { preHandler: requireSuperAdmin },
    async (request) => {
      const body = parseBody(RegistrationModeBody, request.body);
      const { user } = getAuth(request);
      const db = await getDb();

      await setRegistrationMode(db, body.mode);
      await writeAudit(db, {
        actorId: user.id,
        action: 'settings.registration_mode',
        targetType: 'settings',
        targetId: 'registration_mode',
        payload: { mode: body.mode },
        ip: request.ip,
      });

      return { mode: body.mode };
    },
  );

  /**
   * Резервные копии. Снять копию можно только из работающего сервера:
   * PGlite не пускает второй процесс к файлу базы.
   */
  /**
   * Сброс демонстрационных данных. Только супер-админ и только с фразой
   * подтверждения: операции необратимы, случайно их не нажмёшь.
   */
  const ResetBody = z.object({ confirm: z.string().trim().max(32) });

  const requireConfirm = (confirm: string): void => {
    if (confirm !== RESET_CONFIRM) {
      throw badRequest('confirm_required', `Введите «${RESET_CONFIRM}» для подтверждения`);
    }
  };

  app.post('/api/admin/reset/wallets', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(ResetBody, request.body);
    requireConfirm(body.confirm);
    const db = await getDb();
    const { user } = getAuth(request);
    return resetWallets(db, user.id);
  });

  app.post('/api/admin/reset/achievements', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(ResetBody, request.body);
    requireConfirm(body.confirm);
    const db = await getDb();
    const { user } = getAuth(request);
    return resetAchievements(db, user.id);
  });

  app.post('/api/admin/reset/hands', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(ResetBody, request.body);
    requireConfirm(body.confirm);
    const db = await getDb();
    const { user } = getAuth(request);
    return resetHandStats(db, user.id);
  });

  app.post('/api/admin/reset/everything', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(ResetBody, request.body);
    requireConfirm(body.confirm);
    const db = await getDb();
    const { user } = getAuth(request);
    return resetEverything(db, user.id);
  });

  /** Открыть или закрыть магазин: пока идёт разработка, режим «soon». */
  app.post('/api/admin/shop/mode', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(z.object({ mode: z.enum(['soon', 'live']) }), request.body);
    const db = await getDb();
    await setShopMode(db, body.mode);
    return { ok: true, mode: body.mode };
  });

  /** Стартовый баланс новичков: выдача при регистрации. */
  app.get('/api/admin/settings/start-balance', { preHandler: requireSuperAdmin }, async () => {
    const db = await getDb();
    return { amount: await getStartBalance(db) };
  });

  app.post('/api/admin/settings/start-balance', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(
      z.object({ amount: z.coerce.number().int().min(0).max(1_000_000) }),
      request.body,
    );
    const db = await getDb();
    await setStartBalance(db, body.amount);
    return { ok: true, amount: body.amount };
  });

  /** Верификация аккаунта: синяя галочка в профиле. Только супер-админ. */
  app.patch('/api/admin/users/:userId/verification', { preHandler: requireSuperAdmin }, async (request) => {
    const params = parseBody(z.object({ userId: UserId }), request.params);
    const body = parseBody(
      z.object({ status: z.enum(['verified', 'unverified']) }),
      request.body,
    );
    const { user } = getAuth(request);
    const db = await getDb();

    await db
      .update(users)
      .set({
        verificationStatus: body.status,
        verifiedBy: body.status === 'verified' ? user.id : null,
        verifiedAt: body.status === 'verified' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, params.userId));

    await writeAudit(db, {
      actorId: user.id,
      action: 'user.verify',
      targetType: 'user',
      targetId: params.userId,
      payload: { status: body.status },
      ip: request.ip,
    });

    return { userId: params.userId, status: body.status };
  });

  /** Удалить профиль игрока: только супер-админ, себя и супер-админов нельзя. */
  app.delete('/api/admin/users/:userId', { preHandler: requireSuperAdmin }, async (request) => {
    const params = parseBody(z.object({ userId: UserId }), request.params);
    const { user } = getAuth(request);
    const db = await getDb();
    const result = await deletePlayer(db, user.id, params.userId);
    return { ok: true, nickname: result.nickname };
  });

  app.get('/api/admin/backups', { preHandler: requireSuperAdmin }, async () => {
    const items = await listBackups();
    return {
      dir: (await import('../services/backup')).backupDir(),
      items: items.map((item) => ({
        name: item.name,
        bytes: item.bytes,
        createdAt: item.createdAt,
      })),
    };
  });

  app.post('/api/admin/backup', { preHandler: requireSuperAdmin }, async (request) => {
    const user = getAuth(request).user;
    const db = await getDb();

    const { record, removed } = await runBackupCycle({ db });

    await writeAudit(db, {
      actorId: user.id,
      action: 'backup.create',
      targetType: 'backup',
      targetId: record.name,
      payload: {
        bytes: record.bytes,
        verified: record.verification.ok,
        problems: record.verification.problems,
        removed,
      },
      ip: request.ip,
    });

    return {
      name: record.name,
      bytes: record.bytes,
      createdAt: record.createdAt,
      verified: record.verification.ok,
      problems: record.verification.problems,
      stats: record.verification.stats,
      removed,
    };
  });
}
