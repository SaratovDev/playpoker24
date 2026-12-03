import { buildApp } from './app';
import { config, isProduction } from './config';
import { closeDb } from './db/client';
import { migrate } from './db/migrate';
import { attachRealtime, type RealtimeHandle } from './realtime';

const app = await buildApp();
let realtime: RealtimeHandle | undefined;

try {
  const { applied, skipped } = await migrate();
  if (applied.length > 0) {
    app.log.info({ applied }, 'миграции применены');
  } else {
    app.log.info({ skipped: skipped.length }, 'миграции: схема актуальна');
  }

  await app.listen({ host: config.HOST, port: config.PORT });
  realtime = attachRealtime(app);
  app.log.info(
    `club-poker сервер: http://${config.HOST}:${config.PORT}/health — режим ${
      config.DATABASE_URL ? 'PostgreSQL' : 'PGlite'
    }, websocket /socket.io`,
  );
} catch (error) {
  app.log.error({ err: error }, 'не удалось запустить сервер');
  await closeDb().catch(() => undefined);
  process.exit(1);
}

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'остановка сервера');
  try {
    await realtime?.close();
    await app.close();
    await closeDb();
    if (!isProduction) app.log.info('остановлено');
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, 'ошибка при остановке');
    process.exit(1);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
