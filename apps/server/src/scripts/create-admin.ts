import { closeDb } from '../db/client';
import { migrate } from '../db/migrate';
import { createUserWithRole, type Role } from '../services/auth';

/**
 * Создание администратора. Первого супер-админа нельзя завести через API —
 * иначе любой, кто найдёт эндпоинт, станет владельцем клуба.
 *
 *   pnpm --filter @club/server create-admin <никнейм> <пароль> [роль]
 *   роль: player | admin | super_admin (по умолчанию super_admin)
 */

const VALID_ROLES: readonly Role[] = ['player', 'admin', 'super_admin'];

function usage(): never {
  console.error(
    'Использование: pnpm --filter @club/server create-admin <никнейм> <пароль> [player|admin|super_admin]',
  );
  process.exit(1);
}

const [, , nickname, password, roleArg] = process.argv;

if (!nickname || !password) usage();

const role = (roleArg ?? 'super_admin') as Role;
if (!VALID_ROLES.includes(role)) {
  console.error(`Неизвестная роль: ${roleArg}. Допустимо: ${VALID_ROLES.join(', ')}`);
  process.exit(1);
}

if (password.length < 8) {
  console.error('Пароль должен быть не короче 8 символов');
  process.exit(1);
}

try {
  await migrate();
  const user = await createUserWithRole({ nickname, password, role });
  console.log(`Создан пользователь: ${user.nickname} (${user.role}), id ${user.id}`);
  await closeDb();
  process.exit(0);
} catch (error) {
  console.error('Не удалось создать пользователя:', error instanceof Error ? error.message : error);
  await closeDb().catch(() => undefined);
  process.exit(1);
}
