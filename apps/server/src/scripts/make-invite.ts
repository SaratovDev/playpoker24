import { inArray } from 'drizzle-orm';
import { closeDb, getDb } from '../db/client';
import { users } from '../db/schema';
import { migrate } from '../db/migrate';
import { createInvites } from '../services/invites';

/**
 * Генерация инвайт-кодов из терминала — пока нет админки.
 *
 *   pnpm invite            — один код на 7 дней
 *   pnpm invite 5          — пять кодов
 *   pnpm invite 5 30       — пять кодов на 30 дней
 */

const [, , countArg, daysArg] = process.argv;

const count = Number(countArg ?? 1);
const days = Number(daysArg ?? 7);

if (!Number.isInteger(count) || count < 1 || count > 50) {
  console.error('Количество кодов: целое число от 1 до 50');
  process.exit(1);
}

if (!Number.isInteger(days) || days < 1 || days > 365) {
  console.error('Срок действия в днях: целое число от 1 до 365');
  process.exit(1);
}

try {
  await migrate();
  const db = await getDb();

  const admins = await db
    .select({ id: users.id, nickname: users.nickname, role: users.role })
    .from(users)
    .where(inArray(users.role, ['admin', 'super_admin']))
    .limit(1);

  const admin = admins[0];
  if (!admin) {
    console.error(
      'Нет администратора. Сначала создайте его:\n' +
        "  pnpm create-admin admin 'пароль' super_admin",
    );
    await closeDb();
    process.exit(1);
  }

  const created = await createInvites(db, {
    creatorId: admin.id,
    count,
    expiresInDays: days,
    note: 'CLI',
  });

  const until = created[0]?.expiresAt;
  console.log(`\nКоды приглашений (выдал ${admin.nickname}):\n`);
  for (const invite of created) {
    console.log(`  ${invite.code}`);
  }
  console.log(
    `\nДействуют ${days} дн.${
      until ? `, до ${until.toLocaleDateString('ru-RU')}` : ''
    }. Каждый код одноразовый.\n`,
  );

  await closeDb();
  process.exit(0);
} catch (error) {
  console.error('Не удалось создать коды:', error instanceof Error ? error.message : error);
  await closeDb().catch(() => undefined);
  process.exit(1);
}
