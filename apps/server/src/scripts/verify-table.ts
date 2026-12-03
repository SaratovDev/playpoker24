import { asc, desc, eq } from 'drizzle-orm';
import { SessionManager } from '@club/engine';
import type { PlayerAction } from '@club/engine';
import { computeRake } from '@club/shared';
import { closeDb, getDb } from '../db/client';
import { handEvents, hands } from '../db/schema';
import { migrate } from '../db/migrate';
import { createUserWithRole } from '../services/auth';
import { seededRandom } from '../services/random';
import { TableRuntime } from '../services/table';
import { checkInvariant, credit } from '../services/wallet';

/**
 * Приёмочная проверка Этапа 3 — стол, руки и рейк.
 * Запуск: pnpm verify:table
 *
 * Главное: фишки не появляются и не исчезают. За 100 раздач сумма стеков
 * плюс сгоревший рейк обязана совпадать с исходной, а каждая рука должна
 * восстанавливаться из журнала событий.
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

const HANDS = 100;
const BIG_BLIND = 10;
const BUYIN = 1000;

function pickAction(
  actions: readonly { type: string; amount?: number; min?: number }[],
  random: () => number,
): PlayerAction {
  const fold = actions.find((action) => action.type === 'fold');
  const check = actions.find((action) => action.type === 'check');
  const call = actions.find((action) => action.type === 'call');
  const aggressive = actions.find(
    (action) => action.type === 'raise' || action.type === 'bet',
  );

  const roll = random();
  if (roll < 0.2 && fold) return { type: 'fold' };

  // Рейз минимальным размером: проверяем, что движок принимает такой интент.
  if (roll > 0.88 && aggressive && aggressive.min !== undefined) {
    return { type: aggressive.type as 'raise' | 'bet', amount: aggressive.min };
  }

  if (check) return { type: 'check' };
  if (call) return { type: 'call', amount: call.amount ?? 0 };
  if (fold) return { type: 'fold' };
  return { type: 'check' };
}

async function main(): Promise<void> {
  console.log('\nЭтап 3 — приёмочная проверка стола\n');

  await migrate();
  const db = await getDb();

  const stamp = Date.now().toString(36);
  const password = 'tablepass123';

  const admin = await createUserWithRole({
    nickname: `tbl_admin_${stamp}`,
    password,
    role: 'admin',
  });
  const first = await createUserWithRole({
    nickname: `tbl_one_${stamp}`,
    password,
    role: 'player',
  });
  const second = await createUserWithRole({
    nickname: `tbl_two_${stamp}`,
    password,
    role: 'player',
  });

  for (const player of [first, second]) {
    await credit(db, {
      userId: player.id,
      amount: 500_000,
      reason: 'admin_adjustment',
      adminId: admin.id,
      note: 'финансирование приёмочного теста',
    });
  }

  const table = await TableRuntime.createTable(db, {
    name: `NL ${5}/${10} ${stamp}`,
    smallBlind: 5,
    bigBlind: BIG_BLIND,
    maxSeats: 6,
  });

  const runtime = await TableRuntime.load(db, table.id);
  await runtime.sit(db, first.id, BUYIN);
  await runtime.sit(db, second.id, BUYIN);

  record(
    'посадка за стол',
    runtime.seatedPlayers.length === 2 && runtime.totalChips === 2 * BUYIN,
    `игроков ${runtime.seatedPlayers.length}, фишек ${runtime.totalChips}`,
  );

  const random = seededRandom(20261202);
  const problems: string[] = [];
  let totalRake = 0;
  let handsWithFlop = 0;
  let handsWithoutFlop = 0;
  let biggestPot = 0;
  let finishedHands = 0;

  for (let handIndex = 0; handIndex < HANDS; handIndex += 1) {
    for (const player of [first, second]) {
      const seated = runtime.playerOf(player.id);
      if (seated && seated.stack < BUYIN) {
        await runtime.rebuy(db, player.id, BUYIN);
      }
    }

    const chipsBefore = runtime.totalChips;
    await runtime.startHand(db);

    for (let step = 0; step < 80; step += 1) {
      const state = runtime.seatedPlayers.find(
        (player) => runtime.viewFor(player.userId).actor === player.userId,
      );
      if (!state) break;

      const view = runtime.viewFor(state.userId);
      const action = pickAction(view.actions, random);
      const outcome = await runtime.act(db, state.userId, action);
      if (outcome.finished) break;
    }

    if (runtime.isHandInProgress) {
      problems.push(`раздача ${handIndex + 1} не завершилась`);
      break;
    }

    const result = runtime.lastHandResult;
    if (!result) {
      problems.push(`раздача ${handIndex + 1} без итога`);
      break;
    }

    finishedHands += 1;

    const chipsAfter = runtime.totalChips;
    if (chipsBefore !== chipsAfter + result.rake) {
      problems.push(
        `раздача ${result.handNumber}: до ${chipsBefore}, после ${chipsAfter}, рейк ${result.rake}`,
      );
    }

    const expectedRake = computeRake(result.pot, BIG_BLIND, result.sawFlop);
    if (expectedRake !== result.rake) {
      problems.push(
        `раздача ${result.handNumber}: рейк ${result.rake}, ожидался ${expectedRake}`,
      );
    }

    if (result.sawFlop) handsWithFlop += 1;
    else handsWithoutFlop += 1;

    biggestPot = Math.max(biggestPot, result.pot);
    totalRake += result.rake;
  }

  record(
    `${HANDS} раздач доиграны`,
    problems.length === 0 && finishedHands === HANDS,
    problems.length === 0
      ? `все ${finishedHands} раздач закрылись без ошибок`
      : problems.slice(0, 3).join('; '),
  );

  record(
    'фишки сохраняются в каждой раздаче',
    problems.filter((problem) => problem.includes('до ')).length === 0,
    'сумма стеков + рейк = исходная сумма',
  );

  record(
    'рейк 5% с кэпом 10 ББ',
    problems.filter((problem) => problem.includes('рейк')).length === 0,
    `всего рейка ${totalRake}, средний ${(totalRake / Math.max(1, finishedHands)).toFixed(2)} за раздачу`,
  );

  record(
    'no flop no drop',
    handsWithoutFlop > 0 && handsWithFlop > 0,
    `с флопом ${handsWithFlop}, без флопа ${handsWithoutFlop}`,
  );

  const negative = runtime.seatedPlayers.filter((player) => player.stack < 0);
  record('стеков в минусе нет', negative.length === 0, `минимум ${Math.min(...runtime.seatedPlayers.map((p) => p.stack))}`);

  // --- восстановление руки из журнала событий ---

  const handRows = await db
    .select()
    .from(hands)
    .where(eq(hands.tableId, table.id))
    .orderBy(desc(hands.pot), desc(hands.handNumber))
    .limit(1);

  const lastHand = handRows[0];
  if (!lastHand) {
    record('восстановление из журнала', false, 'нет записанных рук');
  } else {
    const eventRows = await db
      .select()
      .from(handEvents)
      .where(eq(handEvents.handId, lastHand.id))
      .orderBy(asc(handEvents.eventIndex));

    try {
      const stored = lastHand.engineState as
        | {
            config: unknown;
            runtimeContext: unknown;
            metrics: unknown;
            channels: unknown;
          }
        | null;

      if (!stored) throw new Error('в руке нет контекста движка');

      // Правильный путь восстановления: SessionManager.resume, а не replayEvents.
      // Улицы, борд и шоудаун считаются менеджером поверх журнала событий.
      const restored = SessionManager.resume({
        sessionId: lastHand.id,
        config: stored.config as never,
        runtimeContext: stored.runtimeContext as never,
        initialSnapshot: lastHand.initialSnapshot as never,
        events: eventRows.map((row) => row.payload) as never,
        metrics: stored.metrics as never,
        channels: stored.channels as never,
        hooks: {},
      });

      const replayed = restored.session.activeSnapshot;
      const replayedPot = (replayed.hand.payouts?.entries ?? []).reduce(
        (sum, entry) => sum + entry.amount,
        0,
      );
      const replayedRake = computeRake(
        replayedPot,
        BIG_BLIND,
        Boolean(replayed.cards.community.flop),
      );

      // Борд обязан совпасть: если раздача борда не воспроизводится из лога,
      // после перезапуска игроки увидят другие карты.
      const storedBoard = (lastHand.board ?? {}) as {
        flop?: readonly string[];
        turn?: string;
        river?: string;
      };
      const boardMatches =
        JSON.stringify(storedBoard.flop ?? null) ===
          JSON.stringify(replayed.cards.community.flop ?? null) &&
        (storedBoard.turn ?? null) === (replayed.cards.community.turn ?? null) &&
        (storedBoard.river ?? null) === (replayed.cards.community.river ?? null);

      const ok =
        eventRows.length > 0 &&
        replayed.hand.stage === 'settled' &&
        replayedPot === lastHand.pot &&
        replayedRake === lastHand.rake &&
        boardMatches;

      record(
        'восстановление из журнала',
        ok,
        `рука ${lastHand.handNumber}, событий ${eventRows.length}, стадия ${replayed.hand.stage}, банк ${replayedPot} против ${lastHand.pot}, борд ${boardMatches ? 'совпал' : 'разошёлся'}`,
      );
    } catch (error) {
      record('восстановление из журнала', false, String(error));
    }
  }

  // --- кошельки сходятся ---

  const invariantFirst = await checkInvariant(db, first.id);
  const invariantSecond = await checkInvariant(db, second.id);
  record(
    'журнал кошельков сходится',
    invariantFirst.ok && invariantSecond.ok,
    `${invariantFirst.balance}/${invariantFirst.ledgerSum} и ${invariantSecond.balance}/${invariantSecond.ledgerSum}`,
  );

  // --- выход из-за стола возвращает фишки ---

  const stackBeforeStand = runtime.playerOf(first.id)?.stack ?? 0;
  const returned = await runtime.stand(db, first.id);
  const invariantAfterStand = await checkInvariant(db, first.id);

  record(
    'выход из-за стола',
    returned === stackBeforeStand &&
      !runtime.playerOf(first.id) &&
      invariantAfterStand.ok,
    `возвращено ${returned}, баланс кошелька ${invariantAfterStand.balance}`,
  );

  console.log(
    `\nКрупнейший банк: ${biggestPot} · всего рейка: ${totalRake} · рук: ${finishedHands}\n`,
  );

  const failed = results.filter((result) => !result.ok);
  console.log(
    `Итог: ${results.length - failed.length}/${results.length} проверок пройдено${
      failed.length > 0 ? ' — ЕСТЬ ОШИБКИ' : ''
    }\n`,
  );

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
