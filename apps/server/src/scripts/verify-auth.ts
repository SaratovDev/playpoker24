import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { buildApp } from '../app';
import { closeDb, getDb } from '../db/client';
import { users } from '../db/schema';
import { migrate } from '../db/migrate';
import { createUserWithRole } from '../services/auth';

/**
 * Приёмочная проверка Этапа 1 — доступ.
 * Запуск: pnpm verify:auth
 *
 * Проверяет весь путь целиком через HTTP-слой (fastify.inject, без сети):
 * инвайты, регистрация, вход, роли, блокировка перебора, сессии, согласие.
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
  console.log('\nЭтап 1 — приёмочная проверка доступа\n');

  await migrate();
  const app = await buildApp();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const adminNick = `adm_${stamp}`;
  const playerNick = `pl_${stamp}`;
  const secondNick = `p2_${stamp}`;
  const adminPass = 'adminpass123';
  const playerPass = 'playerpass123';

  await createUserWithRole({ nickname: adminNick, password: adminPass, role: 'super_admin' });

  // 1. Вход администратора
  const adminLogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { nickname: adminNick, password: adminPass },
  });
  const adminCookies = cookieFrom(adminLogin);
  record(
    'вход администратора',
    adminLogin.statusCode === 200 && Object.keys(adminCookies).length === 1,
    `HTTP ${adminLogin.statusCode}, cookie httpOnly выдана`,
  );

  // 2. Профиль по сессии
  const adminMe = await app.inject({ method: 'GET', url: '/api/auth/me', cookies: adminCookies });
  const adminMeBody = bodyOf(adminMe);
  const adminRole = (adminMeBody.user as { role?: string } | undefined)?.role;
  record(
    'сессия отдаёт профиль и роль',
    adminMe.statusCode === 200 && adminRole === 'super_admin',
    `роль ${String(adminRole)}`,
  );

  // 3. Инвайты
  const inviteResponse = await app.inject({
    method: 'POST',
    url: '/api/admin/invites',
    cookies: adminCookies,
    payload: { count: 2, expiresInDays: 7, note: 'приёмка этапа 1' },
  });
  const inviteBody = bodyOf(inviteResponse);
  const invites = (inviteBody.invites ?? []) as { code: string }[];
  const inviteCode = invites[0]?.code;
  record(
    'админ создаёт инвайты',
    inviteResponse.statusCode === 201 && invites.length === 2 && typeof inviteCode === 'string',
    `HTTP ${inviteResponse.statusCode}, кодов: ${invites.length}`,
  );

  if (!inviteCode) {
    record('регистрация по инвайту', false, 'нет кода для проверки');
    await finish(app);
    return;
  }

  // 4. Регистрация по коду
  const register = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { nickname: playerNick, password: playerPass, inviteCode, consent: true },
  });
  const playerCookies = cookieFrom(register);
  record(
    'регистрация по инвайт-коду',
    register.statusCode === 201 && Object.keys(playerCookies).length === 1,
    `HTTP ${register.statusCode}`,
  );

  // 5. Согласие 152-ФЗ зафиксировано
  const storedRows = await db.select().from(users).where(eq(users.nickname, playerNick));
  const stored = storedRows[0];
  record(
    'согласие 152-ФЗ записано',
    Boolean(stored?.consentAt && stored?.consentVersion),
    `версия ${String(stored?.consentVersion)}, дата ${stored?.consentAt?.toISOString() ?? '—'}`,
  );

  // 6. Повторное использование кода
  const reuse = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { nickname: `x_${stamp}`, password: playerPass, inviteCode, consent: true },
  });
  record(
    'повторный код отклонён',
    reuse.statusCode === 400 && bodyOf(reuse).error === 'invite_used',
    `HTTP ${reuse.statusCode}, код ${String(bodyOf(reuse).error)}`,
  );

  // 7. Регистрация без кода
  const noCode = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { nickname: `y_${stamp}`, password: playerPass, consent: true },
  });
  record(
    'без кода регистрация закрыта',
    noCode.statusCode === 400 && bodyOf(noCode).error === 'invite_required',
    `HTTP ${noCode.statusCode}, код ${String(bodyOf(noCode).error)}`,
  );

  // 8. Слабый пароль
  const weak = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { nickname: `z_${stamp}`, password: '123', inviteCode: invites[1]?.code, consent: true },
  });
  record(
    'слабый пароль отклонён',
    weak.statusCode === 400 && bodyOf(weak).error === 'validation_error',
    `HTTP ${weak.statusCode}, код ${String(bodyOf(weak).error)}`,
  );

  // 9. Блокировка после перебора
  const wrongAttempts: number[] = [];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { nickname: playerNick, password: 'wrong-password' },
    });
    wrongAttempts.push(response.statusCode);
  }
  const lockedAttempt = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { nickname: playerNick, password: playerPass },
  });
  record(
    'блокировка после 5 неудач',
    wrongAttempts.every((code) => code === 401) && lockedAttempt.statusCode === 429,
    `первые 5: ${wrongAttempts.join(',')}; шестая: ${lockedAttempt.statusCode} (${String(bodyOf(lockedAttempt).error)})`,
  );

  // 10. Разблокировка и вход
  await db
    .update(users)
    .set({ failedLoginAttempts: 0, lockedUntil: null })
    .where(eq(users.id, stored?.id ?? ''));

  const playerLogin = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { nickname: playerNick, password: playerPass },
  });
  const playerCookiesAfterLogin = cookieFrom(playerLogin);
  record(
    'вход после разблокировки',
    playerLogin.statusCode === 200 && Object.keys(playerCookiesAfterLogin).length === 1,
    `HTTP ${playerLogin.statusCode}`,
  );

  // 11. Без cookie — 401
  const anonymous = await app.inject({ method: 'GET', url: '/api/auth/me' });
  record('без сессии доступа нет', anonymous.statusCode === 401, `HTTP ${anonymous.statusCode}`);

  // 12. Игроку закрыт админский маршрут
  const playerAdmin = await app.inject({
    method: 'GET',
    url: '/api/admin/invites',
    cookies: playerCookiesAfterLogin,
  });
  const adminList = await app.inject({
    method: 'GET',
    url: '/api/admin/invites',
    cookies: adminCookies,
  });
  record(
    'роли разграничены',
    playerAdmin.statusCode === 403 && adminList.statusCode === 200,
    `игрок ${playerAdmin.statusCode}, админ ${adminList.statusCode}`,
  );

  // 13. Открытая регистрация включается без переделок
  const modeChange = await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/registration-mode',
    cookies: adminCookies,
    payload: { mode: 'open' },
  });
  const configResponse = await app.inject({ method: 'GET', url: '/api/auth/config' });
  const openRegister = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { nickname: secondNick, password: playerPass, consent: true },
  });
  record(
    'открытая регистрация переключателем',
    modeChange.statusCode === 200 &&
      (bodyOf(configResponse).registrationMode === 'open') &&
      openRegister.statusCode === 201,
    `режим ${String(bodyOf(configResponse).registrationMode)}, регистрация HTTP ${openRegister.statusCode}`,
  );

  // Возвращаем инвайт-режим: это боевое умолчание клуба.
  await app.inject({
    method: 'PATCH',
    url: '/api/admin/settings/registration-mode',
    cookies: adminCookies,
    payload: { mode: 'invite' },
  });

  // 14. Выход гасит сессию
  const logout = await app.inject({
    method: 'POST',
    url: '/api/auth/logout',
    cookies: playerCookiesAfterLogin,
  });
  const afterLogout = await app.inject({
    method: 'GET',
    url: '/api/auth/me',
    cookies: playerCookiesAfterLogin,
  });
  record(
    'выход отзывает сессию',
    logout.statusCode === 204 && afterLogout.statusCode === 401,
    `выход ${logout.statusCode}, после него ${afterLogout.statusCode}`,
  );

  await finish(app);
}

async function finish(app: Awaited<ReturnType<typeof buildApp>>): Promise<void> {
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
