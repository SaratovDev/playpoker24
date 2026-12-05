import type { FastifyInstance } from 'fastify';
import { getDb } from '../db/client';
import { authenticate, getAuth } from '../http/auth';
import { getTicketSummary } from '../services/tickets';

/**
 * Билеты активности недели: баланс, прогресс до следующего и журнал.
 * Начисление происходит автоматически при закрытии раздачи.
 */
export async function ticketRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/tickets', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);
    return getTicketSummary(db, user.id);
  });
}
