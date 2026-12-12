import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { config } from '../config';
import { getDb, type Db } from '../db/client';
import { authSessions, invites, ledgerEntries, users, wallets } from '../db/schema';
import { badRequest, forbidden, tooManyRequests, unauthorized } from '../lib/errors';
import { fakeVerify, hashPassword, verifyPassword } from '../lib/password';
import { createSessionToken, hashToken } from '../lib/tokens';
import { writeAudit } from './audit';
import { getRegistrationMode, getStartBalance } from './settings';

/** Версия согласия на обработку персональных данных. Меняется вместе с текстом. */
export const CONSENT_VERSION = '2026-12-02';

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const LAST_SEEN_THROTTLE_MS = 5 * 60 * 1000;

export type Role = 'player' | 'admin' | 'super_admin';
export type VerificationStatus = 'unverified' | 'verified' | 'rejected';

export interface PublicUser {
  id: string;
  nickname: string;
  role: Role;
  /** Порядковый номер регистрации в клубе (у первых игроков). */
  registrationNumber: number | null;
  /** Купленный статус: custom — свой текст, preset — готовый. */
  statusKind: string | null;
  /** Текст статуса вместо «Игрок». */
  statusText: string | null;
  /** Номер коллекционной золотой фишки. */
  goldChipNo: number | null;
  /** Цвет статуса профиля. */
  statusColor: string | null;
  status: 'active' | 'blocked';
  verificationStatus: VerificationStatus;
  createdAt: Date;
  consentAt: Date | null;
  consentVersion: string | null;
  lastLoginAt: Date | null;
}

type UserRecord = typeof users.$inferSelect;

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    nickname: user.nickname,
    role: user.role as Role,
    registrationNumber: (user as { registrationNumber?: number | null }).registrationNumber ?? null,
    statusKind: (user as { statusKind?: string | null }).statusKind ?? null,
    statusText: (user as { statusText?: string | null }).statusText ?? null,
    goldChipNo: (user as { goldChipNo?: number | null }).goldChipNo ?? null,
    statusColor: (user as { statusColor?: string | null }).statusColor ?? null,
    status: user.status as 'active' | 'blocked',
    verificationStatus: user.verificationStatus as VerificationStatus,
    createdAt: user.createdAt,
    consentAt: user.consentAt ?? null,
    consentVersion: user.consentVersion ?? null,
    lastLoginAt: user.lastLoginAt ?? null,
  };
}

export interface RegisterInput {
  nickname: string;
  password: string;
  inviteCode?: string;
  ip?: string;
  userAgent?: string;
}

export interface LoginInput {
  nickname: string;
  password: string;
  ip?: string;
  userAgent?: string;
}

export interface AuthResult {
  user: PublicUser;
  token: string;
  expiresAt: Date;
  /** Сколько фишек выдано новичку при регистрации. */
  startBalance?: number;
}

function sessionExpiry(now: Date): Date {
  return new Date(now.getTime() + config.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Регистрация. В режиме `invite` код обязателен, одноразовый и снимается
 * в той же транзакции, что и создание пользователя: два человека не смогут
 * зарегистрироваться по одному коду даже одновременно.
 */
export async function registerUser(input: RegisterInput): Promise<AuthResult> {
  const db = await getDb();
  const mode = await getRegistrationMode(db);

  // Хеширование вне транзакции: не держим блокировку на 100 мс scrypt.
  const passwordHash = await hashPassword(input.password);
  const now = new Date();
  const expiresAt = sessionExpiry(now);

  return db.transaction(async (trx) => {
    const tx = trx as unknown as Db;
    let inviteId: string | undefined;

    if (mode === 'invite') {
      const code = (input.inviteCode ?? '').trim().toUpperCase();
      if (!code) {
        throw badRequest('invite_required', 'Для регистрации нужен инвайт-код из клуба');
      }

      const rows = await tx
        .select()
        .from(invites)
        .where(eq(invites.code, code))
        .for('update');

      const invite = rows[0];
      if (!invite) throw badRequest('invite_invalid', 'Инвайт-код не найден');
      if (invite.usedAt) throw badRequest('invite_used', 'Этот код уже использован');
      if (invite.expiresAt && invite.expiresAt.getTime() <= now.getTime()) {
        throw badRequest('invite_expired', 'Срок действия кода истёк');
      }

      inviteId = invite.id;
    }

    const existing = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.nickname}) = lower(${input.nickname})`);

    if (existing.length > 0) throw badRequest('nickname_taken', 'Этот никнейм уже занят');

    // Порядковый номер игрока в клубе: первым ста — памятные жетоны.
    const numberRows = await tx.execute(sql`select nextval('registration_number_seq')::int as number`);
    const registrationNumber = Number(
      (numberRows as unknown as { rows?: Array<{ number: number }> }).rows?.[0]?.number ?? 0,
    );

    const inserted = await tx
      .insert(users)
      .values({
        nickname: input.nickname,
        passwordHash,
        role: 'player',
        consentVersion: CONSENT_VERSION,
        consentAt: now,
        registrationNumber: registrationNumber > 0 ? registrationNumber : null,
        // Новичок клуба сразу верифицирован: это обещано в приветствии.
        verificationStatus: 'verified',
        verifiedAt: now,
      })
      .returning();

    const user = inserted[0];
    if (!user) throw new Error('не удалось создать пользователя');

    await tx.insert(wallets).values({ userId: user.id, balance: 0 });

    // Стартовый баланс: если владелец клуба его задал, новичок сразу может сесть.
    const startBalance = await getStartBalance(tx);
    if (startBalance > 0) {
      await tx
        .update(wallets)
        .set({ balance: startBalance, updatedAt: now })
        .where(eq(wallets.userId, user.id));
      await tx.insert(ledgerEntries).values({
        userId: user.id,
        delta: startBalance,
        balanceAfter: startBalance,
        reason: 'admin_adjustment',
        note: 'стартовый баланс новичка',
      });
    }

    if (inviteId) {
      await tx
        .update(invites)
        .set({ usedBy: user.id, usedAt: now })
        .where(eq(invites.id, inviteId));
    }

    const token = createSessionToken();
    await tx.insert(authSessions).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });

    await writeAudit(tx, {
      actorId: user.id,
      action: 'user.register',
      targetType: 'user',
      targetId: user.id,
      ip: input.ip,
      payload: { mode, inviteUsed: inviteId !== undefined },
    });

    return { user: toPublicUser(user), token, expiresAt, startBalance };
  });
}

/**
 * Вход. Неудачные попытки копятся в БД: перезапуск сервера не сбрасывает
 * защиту от подбора. Ответ на неверный логин и неверный пароль одинаковый —
 * чтобы не подсказывать, существует ли никнейм.
 */
export async function loginUser(input: LoginInput): Promise<AuthResult> {
  const db = await getDb();
  const now = new Date();

  const rows = await db
    .select()
    .from(users)
    .where(sql`lower(${users.nickname}) = lower(${input.nickname})`);

  const user = rows[0];

  if (!user) {
    await fakeVerify(input.password);
    await writeAudit(db, {
      actorId: null,
      action: 'auth.login_failed',
      targetType: 'nickname',
      targetId: input.nickname,
      ip: input.ip,
      payload: { reason: 'unknown_user' },
    });
    throw unauthorized('Неверный никнейм или пароль');
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
    const minutes = Math.max(
      1,
      Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60_000),
    );
    throw tooManyRequests(
      'account_locked',
      `Слишком много неудачных попыток. Повторите через ${minutes} мин.`,
    );
  }

  if (user.status !== 'active') {
    throw forbidden('Аккаунт заблокирован администратором клуба');
  }

  // Просроченная блокировка сбрасывается: иначе один неверный пароль раз
  // в 15 минут продлевает её бесконечно (DoS на чужой аккаунт).
  if (user.lockedUntil && user.lockedUntil.getTime() <= now.getTime()) {
    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, updatedAt: now })
      .where(eq(users.id, user.id));
  }

  const ok = await verifyPassword(input.password, user.passwordHash);

  if (!ok) {
    // Атомарный инкремент: параллельные попытки не должны видеть один и тот же
    // старый счётчик и обходить порог блокировки.
    const failedRows = await db
      .update(users)
      .set({
        failedLoginAttempts: sql`${users.failedLoginAttempts} + 1`,
        lockedUntil: sql`case when ${users.failedLoginAttempts} + 1 >= ${MAX_FAILED_ATTEMPTS} then ${new Date(now.getTime() + LOCK_MINUTES * 60_000)}::timestamptz else null end`,
        updatedAt: now,
      })
      .where(eq(users.id, user.id))
      .returning({ failedLoginAttempts: users.failedLoginAttempts });

    const attempts = Number(failedRows[0]?.failedLoginAttempts ?? 1);
    const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;

    await writeAudit(db, {
      actorId: user.id,
      action: 'auth.login_failed',
      targetType: 'user',
      targetId: user.id,
      ip: input.ip,
      payload: { reason: 'bad_password', attempts, locked: shouldLock },
    });

    throw unauthorized('Неверный никнейм или пароль');
  }

  const expiresAt = sessionExpiry(now);
  const token = createSessionToken();

  await db.transaction(async (trx) => {
    const tx = trx as unknown as Db;
    await tx
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, user.id));

    await tx.insert(authSessions).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });
  });

  await writeAudit(db, {
    actorId: user.id,
    action: 'auth.login',
    targetType: 'user',
    targetId: user.id,
    ip: input.ip,
  });

  return { user: toPublicUser(user), token, expiresAt };
}

/** Возвращает пользователя по токену сессии или null. */
export async function resolveSession(token: string): Promise<PublicUser | null> {
  const db = await getDb();
  const now = new Date();

  const rows = await db
    .select({ session: authSessions, user: users })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(
      and(
        eq(authSessions.tokenHash, hashToken(token)),
        isNull(authSessions.revokedAt),
        gt(authSessions.expiresAt, now),
      ),
    );

  const row = rows[0];
  if (!row) return null;
  if (row.user.status !== 'active') return null;

  // Обновляем «последний визит» не чаще раза в 5 минут: не пишем в БД на каждый запрос.
  if (now.getTime() - row.session.lastSeenAt.getTime() > LAST_SEEN_THROTTLE_MS) {
    await db
      .update(authSessions)
      .set({ lastSeenAt: now })
      .where(eq(authSessions.id, row.session.id));
  }

  return toPublicUser(row.user);
}

export async function logoutSession(token: string, ip?: string): Promise<void> {
  const db = await getDb();
  const tokenHash = hashToken(token);

  const rows = await db
    .select({ id: authSessions.id, userId: authSessions.userId })
    .from(authSessions)
    .where(and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt)));

  const session = rows[0];
  if (!session) return;

  await db
    .update(authSessions)
    .set({ revokedAt: new Date() })
    .where(eq(authSessions.id, session.id));

  await writeAudit(db, {
    actorId: session.userId,
    action: 'auth.logout',
    targetType: 'session',
    targetId: session.id,
    ip,
  });
}

/** Создаёт пользователя с ролью напрямую: нужен для первого админа и выдачи доступов. */
export async function createUserWithRole(input: {
  nickname: string;
  password: string;
  role: Role;
  actorId?: string;
}): Promise<PublicUser> {
  const db = await getDb();
  const passwordHash = await hashPassword(input.password);
  const now = new Date();

  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(sql`lower(${users.nickname}) = lower(${input.nickname})`);

  if (existing.length > 0) throw badRequest('nickname_taken', 'Этот никнейм уже занят');

  const inserted = await db
    .insert(users)
    .values({
      nickname: input.nickname,
      passwordHash,
      role: input.role,
      consentVersion: CONSENT_VERSION,
      consentAt: now,
      verificationStatus: 'verified',
      verifiedAt: now,
    })
    .returning();

  const user = inserted[0];
  if (!user) throw new Error('не удалось создать пользователя');

  await db.insert(wallets).values({ userId: user.id, balance: 0 });

  await writeAudit(db, {
    actorId: input.actorId ?? null,
    action: 'admin.bootstrap',
    targetType: 'user',
    targetId: user.id,
    payload: { role: input.role, nickname: input.nickname },
  });

  return toPublicUser(user);
}
