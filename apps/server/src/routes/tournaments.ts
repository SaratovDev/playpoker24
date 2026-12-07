import type { FastifyInstance } from 'fastify';
import { and, asc, count, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../db/client';
import { pokerTables, tableSeats, tournamentEntries, tournamentSeats, tournaments } from '../db/schema';
import { authenticate, getAuth, requireSuperAdmin } from '../http/auth';
import { parseBody } from '../http/validation';
import { writeAudit } from '../services/audit';
import { credit, debit } from '../services/wallet';
import { currentLevel, hasClock, startClock, stopClock } from '../services/tournament-clock';
import { prepareTables, startTournamentNow } from '../services/tournament-lifecycle';
import { broadcastTable } from '../realtime';
import { users } from '../db/schema';

const Level = z.object({
  level: z.number().int().min(1).max(60),
  smallBlind: z.number().int().min(1),
  bigBlind: z.number().int().min(2),
  ante: z.number().int().min(0).default(0),
});

const CreateTournament = z.object({
  name: z.string().trim().min(2).max(80),
  buyin: z.number().int().min(1).max(1_000_000),
  startingStack: z.number().int().min(1).max(10_000_000),
  startsAt: z.string().nullable().optional(),
  status: z.enum(['draft', 'announced', 'registration']).default('announced'),
  levelSeconds: z.number().int().min(60).max(3600).default(600),
  rebuysAllowed: z.number().int().min(0).max(10).default(0),
  rakePercent: z.number().int().min(0).max(50).default(20),
  lateRegUntilLevel: z.number().int().min(0).max(30).default(0),
  maxEntries: z.number().int().min(2).max(2000).nullable().optional(),
  levels: z.array(Level).min(2).max(60),
});

const Params = z.object({ tournamentId: z.string().uuid() });
const UpdateTournament = z.object({
  reason: z.string().trim().min(3).max(200),
  startsAt: z.string().nullable().optional(),
  status: z.enum(['draft', 'announced', 'registration', 'running', 'finished']).optional(),
  hidden: z.boolean().optional(),
  buyin: z.number().int().min(1).max(1_000_000).optional(),
  startingStack: z.number().int().min(1).max(10_000_000).optional(),
  levelSeconds: z.number().int().min(60).max(3600).optional(),
  rebuysAllowed: z.number().int().min(0).max(10).optional(),
  rakePercent: z.number().int().min(0).max(50).optional(),
  lateRegUntilLevel: z.number().int().min(0).max(30).optional(),
  maxEntries: z.number().int().min(2).max(2000).nullable().optional(),
});

/** Поля, которые меняют условия игры: только супер-админ. */
const CONDITION_FIELDS = [
  'buyin',
  'startingStack',
  'levelSeconds',
  'rebuysAllowed',
  'rakePercent',
  'lateRegUntilLevel',
  'maxEntries',
] as const;

const StatusBody = z.object({
  status: z.enum(['draft', 'announced', 'registration', 'running', 'finished']),
});

/**
 * Турниры: создание и анонсы.
 *
 * Пока это фундамент — создание, статусы и карточка в лобби. Регистрация,
 * столы и выплаты придут следующими этапами.
 */
/** Часы в памяти; после рестарта поднимаем их с сохранённой точки. */
function ensureClock(tournament: {
  id: string;
  status: string;
  clockStartedAt: Date | null;
  levelSeconds: number;
  blindStructure: unknown;
  rebuysAllowed: number;
}): void {
  if (hasClock(tournament.id)) return;
  if (tournament.status !== 'running' || !tournament.clockStartedAt) return;

  const levels = (tournament.blindStructure ?? []) as Array<{
    level: number;
    smallBlind: number;
    bigBlind: number;
    ante?: number;
  }>;

  startClock({
    tournamentId: tournament.id,
    startedAt: tournament.clockStartedAt.getTime(),
    levelSeconds: tournament.levelSeconds,
    levels: levels.map((level) => ({
      level: level.level,
      smallBlind: level.smallBlind,
      bigBlind: level.bigBlind,
      ante: level.ante ?? 0,
    })),
    breakAfterLevel: 6,
    breakSeconds: 600,
  });
}
export async function tournamentRoutes(app: FastifyInstance): Promise<void> {
  /** Анонсы для лобби. Доступно всем авторизованным. */
  app.get('/api/tournaments', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);

    const rows = await db
      .select({
        id: tournaments.id,
        name: tournaments.name,
        status: tournaments.status,
        buyin: tournaments.buyin,
        startingStack: tournaments.startingStack,
        startsAt: tournaments.startsAt,
        levelSeconds: tournaments.levelSeconds,
        rebuysAllowed: tournaments.rebuysAllowed,
        rakePercent: tournaments.rakePercent,
        lateRegUntilLevel: tournaments.lateRegUntilLevel,
        blindStructure: tournaments.blindStructure,
        entries: sql<number>`(select count(*) from tournament_entries e where e.tournament_id = ${tournaments.id})::int`,
      })
      .from(tournaments)
      .where(and(inArray(tournaments.status, ['announced', 'registration', 'running']), eq(tournaments.hidden, false)))
      .orderBy(sql`${tournaments.startsAt} asc nulls last`);

    const mine = await db
      .select({ tournamentId: tournamentEntries.tournamentId })
      .from(tournamentEntries)
      .where(eq(tournamentEntries.userId, user.id));
    const mineSet = new Set(mine.map((row) => row.tournamentId));

    return {
      tournaments: rows.map((row) => {
        const levels = (row.blindStructure ?? []) as Array<{ bigBlind?: number }>;
        const firstBigBlind = levels[0]?.bigBlind ?? 10;
        return {
          ...row,
          startingBb: Math.round(row.startingStack / firstBigBlind),
          registered: mineSet.has(row.id),
        };
      }),
    };
  });

  /** Моя заявка на турнир, если регистрация уже открыта. */
  app.get('/api/tournaments/:tournamentId/me', { preHandler: authenticate }, async (request) => {
    const params = parseBody(Params, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const [entry] = await db
      .select()
      .from(tournamentEntries)
      .where(
        and(
          eq(tournamentEntries.tournamentId, params.tournamentId),
          eq(tournamentEntries.userId, user.id),
        ),
      )
      .limit(1);

    return { entry: entry ?? null };
  });

  /**
   * Подготовить турнирные столы и рассадить всех записавшихся.
   * Пока без балансировки: игроки раскладываются по кругу.
   */
  app.post(
    '/api/admin/tournaments/:tournamentId/prepare',
    { preHandler: requireSuperAdmin },
    async (request, reply) => {
      const params = parseBody(Params, request.params);
      const db = await getDb();

      const [tournament] = await db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, params.tournamentId))
        .limit(1);

      if (!tournament) {
        return reply.code(404).send({ error: 'not_found', message: 'Турнир не найден' });
      }

      const entries = await db
        .select({ userId: tournamentEntries.userId })
        .from(tournamentEntries)
        .where(eq(tournamentEntries.tournamentId, params.tournamentId))
        .orderBy(asc(tournamentEntries.registeredAt));

      if (entries.length === 0) {
        return reply.code(409).send({ error: 'no_players', message: 'Некого рассаживать' });
      }

      const levels = (tournament.blindStructure ?? []) as Array<{ smallBlind?: number; bigBlind?: number }>;
      const firstSmall = levels[0]?.smallBlind ?? 5;
      const firstBig = levels[0]?.bigBlind ?? 10;

      const perTable = 9;
      const tablesCount = Math.ceil(entries.length / perTable);

      const created: string[] = [];

      for (let tableNo = 0; tableNo < tablesCount; tableNo += 1) {
        const [table] = await db
          .insert(pokerTables)
          .values({
            name: `${tournament.name} · Стол ${tableNo + 1}`,
            smallBlind: firstSmall,
            bigBlind: firstBig,
            minBuyin: tournament.startingStack,
            maxBuyin: tournament.startingStack,
            maxSeats: perTable,
            status: 'open',
            kind: 'tournament',
            tournamentId: params.tournamentId,
          })
          .returning({ id: pokerTables.id });

        if (!table) continue;
        created.push(table.id);

        const slice = entries.slice(tableNo * perTable, (tableNo + 1) * perTable);
        for (const [seatNo, entry] of slice.entries()) {
          await db
            .insert(tableSeats)
            .values({
              tableId: table.id,
              seatIndex: seatNo,
              userId: entry.userId,
              status: 'occupied',
              stack: tournament.startingStack,
            })
            .onConflictDoNothing();

          await db
            .insert(tournamentSeats)
            .values({
              tournamentId: params.tournamentId,
              userId: entry.userId,
              tableNo: tableNo + 1,
              seatNo,
            })
            .onConflictDoNothing();
        }
      }

      await writeAudit(db, {
        actorId: getAuth(request).user.id,
        action: 'tournament.prepare',
        targetType: 'tournament',
        targetId: params.tournamentId,
        payload: { players: entries.length, tables: created.length },
        ip: request.ip,
      });

      return { tables: created, players: entries.length };
    },
  );
  /** Записаться на турнир: списание бай-ина с кошелька. */
  app.post(
    '/api/tournaments/:tournamentId/register',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = parseBody(Params, request.params);
      const { user } = getAuth(request);
      const db = await getDb();

      const [tournament] = await db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, params.tournamentId))
        .limit(1);

      if (!tournament) {
        return reply.code(404).send({ error: 'not_found', message: 'Турнир не найден' });
      }
      if (tournament.status !== 'registration') {
        return reply.code(409).send({
          error: 'registration_closed',
          message: 'Регистрация на этот турнир закрыта',
        });
      }

      const existing = await db
        .select({ id: tournamentEntries.id })
        .from(tournamentEntries)
        .where(
          and(
            eq(tournamentEntries.tournamentId, params.tournamentId),
            eq(tournamentEntries.userId, user.id),
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        return reply.code(409).send({ error: 'already_registered', message: 'Вы уже записаны' });
      }

      const [seats] = await db
        .select({ value: count() })
        .from(tournamentEntries)
        .where(eq(tournamentEntries.tournamentId, params.tournamentId));

      if (tournament.maxEntries !== null && Number(seats?.value ?? 0) >= tournament.maxEntries) {
        return reply.code(409).send({ error: 'tournament_full', message: 'Мест больше нет' });
      }

      try {
        await debit(db, {
          userId: user.id,
          amount: tournament.buyin,
          reason: 'tournament_entry',
          note: `вход в турнир «${tournament.name}»`,
        });
      } catch {
        return reply.code(402).send({
          error: 'insufficient_funds',
          message: 'Недостаточно фишек для бай-ина',
        });
      }

      await db.insert(tournamentEntries).values({
        tournamentId: params.tournamentId,
        userId: user.id,
        stack: tournament.startingStack,
        status: 'registered',
      });

      await writeAudit(db, {
        actorId: user.id,
        action: 'tournament.register',
        targetType: 'tournament',
        targetId: params.tournamentId,
        payload: { buyin: tournament.buyin, name: tournament.name },
        ip: request.ip,
      });

      return reply.code(201).send({ ok: true, buyin: tournament.buyin });
    },
  );

  /** Отменить заявку и вернуть бай-ин, пока регистрация открыта. */
  app.post(
    '/api/tournaments/:tournamentId/unregister',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = parseBody(Params, request.params);
      const { user } = getAuth(request);
      const db = await getDb();

      const [tournament] = await db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, params.tournamentId))
        .limit(1);

      if (!tournament || tournament.status !== 'registration') {
        return reply.code(409).send({
          error: 'registration_closed',
          message: 'Отменить заявку можно только до старта',
        });
      }

      const deleted = await db
        .delete(tournamentEntries)
        .where(
          and(
            eq(tournamentEntries.tournamentId, params.tournamentId),
            eq(tournamentEntries.userId, user.id),
          ),
        )
        .returning({ id: tournamentEntries.id });

      if (deleted.length === 0) {
        return reply.code(404).send({ error: 'not_registered', message: 'Заявки нет' });
      }

      await credit(db, {
        userId: user.id,
        amount: tournament.buyin,
        reason: 'tournament_entry',
        note: `возврат за турнир «${tournament.name}»`,
      });

      return { ok: true, refunded: tournament.buyin };
    },
  );

  /** Список участников турнира. */
  app.get(
    '/api/tournaments/:tournamentId/players',
    { preHandler: authenticate },
    async (request) => {
      const params = parseBody(Params, request.params);
      const db = await getDb();

      const rows = await db
        .select({
          userId: tournamentEntries.userId,
          nickname: users.nickname,
          status: tournamentEntries.status,
          stack: tournamentEntries.stack,
          registeredAt: tournamentEntries.registeredAt,
        })
        .from(tournamentEntries)
        .innerJoin(users, eq(tournamentEntries.userId, users.id))
        .where(eq(tournamentEntries.tournamentId, params.tournamentId))
        .orderBy(asc(tournamentEntries.registeredAt));

      return { players: rows };
    },
  );
  /** Создать турнир. Только админ клуба. */
  /** Полная картина турнира: уровень, участники, столы, призовой фонд. */
  app.get(
    '/api/tournaments/:tournamentId/overview',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = parseBody(Params, request.params);
      const { user } = getAuth(request);
      const db = await getDb();

      const [tournament] = await db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, params.tournamentId))
        .limit(1);

      if (!tournament) {
        return reply.code(404).send({ error: 'not_found', message: 'Турнир не найден' });
      }

      ensureClock(tournament);

      const entries = await db
        .select({
          userId: tournamentEntries.userId,
          nickname: users.nickname,
          status: tournamentEntries.status,
          stack: tournamentEntries.stack,
          place: tournamentEntries.place,
          prize: tournamentEntries.prize,
          reentries: tournamentEntries.reentries,
        })
        .from(tournamentEntries)
        .innerJoin(users, eq(tournamentEntries.userId, users.id))
        .where(eq(tournamentEntries.tournamentId, params.tournamentId))
        .orderBy(asc(tournamentEntries.registeredAt));

      const tables = await db
        .select({ id: pokerTables.id, name: pokerTables.name, maxSeats: pokerTables.maxSeats })
        .from(pokerTables)
        .where(eq(pokerTables.tournamentId, params.tournamentId))
        .orderBy(asc(pokerTables.name));

      const seats = await db
        .select({
          tableId: tableSeats.tableId,
          userId: tableSeats.userId,
          stack: tableSeats.stack,
        })
        .from(tableSeats)
        .innerJoin(pokerTables, eq(tableSeats.tableId, pokerTables.id))
        .where(eq(pokerTables.tournamentId, params.tournamentId));

      // Стек в заявке — стартовый; текущий живёт за столом.
      const liveStacks = new Map<string, number>();
      for (const seat of seats) {
        if (seat.userId) liveStacks.set(seat.userId, seat.stack);
      }

      const stackOf = (userId: string, fallback: number): number => liveStacks.get(userId) ?? fallback;

      const alive = entries.filter(
        (entry) => entry.status === 'playing' || entry.status === 'registered',
      );
      const averageStack =
        alive.length > 0
          ? Math.round(
              alive.reduce(
                (sum, entry) => sum + stackOf(entry.userId, entry.stack),
                0,
              ) / alive.length,
            )
          : 0;

      const fund = entries.length * tournament.buyin;
      const rake = Math.floor((fund * tournament.rakePercent) / 100);
      const prizePool = fund - rake;
      const payout = (tournament.payoutStructure ?? []) as Array<{ place: number; percent: number }>;
      const prizes = payout
        .map((row) => ({ place: row.place, amount: Math.floor((prizePool * row.percent) / 100) }))
        .sort((a, b) => a.place - b.place);

      return {
        tournament: {
          id: tournament.id,
          name: tournament.name,
          status: tournament.status,
          buyin: tournament.buyin,
          startingStack: tournament.startingStack,
          levelSeconds: tournament.levelSeconds,
          rebuysAllowed: tournament.rebuysAllowed,
          rakePercent: tournament.rakePercent,
          startsAt: tournament.startsAt,
          maxEntries: tournament.maxEntries,
        },
        level: currentLevel(params.tournamentId),
        alive: alive.length,
        total: entries.length,
        averageStack,
        fund,
        rake,
        prizePool,
        prizes,
        myPlace: entries.find((entry) => entry.userId === user.id)?.place ?? null,
        myPrize: entries.find((entry) => entry.userId === user.id)?.prize ?? 0,
        players: entries.map((entry) => ({
          nickname: entry.nickname,
          status: entry.status,
          stack: stackOf(entry.userId, entry.stack),
          place: entry.place,
          prize: entry.prize,
          reentries: entry.reentries,
        })),
        tables: tables.map((table) => ({
          id: table.id,
          name: table.name,
          seated: seats.filter((seat) => seat.tableId === table.id).length,
          maxSeats: table.maxSeats,
        })),
      };
    },
  );
  /** Запустить турнир: часы уровней и активация заявок. */
  app.post(
    '/api/admin/tournaments/:tournamentId/start',
    { preHandler: requireSuperAdmin },
    async (request, reply) => {
      const params = parseBody(Params, request.params);
      const db = await getDb();

      const [tournament] = await db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, params.tournamentId))
        .limit(1);

      if (!tournament) {
        return reply.code(404).send({ error: 'not_found', message: 'Турнир не найден' });
      }

      const entryRows = await db
        .select({ value: count() })
        .from(tournamentEntries)
        .where(eq(tournamentEntries.tournamentId, params.tournamentId));
      const entryCount = Number(entryRows[0]?.value ?? 0);

      if (entryCount === 0) {
        return reply.code(409).send({
          error: 'no_players',
          message: 'Некого рассаживать: нет записавшихся',
        });
      }

      // Общий запуск: рассадка, часы, статусы и рассылка столам.
      const result = await startTournamentNow(db, tournament);
      return { started: true, tables: result.tables.length, level: result.level };
    },
  );

  /** Состояние турнира: уровень, блайнды, остаток времени. */
  app.get(
    '/api/tournaments/:tournamentId/state',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = parseBody(Params, request.params);
      const db = await getDb();

      const [tournament] = await db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, params.tournamentId))
        .limit(1);

      if (!tournament) {
        return reply.code(404).send({ error: 'not_found', message: 'Турнир не найден' });
      }

      ensureClock(tournament);

      const entries = await db
        .select({ status: tournamentEntries.status, stack: tournamentEntries.stack })
        .from(tournamentEntries)
        .where(eq(tournamentEntries.tournamentId, params.tournamentId));

      const alive = entries.filter(
        (entry) => entry.status === 'playing' || entry.status === 'registered',
      );
      const averageStack =
        alive.length > 0
          ? Math.round(
              alive.reduce((sum, entry) => sum + entry.stack, 0) / alive.length,
            )
          : 0;

      return {
        status: tournament.status,
        level: currentLevel(params.tournamentId),
        alive: alive.length,
        total: entries.length,
        averageStack,
        startingStack: tournament.startingStack,
      };
    },
  );

  /** Ре-энтри: вернуться с полным стеком, пока не было перерыва. */
  app.post(
    '/api/tournaments/:tournamentId/reentry',
    { preHandler: authenticate },
    async (request, reply) => {
      const params = parseBody(Params, request.params);
      const { user } = getAuth(request);
      const db = await getDb();

      const [tournament] = await db
        .select()
        .from(tournaments)
        .where(eq(tournaments.id, params.tournamentId))
        .limit(1);

      if (!tournament || tournament.status !== 'running') {
        return reply.code(409).send({ error: 'not_running', message: 'Турнир не идёт' });
      }

      const level = currentLevel(params.tournamentId);
      if (!level || level.onBreak || level.level > 6) {
        return reply.code(409).send({
          error: 'reentry_closed',
          message: 'Ре-энтри доступен только до перерыва',
        });
      }

      const [entry] = await db
        .select()
        .from(tournamentEntries)
        .where(
          and(
            eq(tournamentEntries.tournamentId, params.tournamentId),
            eq(tournamentEntries.userId, user.id),
          ),
        )
        .limit(1);

      if (!entry) {
        return reply.code(404).send({ error: 'not_registered', message: 'Заявки нет' });
      }
      if (entry.status === 'playing' || entry.status === 'paid') {
        return reply.code(409).send({ error: 'still_playing', message: 'Вы ещё в игре' });
      }
      if (entry.reentries >= tournament.rebuysAllowed) {
        return reply.code(409).send({ error: 'reentry_limit', message: 'Ре-энтри закончились' });
      }

      try {
        await debit(db, {
          userId: user.id,
          amount: tournament.buyin,
          reason: 'tournament_entry',
          note: `ре-энтри в турнире «${tournament.name}»`,
        });
      } catch {
        return reply.code(402).send({
          error: 'insufficient_funds',
          message: 'Недостаточно фишек для ре-энтри',
        });
      }

      await db
        .update(tournamentEntries)
        .set({
          status: 'playing',
          stack: tournament.startingStack,
          reentries: entry.reentries + 1,
          eliminatedAt: null,
          place: null,
        })
        .where(
          and(
            eq(tournamentEntries.tournamentId, params.tournamentId),
            eq(tournamentEntries.userId, user.id),
          ),
        );

      const seats = await db
        .select({ tableId: tableSeats.tableId })
        .from(tableSeats)
        .innerJoin(pokerTables, eq(tableSeats.tableId, pokerTables.id))
        .where(
          and(
            eq(pokerTables.tournamentId, params.tournamentId),
            eq(tableSeats.userId, user.id),
          ),
        );

      for (const seat of seats) {
        await db
          .update(tableSeats)
          .set({ stack: tournament.startingStack, status: 'occupied' })
          .where(and(eq(tableSeats.tableId, seat.tableId), eq(tableSeats.userId, user.id)));
        await broadcastTable(seat.tableId);
      }

      return { ok: true, reentries: entry.reentries + 1, stack: tournament.startingStack };
    },
  );
  app.post('/api/admin/tournaments', { preHandler: requireSuperAdmin }, async (request, reply) => {
    const body = parseBody(CreateTournament, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const [created] = await db
      .insert(tournaments)
      .values({
        name: body.name,
        status: body.status,
        buyin: body.buyin,
        fee: 0,
        startingStack: body.startingStack,
        startsAt: body.startsAt ? new Date(body.startsAt) : null,
        levelSeconds: body.levelSeconds,
        rebuysAllowed: body.rebuysAllowed,
        rakePercent: body.rakePercent,
        lateRegUntilLevel: body.lateRegUntilLevel,
        maxEntries: body.maxEntries ?? null,
        blindStructure: body.levels as never,
        payoutStructure: [
          { place: 1, percent: 50 },
          { place: 2, percent: 30 },
          { place: 3, percent: 20 },
        ] as never,
      })
      .returning({ id: tournaments.id, name: tournaments.name });

    await writeAudit(db, {
      actorId: user.id,
      action: 'tournament.create',
      targetType: 'tournament',
      targetId: created?.id ?? undefined,
      payload: { name: body.name, buyin: body.buyin, entries: body.maxEntries ?? null },
      ip: request.ip,
    });

    return reply.code(201).send({ tournament: created });
  });

  /**
   * Правка турнира. Причина обязательна и попадает в аудит.
   * Условия игры меняет только супер-админ, дату и видимость — любой админ.
   */
  app.patch('/api/admin/tournaments/:tournamentId', { preHandler: requireSuperAdmin }, async (request, reply) => {
    const params = parseBody(Params, request.params);
    const body = parseBody(UpdateTournament, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const conditionChanges = CONDITION_FIELDS.filter((field) => body[field] !== undefined);
    if (conditionChanges.length > 0 && user.role !== 'super_admin') {
      return reply.code(403).send({
        error: 'forbidden',
        message: 'Условия турнира меняет только супер-админ',
      });
    }

    const [existing] = await db
      .select({ id: tournaments.id, name: tournaments.name, startsAt: tournaments.startsAt })
      .from(tournaments)
      .where(eq(tournaments.id, params.tournamentId))
      .limit(1);

    if (!existing) {
      return reply.code(404).send({ error: 'not_found', message: 'Турнир не найден' });
    }

    const patch: Record<string, unknown> = {};
    if (body.startsAt !== undefined) {
      patch.startsAt = body.startsAt ? new Date(body.startsAt) : null;
    }
    if (body.status !== undefined) patch.status = body.status;
    if (body.hidden !== undefined) patch.hidden = body.hidden;
    for (const field of conditionChanges) {
      patch[field] = body[field];
    }

    await db.update(tournaments).set(patch).where(eq(tournaments.id, params.tournamentId));

    await writeAudit(db, {
      actorId: user.id,
      action: 'tournament.update',
      targetType: 'tournament',
      targetId: params.tournamentId,
      payload: {
        reason: body.reason,
        name: existing.name,
        changes: {
          startsAt: body.startsAt ?? undefined,
          status: body.status,
          hidden: body.hidden,
          ...Object.fromEntries(conditionChanges.map((field) => [field, body[field]])),
        },
      },
      ip: request.ip,
    });

    return { id: params.tournamentId, updated: Object.keys(patch) };
  });
  /** Список турниров для админки, включая черновики. */
  app.get('/api/admin/tournaments', { preHandler: requireSuperAdmin }, async () => {
    const db = await getDb();

    const rows = await db
      .select({
        id: tournaments.id,
        name: tournaments.name,
        status: tournaments.status,
        buyin: tournaments.buyin,
        startingStack: tournaments.startingStack,
        startsAt: tournaments.startsAt,
        rebuysAllowed: tournaments.rebuysAllowed,
        rakePercent: tournaments.rakePercent,
        maxEntries: tournaments.maxEntries,
        entries: sql<number>`(select count(*) from tournament_entries e where e.tournament_id = ${tournaments.id})::int`,
      })
      .from(tournaments)
      .orderBy(sql`${tournaments.startsAt} desc nulls last`);

        return { tournaments: rows };
  });

  /** Переключить статус: анонс, открытая регистрация, идёт, завершён. */
  app.patch(
    '/api/admin/tournaments/:tournamentId/status',
    { preHandler: requireSuperAdmin },
    async (request) => {
      const params = parseBody(Params, request.params);
      const body = parseBody(StatusBody, request.body);
      const { user } = getAuth(request);
      const db = await getDb();

      await db
        .update(tournaments)
        .set({ status: body.status })
        .where(eq(tournaments.id, params.tournamentId));

      await writeAudit(db, {
        actorId: user.id,
        action: 'tournament.status',
        targetType: 'tournament',
        targetId: params.tournamentId,
        payload: { status: body.status },
        ip: request.ip,
      });

      return { id: params.tournamentId, status: body.status };
    },
  );
}

/** Сколько участников уже записалось (для админки и лобби). */
export async function countEntries(tournamentId: string): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ value: count() })
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournamentId));
  return Number(row?.value ?? 0);
}

/** Ближайший анонсированный турнир, если он есть. */
export async function nextTournament(): Promise<{ name: string; startsAt: Date | null } | null> {
  const db = await getDb();
  const [row] = await db
    .select({ name: tournaments.name, startsAt: tournaments.startsAt })
    .from(tournaments)
    .where(
      and(
        inArray(tournaments.status, ['announced', 'registration']),
      ),
    )
    .orderBy(asc(tournaments.startsAt))
    .limit(1);

  return row ?? null;
}
