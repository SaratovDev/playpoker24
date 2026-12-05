import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { getDb } from '../db/client';
import { authenticate, getAuth } from '../http/auth';
import { buyItem, getShop, listPurchases } from '../services/shop';
import { parseBody } from '../http/validation';

const BuyInput = z.object({ itemId: z.string().trim().min(1).max(64) });

/** Магазин недели: витрина, покупка и история. */
export async function shopRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/shop', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);
    return getShop(db, user.id);
  });

  app.post('/api/shop/buy', { preHandler: authenticate }, async (request, reply) => {
    const body = parseBody(BuyInput, request.body);
    const db = await getDb();
    const { user } = getAuth(request);

    const result = await buyItem(db, user.id, body.itemId);
    if (!result.ok) {
      return reply.code(409).send({ error: 'purchase_failed', message: result.error });
    }

    return result;
  });

  app.get('/api/shop/purchases', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);
    return { purchases: await listPurchases(db, user.id) };
  });
}
