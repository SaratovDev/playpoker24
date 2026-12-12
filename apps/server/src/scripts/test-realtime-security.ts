import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app';
import { config } from '../config';
import { closeDb, getDb } from '../db/client';
import { migrate } from '../db/migrate';
import { pokerTables, tableSeats } from '../db/schema';
import { attachRealtime, type RealtimeHandle } from '../realtime';
import { createUserWithRole, loginUser, logoutSession } from '../services/auth';
import { TableRuntime } from '../services/table';

/**
 * Безопасность realtime:
 *  - чужой Origin не может открыть websocket с cookie жертвы;
 *  - отозванная сессия не может действовать на уже открытом сокете;
 *  - logout закрывает сокет.
 */

process.env.BOTS_ENABLED = 'false';

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string): void {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function waitForEvent(socket: ClientSocket, event: string, timeoutMs = 5_000): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout: ${event}`)), timeoutMs);
    socket.once(event, (payload: unknown) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function emitAck(
  socket: ClientSocket,
  event: string,
  payload: Record<string, unknown>,
  timeoutMs = 5_000,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout ack: ${event}`)), timeoutMs);
    socket.emit(event, payload, (reply: Record<string, unknown>) => {
      clearTimeout(timer);
      resolve(reply ?? {});
    });
  });
}

async function main(): Promise<void> {
  await migrate();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const password = 'realtimepass123';
  const user = await createUserWithRole({
    nickname: `rt_${stamp}`,
    password,
    role: 'player',
  });
  const { token } = await loginUser({ nickname: user.nickname, password });

  const admin = await createUserWithRole({
    nickname: `rta_${stamp}`,
    password,
    role: 'super_admin',
  });
  const adminLogin = await loginUser({ nickname: admin.nickname, password });

  const app = await buildApp();
  await app.listen({ host: '127.0.0.1', port: 0 });
  const address = app.server.address();
  if (!address || typeof address === 'string') throw new Error('нет адреса сервера');
  const url = `http://127.0.0.1:${address.port}`;
  const realtime: RealtimeHandle = attachRealtime(app);

  const table = await TableRuntime.createTable(db, {
    name: `Realtime ${stamp}`,
    smallBlind: 5,
    bigBlind: 10,
    maxSeats: 6,
  });

  const sockets: ClientSocket[] = [];

  try {
    // 1. Свой Origin подключается.
    const good = ioClient(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Origin: config.WEB_ORIGIN, Cookie: `club_sid=${token}` },
    });
    sockets.push(good);
    await waitForEvent(good, 'connect');
    check('свой Origin подключается', good.connected);

    // 2. Чужой Origin отклоняется ещё на handshake.
    const bad = ioClient(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Origin: 'https://evil.example', Cookie: `club_sid=${token}` },
    });
    sockets.push(bad);
    const badError = (await waitForEvent(bad, 'connect_error')) as Error;
    check(
      'чужой Origin отклонён',
      badError.message === 'forbidden_origin' && !bad.connected,
      badError.message,
    );

    // 3. Подписка работает.
    const subscribed = await emitAck(good, 'table:subscribe', { tableId: table.id });
    check('подписка на стол работает', subscribed.ok === true, JSON.stringify(subscribed));

    // 3b. Подписки ограничены тем же бюджетом, что и действия.
    let subscribeLimited = false;
    for (let index = 0; index < 12; index += 1) {
      const reply = await emitAck(good, 'table:subscribe', { tableId: table.id });
      if (reply.error === 'rate_limited') {
        subscribeLimited = true;
        break;
      }
    }
    check('подписки ограничены бюджетом', subscribeLimited);

    // 4. Сессия отозвана — событие больше не проходит, сокет закрыт.
    await logoutSession(token, '127.0.0.1');
    const denied = await emitAck(good, 'table:subscribe', { tableId: table.id });
    check(
      'отозванная сессия получает отказ',
      denied.ok === false && denied.error === 'unauthorized',
      JSON.stringify(denied),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    check('сокет отозванной сессии закрыт', good.disconnected);

    // 5. Повторный вход и logout через HTTP-сервис: сокет закрывается сразу.
    const second = await loginUser({ nickname: user.nickname, password });
    const reconnect = ioClient(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Origin: config.WEB_ORIGIN, Cookie: `club_sid=${second.token}` },
    });
    sockets.push(reconnect);
    await waitForEvent(reconnect, 'connect');
    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      cookies: { club_sid: second.token },
    });
    check('HTTP logout отвечает 204', logout.statusCode === 204, `HTTP ${logout.statusCode}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    check('logout закрывает сокет', reconnect.disconnected);

    // 6. Блокировка админом закрывает открытый сокет.
    const third = await loginUser({ nickname: user.nickname, password });
    const blocked = ioClient(url, {
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: { Origin: config.WEB_ORIGIN, Cookie: `club_sid=${third.token}` },
    });
    sockets.push(blocked);
    await waitForEvent(blocked, 'connect');
    const blockResponse = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${user.id}/status`,
      cookies: { club_sid: adminLogin.token },
      payload: { status: 'blocked' },
    });
    check('блокировка отвечает 200', blockResponse.statusCode === 200, `HTTP ${blockResponse.statusCode}`);
    await new Promise((resolve) => setTimeout(resolve, 150));
    check('блокировка закрывает сокет', blocked.disconnected);
  } finally {
    for (const socket of sockets) socket.disconnect();
    await realtime.close();
    await app.close();

    await db.delete(tableSeats).where(eq(tableSeats.tableId, table.id));
    await db.delete(pokerTables).where(eq(pokerTables.id, table.id));
    await db.execute(`delete from auth_sessions where user_id = '${user.id}'`);
    await db.execute(`delete from wallets where user_id = '${user.id}'`);
    await db.execute(`delete from auth_sessions where user_id = '${admin.id}'`);
    await db.execute(`delete from wallets where user_id = '${admin.id}'`);
    // audit_log защищён триггером; на время уборки теста отключаем.
    await db.execute('alter table audit_log disable trigger audit_log_append_only');
    try {
      await db.execute(`delete from users where id = '${user.id}'`);
      await db.execute(`delete from users where id = '${admin.id}'`);
    } finally {
      await db.execute('alter table audit_log enable trigger audit_log_append_only');
    }
    await closeDb();
  }

  console.log(`\nИтог: ${passed}/${passed + failed} проверок пройдено`);
  process.exit(failed > 0 ? 1 : 0);
}

await main();
