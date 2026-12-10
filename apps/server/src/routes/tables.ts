import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../db/client';
import { pokerTables, tableSeats, tableWaitlist, users } from '../db/schema';
import { authenticate, getAuth, requireSuperAdmin } from '../http/auth';
import { parseBody } from '../http/validation';
import { badRequest, forbidden } from '../lib/errors';
import { broadcastTable } from '../realtime';
import { TableRuntime, getTableRuntime } from '../services/table';
import { ensureDefaultTables, ensureSpareTable } from '../services/table-catalog';

const UUID = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Некорректный идентификатор',
  );

const TableParams = z.object({ tableId: UUID });

const CreateTableBody = z.object({
  name: z.string().trim().min(1).max(60),
  smallBlind: z.coerce.number().int().positive().max(100_000),
  bigBlind: z.coerce.number().int().positive().max(200_000),
  maxSeats: z.coerce.number().int().optional(),
});

const SitBody = z.object({
  /** Не указана — берём стек возврата после таймаута. */
  amount: z.coerce.number().int().positive().max(1_000_000_000).optional(),
  /** Наблюдатель может выбрать конкретное место. */
  seatIndex: z.coerce.number().int().min(0).max(8).optional(),
});

export async function tableRoutes(app: FastifyInstance): Promise<void> {
  /** Список столов и информация, за каким столом сидит игрок. */
  app.get('/api/tables', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);

    // Три базовых профиля стола всегда открыты: 5/10, 25/50 и Heads Up.
    await ensureDefaultTables(db);

    // Турнирные столы живут на странице турнира, а не в кэш-лобби.
    const tables = (await db
      .select()
      .from(pokerTables)
      .where(and(eq(pokerTables.status, 'open'), eq(pokerTables.kind, 'cash'))))
      // Сначала большие столы, потом heads-up: короткий стол — отдельная игра,
      // и в общем списке она не должна разрывать лимиты 6-max.
      .sort(
        (left, right) =>
          right.maxSeats - left.maxSeats ||
          left.smallBlind - right.smallBlind ||
          left.name.localeCompare(right.name),
      );

    const seats = await db
      .select({
        tableId: tableSeats.tableId,
        userId: tableSeats.userId,
        stack: tableSeats.stack,
        seatIndex: tableSeats.seatIndex,
        nickname: users.nickname,
        role: users.role,
      })
      .from(tableSeats)
      .innerJoin(users, eq(users.id, tableSeats.userId));

    // Игроки за каждым столом: карточка в лобби показывает состав и стеки.
    const playersByTable = new Map<
      string,
      Array<{ userId: string; nickname: string; stack: number; seatIndex: number; role: string }>
    >();
    for (const seat of seats) {
      const list = playersByTable.get(seat.tableId) ?? [];
      list.push({
        userId: seat.userId,
        nickname: seat.nickname,
        stack: seat.stack,
        seatIndex: seat.seatIndex,
        role: seat.role,
      });
      playersByTable.set(seat.tableId, list);
    }

    const waitlistRows = await db.select().from(tableWaitlist);

    // Места считаем по всем открытым столам, включая турнирные:
    // иначе игрок не увидит кнопку «Вернуться» за турнирный стол.
    const allOpen = await db
      .select({
        id: pokerTables.id,
        name: pokerTables.name,
        kind: pokerTables.kind,
        tournamentId: pokerTables.tournamentId,
      })
      .from(pokerTables)
      .where(eq(pokerTables.status, 'open'))
      .limit(500);
    const openIds = new Set(allOpen.map((row) => row.id));
    const openTables = new Map(allOpen.map((row) => [row.id, row]));

    // Игрок может сидеть за несколькими столами одновременно.
    const mySeats = seats.filter(
      (seat) => seat.userId === user.id && openIds.has(seat.tableId),
    );
    const mine = mySeats[0];

    const myTables: Array<{
      tableId: string;
      name: string;
      stack: number;
      sittingOut: boolean;
      kind: string;
      tournamentId: string | null;
    }> = [];

    for (const seat of mySeats) {
      const table = tables.find((entry) => entry.id === seat.tableId);
      let sittingOut = false;
      let leaving = false;

      try {
        const runtime = await getTableRuntime(seat.tableId);
        const player = runtime.seatedPlayers.find((entry) => entry.userId === user.id);
        sittingOut = player?.status === 'sitting_out';
        leaving = player?.status === 'leaving';
      } catch {
        // Срез не поднялся — показываем место как есть.
      }

      if (leaving) continue;
      myTables.push({
        tableId: seat.tableId,
        name: table?.name ?? openTables.get(seat.tableId)?.name ?? 'Стол',
        kind: openTables.get(seat.tableId)?.kind ?? 'cash',
        tournamentId: openTables.get(seat.tableId)?.tournamentId ?? null,
        stack: seat.stack,
        sittingOut,
      });
    }

    // Если игрок нажал «Выйти» и доигрывает руку — считаем, что он уже в лобби.
    let leaving = false;
    if (mine) {
      try {
        const runtime = await getTableRuntime(mine.tableId);
        leaving = runtime.seatedPlayers.some(
          (player) => player.userId === user.id && player.status === 'leaving',
        );
      } catch {
        leaving = false;
      }
    }

    return {
      tables: tables.map((table) => ({
        id: table.id,
        name: table.name,
        smallBlind: table.smallBlind,
        bigBlind: table.bigBlind,
        minBuyin: table.minBuyin,
        maxBuyin: table.maxBuyin,
        maxSeats: table.maxSeats,
        isBotTable: table.isBotTable,
        seated: seats.filter((seat) => seat.tableId === table.id).length,
        players: (playersByTable.get(table.id) ?? [])
          .sort((left, right) => left.seatIndex - right.seatIndex)
          .map((player) => ({
            userId: player.userId,
            nickname: player.nickname,
            stack: player.stack,
            role: player.role,
          })),
        waitlist: waitlistRows.filter((row) => row.tableId === table.id).length,
        myWaitlistPosition: (() => {
          const queue = waitlistRows
            .filter((row) => row.tableId === table.id)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
          const index = queue.findIndex((row) => row.userId === user.id);
          return index >= 0 ? index + 1 : null;
        })(),
      })),
      myTable: myTables[0] ? { tableId: myTables[0].tableId, stack: myTables[0].stack } : null,
      myTables,
    };
  });

  /** Срез стола по HTTP: нужен для первого рендера до websocket. */
  app.get('/api/tables/:tableId', { preHandler: authenticate }, async (request) => {
    const params = parseBody(TableParams, request.params);
    const { user } = getAuth(request);
    const runtime = await getTableRuntime(params.tableId);
    return { view: runtime.clientView(user.id) };
  });

  app.post('/api/tables/:tableId/sit', { preHandler: authenticate }, async (request) => {
    const params = parseBody(TableParams, request.params);
    const body = parseBody(SitBody, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const runtime = await TableRuntime.load(db, params.tableId);
    // После таймаута игрок возвращается ровно с тем стеком, что у него был.
    const amount = body.amount ?? runtime.timeoutReturnFor(user.id);
    if (!amount) {
      throw badRequest('amount_required', 'Укажите сумму закупки');
    }

    const player = await runtime.sit(db, user.id, amount, body.seatIndex);

    // Сел за стол — из очереди выходим автоматически.
    await db
      .delete(tableWaitlist)
      .where(
        and(eq(tableWaitlist.tableId, params.tableId), eq(tableWaitlist.userId, user.id)),
      );

    // Стол заполнился — открываем ещё один того же профиля, чтобы
    // следующему игроку не пришлось ждать.
    const seatCount = await db
      .select({ id: tableSeats.id })
      .from(tableSeats)
      .where(eq(tableSeats.tableId, params.tableId));

    if (seatCount.length >= runtime.table.maxSeats) {
      await ensureSpareTable(db, params.tableId);
    }

    await broadcastTable(params.tableId);

    return { stack: player.stack, seatIndex: player.seatIndex };
  });

  /** Принудительный выход: клиент уходит в лобби сразу, место освобождается в конце руки. */
  /** Лист ожидания: встать в очередь или выйти из неё. */
  app.post('/api/tables/:tableId/waitlist', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(TableParams, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const body = (request.body ?? {}) as { join?: boolean };

    if (body.join === false) {
      await db
        .delete(tableWaitlist)
        .where(
          and(eq(tableWaitlist.tableId, params.tableId), eq(tableWaitlist.userId, user.id)),
        );
    } else {
      const seated = await db
        .select({ id: tableSeats.id })
        .from(tableSeats)
        .where(
          and(eq(tableSeats.tableId, params.tableId), eq(tableSeats.userId, user.id)),
        )
        .limit(1);

      if (seated.length > 0) {
        return reply.code(409).send({
          error: 'already_seated',
          message: 'Вы уже сидите за этим столом',
        });
      }

      await db
        .insert(tableWaitlist)
        .values({ tableId: params.tableId, userId: user.id })
        .onConflictDoNothing();
    }

    const queue = await db
      .select()
      .from(tableWaitlist)
      .where(eq(tableWaitlist.tableId, params.tableId));

    return { waitlist: queue.length };
  });
  /** Сидаут: место сохраняется, новые раздачи игрок не получает. */
  /** Освободить все места за всеми открытыми столами (чистка после тестов). */
  app.post('/api/admin/tables/clear', { preHandler: requireSuperAdmin }, async (request) => {
    const db = await getDb();
    const openTables = await db
      .select() 
      .from(pokerTables)
      .where(eq(pokerTables.status, 'open'));

    let removed = 0;
    let refunded = 0;
    const skipped: string[] = [];

    for (const table of openTables) {
      const runtime = await TableRuntime.load(db, table.id);
      try {
        const result = await runtime.clearAll(db);
        removed += result.removed;
        refunded += result.refunded;
        await broadcastTable(table.id);
      } catch (cause) {
        skipped.push(
          `${table.name}: ${cause instanceof Error ? cause.message : 'не удалось'}`,
        );
      }
    }

    return { tables: openTables.length, removed, refunded, skipped };
  });

  /**
   * Докупка за столом. Главный сценарий — игрок обнулился и в течение
   * REBUY_SECONDS решает, играть дальше или уйти в наблюдатели.
   */
  app.post('/api/tables/:tableId/rebuy', { preHandler: authenticate }, async (request) => {
    const params = parseBody(TableParams, request.params);
    const body = parseBody(SitBody, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const runtime = await TableRuntime.load(db, params.tableId);
    if (!body.amount) {
      throw badRequest('amount_required', 'Укажите сумму докупки');
    }

    const player = await runtime.rebuy(db, user.id, body.amount);

    await broadcastTable(params.tableId);
    return { stack: player.stack };
  });

  app.post('/api/tables/:tableId/sit-out', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(TableParams, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const body = (request.body ?? {}) as { sittingOut?: boolean };
    const runtime = await TableRuntime.load(db, params.tableId);

    try {
      await runtime.setSittingOut(db, user.id, body.sittingOut !== false);
    } catch (cause) {
      return reply.code(409).send({
        error: 'not_seated',
        message: cause instanceof Error ? cause.message : 'Вы не сидите за столом',
      });
    }

    await broadcastTable(params.tableId);
    return { sittingOut: body.sittingOut !== false };
  });

  /** Режим бога: супер-админ видит карты соперников за столом. */
  app.post('/api/tables/:tableId/god', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(TableParams, request.params);
    const { user } = getAuth(request);

    if (user.role !== 'super_admin') {
      return reply.code(403).send({ error: 'forbidden', message: 'Только для супер-админа' });
    }

    const body = (request.body ?? {}) as { enabled?: boolean };
    TableRuntime.setGodMode(user.id, body.enabled === true);
    await broadcastTable(params.tableId);

    return { enabled: TableRuntime.isGodMode(user.id) };
  });

  app.post('/api/tables/:tableId/leave', { preHandler: authenticate }, async (request, reply) => {
    const params = parseBody(TableParams, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const runtime = await TableRuntime.load(db, params.tableId);
    const result = await runtime.requestLeave(db, user.id);
    await broadcastTable(params.tableId);

    return reply.code(202).send(result);
  });

  app.post('/api/tables/:tableId/stand', { preHandler: authenticate }, async (request) => {
    const params = parseBody(TableParams, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const runtime = await TableRuntime.load(db, params.tableId);
    const returned = await runtime.stand(db, user.id);
    await broadcastTable(params.tableId);

    return { returned };
  });

  /**
   * Начать раздачу. Пока нет автостарта — игрок сам запускает следующую руку.
   * Право: любой сидящий за столом или админ.
   */
  app.post('/api/tables/:tableId/start', { preHandler: authenticate }, async (request) => {
    const params = parseBody(TableParams, request.params);
    const { user } = getAuth(request);
    const db = await getDb();

    const runtime = await TableRuntime.load(db, params.tableId);
    const seated = runtime.playerOf(user.id);
    const isStaff = user.role === 'admin' || user.role === 'super_admin';

    if (!seated && !isStaff) {
      throw forbidden('Начать раздачу может только игрок за столом');
    }

    await runtime.startHand(db);
    await broadcastTable(params.tableId);

    return { ok: true };
  });

  app.post('/api/admin/tables', { preHandler: requireSuperAdmin }, async (request, reply) => {
    const body = parseBody(CreateTableBody, request.body);
    const db = await getDb();

    const table = await TableRuntime.createTable(db, {
      name: body.name,
      smallBlind: body.smallBlind,
      bigBlind: body.bigBlind,
      ...(body.maxSeats === undefined ? {} : { maxSeats: body.maxSeats }),
    });

    return reply.code(201).send({ table });
  });

  /** Открыть или закрыть стол: закрытый пропадает из лобби, история остаётся. */
  app.patch(
    '/api/admin/tables/:tableId/status',
    { preHandler: requireSuperAdmin },
    async (request) => {
      const params = parseBody(TableParams, request.params);
      const body = parseBody(
        z.object({ status: z.enum(['open', 'closed', 'paused']) }),
        request.body,
      );
      const db = await getDb();

      const updated = await db
        .update(pokerTables)
        .set({ status: body.status })
        .where(eq(pokerTables.id, params.tableId))
        .returning({ id: pokerTables.id, status: pokerTables.status });

      const row = updated[0];
      if (!row) throw new Error('Стол не найден');

      return { table: row };
    },
  );
}
