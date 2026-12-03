import type { FastifyInstance } from 'fastify';
import { getDb } from '../db/client';
import { authenticate, getAuth } from '../http/auth';
import { getWallet, listLedger } from '../services/wallet';

export async function walletRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/wallet', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);
    const wallet = await getWallet(db, user.id);
    return { wallet };
  });

  app.get('/api/wallet/ledger', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);
    return { entries: await listLedger(db, user.id, 50) };
  });
}
