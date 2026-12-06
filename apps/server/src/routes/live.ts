import type { FastifyInstance } from 'fastify';
import { getDb } from '../db/client';
import { authenticate } from '../http/auth';
import { liveMetrics, onlinePlayers } from '../services/live';

/** Живые метрики клуба: лобби опрашивает их каждые 10 секунд. */
export async function liveRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/live', { preHandler: authenticate }, async () => {
    const db = await getDb();
    return liveMetrics(db);
  });

  /** Только «сколько на связи» — для лёгкого индикатора. */
  app.get('/api/live/online', { preHandler: authenticate }, async () => {
    const db = await getDb();
    return { online: await onlinePlayers(db) };
  });
}