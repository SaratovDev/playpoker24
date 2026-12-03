import type { FastifyInstance } from 'fastify';
import { engineSmokeTest } from '@club/engine';
import { queryRows } from '../db/client';

interface EngineInfo {
  engineVersion: string;
  stage: string;
  seats: number;
  currentActor: string | undefined;
  eventCount: number;
}

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => {
    let db: 'ok' | 'fail' = 'ok';
    let dbError: string | undefined;

    try {
      await queryRows('select 1 as ok');
    } catch (error) {
      db = 'fail';
      dbError = error instanceof Error ? error.message : String(error);
    }

    let engine: 'ok' | 'fail' = 'ok';
    let engineInfo: EngineInfo | undefined;
    let engineError: string | undefined;

    try {
      const result = engineSmokeTest();
      engineInfo = {
        engineVersion: result.engineVersion,
        stage: result.stage,
        seats: result.seats,
        currentActor: result.currentActor,
        eventCount: result.eventCount,
      };
    } catch (error) {
      engine = 'fail';
      engineError = error instanceof Error ? error.message : String(error);
    }

    return {
      status: db === 'ok' && engine === 'ok' ? 'ok' : 'degraded',
      db,
      dbError,
      engine,
      engineError,
      engineInfo,
      uptimeSec: Math.round(process.uptime()),
      now: new Date().toISOString(),
    };
  });

  app.get('/', async () => ({
    name: 'club-poker',
    stage: '0 — фундамент',
    endpoints: ['/health'],
  }));
}
