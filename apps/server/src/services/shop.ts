import { and, asc, desc, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { shopItems, shopPurchases } from '../db/schema';
import { getTicketBalance, spendTickets } from './tickets';
import { credit } from './wallet';

/** Сколько дней считаем «неделей» для лимитов магазина. */
const WEEK_DAYS = 7;

export interface ShopItemView {
  id: string;
  title: string;
  description: string;
  price: number;
  kind: string;
  amount: number | null;
  limitPerWeek: number | null;
  bought: number;
  available: boolean;
  reason: string | null;
}

export interface ShopView {
  balance: number;
  items: ShopItemView[];
}

/** Каталог с учётом лимитов: сколько уже куплено за неделю. */
export async function getShop(db: Db, userId: string): Promise<ShopView> {
  const since = new Date(Date.now() - WEEK_DAYS * 24 * 60 * 60 * 1000);

  const [balance, items, bought] = await Promise.all([
    getTicketBalance(db, userId),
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

  return {
    balance,
    items: items.map((item) => {
      const taken = boughtMap.get(item.id) ?? 0;
      const limitReached = item.limitPerWeek !== null && taken >= item.limitPerWeek;
      return {
        id: item.id,
        title: item.title,
        description: item.description,
        price: item.price,
        kind: item.kind,
        amount: item.amount,
        limitPerWeek: item.limitPerWeek,
        bought: taken,
        available: !limitReached && balance >= item.price,
        reason: limitReached
          ? 'Лимит на неделю исчерпан'
          : balance < item.price
            ? 'Недостаточно билетов'
            : null,
      };
    }),
  };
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

  const paid = await spendTickets(db, userId, item.price, `покупка «${item.title}»`);
  if (!paid.ok) {
    return { ok: false, error: 'Недостаточно билетов', balance: paid.balance };
  }

  await db.insert(shopPurchases).values({ userId, itemId: item.id, price: item.price });

  if (item.kind === 'chips' && item.amount && item.amount > 0) {
    await credit(db, {
      userId,
      amount: item.amount,
      reason: 'club_purchase',
      note: `магазин недели: ${item.title}`,
    });
  }

  return {
    ok: true,
    balance: paid.balance,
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
