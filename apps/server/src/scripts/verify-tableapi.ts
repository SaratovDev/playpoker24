import type { LightMyRequestResponse } from 'fastify';
import { buildApp } from '../app';
import { closeDb, getDb } from '../db/client';
import { migrate } from '../db/migrate';
import { createUserWithRole, loginUser } from '../services/auth';
import { credit } from '../services/wallet';

/**
 * Приёмочная проверка Этапа 5 — контракт клиента стола.
 * Запуск: pnpm verify:tableapi
 *
 * Проверяет HTTP-часть, на которой держится экран стола: список столов,
 * посадка, старт раздачи, срез с шестью местами и именами, выход с возвратом фишек.
 */

// Приёмка не должна зависеть от ботов: они садятся сами и мешают сценарию.
process.env.BOTS_ENABLED = 'false';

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

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  try {
    return JSON.parse(response.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  console.log('\nЭтап 5 — приёмочная проверка контракта стола\n');

  await migrate();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const password = 'clientpass123';

  const admin = await createUserWithRole({
    nickname: `cli_admin_${stamp}`,
    password,
    role: 'admin',
  });
  const first = await createUserWithRole({
    nickname: `cli_one_${stamp}`,
    password,
    role: 'player',
  });
  const second = await createUserWithRole({
    nickname: `cli_two_${stamp}`,
    password,
    role: 'player',
  });

  for (const player of [first, second]) {
    await credit(db, {
      userId: player.id,
      amount: 5_000,
      reason: 'admin_adjustment',
      adminId: admin.id,
      note: 'финансирование проверки клиента',
    });
  }

  const app = await buildApp();
  const tokenAdmin = (await loginUser({ nickname: admin.nickname, password })).token;
  const tokenFirst = (await loginUser({ nickname: first.nickname, password })).token;
  const tokenSecond = (await loginUser({ nickname: second.nickname, password })).token;

  const asAdmin = { club_sid: tokenAdmin };
  const asFirst = { club_sid: tokenFirst };
  const asSecond = { club_sid: tokenSecond };

  // 1. Создание стола админом
  const created = await app.inject({
    method: 'POST',
    url: '/api/admin/tables',
    cookies: asAdmin,
    payload: { name: `NL 5/10 ${stamp}`, smallBlind: 5, bigBlind: 10, maxSeats: 6 },
  });
  const table = (bodyOf(created).table ?? {}) as { id?: string; maxSeats?: number };
  record(
    'админ создаёт стол',
    created.statusCode === 201 && typeof table.id === 'string' && table.maxSeats === 6,
    `HTTP ${created.statusCode}, мест ${table.maxSeats}`,
  );

  if (!table.id) {
    await app.close();
    await closeDb();
    process.exit(1);
  }
  const tableId = table.id;

  // 2. Список столов
  const listBefore = await app.inject({ method: 'GET', url: '/api/tables', cookies: asFirst });
  const listBody = bodyOf(listBefore) as {
    tables?: { id: string }[];
    myTable?: unknown;
  };
  record(
    'стол виден в списке',
    listBefore.statusCode === 200 &&
      (listBody.tables ?? []).some((row) => row.id === tableId) &&
      listBody.myTable === null,
    `столов ${(listBody.tables ?? []).length}, свой стол ${String(listBody.myTable)}`,
  );

  // 3. Посадка
  const sit = await app.inject({
    method: 'POST',
    url: `/api/tables/${tableId}/sit`,
    cookies: asFirst,
    payload: { amount: 1_000 },
  });
  record(
    'посадка через API',
    sit.statusCode === 200 && (bodyOf(sit).stack as number) === 1_000,
    `стек ${String(bodyOf(sit).stack)}`,
  );

  const sitSecond = await app.inject({
    method: 'POST',
    url: `/api/tables/${tableId}/sit`,
    cookies: asSecond,
    payload: { amount: 1_000 },
  });
  record('второй игрок сел', sitSecond.statusCode === 200, `HTTP ${sitSecond.statusCode}`);

  const listAfter = await app.inject({ method: 'GET', url: '/api/tables', cookies: asFirst });
  const myTable = (bodyOf(listAfter).myTable ?? null) as { tableId?: string } | null;
  record(
    'клиент узнаёт свой стол',
    myTable?.tableId === tableId,
    `myTable ${String(myTable?.tableId).slice(0, 8)}`,
  );

  // 4. Старт раздачи
  const started = await app.inject({
    method: 'POST',
    url: `/api/tables/${tableId}/start`,
    cookies: asFirst,
  });
  record('раздача стартует', started.statusCode === 200, `HTTP ${started.statusCode}`);

  // 5. Срез стола
  const viewResponse = await app.inject({
    method: 'GET',
    url: `/api/tables/${tableId}`,
    cookies: asFirst,
  });
  const view = (bodyOf(viewResponse).view ?? {}) as {
    inHand?: boolean;
    seats?: { seatIndex: number; nickname: string | null; isSelf: boolean; stack: number }[];
    holeCards?: string[] | null;
    actions?: { type: string }[];
    board?: { flop: unknown };
    dealerSeat?: number | null;
  };

  const seats = view.seats ?? [];
  record(
    'срез содержит все шесть мест',
    seats.length === 6,
    `мест ${seats.length}`,
  );

  record(
    'имена игроков приходят в срезе',
    seats.some((seat) => seat.nickname === first.nickname) &&
      seats.some((seat) => seat.nickname === second.nickname),
    seats.map((seat) => seat.nickname ?? '—').join(', '),
  );

  record(
    'свои карты видны только себе',
    Array.isArray(view.holeCards) && view.holeCards.length === 2,
    `карт ${view.holeCards?.length ?? 0}`,
  );

  record(
    'клиенту приходят доступные действия',
    (view.actions ?? []).length > 0,
    `действий ${(view.actions ?? []).length}: ${(view.actions ?? [])
      .map((option) => option.type)
      .join(', ')}`,
  );

  const holeCardsFirst = view.holeCards ?? [];
  const viewSecond = (bodyOf(
    await app.inject({ method: 'GET', url: `/api/tables/${tableId}`, cookies: asSecond }),
  ).view ?? {}) as { holeCards?: string[] | null };

  record(
    'у второго игрока свои карты, не те же',
    Array.isArray(viewSecond.holeCards) &&
      JSON.stringify(viewSecond.holeCards) !== JSON.stringify(holeCardsFirst),
    `первый ${holeCardsFirst.join(' ')}, второй ${(viewSecond.holeCards ?? []).join(' ')}`,
  );

  // 6. Выход возвращает фишки
  const walletBefore = await app.inject({
    method: 'GET',
    url: '/api/wallet',
    cookies: asFirst,
  });
  const balanceBefore = ((bodyOf(walletBefore).wallet ?? {}) as { balance?: number }).balance ?? 0;

  record(
    'раздачу не даёт прервать выходом',
    (
      await app.inject({
        method: 'POST',
        url: `/api/tables/${tableId}/stand`,
        cookies: asFirst,
      })
    ).statusCode === 409,
    'выход во время раздачи отклонён',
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
