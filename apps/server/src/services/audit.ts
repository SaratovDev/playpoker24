import type { Db } from '../db/client';
import { auditLog } from '../db/schema';

/** Действия, которые попадают в неизменяемый журнал аудита. */
export type AuditAction =
  | 'user.register'
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.logout'
  | 'invite.create'
  | 'settings.registration_mode'
  | 'wallet.credit'
  | 'wallet.debit'
  | 'admin.bootstrap'
  | 'user.role'
  | 'table.create'
  | 'table.status'
  | 'tournament.create'
  | 'tournament.status'
  | 'tournament.update'
  | 'tournament.register'
| 'tournament.prepare'
  | 'backup.create'
  | 'rating.award'
  | 'rating.anchor'
  | 'club.reset'
  | 'user.delete'
  | 'user.verify'
  | 'user.status'
  | 'tickets.grant';

export interface AuditInput {
  actorId: string | null;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  payload?: unknown;
  ip?: string;
}

/**
 * Запись в audit_log. Таблица append-only на уровне БД, поэтому здесь
 * только вставка — и это намеренно.
 */
export async function writeAudit(db: Db, input: AuditInput): Promise<void> {
  await db.insert(auditLog).values({
    actorId: input.actorId ?? null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    payload: (input.payload ?? null) as never,
    ip: input.ip ?? null,
  });
}
