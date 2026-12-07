import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { settings } from '../db/schema';

/**
 * Режим регистрации. Стартуем на инвайт-кодах; открытая включается
 * переключателем в админке, без миграций.
 */
export type RegistrationMode = 'invite' | 'open';

const KEY = 'registration_mode';

export async function getRegistrationMode(db: Db): Promise<RegistrationMode> {
  const rows = await db.select().from(settings).where(eq(settings.key, KEY));
  const value = rows[0]?.value as { mode?: unknown } | undefined;
  return value?.mode === 'open' ? 'open' : 'invite';
}

export async function setRegistrationMode(db: Db, mode: RegistrationMode): Promise<void> {
  const updated = await db
    .update(settings)
    .set({ value: { mode }, updatedAt: new Date() })
    .where(eq(settings.key, KEY))
    .returning({ key: settings.key });

  if (updated.length === 0) {
    await db.insert(settings).values({ key: KEY, value: { mode } });
  }
}


/**
 * Режим магазина: «скоро» — витрина видна, покупки закрыты; «live» — работает.
 * Переключается из админки, без миграций.
 */
export type ShopMode = 'soon' | 'live';

const SHOP_KEY = 'shop_mode';

export async function getShopMode(db: Db): Promise<ShopMode> {
  const rows = await db.select().from(settings).where(eq(settings.key, SHOP_KEY));
  const value = rows[0]?.value as { mode?: unknown } | undefined;
  return value?.mode === 'live' ? 'live' : 'soon';
}

export async function setShopMode(db: Db, mode: ShopMode): Promise<void> {
  const updated = await db
    .update(settings)
    .set({ value: { mode }, updatedAt: new Date() })
    .where(eq(settings.key, SHOP_KEY))
    .returning({ key: settings.key });

  if (updated.length === 0) {
    await db.insert(settings).values({ key: SHOP_KEY, value: { mode } });
  }
}
