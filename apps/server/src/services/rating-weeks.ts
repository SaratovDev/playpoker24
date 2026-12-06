import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { settings } from '../db/schema';

/**
 * Нумерация недель.
 *
 * Неделя №1 начинается в понедельник 00:00 по местному времени сервера.
 * Точка отсчёта хранится в `settings`, чтобы номера недель не «прыгали»
 * при перезапуске и чтобы владелец мог сдвинуть старт вручную.
 */
const KEY = 'rating_week_anchor';

/** Понедельник 00:00 недели, в которую попадает дата. */
export function mondayOf(date: Date): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);

  // getDay(): 0 — воскресенье, 1 — понедельник.
  const day = result.getDay();
  const shift = day === 0 ? 6 : day - 1;
  result.setDate(result.getDate() - shift);
  return result;
}

export async function getWeekAnchor(db: Db, now: Date = new Date()): Promise<Date> {
  const rows = await db.select().from(settings).where(eq(settings.key, KEY));
  const value = rows[0]?.value as { start?: string | null } | undefined;

  if (value?.start) {
    const parsed = new Date(value.start);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  // Первого запуска достаточно: неделя №1 — текущая.
  const anchor = mondayOf(now);
  await setWeekAnchor(db, anchor);
  return anchor;
}

export async function setWeekAnchor(db: Db, start: Date): Promise<void> {
  const value = { start: start.toISOString() };
  const updated = await db
    .update(settings)
    .set({ value, updatedAt: new Date() })
    .where(eq(settings.key, KEY))
    .returning({ key: settings.key });

  if (updated.length === 0) {
    await db.insert(settings).values({ key: KEY, value });
  }
}
