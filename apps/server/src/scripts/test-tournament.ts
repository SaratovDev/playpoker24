import type { LightMyRequestResponse } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../app';
import { closeDb, getDb } from '../db/client';
import { migrate } from '../db/migrate';
import { tournamentEntries, tournaments, pokerTables } from '../db/schema';
import { createUserWithRole, loginUser } from '../services/auth';
import { credit, getWallet } from '../services/wallet';
import { startClock, levelAt } from '../services/tournament-clock';
import {
  eliminatePlayers,
  finishTournamentIfOver,
  prepareTables,
} from '../services/tournament-lifecycle';

/**
 * Турнирная система целиком: регистрация, отмена, старт, часы, ре-энтри,
 * призовой фонд с ре-энтри и закрытие стола.
 */

process.env.BOTS_ENABLED = 'false';

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string): void {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function bodyOf(response: LightMyRequestResponse): Record<string, unknown> {
  let otherTournamentId: string | null = null;

  try {
    return JSON.parse(response.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function main(): Promise<void> {
  await migrate();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const password = 'tourpass123';

  const admin = await createUserWithRole({
    nickname: `t_admin_${stamp}`,
    password,
    role: 'super_admin',
  });
  const players: Array<{ id: string; nickname: string }> = [];
  for (const label of ['a', 'b', 'c']) {
    players.push(
      await createUserWithRole({
        nickname: `t_${label}_${stamp}`,
        password,
        role: 'player',
      }),
    );
  }

  for (const player of players) {
    await credit(db, {
      userId: player.id,
      amount: 5_000,
      reason: 'admin_adjustment',
      adminId: admin.id,
      note: 'финансирование теста турнира',
    });
  }

  let otherTournamentId: string | null = null;

  const app = await buildApp();
  const cookies = {
    admin: { club_sid: (await loginUser({ nickname: admin.nickname, password })).token },
    a: { club_sid: (await loginUser({ nickname: players[0]!.nickname, password })).token },
    b: { club_sid: (await loginUser({ nickname: players[1]!.nickname, password })).token },
    c: { club_sid: (await loginUser({ nickname: players[2]!.nickname, password })).token },
  };

  try {
    // 1. Создание турнира.
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/tournaments',
      cookies: cookies.admin,
      payload: {
        name: `Тест ${stamp}`,
        buyin: 100,
        startingStack: 1_000,
        status: 'registration',
        levelSeconds: 60,
        rebuysAllowed: 1,
        rakePercent: 10,
        lateRegUntilLevel: 6,
        levels: [
          { level: 1, smallBlind: 5, bigBlind: 10, ante: 0 },
          { level: 2, smallBlind: 10, bigBlind: 20, ante: 0 },
          { level: 3, smallBlind: 20, bigBlind: 40, ante: 0 },
        ],
      },
    });
    const tournamentId = (bodyOf(created).tournament as { id?: string } | undefined)?.id;
    check('создание турнира', created.statusCode === 201 && Boolean(tournamentId), `HTTP ${created.statusCode}`);
    if (!tournamentId) throw new Error('нет id турнира');

    // 2. Регистрация трёх игроков.
    for (const key of ['a', 'b', 'c'] as const) {
      const registered = await app.inject({
        method: 'POST',
        url: `/api/tournaments/${tournamentId}/register`,
        cookies: cookies[key],
      });
      check(`регистрация ${key}`, registered.statusCode === 201, `HTTP ${registered.statusCode}`);
    }

    const walletA = await getWallet(db, players[0]!.id);
    check('бай-ин списан', walletA.balance === 4_900, `баланс: ${walletA.balance}`);

    const again = await app.inject({
      method: 'POST',
      url: `/api/tournaments/${tournamentId}/register`,
      cookies: cookies.a,
    });
    check('повторная регистрация запрещена', again.statusCode === 409, `HTTP ${again.statusCode}`);

    // 3. Отмена заявки и возврат.
    const unregister = await app.inject({
      method: 'POST',
      url: `/api/tournaments/${tournamentId}/unregister`,
      cookies: cookies.c,
    });
    const walletC = await getWallet(db, players[2]!.id);
    check('отмена и возврат бай-ина', unregister.statusCode === 200 && walletC.balance === 5_000, `баланс: ${walletC.balance}`);

    // 4. Старт: один игрок не стартует (после отмены двое).
    const start = await app.inject({
      method: 'POST',
      url: `/api/admin/tournaments/${tournamentId}/start`,
      cookies: cookies.admin,
    });
    const startBody = bodyOf(start);
    check(
      'старт турнира',
      start.statusCode === 200 && (startBody.tables as number) >= 1,
      `HTTP ${start.statusCode}, столов ${String(startBody.tables)}`,
    );

    const [running] = await db
      .select({ status: tournaments.status })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    check('турнир идёт', running?.status === 'running', running?.status ?? '—');

    const restart = await app.inject({
      method: 'POST',
      url: `/api/admin/tournaments/${tournamentId}/start`,
      cookies: cookies.admin,
    });
    check('повторный старт запрещён', restart.statusCode === 409, `HTTP ${restart.statusCode}`);

    const tables = await db
      .select({ id: pokerTables.id, status: pokerTables.status })
      .from(pokerTables)
      .where(eq(pokerTables.tournamentId, tournamentId));
    check('стол создан', tables.length === 1, `столов: ${tables.length}`);

    // 5. Регистрация после старта закрыта.
    const late = await app.inject({
      method: 'POST',
      url: `/api/tournaments/${tournamentId}/register`,
      cookies: cookies.c,
    });
    check('после старта регистрация закрыта', late.statusCode === 409, `HTTP ${late.statusCode}`);

    // 6. Состояние.
    const state = await app.inject({
      method: 'GET',
      url: `/api/tournaments/${tournamentId}/state`,
      cookies: cookies.a,
    });
    const stateBody = bodyOf(state);
    check(
      'состояние: двое в игре',
      state.statusCode === 200 && stateBody.alive === 2,
      `alive ${String(stateBody.alive)}`,
    );

    // 7. Часы: уровни переключаются и турнир «доходит» до конца.
    startClock({
      tournamentId,
      startedAt: Date.now(),
      levelSeconds: 1,
      levels: [
        { level: 1, smallBlind: 5, bigBlind: 10, ante: 0 },
        { level: 2, smallBlind: 10, bigBlind: 20, ante: 0 },
        { level: 3, smallBlind: 20, bigBlind: 40, ante: 0 },
      ],
      breakAfterLevel: 6,
      breakSeconds: 0,
    });
    const level2 = levelAt(
      {
        tournamentId,
        startedAt: Date.now() - 1_100,
        levelSeconds: 1,
        levels: [
          { level: 1, smallBlind: 5, bigBlind: 10, ante: 0 },
          { level: 2, smallBlind: 10, bigBlind: 20, ante: 0 },
          { level: 3, smallBlind: 20, bigBlind: 40, ante: 0 },
        ],
        breakAfterLevel: 6,
        breakSeconds: 0,
      },
      Date.now(),
    );
    check('уровень растёт', level2.level === 2 && level2.bigBlind === 20, `уровень ${level2.level}`);

    // 8. Ре-энтри: выбиваем B и возвращаем.
    await db
      .update(tournamentEntries)
      .set({ status: 'eliminated', place: 2, eliminatedAt: new Date() })
      .where(eq(tournamentEntries.userId, players[1]!.id));

    const reentry = await app.inject({
      method: 'POST',
      url: `/api/tournaments/${tournamentId}/reentry`,
      cookies: cookies.b,
    });
    check('ре-энтри доступно', reentry.statusCode === 200, `HTTP ${reentry.statusCode}`);

    const walletB = await getWallet(db, players[1]!.id);
    check('ре-энтри списало бай-ин', walletB.balance === 4_800, `баланс: ${walletB.balance}`);

    // 9. Призовой фонд с ре-энтри.
    const overview = await app.inject({
      method: 'GET',
      url: `/api/tournaments/${tournamentId}/overview`,
      cookies: cookies.a,
    });
    const overviewBody = bodyOf(overview);
    check(
      'фонд учитывает ре-энтри',
      overviewBody.fund === 300,
      `фонд ${String(overviewBody.fund)}, призовой ${String(overviewBody.prizePool)}`,
    );
    check('рейк 10%', overviewBody.prizePool === 270, `призовой ${String(overviewBody.prizePool)}`);

    // 10. Место считается только по этому турниру, а не по всем.
    const [otherTournament] = await db
      .insert(tournaments)
      .values({
        name: `Другой ${stamp}`,
        status: 'running',
        buyin: 100,
        startingStack: 1_000,
        blindStructure: [
          { level: 1, smallBlind: 5, bigBlind: 10 },
          { level: 2, smallBlind: 10, bigBlind: 20 },
        ] as never,
        payoutStructure: [{ place: 1, percent: 100 }] as never,
        rakePercent: 0,
      })
      .returning({ id: tournaments.id });

    otherTournamentId = otherTournament!.id;

    await db.insert(tournamentEntries).values({
      tournamentId: otherTournament!.id,
      userId: players[2]!.id,
      stack: 1_000,
      status: 'playing',
    });

    const eliminated = await eliminatePlayers(db, tournamentId, [players[1]!.id]);
    check(
      'место не зависит от другого турнира',
      eliminated[0]?.place === 2,
      `место ${eliminated[0]?.place ?? '—'}`,
    );

    // 11. Завершение: A победитель, B второй.
    const finish = await finishTournamentIfOver(db, tournamentId);
    check('турнир завершён', finish?.finished === true, JSON.stringify(finish?.places));

    const prizeA = finish?.places.find((row) => row.userId === players[0]!.id)?.prize ?? 0;
    const prizeB = finish?.places.find((row) => row.userId === players[1]!.id)?.prize ?? 0;
    check('приз за 1-е место — 50% пула', prizeA === 135, `приз ${prizeA}`);
    check('приз за 2-е место — 30% пула', prizeB === 81, `приз ${prizeB}`);

    const finalA = await getWallet(db, players[0]!.id);
    const finalB = await getWallet(db, players[1]!.id);
    check('приз зачислен победителю', finalA.balance === 5_035, `баланс ${finalA.balance}`);
    check('приз зачислен второму', finalB.balance === 4_881, `баланс ${finalB.balance}`);

    const [finished] = await db
      .select({ status: tournaments.status })
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId));
    check('статус finished', finished?.status === 'finished', finished?.status ?? '—');

    const closed = await db
      .select({ status: pokerTables.status })
      .from(pokerTables)
      .where(eq(pokerTables.tournamentId, tournamentId));
    check('столы закрыты', closed.every((row) => row.status === 'closed'));

    const idempotent = await finishTournamentIfOver(db, tournamentId);
    check('повторное завершение ничего не делает', idempotent === null);

    await db.delete(tournamentEntries).where(eq(tournamentEntries.tournamentId, otherTournament!.id));
    await db.delete(tournaments).where(eq(tournaments.id, otherTournament!.id));

    // 12. Равномерная рассадка: 10 игроков — два стола по 5.
    {
      const manyUsers: Array<{ id: string; nickname: string }> = [];
      for (let index = 0; index < 10; index += 1) {
        manyUsers.push(
          await createUserWithRole({
            nickname: `t_m_${index}_${stamp}`,
            password,
            role: 'player',
          }),
        );
      }

      const [manyTournament] = await db
        .insert(tournaments)
        .values({
          name: `Много ${stamp}`,
          status: 'announced',
          buyin: 100,
          startingStack: 1_000,
          blindStructure: [
            { level: 1, smallBlind: 5, bigBlind: 10 },
            { level: 2, smallBlind: 10, bigBlind: 20 },
          ] as never,
          payoutStructure: [{ place: 1, percent: 100 }] as never,
          rakePercent: 0,
        })
        .returning({ id: tournaments.id });

      for (const user of manyUsers) {
        await db.insert(tournamentEntries).values({
          tournamentId: manyTournament!.id,
          userId: user.id,
          stack: 1_000,
          status: 'registered',
        });
      }

      const tableIds = await prepareTables(db, {
        id: manyTournament!.id,
        name: `Много ${stamp}`,
        status: 'announced',
        buyin: 100,
        startingStack: 1_000,
        levelSeconds: 60,
        rebuysAllowed: 0,
        blindStructure: [
          { level: 1, smallBlind: 5, bigBlind: 10 },
          { level: 2, smallBlind: 10, bigBlind: 20 },
        ],
      });

      const seatsPerTable: number[] = [];
      for (const tableId of tableIds) {
        const rows = await db.execute(
          `select count(*)::int as seats from table_seats where table_id = '${tableId}'`,
        );
        seatsPerTable.push(Number((rows.rows[0] as { seats: number }).seats));
      }

      check(
        'десять игроков — два стола по пять',
        tableIds.length === 2 && seatsPerTable.every((seats) => seats === 5),
        `столы: ${seatsPerTable.join(' + ')}`,
      );

      for (const tableId of tableIds) {
        await db.execute(`delete from table_seats where table_id = '${tableId}'`);
        await db.delete(pokerTables).where(eq(pokerTables.id, tableId));
      }
      await db.delete(tournamentEntries).where(eq(tournamentEntries.tournamentId, manyTournament!.id));
      await db.delete(tournaments).where(eq(tournaments.id, manyTournament!.id));
      for (const user of manyUsers) {
        await db.execute(`delete from users where id = '${user.id}'`);
      }
    }

    // 12. Турнир с одним игроком не стартует.
    const soloCreated = await app.inject({
      method: 'POST',
      url: '/api/admin/tournaments',
      cookies: cookies.admin,
      payload: {
        name: `Соло ${stamp}`,
        buyin: 100,
        startingStack: 1_000,
        status: 'registration',
        levelSeconds: 60,
        levels: [
          { level: 1, smallBlind: 5, bigBlind: 10 },
          { level: 2, smallBlind: 10, bigBlind: 20 },
        ],
      },
    });
    const soloId = (bodyOf(soloCreated).tournament as { id?: string } | undefined)?.id;
    if (soloId) {
      await app.inject({
        method: 'POST',
        url: `/api/tournaments/${soloId}/register`,
        cookies: cookies.a,
      });
      const soloStart = await app.inject({
        method: 'POST',
        url: `/api/admin/tournaments/${soloId}/start`,
        cookies: cookies.admin,
      });
      check('один игрок не стартует', soloStart.statusCode === 409, `HTTP ${soloStart.statusCode}`);
      await db.delete(tournamentEntries).where(eq(tournamentEntries.tournamentId, soloId));
      await db.delete(tournaments).where(eq(tournaments.id, soloId));
    }
  } finally {
    await app.close();
    // Чистим турнир и его столы.
    const ids = await db
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(eq(tournaments.name, `Тест ${stamp}`));
    for (const row of ids) {
      await db.delete(tournamentEntries).where(eq(tournamentEntries.tournamentId, row.id));
      const tableRows = await db
        .select({ id: pokerTables.id })
        .from(pokerTables)
        .where(eq(pokerTables.tournamentId, row.id));
      for (const table of tableRows) {
        await db.execute(`delete from table_seats where table_id = '${table.id}'`);
        await db.execute(`delete from hands where table_id = '${table.id}'`);
        await db.delete(pokerTables).where(eq(pokerTables.id, table.id));
      }
      await db.delete(tournaments).where(eq(tournaments.id, row.id));
    }
    await closeDb();
  }

  console.log(`\nИтог: ${passed}/${passed + failed} проверок пройдено`);
  process.exit(failed > 0 ? 1 : 0);
}

await main();
