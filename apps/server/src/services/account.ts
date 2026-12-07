import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { users } from '../db/schema';
import { badRequest, notFound } from '../lib/errors';
import { writeAudit } from './audit';
import { dropAllRuntimes } from './table';

/**
 * Удаление профиля игрока.
 *
 * Журнал проводок защищён от изменения, поэтому удаление — осознанная
 * административная операция: на время убираем триггер, чистим проводки
 * игрока и удаляем аккаунт. Всё остальное (кошелёк, сессии, достижения,
 * места за столами, билеты) уходит каскадом.
 */
export async function deletePlayer(
  db: Db,
  adminId: string,
  userId: string,
): Promise<{ nickname: string }> {
  const [target] = await db
    .select({ id: users.id, nickname: users.nickname, role: users.role })
    .from(users)
    .where(eq(users.id, userId));

  if (!target) throw notFound('Игрок не найден');
  if (target.id === adminId) throw badRequest('self_delete', 'Себя удалить нельзя');
  if (target.role === 'super_admin') {
    throw badRequest('super_admin_delete', 'Супер-админа удалить нельзя');
  }

  // Сначала снимаем столы из памяти: иначе рантайм держит удалённого игрока.
  dropAllRuntimes();

  // Места за столами держат пользователя (FK restrict) — освобождаем.
  await db.execute(sql`delete from table_seats where user_id = ${userId}`);

  // Турнирные записи держат пользователя жёстко (FK restrict) — убираем их.
  await db.execute(sql`delete from tournament_entries where user_id = ${userId}`);
  await db.execute(sql`delete from tournament_seats where user_id = ${userId}`);

  // Журналы append-only: при удалении аккаунта FK пытается обнулить actor_id
  // в аудите, а это UPDATE — триггер не даёт. Отключаем на одну операцию.
  await db.execute(sql`alter table ledger_entries disable trigger ledger_entries_append_only`);
  await db.execute(sql`alter table audit_log disable trigger audit_log_append_only`);
  try {
    await db.execute(
      sql`delete from ledger_entries where user_id = ${userId} or admin_id = ${userId}`,
    );
    await db.execute(sql`delete from audit_log where actor_id = ${userId}`);
  } finally {
    await db.execute(sql`alter table ledger_entries enable trigger ledger_entries_append_only`);
    await db.execute(sql`alter table audit_log enable trigger audit_log_append_only`);
  }

  await db.execute(sql`delete from users where id = ${userId}`);

  await writeAudit(db, {
    actorId: adminId,
    action: 'user.delete',
    targetType: 'user',
    targetId: userId,
    payload: { nickname: target.nickname, role: target.role },
  });

  return { nickname: target.nickname };
}
