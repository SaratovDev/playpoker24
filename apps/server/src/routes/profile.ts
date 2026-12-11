import { z } from 'zod';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { getDb } from '../db/client';
import { handPlayers, hands, ledgerEntries, pokerTables, shopItems, shopPurchases, users } from '../db/schema';
import { authenticate, getAuth } from '../http/auth';
import { parseBody } from '../http/validation';
import { getWallet } from '../services/wallet';
import { achievementCatalog } from '../services/achievements';
import { badRequest, conflict } from '../lib/errors';
import { STATUS_COLORS, STATUS_MAX_LENGTH } from '../services/shop';

const NicknameParams = z.object({ nickname: z.string().trim().min(1).max(32) });

const HandsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

/** Стенки, доступные всем без покупки. */
const FREE_BANNERS = ['burgundy', 'crimson', 'emerald', 'royal', 'violet'] as const;

/** Все стенки, включая платные: сервер принимает только их. */
const BANNERS = [...FREE_BANNERS, 'gold', 'neon', 'emerald_3d'] as const;

const ProfileUpdate = z.object({
  age: z.number().int().min(16).max(120).nullable().optional(),
  about: z.string().trim().max(400).nullable().optional(),
  bannerColor: z.enum(BANNERS).optional(),
});

const NicknameUpdate = z.object({ nickname: z.string().trim().min(2).max(24) });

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
      verificationStatus: users.verificationStatus,
      bannerUnlocks: users.bannerUnlocks,
      trophy: users.trophy,
      nicknameChangeCredits: users.nicknameChangeCredits,
      statusKind: users.statusKind,
      statusText: users.statusText,
      goldChipNo: users.goldChipNo,
      statusColor: users.statusColor,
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
        verificationStatus: target.verificationStatus,
        age: target.age,
        about: target.about,
        statusKind: target.statusKind,
        statusText: target.statusText,
        statusColor: target.statusColor,
        goldChipNo: target.goldChipNo,
        collectibles: await db
          .select({
            itemId: shopPurchases.itemId,
            title: shopItems.title,
            serial: shopPurchases.serial,
            createdAt: shopPurchases.createdAt,
          })
          .from(shopPurchases)
          .innerJoin(shopItems, eq(shopItems.id, shopPurchases.itemId))
          .where(and(
            eq(shopPurchases.userId, target.id),
            eq(shopItems.kind, 'collectible'),
          ))
          .orderBy(asc(shopPurchases.serial)),
        bannerColor: target.bannerColor,
        createdAt: target.createdAt,
        balance: wallet.balance,
        tickets,
        /** Купленные стенки: список ключей. */
        bannerUnlocks: (target.bannerUnlocks as string[] | null) ?? [],
        /** Купленная 3D-фишка профиля. */
        trophy: target.trophy ?? null,
        /** Право на смену ника: покупается в магазине. */
        nicknameCredits: target.nicknameChangeCredits ?? 0,
        /** Постоянные достижения с отметкой «взято». */
        achievements: await achievementCatalog(db, target.id),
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
    if (body.bannerColor !== undefined) {
      // Бесплатные стенки доступны всем, остальные — только после покупки.
      const [row] = await db
        .select({ unlocks: users.bannerUnlocks })
        .from(users)
        .where(eq(users.id, user.id));

      const unlocked = (row?.unlocks as string[] | null) ?? [];
      const allowed = new Set([...FREE_BANNERS, ...unlocked]);
      if (!allowed.has(body.bannerColor)) {
        throw badRequest('banner_locked', 'Эта стенка не куплена');
      }
      patch.bannerColor = body.bannerColor;
    }

    await db.update(users).set(patch).where(eq(users.id, user.id));

    return { ok: true };
  });

  /**
   * Смена ника. Покупается в магазине: одна покупка = одна смена.
   * Ник участвует в ссылке /@ник, поэтому проверяем формат и уникальность.
   */
  /** Статус вместо «Игрок»: свой текст до 40 символов или один из готовых. */
  app.patch('/api/profile/status', { preHandler: authenticate }, async (request) => {
    const body = parseBody(
      z.object({
        text: z.string().max(200),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      }),
      request.body,
    );
    const { user } = getAuth(request);
    const db = await getDb();

    const [me] = await db
      .select({ statusKind: users.statusKind })
      .from(users)
      .where(eq(users.id, user.id));

    if (!me?.statusKind) {
      throw badRequest('status_not_owned', 'Сначала купите статус в магазине');
    }

    const text = body.text.trim();
    let color: string | null = null;

    if (me.statusKind === 'custom') {
      if (text.length < 1 || text.length > STATUS_MAX_LENGTH) {
        throw badRequest('bad_status', `Свой статус — от 1 до ${STATUS_MAX_LENGTH} символов`);
      }
      color = body.color ?? '#4c9aff';
      if (!STATUS_COLORS.includes(color)) {
        throw badRequest('bad_color', 'Выберите цвет из палитры');
      }
    } else {
      // Готовый статус: цвет берём из каталога, а не из запроса.
      const [presetItem] = await db
        .select({ payload: shopItems.payload })
        .from(shopItems)
        .where(eq(shopItems.id, 'status_preset'));

      const raw = (presetItem?.payload as {
        presets?: Array<{ text?: string; color?: string } | string>;
      } | null) ?? {};

      const presets = (raw.presets ?? []).map((entry) =>
        typeof entry === 'string'
          ? { text: entry, color: '#ff2a2a' }
          : { text: entry.text ?? '', color: entry.color ?? '#ff2a2a' },
      );

      const chosen = presets.find((preset) => preset.text === text);
      if (!chosen) {
        throw badRequest('bad_status', 'Выберите один из готовых статусов');
      }
      color = chosen.color;
    }

    await db
      .update(users)
      .set({ statusText: text, statusColor: color, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    return { statusText: text };
  });

  app.patch('/api/profile/nickname', { preHandler: authenticate }, async (request) => {
    const body = parseBody(NicknameUpdate, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const nickname = body.nickname.trim();
    if (nickname.length < 2 || nickname.length > 24) {
      throw badRequest('invalid_nickname', 'Ник — от 2 до 24 символов');
    }
    if (!/^[a-zA-Zа-яА-ЯёЁ0-9_-]+$/.test(nickname)) {
      throw badRequest('invalid_nickname', 'Только буквы, цифры, дефис и подчёркивание');
    }

    const [me] = await db
      .select({ credits: users.nicknameChangeCredits })
      .from(users)
      .where(eq(users.id, user.id));

    if (!me || me.credits <= 0) {
      throw badRequest('no_nickname_credit', 'Сначала купите смену ника в магазине');
    }

    const taken = await findUserByNickname(db, nickname);
    if (taken && taken.id !== user.id) {
      throw conflict('nickname_taken', 'Такой ник уже занят');
    }

    await db
      .update(users)
      .set({
        nickname,
        nicknameChangeCredits: sql`${users.nicknameChangeCredits} - 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    return { ok: true, nickname };
  });
}
