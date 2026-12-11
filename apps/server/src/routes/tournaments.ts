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
import { prepareTables, prizeFund, startTournamentNow } from '../services/tournament-lifecycle';
import { TableRuntime, getTableRuntime } from '../services/table';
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
  breakAfterLevel: z.number().int().min(0).max(60).default(6),
  breakSeconds: z.number().int().min(0).max(3600).default(600),
  payoutStructure: z
    .array(z.object({ place: z.number().int().min(1).max(20), percent: z.number().int().min(1).max(100) }))
    .min(1)
    .max(10)
    .optional(),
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
  breakAfterLevel: z.number().int().min(0).max(60).optional(),
  breakSeconds: z.number().int().min(0).max(3600).optional(),
  payoutStructure: z
    .array(z.object({ place: z.number().int().min(1).max(20), percent: z.number().int().min(1).max(100) }))
    .min(1)
    .max(10)
    .optional(),
  rebuysAllowed: z.number().int().min(0).max(10).optional(),
  rakePercent: z.number().int().min(0).max(50).optional(),
  lateRegUntilLevel: z.number().int().min(0).max(30).optional(),
  maxEntries: z.number().int().min(2).max(2000).nullable().optional(),
});

/** РџРѕР»СЏ, РєРѕС‚РѕСЂС‹Рµ РјРµРЅСЏСЋС‚ СѓСЃР»РѕРІРёСЏ РёРіСЂС‹: С‚РѕР»СЊРєРѕ СЃСѓРїРµСЂ-Р°РґРјРёРЅ. */
const CONDITION_FIELDS = [
  'buyin',
  'startingStack',
  'levelSeconds',
  'breakAfterLevel',
  'breakSeconds',
  'payoutStructure',
  'rebuysAllowed',
  'rakePercent',
  'lateRegUntilLevel',
  'maxEntries',
] as const;

const StatusBody = z.object({
  status: z.enum(['draft', 'announced', 'registration', 'running', 'finished']),
});

/**
 * РўСѓСЂРЅРёСЂС‹: СЃРѕР·РґР°РЅРёРµ Рё Р°РЅРѕРЅСЃС‹.
 *
 * РџРѕРєР° СЌС‚Рѕ С„СѓРЅРґР°РјРµРЅС‚ вЂ” СЃРѕР·РґР°РЅРёРµ, СЃС‚Р°С‚СѓСЃС‹ Рё РєР°СЂС‚РѕС‡РєР° РІ Р»РѕР±Р±Рё. Р РµРіРёСЃС‚СЂР°С†РёСЏ,
 * СЃС‚РѕР»С‹ Рё РІС‹РїР»Р°С‚С‹ РїСЂРёРґСѓС‚ СЃР»РµРґСѓСЋС‰РёРјРё СЌС‚Р°РїР°РјРё.
 */
/** Р§Р°СЃС‹ РІ РїР°РјСЏС‚Рё; РїРѕСЃР»Рµ СЂРµСЃС‚Р°СЂС‚Р° РїРѕРґРЅРёРјР°РµРј РёС… СЃ СЃРѕС…СЂР°РЅС‘РЅРЅРѕР№ С‚РѕС‡РєРё. */
function ensureClock(tournament: {
  id: string;
  status: string;
  clockStartedAt: Date | null;
  levelSeconds: number;
  breakAfterLevel: number;
  breakSeconds: number;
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
    breakAfterLevel: tournament.breakAfterLevel,
    breakSeconds: tournament.breakSeconds,
  });
}
/**
 * Место для поздней регистрации: свободное и без идущей раздачи.
 * Сажать посреди руки нельзя — это ломает движок и стек.
 */
/** Есть ли вообще свободное место за столами турнира. */
async function hasFreeSeat(
  db: Awaited<ReturnType<typeof getDb>>,
  tournamentId: string,
): Promise<boolean> {
  const tables = await db
    .select({ id: pokerTables.id, maxSeats: pokerTables.maxSeats })
    .from(pokerTables)
    .where(and(eq(pokerTables.tournamentId, tournamentId), eq(pokerTables.status, 'open')));

  for (const table of tables) {
    const seats = await db
      .select({ seatIndex: tableSeats.seatIndex })
      .from(tableSeats)
      .where(eq(tableSeats.tableId, table.id));
    if (seats.length < table.maxSeats) return true;
  }

  return false;
}

async function findLateSeat(
  db: Awaited<ReturnType<typeof getDb>>,
  tournamentId: string,
  userId: string,
): Promise<{ tableId: string; seatIndex: number; tableNo: number } | null> {
  const tables = await db
    .select({ id: pokerTables.id, maxSeats: pokerTables.maxSeats })
    .from(pokerTables)
    .where(
      and(eq(pokerTables.tournamentId, tournamentId), eq(pokerTables.status, 'open')),
    )
    .orderBy(asc(pokerTables.createdAt));

  for (const [index, table] of tables.entries()) {
    const seats = await db
      .select({ seatIndex: tableSeats.seatIndex })
      .from(tableSeats)
      .where(eq(tableSeats.tableId, table.id));

    if (seats.length >= table.maxSeats) continue;

    const runtime = await getTableRuntime(table.id).catch(() => null);
    if (runtime?.isHandInProgress) continue;

    const taken = new Set(seats.map((seat) => seat.seatIndex));
    let seatIndex = 0;
    while (taken.has(seatIndex)) seatIndex += 1;

    if (seatIndex >= table.maxSeats) continue;
    return { tableId: table.id, seatIndex, tableNo: index + 1 };
  }

  void userId;
  return null;
}

export async function tournamentRoutes(app: FastifyInstance): Promise<void> {
  /** РђРЅРѕРЅСЃС‹ РґР»СЏ Р»РѕР±Р±Рё. Р”РѕСЃС‚СѓРїРЅРѕ РІСЃРµРј Р°РІС‚РѕСЂРёР·РѕРІР°РЅРЅС‹Рј. */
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
        entries: sql<number>`(select count(*)::int from tournament_entries e where e.tournament_id = tournaments.id)`,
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
          lateRegOpen: (() => {
            const current = row.status === 'running' ? currentLevel(row.id) : null;
            const lateUntil = row.lateRegUntilLevel > 0 ? row.lateRegUntilLevel : 0;
            return Boolean(current && !current.onBreak && lateUntil > 0 && current.level <= lateUntil);
          })(),
        };
      }),
    };
  });

  /** РњРѕСЏ Р·Р°СЏРІРєР° РЅР° С‚СѓСЂРЅРёСЂ, РµСЃР»Рё СЂРµРіРёСЃС‚СЂР°С†РёСЏ СѓР¶Рµ РѕС‚РєСЂС‹С‚Р°. */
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
   * РџРѕРґРіРѕС‚РѕРІРёС‚СЊ С‚СѓСЂРЅРёСЂРЅС‹Рµ СЃС‚РѕР»С‹ Рё СЂР°СЃСЃР°РґРёС‚СЊ РІСЃРµС… Р·Р°РїРёСЃР°РІС€РёС…СЃСЏ.
   * РџРѕРєР° Р±РµР· Р±Р°Р»Р°РЅСЃРёСЂРѕРІРєРё: РёРіСЂРѕРєРё СЂР°СЃРєР»Р°РґС‹РІР°СЋС‚СЃСЏ РїРѕ РєСЂСѓРіСѓ.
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
        return reply.code(404).send({ error: 'not_found', message: 'РўСѓСЂРЅРёСЂ РЅРµ РЅР°Р№РґРµРЅ' });
      }

      const entries = await db
        .select({ userId: tournamentEntries.userId })
        .from(tournamentEntries)
        .where(eq(tournamentEntries.tournamentId, params.tournamentId))
        .orderBy(asc(tournamentEntries.registeredAt));

      if (entries.length === 0) {
        return reply.code(409).send({ error: 'no_players', message: 'РќРµРєРѕРіРѕ СЂР°СЃСЃР°Р¶РёРІР°С‚СЊ' });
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
            name: `${tournament.name} В· РЎС‚РѕР» ${tableNo + 1}`,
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
  /** Р—Р°РїРёСЃР°С‚СЊСЃСЏ РЅР° С‚СѓСЂРЅРёСЂ: СЃРїРёСЃР°РЅРёРµ Р±Р°Р№-РёРЅР° СЃ РєРѕС€РµР»СЊРєР°. */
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
        return reply.code(404).send({ error: 'not_found', message: 'РўСѓСЂРЅРёСЂ РЅРµ РЅР°Р№РґРµРЅ' });
      }
      let lateRegistration = false;
      if (tournament.status === 'running') {
        const level = currentLevel(params.tournamentId);
        const lateUntil =
          tournament.lateRegUntilLevel > 0 ? tournament.lateRegUntilLevel : 0;
        if (!level || level.onBreak || lateUntil === 0 || level.level > lateUntil) {
          return reply.code(409).send({
            error: 'registration_closed',
            message: 'Регистрация на этот турнир закрыта',
          });
        }
        lateRegistration = true;
      } else if (tournament.status !== 'registration') {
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
        return reply.code(409).send({ error: 'already_registered', message: 'Р’С‹ СѓР¶Рµ Р·Р°РїРёСЃР°РЅС‹' });
      }

      const [seats] = await db
        .select({ value: count() })
        .from(tournamentEntries)
        .where(eq(tournamentEntries.tournamentId, params.tournamentId));

      if (tournament.maxEntries !== null && Number(seats?.value ?? 0) >= tournament.maxEntries) {
        return reply.code(409).send({ error: 'tournament_full', message: 'РњРµСЃС‚ Р±РѕР»СЊС€Рµ РЅРµС‚' });
      }

      const lateSeat = lateRegistration
        ? await findLateSeat(db, params.tournamentId, user.id)
        : null;

      if (lateRegistration && !lateSeat && !(await hasFreeSeat(db, params.tournamentId))) {
        return reply.code(409).send({
          error: 'tournament_full',
          message: 'За столами нет свободных мест',
        });
      }


      try {
        await debit(db, {
          userId: user.id,
          amount: tournament.buyin,
          reason: 'tournament_entry',
          note: `РІС…РѕРґ РІ С‚СѓСЂРЅРёСЂ В«${tournament.name}В»`,
        });
      } catch {
        return reply.code(402).send({
          error: 'insufficient_funds',
          message: 'РќРµРґРѕСЃС‚Р°С‚РѕС‡РЅРѕ С„РёС€РµРє РґР»СЏ Р±Р°Р№-РёРЅР°',
        });
      }

      await db.insert(tournamentEntries).values({
        tournamentId: params.tournamentId,
        userId: user.id,
        stack: tournament.startingStack,
        status: lateRegistration ? 'playing' : 'registered',
      });


      if (lateRegistration && lateSeat) {
        await db.insert(tableSeats).values({
          tableId: lateSeat.tableId,
          seatIndex: lateSeat.seatIndex,
          userId: user.id,
          stack: tournament.startingStack,
          status: 'occupied',
        });

        await db
          .insert(tournamentSeats)
          .values({
            tournamentId: params.tournamentId,
            userId: user.id,
            tableNo: lateSeat.tableNo,
            seatNo: lateSeat.seatIndex,
          })
          .onConflictDoNothing();

        TableRuntime.forget(lateSeat.tableId);
        await broadcastTable(lateSeat.tableId);
      }
      await writeAudit(db, {
        actorId: user.id,
        action: 'tournament.register',
        targetType: 'tournament',
        targetId: params.tournamentId,
        payload: { buyin: tournament.buyin, name: tournament.name },
        ip: request.ip,
      });

      return reply.code(201).send({
        ok: true,
        buyin: tournament.buyin,
        queued: Boolean(lateRegistration && !lateSeat),
      });
    },
  );

  /** РћС‚РјРµРЅРёС‚СЊ Р·Р°СЏРІРєСѓ Рё РІРµСЂРЅСѓС‚СЊ Р±Р°Р№-РёРЅ, РїРѕРєР° СЂРµРіРёСЃС‚СЂР°С†РёСЏ РѕС‚РєСЂС‹С‚Р°. */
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
          message: 'РћС‚РјРµРЅРёС‚СЊ Р·Р°СЏРІРєСѓ РјРѕР¶РЅРѕ С‚РѕР»СЊРєРѕ РґРѕ СЃС‚Р°СЂС‚Р°',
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
        return reply.code(404).send({ error: 'not_registered', message: 'Р—Р°СЏРІРєРё РЅРµС‚' });
      }

      await credit(db, {
        userId: user.id,
        amount: tournament.buyin,
        reason: 'tournament_entry',
        note: `РІРѕР·РІСЂР°С‚ Р·Р° С‚СѓСЂРЅРёСЂ В«${tournament.name}В»`,
      });

      return { ok: true, refunded: tournament.buyin };
    },
  );

  /** РЎРїРёСЃРѕРє СѓС‡Р°СЃС‚РЅРёРєРѕРІ С‚СѓСЂРЅРёСЂР°. */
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
  /** РЎРѕР·РґР°С‚СЊ С‚СѓСЂРЅРёСЂ. РўРѕР»СЊРєРѕ Р°РґРјРёРЅ РєР»СѓР±Р°. */
  /** РџРѕР»РЅР°СЏ РєР°СЂС‚РёРЅР° С‚СѓСЂРЅРёСЂР°: СѓСЂРѕРІРµРЅСЊ, СѓС‡Р°СЃС‚РЅРёРєРё, СЃС‚РѕР»С‹, РїСЂРёР·РѕРІРѕР№ С„РѕРЅРґ. */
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
        return reply.code(404).send({ error: 'not_found', message: 'РўСѓСЂРЅРёСЂ РЅРµ РЅР°Р№РґРµРЅ' });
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
          addons: tournamentEntries.addons,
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

      // РЎС‚РµРє РІ Р·Р°СЏРІРєРµ вЂ” СЃС‚Р°СЂС‚РѕРІС‹Р№; С‚РµРєСѓС‰РёР№ Р¶РёРІС‘С‚ Р·Р° СЃС‚РѕР»РѕРј.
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

      const fund = prizeFund(tournament, entries);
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
  /** Р—Р°РїСѓСЃС‚РёС‚СЊ С‚СѓСЂРЅРёСЂ: С‡Р°СЃС‹ СѓСЂРѕРІРЅРµР№ Рё Р°РєС‚РёРІР°С†РёСЏ Р·Р°СЏРІРѕРє. */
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
        return reply.code(404).send({ error: 'not_found', message: 'РўСѓСЂРЅРёСЂ РЅРµ РЅР°Р№РґРµРЅ' });
      }

      if (tournament.status === 'running' || tournament.status === 'finished') {
        return reply.code(409).send({
          error: 'already_started',
          message: 'Турнир уже запущен',
        });
      }

      const entryRows = await db
        .select({ value: count() })
        .from(tournamentEntries)
        .where(eq(tournamentEntries.tournamentId, params.tournamentId));
      const entryCount = Number(entryRows[0]?.value ?? 0);

      if (entryCount < 2) {
        return reply.code(409).send({
          error: 'not_enough_players',
          message: 'Р”Р»СЏ С‚СѓСЂРЅРёСЂР° РЅСѓР¶РЅРѕ РјРёРЅРёРјСѓРј РґРІР° РёРіСЂРѕРєР°',
        });
      }

      // РћР±С‰РёР№ Р·Р°РїСѓСЃРє: СЂР°СЃСЃР°РґРєР°, С‡Р°СЃС‹, СЃС‚Р°С‚СѓСЃС‹ Рё СЂР°СЃСЃС‹Р»РєР° СЃС‚РѕР»Р°Рј.
      const result = await startTournamentNow(db, tournament);
      return { started: true, tables: result.tables.length, level: result.level };
    },
  );

  /** РЎРѕСЃС‚РѕСЏРЅРёРµ С‚СѓСЂРЅРёСЂР°: СѓСЂРѕРІРµРЅСЊ, Р±Р»Р°Р№РЅРґС‹, РѕСЃС‚Р°С‚РѕРє РІСЂРµРјРµРЅРё. */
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
        return reply.code(404).send({ error: 'not_found', message: 'РўСѓСЂРЅРёСЂ РЅРµ РЅР°Р№РґРµРЅ' });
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

  /** Р Рµ-СЌРЅС‚СЂРё: РІРµСЂРЅСѓС‚СЊСЃСЏ СЃ РїРѕР»РЅС‹Рј СЃС‚РµРєРѕРј, РїРѕРєР° РЅРµ Р±С‹Р»Рѕ РїРµСЂРµСЂС‹РІР°. */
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
        return reply.code(409).send({ error: 'not_running', message: 'РўСѓСЂРЅРёСЂ РЅРµ РёРґС‘С‚' });
      }

      const level = currentLevel(params.tournamentId);
      const lateUntil = tournament.lateRegUntilLevel > 0 ? tournament.lateRegUntilLevel : 6;
      if (!level || level.onBreak || level.level > lateUntil) {
        return reply.code(409).send({
          error: 'reentry_closed',
          message: 'Р Рµ-СЌРЅС‚СЂРё РґРѕСЃС‚СѓРїРµРЅ С‚РѕР»СЊРєРѕ РґРѕ РїРµСЂРµСЂС‹РІР°',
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
        return reply.code(404).send({ error: 'not_registered', message: 'Р—Р°СЏРІРєРё РЅРµС‚' });
      }
      if (entry.status === 'playing' || entry.status === 'paid') {
        return reply.code(409).send({ error: 'still_playing', message: 'Р’С‹ РµС‰С‘ РІ РёРіСЂРµ' });
      }
      if (entry.reentries >= tournament.rebuysAllowed) {
        return reply.code(409).send({ error: 'reentry_limit', message: 'Р Рµ-СЌРЅС‚СЂРё Р·Р°РєРѕРЅС‡РёР»РёСЃСЊ' });
      }

      try {
        await debit(db, {
          userId: user.id,
          amount: tournament.buyin,
          reason: 'tournament_entry',
          note: `СЂРµ-СЌРЅС‚СЂРё РІ С‚СѓСЂРЅРёСЂРµ В«${tournament.name}В»`,
        });
      } catch {
        return reply.code(402).send({
          error: 'insufficient_funds',
          message: 'РќРµРґРѕСЃС‚Р°С‚РѕС‡РЅРѕ С„РёС€РµРє РґР»СЏ СЂРµ-СЌРЅС‚СЂРё',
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


    const payout = body.payoutStructure ?? [
      { place: 1, percent: 50 },
      { place: 2, percent: 30 },
      { place: 3, percent: 20 },
    ];
    const payoutSum = payout.reduce((sum, row) => sum + row.percent, 0);
    const payoutPlaces = new Set(payout.map((row) => row.place));
    if (payoutSum > 100 || payoutPlaces.size !== payout.length) {
      return reply.code(400).send({
        error: 'bad_payout',
        message: 'Выплаты: места без повторов, сумма процентов не больше 100',
      });
    }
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
        breakAfterLevel: body.breakAfterLevel,
        breakSeconds: body.breakSeconds,
        rebuysAllowed: body.rebuysAllowed,
        rakePercent: body.rakePercent,
        lateRegUntilLevel: body.lateRegUntilLevel,
        maxEntries: body.maxEntries ?? null,
        blindStructure: body.levels as never,
        payoutStructure: (body.payoutStructure ?? [
          { place: 1, percent: 50 },
          { place: 2, percent: 30 },
          { place: 3, percent: 20 },
        ]) as never,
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
   * РџСЂР°РІРєР° С‚СѓСЂРЅРёСЂР°. РџСЂРёС‡РёРЅР° РѕР±СЏР·Р°С‚РµР»СЊРЅР° Рё РїРѕРїР°РґР°РµС‚ РІ Р°СѓРґРёС‚.
   * РЈСЃР»РѕРІРёСЏ РёРіСЂС‹ РјРµРЅСЏРµС‚ С‚РѕР»СЊРєРѕ СЃСѓРїРµСЂ-Р°РґРјРёРЅ, РґР°С‚Сѓ Рё РІРёРґРёРјРѕСЃС‚СЊ вЂ” Р»СЋР±РѕР№ Р°РґРјРёРЅ.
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
        message: 'РЈСЃР»РѕРІРёСЏ С‚СѓСЂРЅРёСЂР° РјРµРЅСЏРµС‚ С‚РѕР»СЊРєРѕ СЃСѓРїРµСЂ-Р°РґРјРёРЅ',
      });
    }

    const [existing] = await db
      .select({ id: tournaments.id, name: tournaments.name, startsAt: tournaments.startsAt })
      .from(tournaments)
      .where(eq(tournaments.id, params.tournamentId))
      .limit(1);

    if (!existing) {
      return reply.code(404).send({ error: 'not_found', message: 'РўСѓСЂРЅРёСЂ РЅРµ РЅР°Р№РґРµРЅ' });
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
  /** РЎРїРёСЃРѕРє С‚СѓСЂРЅРёСЂРѕРІ РґР»СЏ Р°РґРјРёРЅРєРё, РІРєР»СЋС‡Р°СЏ С‡РµСЂРЅРѕРІРёРєРё. */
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
        entries: sql<number>`(select count(*)::int from tournament_entries e where e.tournament_id = tournaments.id)`,
      })
      .from(tournaments)
      .orderBy(sql`${tournaments.startsAt} desc nulls last`);

        return { tournaments: rows };
  });

  /** РџРµСЂРµРєР»СЋС‡РёС‚СЊ СЃС‚Р°С‚СѓСЃ: Р°РЅРѕРЅСЃ, РѕС‚РєСЂС‹С‚Р°СЏ СЂРµРіРёСЃС‚СЂР°С†РёСЏ, РёРґС‘С‚, Р·Р°РІРµСЂС€С‘РЅ. */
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

/** РЎРєРѕР»СЊРєРѕ СѓС‡Р°СЃС‚РЅРёРєРѕРІ СѓР¶Рµ Р·Р°РїРёСЃР°Р»РѕСЃСЊ (РґР»СЏ Р°РґРјРёРЅРєРё Рё Р»РѕР±Р±Рё). */
export async function countEntries(tournamentId: string): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select({ value: count() })
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournamentId));
  return Number(row?.value ?? 0);
}

/** Р‘Р»РёР¶Р°Р№С€РёР№ Р°РЅРѕРЅСЃРёСЂРѕРІР°РЅРЅС‹Р№ С‚СѓСЂРЅРёСЂ, РµСЃР»Рё РѕРЅ РµСЃС‚СЊ. */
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
