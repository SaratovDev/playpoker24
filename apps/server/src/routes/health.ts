import type { FastifyInstance } from 'fastify';
import { engineSmokeTest } from '@club/engine';
import { config } from '../config';
import { getDb, queryRows } from '../db/client';
import { liveMetrics } from '../services/live';
import { checkIntegrity } from '../services/reliability';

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

  let metricsCache: { at: number; body: string } | null = null;

  /**
   * Метрики для Prometheus / Uptime-мониторинга.
   *
   * Если задан METRICS_TOKEN — обязателен Bearer-токен. Без токена endpoint
   * открыт: он отдаёт только счётчики, без персональных данных. На проде
   * лучше закрыть его на уровне прокси или задать токен.
   */
  app.get('/metrics', async (request, reply) => {
    if (config.METRICS_TOKEN) {
      const header = request.headers.authorization ?? '';
      if (header !== `Bearer ${config.METRICS_TOKEN}`) {
        return reply.code(401).send({ error: 'unauthorized', message: 'Нужен токен метрик' });
      }
    }

    if (metricsCache && Date.now() - metricsCache.at < 10_000) {
      return reply.type('text/plain; version=0.0.4').send(metricsCache.body);
    }

    let dbUp = 1;
    let live: Awaited<ReturnType<typeof liveMetrics>> | null = null;
    let integrity: Awaited<ReturnType<typeof checkIntegrity>> | null = null;
    try {
      const db = await getDb();
      live = await liveMetrics(db);
      integrity = await checkIntegrity(db);
    } catch {
      dbUp = 0;
    }

    const memory = process.memoryUsage();
    const lines = [
      '# HELP club_up Сервер отвечает на запросы.',
      '# TYPE club_up gauge',
      'club_up 1',
      '# HELP club_uptime_seconds Время работы процесса.',
      '# TYPE club_uptime_seconds gauge',
      `club_uptime_seconds ${Math.round(process.uptime())}`,
      '# HELP club_memory_rss_bytes RSS процесса.',
      '# TYPE club_memory_rss_bytes gauge',
      `club_memory_rss_bytes ${memory.rss}`,
      '# HELP club_db_up База доступна.',
      '# TYPE club_db_up gauge',
      `club_db_up ${dbUp}`,
      '# HELP club_tables_open Открытые столы.',
      '# TYPE club_tables_open gauge',
      `club_tables_open ${live?.tables.open ?? 0}`,
      '# HELP club_tables_active Столы с игроками.',
      '# TYPE club_tables_active gauge',
      `club_tables_active ${live?.tables.active ?? 0}`,
      '# HELP club_players_online Игроки онлайн.',
      '# TYPE club_players_online gauge',
      `club_players_online ${live?.online ?? 0}`,
      '# HELP club_hands_today Раздачи за сутки.',
      '# TYPE club_hands_today gauge',
      `club_hands_today ${live?.handsToday ?? 0}`,
      '# HELP club_hands_last_hour Раздачи за час.',
      '# TYPE club_hands_last_hour gauge',
      `club_hands_last_hour ${live?.handsLastHour ?? 0}`,
      '# HELP club_rake_today Рейк за сутки.',
      '# TYPE club_rake_today gauge',
      `club_rake_today ${live?.rakeToday ?? 0}`,
      '# HELP club_seated Игроки за столами.',
      '# TYPE club_seated gauge',
      `club_seated ${live?.seated ?? 0}`,
      '# HELP club_wallet_mismatches Кошельки, расходящиеся с журналом проводок.',
      '# TYPE club_wallet_mismatches gauge',
      `club_wallet_mismatches ${integrity?.walletMismatches ?? 0}`,
      '# HELP club_stale_hands Раздачи без ended_at старше 15 минут.',
      '# TYPE club_stale_hands gauge',
      `club_stale_hands ${integrity?.staleHands ?? 0}`,
      '# HELP club_aborted_hands_total Раздачи, отменённые при рестартах.',
      '# TYPE club_aborted_hands_total counter',
      `club_aborted_hands_total ${integrity?.abortedHands ?? 0}`,
      '',
    ];
    const body = lines.join('\n');
    metricsCache = { at: Date.now(), body };
    return reply.type('text/plain; version=0.0.4').send(body);
  });

  app.get('/', async () => ({
    name: 'club-poker',
    stage: '0 — фундамент',
    endpoints: ['/health', '/metrics'],
  }));
}
