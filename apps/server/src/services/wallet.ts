import { and, desc, eq, sql } from 'drizzle-orm';
import type { LedgerReason } from '@club/shared';
import { getDb, type Db } from '../db/client';import { ledgerEntries, users, wallets } from '../db/schema';
import { badRequest, notFound } from '../lib/errors';

/**
 * Кошелёк клуба.
 *
 * Инвариант, на котором держится всё остальное: сумма всех проводок
 * в `ledger_entries` всегда равна `wallets.balance`. Баланс — кеш,
 * журнал — правда. Изменения баланса и вставка проводки идут одной
 * транзакцией, а не двумя отдельными запросами.
 */

export interface WalletSnapshot {
  userId: string;
  balance: number;
  version: number;
}

export interface MovementInput {
  userId: string;
  amount: number;
  reason: LedgerReason;
  adminId?: string | null;
  note?: string | null;
  refType?: string | null;
  refId?: string | null;
}

export interface LedgerRow {
  id: number;
  delta: number;
  balanceAfter: number;
  reason: string;
  note: string | null;
  adminId: string | null;
  createdAt: Date;
}

/** drizzle возвращает результат по-разному для pg и PGlite — нормализуем. */
function rowsOf<T>(result: unknown): T[] {
  const candidate = result as { rows?: unknown };
  return Array.isArray(candidate.rows) ? (candidate.rows as T[]) : [];
}

function assertAmount(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw badRequest('invalid_amount', 'Сумма должна быть числом');
  }
  const normalized = Math.trunc(amount);
  if (normalized !== amount) {
    throw badRequest('invalid_amount', 'Сумма должна быть целым числом фишек');
  }
  if (normalized === 0) {
    throw badRequest('invalid_amount', 'Сумма не может быть нулевой');
  }
  if (Math.abs(normalized) > 1_000_000_000) {
    throw badRequest('invalid_amount', 'Слишком большая сумма');
  }
  return normalized;
}

export async function getWallet(db: Db, userId: string): Promise<WalletSnapshot> {
  const rows = await db
    .select({ balance: wallets.balance, version: wallets.version })
    .from(wallets)
    .where(eq(wallets.userId, userId));

  const row = rows[0];
  return { userId, balance: row?.balance ?? 0, version: row?.version ?? 0 };
}

/**
 * Одно движение фишек. `amount` положительный — начисление, отрицательный — списание.
 * Отрицательный баланс невозможен: условие стоит в самом UPDATE.
 */
async function applyMovement(db: Db, input: MovementInput): Promise<WalletSnapshot> {
  const amount = assertAmount(input.amount);

  return db.transaction(async (trx) => {
    const tx = trx as unknown as Db;

    // Атомарно: проверка достаточности и изменение — один оператор.
    const result = await tx.execute(sql`
      update wallets
         set balance    = balance + ${amount},
             version    = version + 1,
             updated_at = now()
       where user_id = ${input.userId}
         and balance + ${amount} >= 0
      returning balance, version
    `);

    const row = rowsOf<{ balance: string | number; version: number }>(result)[0];
    if (!row) {
      throw badRequest(
        'insufficient_funds',
        'Недостаточно фишек на балансе для этой операции',
      );
    }

    const balance = Number(row.balance);

    await tx.insert(ledgerEntries).values({
      userId: input.userId,
      delta: amount,
      balanceAfter: balance,
      reason: input.reason,
      adminId: input.adminId ?? null,
      note: input.note ?? null,
      refType: input.refType ?? null,
      refId: input.refId ?? null,
    });

    return { userId: input.userId, balance, version: Number(row.version) };
  });
}

export function credit(db: Db, input: Omit<MovementInput, 'amount'> & { amount: number }) {
  return applyMovement(db, { ...input, amount: Math.abs(input.amount) });
}

export function debit(db: Db, input: Omit<MovementInput, 'amount'> & { amount: number }) {
  return applyMovement(db, { ...input, amount: -Math.abs(input.amount) });
}

export async function listLedger(db: Db, userId: string, limit = 50): Promise<LedgerRow[]> {
  const rows = await db
    .select({
      id: ledgerEntries.id,
      delta: ledgerEntries.delta,
      balanceAfter: ledgerEntries.balanceAfter,
      reason: ledgerEntries.reason,
      note: ledgerEntries.note,
      adminId: ledgerEntries.adminId,
      createdAt: ledgerEntries.createdAt,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.userId, userId))
    .orderBy(desc(ledgerEntries.id))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    delta: row.delta,
    balanceAfter: row.balanceAfter,
    reason: row.reason,
    note: row.note ?? null,
    adminId: row.adminId ?? null,
    createdAt: row.createdAt,
  }));
}

export interface InvariantResult {
  userId: string;
  balance: number;
  ledgerSum: number;
  ok: boolean;
}

/** Сверка: сумма проводок против баланса. Используется в приёмке и в отчётах. */
export async function checkInvariant(db: Db, userId: string): Promise<InvariantResult> {
  const wallet = await getWallet(db, userId);

  const result = await db.execute(sql`
    select coalesce(sum(delta), 0) as total
      from ledger_entries
     where user_id = ${userId}
  `);

  const row = rowsOf<{ total: string | number }>(result)[0];
  const ledgerSum = Number(row?.total ?? 0);

  return { userId, balance: wallet.balance, ledgerSum, ok: wallet.balance === ledgerSum };
}

export interface AdminUserRow {
  id: string;
  nickname: string;
  role: string;
  verificationStatus: string;
  balance: number;
  createdAt: Date;
}

/** Поиск игрока для кассы: по части никнейма. */
export async function findUsersForCashier(
  db: Db,
  query: string,
  limit = 20,
): Promise<AdminUserRow[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    throw badRequest('empty_query', 'Введите никнейм или его часть');
  }

  const rows = await db
    .select({
      id: users.id,
      nickname: users.nickname,
      role: users.role,
      verificationStatus: users.verificationStatus,
      createdAt: users.createdAt,
      balance: wallets.balance,
    })
    .from(users)
    .leftJoin(wallets, eq(wallets.userId, users.id))
    .where(sql`lower(${users.nickname}) like ${`%${trimmed.toLowerCase()}%`}`)
    .orderBy(users.nickname)
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    nickname: row.nickname,
    role: row.role,
    verificationStatus: row.verificationStatus,
    balance: row.balance ?? 0,
    createdAt: row.createdAt,
  }));
}

export async function requireUser(db: Db, userId: string): Promise<{ id: string; nickname: string }> {
  const rows = await db
    .select({ id: users.id, nickname: users.nickname })
    .from(users)
    .where(eq(users.id, userId));

  const user = rows[0];
  if (!user) throw notFound('Игрок не найден');
  return user;
}

export async function markVerified(
  db: Db,
  userId: string,
  adminId: string,
): Promise<void> {
  const now = new Date();
  await db
    .update(users)
    .set({ verificationStatus: 'verified', verifiedAt: now, verifiedBy: adminId, updatedAt: now })
    .where(and(eq(users.id, userId), eq(users.verificationStatus, 'unverified')));
}
