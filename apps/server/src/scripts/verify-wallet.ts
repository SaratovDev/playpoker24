import type { LightMyRequestResponse } from 'fastify';
import { buildApp } from '../app';
import { closeDb, getDb, queryRows } from '../db/client';
import { migrate } from '../db/migrate';
import { createUserWithRole } from '../services/auth';
import { checkInvariant, getWallet } from '../services/wallet';

/**
 * Приёмочная проверка Этапа 2 — кошелёк и касса.
 * Запуск: pnpm verify:wallet
 *
 * Главное, что проверяется: фишки не появляются и не исчезают.
 * Сумма журнала обязана совпадать с балансом после каждой операции.
 */

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: CheckResult[] = [];

function record(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name} — ${detail}`);
}

function cookieFrom(response: LightMyRequestResponse): Record<string, string> {
  const cookie = response.cookies[0];
  return cookie ? { [cookie.name]: cookie.value } : {};
}

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  try {
    return JSON.parse(response.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  console.log('\nЭтап 2 — приёмочная проверка кошелька\n');

  await migrate();
  const app = await buildApp();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const adminNick = `cash_${stamp}`;
  const playerNick = `wal_${stamp}`;
  const password = 'cashierpass123';

  const admin = await createUserWithRole({ nickname: adminNick, password, role: 'admin' });
  const player = await createUserWithRole({ nickname: playerNick, password, role: 'player' });

  const adminLogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { nickname: adminNick, password },
  });
  const adminCookies = cookieFrom(adminLogin);

  const playerLogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { nickname: playerNick, password },
  });
  const playerCookies = cookieFrom(playerLogin);

  record(
    'вход кассира и игрока',
    adminLogin.statusCode === 200 && playerLogin.statusCode === 200,
    `${admin.nickname} / ${player.nickname}`,
  );

  // 1. Начисление при покупке в клубе
  const creditResponse = await app.inject({
    method: 'POST',
    url: '/api/admin/wallet/credit',
    cookies: adminCookies,
    payload: {
      userId: player.id,
      amount: 10_000,
      reason: 'club_purchase',
      note: 'покупка в кассе: 10 000 фишек за 1 000 ₽',
    },
  });
  const walletAfterCredit = (bodyOf(creditResponse).wallet ?? {}) as { balance?: number };
  record(
    'начисление при покупке',
    creditResponse.statusCode === 200 && walletAfterCredit.balance === 10_000,
    `HTTP ${creditResponse.statusCode}, баланс ${String(walletAfterCredit.balance)}`,
  );

  // 2. Игрок видит свой баланс
  const walletView = await app.inject({
    method: 'GET',
    url: '/api/wallet',
    cookies: playerCookies,
  });
  const ownBalance = ((bodyOf(walletView).wallet ?? {}) as { balance?: number }).balance;
  record('игрок видит баланс', walletView.statusCode === 200 && ownBalance === 10_000, `${String(ownBalance)} фишек`);

  // 3. Журнал объясняет каждую фишку
  const ledgerView = await app.inject({
    method: 'GET',
    url: '/api/wallet/ledger',
    cookies: playerCookies,
  });
  const entries = (bodyOf(ledgerView).entries ?? []) as { delta: number; reason: string; balanceAfter: number }[];
  record(
    'журнал объясняет каждую фишку',
    entries.length === 1 && entries[0]?.delta === 10_000 && entries[0]?.reason === 'club_purchase',
    `проводок: ${entries.length}, первая: ${String(entries[0]?.delta)} (${String(entries[0]?.reason)})`,
  );

  // 4. Списание за столом
  const debitResponse = await app.inject({
    method: 'POST',
    url: '/api/admin/wallet/debit',
    cookies: adminCookies,
    payload: { userId: player.id, amount: 2_000, note: 'бай-ин за стол 5/10' },
  });
  const afterDebit = ((bodyOf(debitResponse).wallet ?? {}) as { balance?: number }).balance;
  record(
    'списание по бай-ину',
    debitResponse.statusCode === 200 && afterDebit === 8_000,
    `баланс ${String(afterDebit)}`,
  );

  // 5. В минус уйти нельзя
  const overdraft = await app.inject({
    method: 'POST',
    url: '/api/admin/wallet/debit',
    cookies: adminCookies,
    payload: { userId: player.id, amount: 999_999, note: 'попытка уйти в минус' },
  });
  const walletAfterOverdraft = await getWallet(db, player.id);
  record(
    'в минус уйти нельзя',
    overdraft.statusCode === 400 &&
      bodyOf(overdraft).error === 'insufficient_funds' &&
      walletAfterOverdraft.balance === 8_000,
    `HTTP ${overdraft.statusCode}, баланс остался ${walletAfterOverdraft.balance}`,
  );

  // 6. Дробные фишки
  const fractional = await app.inject({
    method: 'POST',
    url: '/api/admin/wallet/credit',
    cookies: adminCookies,
    payload: { userId: player.id, amount: 1.5 },
  });
  record(
    'дробные фишки отклонены',
    fractional.statusCode === 400 && bodyOf(fractional).error === 'validation_error',
    `HTTP ${fractional.statusCode}, код ${String(bodyOf(fractional).error)}`,
  );

  // 7. Игрок не может начислять себе
  const selfCredit = await app.inject({
    method: 'POST',
    url: '/api/admin/wallet/credit',
    cookies: playerCookies,
    payload: { userId: player.id, amount: 1_000_000 },
  });
  record('игрок не начисляет себе фишки', selfCredit.statusCode === 403, `HTTP ${selfCredit.statusCode}`);

  // 8. Пачка мелких начислений
  for (let index = 0; index < 20; index += 1) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/admin/wallet/credit',
      cookies: adminCookies,
      payload: { userId: player.id, amount: 10, reason: 'admin_adjustment', note: 'пачка' },
    });
    if (response.statusCode !== 200) {
      record('пачка начислений', false, `упало на ${index + 1}-й: HTTP ${response.statusCode}`);
      break;
    }
  }
  const afterBatch = await getWallet(db, player.id);
  record(
    'пачка из 20 начислений',
    afterBatch.balance === 8_200,
    `баланс ${afterBatch.balance} (ожидалось 8200)`,
  );

  // 9. Инвариант: сумма журнала = баланс
  const invariant = await checkInvariant(db, player.id);
  record(
    'сумма журнала равна балансу',
    invariant.ok,
    `баланс ${invariant.balance}, журнал ${invariant.ledgerSum}`,
  );

  // 10. Append-only на практике
  try {
    await queryRows('update ledger_entries set delta = 0 where user_id = $1', [player.id]);
    record('журнал нельзя переписать', false, 'UPDATE прошёл');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    record(
      'журнал нельзя переписать',
      /только на добавление|append-only/i.test(message),
      'база отклонила UPDATE',
    );
  }

  // 11. Поиск игрока в кассе
  const search = await app.inject({
    method: 'GET',
    url: `/api/admin/users?query=${encodeURIComponent(playerNick.slice(0, 6))}`,
    cookies: adminCookies,
  });
  const found = (bodyOf(search).users ?? []) as { nickname: string }[];
  record(
    'касса находит игрока по части ника',
    search.statusCode === 200 && found.some((row) => row.nickname === playerNick),
    `найдено: ${found.length}`,
  );

  // 12. Аудит операций
  const audit = await queryRows<{ action: string; count: string }>(
    `select action, count(*)::text as count
       from audit_log
      where target_id = $1
      group by action`,
    [player.id],
  );
  const credited = audit.find((row) => row.action === 'wallet.credit');
  record(
    'операции кассы в журнале аудита',
    Number(credited?.count ?? 0) >= 1,
    audit.map((row) => `${row.action}:${row.count}`).join(', ') || 'пусто',
  );

  const failed = results.filter((result) => !result.ok);
  console.log(
    `\nИтог: ${results.length - failed.length}/${results.length} проверок пройдено${
      failed.length > 0 ? ' — ЕСТЬ ОШИБКИ' : ''
    }\n`,
  );

  await app.close();
  await closeDb().catch(() => undefined);
  process.exit(failed.length > 0 ? 1 : 0);
}

try {
  await main();
} catch (error) {
  console.error('\nПадение приёмки:', error);
  await closeDb().catch(() => undefined);
  process.exit(1);
}
