import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { users, wallets } from '../db/schema';
import { hashPassword } from '../lib/password';

/**
 * Боты для пустых мест.
 *
 * Бот — обычная запись в users с флагом is_bot: иначе не сойдутся внешние
 * ключи мест и рук. Пароль у него случайный, войти под ботом нельзя.
 * Фишки бота живут только за столом и не связаны с кошельком.
 */

export const BOT_NICKNAMES = ['Агрессор', 'Луна', 'Тайфун', 'Сова', 'Рысь'] as const;

export async function ensureBots(db: Db): Promise<string[]> {
  // Ищем по нику среди всех: ник может быть занят человеком, и тогда
  // второго такого же бота не создаём (иначе падает уникальный индекс).
  const existing = await db
    .select({ id: users.id, nickname: users.nickname, isBot: users.isBot })
    .from(users);

  const byName = new Map(
    existing
      .filter((row) => row.isBot)
      .map((row) => [row.nickname, row.id]),
  );
  const taken = new Set(existing.map((row) => row.nickname));
  const missing = BOT_NICKNAMES.filter(
    (nickname) => !byName.has(nickname) && !taken.has(nickname),
  );

  if (missing.length > 0) {
    const passwordHash = await hashPassword(randomUUID());

    for (const nickname of missing) {
      const inserted = await db
        .insert(users)
        .values({
          nickname,
          passwordHash,
          role: 'player',
          isBot: true,
          verificationStatus: 'verified',
          consentVersion: 'bot',
          consentAt: new Date(),
        })
        .returning({ id: users.id });

      const row = inserted[0];
      if (!row) continue;

      byName.set(nickname, row.id);
      await db.insert(wallets).values({ userId: row.id, balance: 0 }).onConflictDoNothing();
    }
  }

  return BOT_NICKNAMES.map((nickname) => byName.get(nickname)).filter(
    (id): id is string => typeof id === 'string',
  );
}

/** Все идентификаторы ботов — чтобы отличать их от людей. */
export async function listBotIds(db: Db): Promise<Set<string>> {
  const rows = await db.select({ id: users.id }).from(users).where(eq(users.isBot, true));
  return new Set(rows.map((row) => row.id));
}
