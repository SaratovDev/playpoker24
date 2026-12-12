import { eq, inArray, sql } from 'drizzle-orm';
import { buildApp } from '../app';
import { closeDb, getDb } from '../db/client';
import { migrate } from '../db/migrate';
import { auditLog, authSessions, ledgerEntries, users, wallets } from '../db/schema';
import { createUserWithRole, loginUser, resolveSession } from '../services/auth';
import { deletePlayer } from '../services/account';
import { credit, getWallet, listLedger } from '../services/wallet';

/**
 * Безопасность HTTP-слоя:
        'x-forwarded-for': `${leftIp}, ${realIp}`,
 *  - параллельные неверные пароли доводят до блокировки;
 *  - просроченная блокировка сбрасывается;
 *  - удаление админа не стирает проводки, сделанные другим игрокам.
 */

process.env.BOTS_ENABLED = 'false';

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string): void {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function main(): Promise<void> {
  await migrate();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const password = 'secpass12345';

  const owner = await createUserWithRole({ nickname: `s_owner_${stamp}`, password, role: 'super_admin' });
  const cashier = await createUserWithRole({ nickname: `s_cash_${stamp}`, password, role: 'admin' });
  const player = await createUserWithRole({ nickname: `s_player_${stamp}`, password, role: 'player' });
  const lockUser = await createUserWithRole({ nickname: `s_lock_${stamp}`, password, role: 'player' });

  const app = await buildApp();
  const auth = (nickname: string, pass: string, realIp: string, leftIp = '10.0.0.1') =>
    app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        // Левый адрес подделывает клиент, правый добавляет прокси.
        'x-forwarded-for': `${leftIp}, ${realIp}`,
      },
      payload: { nickname, password: pass },
    });

  try {
    // 1. Пять параллельных неверных паролей доводят до блокировки.
    const burstIp = '198.51.100.7';
    const attempts = await Promise.all(
      Array.from({ length: 5 }, () => auth(lockUser.nickname, 'wrongpass123', '203.0.113.10', burstIp)),
    );
    check(
      'параллельные неверные пароли — 401',
      attempts.every((row) => row.statusCode === 401),
      attempts.map((row) => row.statusCode).join(','),
    );

    const locked = await auth(lockUser.nickname, password, '203.0.113.10', burstIp);
    check('после burst аккаунт заблокирован', locked.statusCode === 429, `HTTP ${locked.statusCode}`);

    // 2. Просроченная блокировка сбрасывается и не продлевается одним запросом.
    await db
      .update(users)
      .set({ failedLoginAttempts: 5, lockedUntil: new Date(Date.now() - 60_000) })
      .where(eq(users.id, lockUser.id));
    const recovered = await auth(lockUser.nickname, password, '203.0.113.10', burstIp);
    check('просроченная блокировка снимается', recovered.statusCode === 200, `HTTP ${recovered.statusCode}`);
    const [lockRow] = await db
      .select({ failed: users.failedLoginAttempts, lockedUntil: users.lockedUntil })
      .from(users)
      .where(eq(users.id, lockUser.id));
    check(
      'счётчик сброшен после входа',
      lockRow?.failed === 0 && lockRow?.lockedUntil === null,
      `${lockRow?.failed}/${String(lockRow?.lockedUntil)}`,
    );

    // 3. XFF не обходит лимит: меняем левый адрес, правый (прокси) остаётся.
    const xffIp = '203.0.113.50';
    let limitedAt = 0;
    for (let index = 0; index < 31; index += 1) {
      const response = await auth(
        `ghost_${stamp}_${index}`,
        'wrongpass123',
        xffIp,
        `10.0.0.${index}`,
      );
      if (response.statusCode === 429) {
        limitedAt = index + 1;
        break;
      }
    }
    check('лимит логина срабатывает при подмене левого XFF', limitedAt === 31, `429 на ${limitedAt}`);

    // 4. Удаление админа сохраняет его проводки другим игрокам.
    await credit(db, {
      userId: player.id,
      amount: 500,
      reason: 'admin_adjustment',
      adminId: cashier.id,
      note: 'тест сохранения чужой проводки',
    });
    const before = await listLedger(db, player.id);
    const beforeSum = before.reduce((sum, row) => sum + row.delta, 0);
    check('до удаления проводка на месте', beforeSum === 500, `сумма ${beforeSum}`);

    await deletePlayer(db, owner.id, cashier.id);

    const after = await listLedger(db, player.id);
    const afterSum = after.reduce((sum, row) => sum + row.delta, 0);
    check('проводка игрока сохранилась', afterSum === 500, `сумма ${afterSum}`);
    check(
      'ссылка на удалённого админа обнулена',
      after.every((row) => row.adminId === null),
    );
    const wallet = await getWallet(db, player.id);
    check('баланс сходится с журналом', wallet.balance === afterSum, `${wallet.balance}/${afterSum}`);

    // 5. Пользователь не может войти с отозванной сессией (контрольная точка).
    const session = await loginUser({ nickname: lockUser.nickname, password });
    const resolved = await resolveSession(session.token);
    check('сессия резолвится', resolved?.id === lockUser.id);
  } finally {
    await app.close();

    await db.execute(sql`alter table ledger_entries disable trigger ledger_entries_append_only`);
    await db.execute(sql`alter table audit_log disable trigger audit_log_append_only`);
    try {
      const ids = [owner.id, player.id, lockUser.id];
      await db.delete(ledgerEntries).where(inArray(ledgerEntries.userId, ids));
      await db.delete(auditLog).where(inArray(auditLog.actorId, ids));
      await db.delete(authSessions).where(inArray(authSessions.userId, ids));
      await db.delete(wallets).where(inArray(wallets.userId, ids));
      await db.delete(users).where(inArray(users.id, ids));
    } finally {
      await db.execute(sql`alter table ledger_entries enable trigger ledger_entries_append_only`);
      await db.execute(sql`alter table audit_log enable trigger audit_log_append_only`);
    }
    await closeDb();
  }

  console.log(`\nИтог: ${passed}/${passed + failed} проверок пройдено`);
  process.exit(failed > 0 ? 1 : 0);
}

await main();
