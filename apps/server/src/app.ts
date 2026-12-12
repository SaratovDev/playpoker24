import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { config, isProduction } from './config';
import { AppError, forbidden } from './lib/errors';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';
import { handRoutes } from './routes/hands';
import { healthRoutes } from './routes/health';
import { startTournamentScheduler } from './services/tournament-scheduler';
import { tableRoutes } from './routes/tables';
import { tournamentRoutes } from './routes/tournaments';
import { profileRoutes } from './routes/profile';
import { ratingRoutes } from './routes/rating';
import { shopRoutes } from './routes/shop';
import { ticketRoutes } from './routes/tickets';
import { botRoutes } from './routes/bot';
import { walletRoutes } from './routes/wallet';
import { liveRoutes } from './routes/live';

const ALLOWED_ORIGINS = new Set([config.WEB_ORIGIN]);
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    // В тестах лог только мешает читать результат.
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: isProduction ? 'info' : 'debug',
          },
    // Доверяем X-Forwarded-* только локальному прокси (Caddy/nginx).
    // Иначе клиент подставляет свой IP и обходит rate-limit.
    trustProxy: ['127.0.0.1', '::1'],
  });

  /**
   * Защита от CSRF. Cookie сессии httpOnly + SameSite=Lax уже отсекают
   * большинство сценариев, но явная проверка источника дешёвая и надёжная.
   * Запросы без Origin (curl, сервер-сервер, inject в тестах) пропускаем.
   *
   * В разработке проверка отключена: с телефона по локальной сети адрес
   * вида http://192.168.x.x:5173, и жёсткий список источников ломал бы вход.
   * В проде список строгий.
   */
  app.addHook('onRequest', async (request) => {
    if (!isProduction) return;
    if (!UNSAFE_METHODS.has(request.method)) return;
    const origin = request.headers.origin;
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      throw forbidden('Запрос с недопустимого источника');
    }
  });

  // Обработчики ошибок и 404 — до регистрации маршрутов: дочерние контексты
  // наследуют обработчик в момент создания, иначе получают стандартный Fastify.
  app.setNotFoundHandler(async (request, reply) => {
    await reply.code(404).send({
      error: 'not_found',
      message: `Маршрут не найден: ${request.method} ${request.url}`,
    });
  });

  app.setErrorHandler(async (error, request, reply) => {
    if (error instanceof AppError) {
      if (error.statusCode >= 500) {
        request.log.error({ err: error }, 'ошибка приложения');
      }
      return reply.code(error.statusCode).send({
        error: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      });
    }

    request.log.error({ err: error }, 'необработанная ошибка');
    // Fastify v5 типизирует ошибку как unknown — сужаем явно.
    const known = error as { statusCode?: number; message?: string };
    const statusCode =
      known.statusCode && known.statusCode >= 400 ? known.statusCode : 500;
    const message = known.message ?? 'Неизвестная ошибка';

    return reply.code(statusCode).send({
      error: statusCode === 500 ? 'internal_error' : 'request_error',
      message: isProduction && statusCode === 500 ? 'Внутренняя ошибка' : message,
    });
  });

  await app.register(cookie, { secret: config.COOKIE_SECRET });

  await app.register(cors, {
    origin: config.WEB_ORIGIN,
    credentials: true,
  });

  await app.register(healthRoutes);
  await app.register(botRoutes);
  await app.register(authRoutes);
await app.register(handRoutes);
await app.register(tournamentRoutes);
startTournamentScheduler();
  await app.register(walletRoutes);
  await app.register(ticketRoutes);
  await app.register(shopRoutes);
  await app.register(ratingRoutes);
  await app.register(profileRoutes);
  await app.register(tableRoutes);
  await app.register(liveRoutes);
  await app.register(adminRoutes);

  return app;
}
