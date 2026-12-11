import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { shopItems, shopPurchases, users } from '../db/schema';
import { getTicketBalance, spendTickets } from './tickets';
import { getShopMode } from './settings';
import { credit, debit, getWallet } from './wallet';

/** Сколько дней считаем «неделей» для лимитов магазина. */
const WEEK_DAYS = 7;

/** Палитра своего статуса. */
export const STATUS_COLORS = ['#ff2a2a', '#41ba41', '#ff7500', '#4c9aff', '#e9d3a0'];

/** Готовые статусы клуба: входят в товар «Готовый статус». */
export const STATUS_PRESETS = [
  'Лимпую с 72',
  'Играю по дисциплине',
  'Агрессивный подход',
] as const;

/** Длина своего статуса. */
export const STATUS_MAX_LENGTH = 40;

/** Сколько всего золотых фишек в серии. */
export const GOLD_CHIP_TOTAL = 10;

export interface ShopScene {
  face: [string, string];
  back: string;
  rim: string;
  engraving: string;
  accent: string;
  velvet: string;
}

export interface ShopItemView {
  id: string;
  title: string;
  description: string;
  price: number;
  kind: string;
  /** Билеты или фишки. */
  currency: 'tickets' | 'chips';
  /** Параметры 3D-сцены карточки. */
  scene: ShopScene | null;
  amount: number | null;
  limitPerWeek: number | null;
  bought: number;
  /** Сколько всего экземпляров в серии (только для коллекционных). */
  maxTotal: number | null;
  /** Сколько осталось в серии. */
  remaining: number | null;
  /** Уже куплено игроком: повторно не продаём. */
  owned: boolean;
  /** Базовая цена серии. */
  basePrice: number;
  /** Сколько недель прошло: цена растёт. */
  priceWeeks: number;
  /** Серия и металл коллекционной. */
  series: string | null;
  metal: string | null;
  /** Готовые статусы с цветом (для товара «Готовый статус»). */
  presets: Array<{ text: string; color: string }>;
  available: boolean;
  reason: string | null;
}

export interface ShopView {
  /** Витрина открыта для покупок или ещё «скоро». */
  mode: 'soon' | 'live';
  /** Баланс билетов — главная валюта магазина. */
  balance: number;
  /** Баланс фишек: нужен для товаров, которые продаются за деньги клуба. */
  chips: number;
  items: ShopItemView[];
}

/** Каталог с учётом лимитов: сколько уже куплено за неделю. */
export async function getShop(db: Db, userId: string): Promise<ShopView> {
  const since = new Date(Date.now() - WEEK_DAYS * 24 * 60 * 60 * 1000);

  const [mode, balance, wallet, items, bought] = await Promise.all([
    getShopMode(db),
    getTicketBalance(db, userId),
    getWallet(db, userId),
    db
      .select()
      .from(shopItems)
      .where(eq(shopItems.active, true))
      .orderBy(asc(shopItems.sortOrder)),
    db
      .select({ itemId: shopPurchases.itemId, count: sql<number>`count(*)::int` })
      .from(shopPurchases)
      .where(and(eq(shopPurchases.userId, userId), gte(shopPurchases.createdAt, since)))
      .groupBy(shopPurchases.itemId),
  ]);

  const boughtMap = new Map(bought.map((row) => [row.itemId, Number(row.count)]));

  // Коллекционные: сколько уже продано во всей серии и что есть у игрока.
  const [collectibleRows, ownedRows] = await Promise.all([
    db
      .select({ itemId: shopPurchases.itemId, count: sql<number>`count(*)::int` })
      .from(shopPurchases)
      .groupBy(shopPurchases.itemId),
    db
      .select({ itemId: shopPurchases.itemId })
      .from(shopPurchases)
      .where(eq(shopPurchases.userId, userId)),
  ]);

  const soldMap = new Map(collectibleRows.map((row) => [row.itemId, Number(row.count)]));
  const ownedSet = new Set(ownedRows.map((row) => row.itemId));

  return {
    mode,
    balance,
    chips: wallet.balance,
    items: items.map((item) => {
      const taken = boughtMap.get(item.id) ?? 0;
      const limitReached = item.limitPerWeek !== null && taken >= item.limitPerWeek;
      const currency: 'tickets' | 'chips' = item.currency === 'chips' ? 'chips' : 'tickets';
      const have = currency === 'chips' ? wallet.balance : balance;

      const payload = (item.payload as {
        total?: number;
        growth?: number;
        series?: string;
        metal?: string;
        presets?: Array<{ text?: string; color?: string } | string>;
      } | null) ?? {};

      const maxTotal = item.kind === 'collectible' ? (payload.total ?? GOLD_CHIP_TOTAL) : null;
      const remaining = maxTotal === null ? null : Math.max(0, maxTotal - (soldMap.get(item.id) ?? 0));
      const owned = ownedSet.has(item.id);

      // Коллекционная серия дорожает на growth за каждую полную неделю.
      const priceWeeks =
        item.kind === 'collectible'
          ? Math.floor((Date.now() - item.createdAt.getTime()) / WEEK_DAYS / 24 / 60 / 60 / 1000)
          : 0;
      const growth = payload.growth ?? 0.1;
      const price =
        item.kind === 'collectible'
          ? Math.round(item.price * Math.min(3, 1 + growth * Math.max(0, priceWeeks)))
          : item.price;

      const presets = Array.isArray(payload.presets)
        ? payload.presets.map((entry) =>
            typeof entry === 'string'
              ? { text: entry, color: '#ff2a2a' }
              : { text: entry.text ?? '', color: entry.color ?? '#ff2a2a' },
          )
        : [];

      return {
        id: item.id,
        title: item.title,
        description: item.description,
        price,
        basePrice: item.price,
        priceWeeks: Math.max(0, priceWeeks),
        series: payload.series ?? null,
        metal: payload.metal ?? null,
        presets,
        kind: item.kind,
        currency,
        scene: (item.scene as ShopScene | null) ?? null,
        amount: item.amount,
        limitPerWeek: item.limitPerWeek,
        bought: taken,
        maxTotal,
        remaining,
        owned,
        available: mode === 'live' && !limitReached && !owned && (remaining === null || remaining > 0) && have >= price,
        reason:
          mode !== 'live'
            ? 'Магазин скоро откроется'
            : owned
              ? 'Уже куплено'
              : remaining !== null && remaining <= 0
                ? 'Серия распродана'
                : limitReached
                  ? 'Лимит на неделю исчерпан'
                  : have < price
                ? currency === 'chips'
                  ? 'Недостаточно фишек'
                  : 'Недостаточно билетов'
                : null,
      };
    }),
  };
}

/** Цена серии: растёт на growth за каждую полную неделю, максимум ×3. */
export function collectiblePrice(item: {
  kind: string;
  price: number;
  payload: unknown;
  createdAt: Date;
}): number {
  if (item.kind !== 'collectible') return item.price;
  const payload = (item.payload as { growth?: number } | null) ?? {};
  const weeks = Math.floor(
    (Date.now() - item.createdAt.getTime()) / (WEEK_DAYS * 24 * 60 * 60 * 1000),
  );
  return Math.round(item.price * Math.min(3, 1 + (payload.growth ?? 0.1) * Math.max(0, weeks)));
}

export interface BuyResult {
  ok: boolean;
  error?: string;
  balance: number;
  item?: { id: string; title: string; kind: string; amount: number | null };
}

/**
 * Покупка: цена берётся из каталога, а не из запроса.
 * Сначала списываем билеты, потом выдаём товар — при сбое награда не уйдёт
 * без списания (обратный порядок опаснее).
 */
export async function buyItem(db: Db, userId: string, itemId: string): Promise<BuyResult> {
  const [item] = await db
    .select()
    .from(shopItems)
    .where(and(eq(shopItems.id, itemId), eq(shopItems.active, true)))
    .limit(1);

  if (!item) {
    return { ok: false, error: 'Товар не найден', balance: await getTicketBalance(db, userId) };
  }

  const since = new Date(Date.now() - WEEK_DAYS * 24 * 60 * 60 * 1000);
  if (item.limitPerWeek !== null) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(shopPurchases)
      .where(
        and(
          eq(shopPurchases.userId, userId),
          eq(shopPurchases.itemId, itemId),
          gte(shopPurchases.createdAt, since),
        ),
      );

    if (Number(row?.count ?? 0) >= item.limitPerWeek) {
      return {
        ok: false,
        error: 'Лимит на неделю исчерпан',
        balance: await getTicketBalance(db, userId),
      };
    }
  }

  // Коллекционные: серия ограничена, одному игроку — один экземпляр.
  const itemPayload = (item.payload as {
    total?: number;
    presets?: Array<{ text?: string; color?: string } | string>;
  } | null) ?? {};

  if (item.kind === 'collectible') {
    const [mine] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(shopPurchases)
      .where(and(eq(shopPurchases.userId, userId), eq(shopPurchases.itemId, item.id)));

    if (Number(mine?.count ?? 0) > 0) {
      return { ok: false, error: 'Этот экземпляр у вас уже есть', balance: await getTicketBalance(db, userId) };
    }

    const [sold] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(shopPurchases)
      .where(eq(shopPurchases.itemId, item.id));

    const total = itemPayload.total ?? GOLD_CHIP_TOTAL;
    if (Number(sold?.count ?? 0) >= total) {
      return { ok: false, error: 'Серия распродана', balance: await getTicketBalance(db, userId) };
    }
  }

  if (item.kind === 'status_custom' || item.kind === 'status_preset') {
    const [me] = await db
      .select({ statusKind: users.statusKind })
      .from(users)
      .where(eq(users.id, userId));

    const wanted = item.kind === 'status_custom' ? 'custom' : 'preset';
    if (me?.statusKind === wanted) {
      return { ok: false, error: 'Этот статус уже куплен', balance: await getTicketBalance(db, userId) };
    }
  }

  // Пока магазин в разработке, покупки закрыты — независимо от баланса.
  if ((await getShopMode(db)) !== 'live') {
    return {
      ok: false,
      error: 'Магазин ещё в разработке',
      balance: await getTicketBalance(db, userId),
    };
  }

  const currency = item.currency === 'chips' ? 'chips' : 'tickets';
  const price = collectiblePrice(item);

  if (currency === 'chips') {
    // Цена в фишках — реальные деньги клуба. Списываем ровно цену каталога.
    try {
      await debit(db, {
        userId,
        amount: price,
        reason: 'club_purchase',
        note: `магазин: ${item.title}`,
      });
    } catch {
      return { ok: false, error: 'Недостаточно фишек', balance: await getTicketBalance(db, userId) };
    }
  } else {
    const paid = await spendTickets(db, userId, price, `покупка «${item.title}»`);
    if (!paid.ok) {
      return { ok: false, error: 'Недостаточно билетов', balance: paid.balance };
    }
  }

  let serial: number | null = null;
  if (item.kind === 'collectible') {
    const [sold] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(shopPurchases)
      .where(eq(shopPurchases.itemId, item.id));
    serial = Number(sold?.count ?? 0) + 1;
  }

  await db.insert(shopPurchases).values({
    userId,
    itemId: item.id,
    price,
    serial,
  });

  // Эффект покупки: без него товар был бы просто строчкой в истории.
  if (item.kind === 'chips' && item.amount && item.amount > 0) {
    await credit(db, {
      userId,
      amount: item.amount,
      reason: 'club_purchase',
      note: `магазин недели: ${item.title}`,
    });
  }

  if (item.kind === 'banner') {
    const payload = (item.payload as { banner?: string } | null) ?? {};
    if (payload.banner) {
      await db.execute(sql`
        update users
           set banner_unlocks = (
                 select jsonb_agg(distinct value)
                   from jsonb_array_elements_text(coalesce(banner_unlocks, '[]'::jsonb) || to_jsonb(${payload.banner}::text))
               )
         where id = ${userId}
      `);
    }
  }

  if (item.kind === 'trophy') {
    const payload = (item.payload as { trophy?: string } | null) ?? {};
    await db.update(users).set({ trophy: payload.trophy ?? null }).where(eq(users.id, userId));
  }

  if (item.kind === 'nickname') {
    await db
      .update(users)
      .set({ nicknameChangeCredits: sql`${users.nicknameChangeCredits} + 1` })
      .where(eq(users.id, userId));
  }

  if (item.kind === 'collectible' && serial !== null) {
    // Номер уже в покупке. Для золотой серии дублируем в профиль.
    if (item.id === 'gold_chip') {
      await db
        .update(users)
        .set({ goldChipNo: serial })
        .where(eq(users.id, userId));
    }
  }

  if (item.kind === 'status_custom') {
    await db
      .update(users)
      .set({ statusKind: 'custom', statusText: null, statusColor: null })
      .where(eq(users.id, userId));
  }

  if (item.kind === 'status_preset') {
    const presets = (itemPayload.presets ?? []).map((entry) =>
      typeof entry === 'string'
        ? { text: entry, color: '#ff2a2a' }
        : { text: entry.text ?? '', color: entry.color ?? '#ff2a2a' },
    );
    const first = presets[0] ?? { text: STATUS_PRESETS[0], color: '#ff2a2a' };
    await db
      .update(users)
      .set({ statusKind: 'preset', statusText: first.text, statusColor: first.color })
      .where(eq(users.id, userId));
  }

  return {
    ok: true,
    balance: await getTicketBalance(db, userId),
    item: { id: item.id, title: item.title, kind: item.kind, amount: item.amount },
  };
}

/** История покупок игрока: нужно для профиля и проверок. */
export async function listPurchases(db: Db, userId: string): Promise<
  Array<{ id: string; itemId: string; price: number; createdAt: string }>
> {
  const rows = await db
    .select({
      id: shopPurchases.id,
      itemId: shopPurchases.itemId,
      price: shopPurchases.price,
      createdAt: shopPurchases.createdAt,
    })
    .from(shopPurchases)
    .where(eq(shopPurchases.userId, userId))
    .orderBy(desc(shopPurchases.createdAt))
    .limit(30);

  return rows.map((row) => ({
    id: row.id,
    itemId: row.itemId,
    price: row.price,
    createdAt: row.createdAt.toISOString(),
  }));
}
