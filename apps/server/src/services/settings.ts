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
