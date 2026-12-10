import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/client';
import { authenticate, getAuth } from '../http/auth';
import { parseBody } from '../http/validation';
import {
  botLeaderboard,
  claimDailyChips,
  getBotStats,
  getBotWallet,
} from '../services/bot-bank';

/**
 * Игра против ИИ: отдельный фейковый баланс и своя таблица рейтинга.
 *
 * Никаких рублёвых кошельков и журнала проводок — только фейковые фишки,
 * которые начисляются раз в сутки.
 */

const ClaimBody = z.object({}).optional();

export async function botRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/bot/wallet', { preHandler: authenticate }, async (request) => {
    const { user } = getAuth(request);
    const db = await getDb();
    const wallet = await getBotWallet(db, user.id);
    const stats = await getBotStats(db, user.id);
    return { wallet, stats };
  });

  app.post('/api/bot/claim', { preHandler: authenticate }, async (request) => {
    const { user } = getAuth(request);
    const db = await getDb();
    parseBody(ClaimBody, request.body ?? {});
    const wallet = await claimDailyChips(db, user.id);
    const stats = await getBotStats(db, user.id);
    return { wallet, stats };
  });

  app.get('/api/bot/leaderboard', { preHandler: authenticate }, async (request) => {
    const { user } = getAuth(request);
    const db = await getDb();

    const [rows, stats, wallet] = await Promise.all([
      botLeaderboard(db, 50),
      getBotStats(db, user.id),
      getBotWallet(db, user.id),
    ]);

    const myIndex = rows.findIndex((row) => row.userId === user.id);
    return {
      rows,
      me: {
        nickname: user.nickname,
        hands: stats.hands,
        wins: stats.wins,
        net: stats.net,
        balance: wallet.balance,
        canClaim: wallet.canClaim,
        rank: myIndex >= 0 ? myIndex + 1 : null,
      },
    };
  });
}
