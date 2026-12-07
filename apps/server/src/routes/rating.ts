import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, getAuth, requireSuperAdmin } from '../http/auth';
import { parseBody } from '../http/validation';
import { getDb } from '../db/client';
import { awardWeek, computeRating, currentWeekNumber, hallOfFame, syncCupHolders } from '../services/rating';
import { setWeekAnchor } from '../services/rating-weeks';
import { markAchievementsSeen, unseenAchievements } from '../services/achievements';
import { writeAudit } from '../services/audit';

/**
 * Рейтинг недели.
 *
 * Читают все: таблица общая, скрывать нечего. Выдача наград — только админ,
 * потому что это движение фишек и билетов.
 */
const RatingQuery = z.object({
  /** 'all' — за всё время, иначе номер недели: 1, 2, 3… */
  period: z.union([z.literal('all'), z.coerce.number().int().positive()]).optional(),
});

const AwardBody = z.object({
  week: z.coerce.number().int().positive(),
});

const AnchorBody = z.object({
  /** Начало недели №1 в формате ISO или YYYY-MM-DD. */
  start: z.string().min(4),
});

export async function ratingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/rating', { preHandler: authenticate }, async (request) => {
    const query = parseBody(RatingQuery, request.query);
    const db = await getDb();

    const period = query.period === undefined ? 'all' : query.period;
    const rating = await computeRating(db, { period });

    // Держателей кубков запоминаем при просмотре общей таблицы: так у кубка
    // появляется дата вручения и лента «перешёл от…».
    if (period === 'all' && rating.cups.length > 0) {
      rating.cups = await syncCupHolders(db, rating.cups);
    }

    return rating;
  });

  /**
   * Только призовой фонд текущей недели.
   *
   * Экран рейтинга опрашивает его раз в секунду: фонд растёт с каждой
   * раздачей, и живое число — лучший «вау-эффект», чем статичная строка.
   * Запрос лёгкий (сумма рейка), поэтому частый опрос никого не нагружает.
   */
  app.get('/api/rating/prize', { preHandler: authenticate }, async () => {
    const db = await getDb();
    const now = new Date();
    const week = await currentWeekNumber(db, now);
    const rating = await computeRating(db, { period: week, now });

    return {
      week,
      rake: rating.prize?.rake ?? 0,
      pool: rating.prize?.pool ?? 0,
    };
  });

  /** Новые достижения: клиент опрашивает и показывает всплывашку. */
  app.get('/api/achievements/unseen', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);
    return { items: await unseenAchievements(db, user.id) };
  });

  app.post('/api/achievements/seen', { preHandler: authenticate }, async (request) => {
    const db = await getDb();
    const { user } = getAuth(request);
    await markAchievementsSeen(db, user.id);
    return { ok: true };
  });

  /** Зал славы: награды прошлых недель. */
  app.get('/api/rating/history', { preHandler: authenticate }, async () => {
    const db = await getDb();
    return { weeks: await hallOfFame(db) };
  });

  /** Выдать награды за неделю: фишки топ-3, билеты по местам, титулы. */
  app.post('/api/admin/rating/award', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(AwardBody, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const result = await awardWeek(db, body.week, { adminId: user.id });

    await writeAudit(db, {
      actorId: user.id,
      action: 'rating.award',
      targetType: 'rating',
      targetId: `week-${body.week}`,
      payload: { chips: result.chips, tickets: result.tickets, awarded: result.awarded.length },
      ip: request.ip,
    });

    return result;
  });

  /** Сдвинуть начало нумерации недель. */
  app.post('/api/admin/rating/anchor', { preHandler: requireSuperAdmin }, async (request) => {
    const body = parseBody(AnchorBody, request.body);
    const { user } = getAuth(request);
    const db = await getDb();

    const start = new Date(body.start);
    if (Number.isNaN(start.getTime())) {
      throw new Error('некорректная дата начала недель');
    }

    await setWeekAnchor(db, start);
    await writeAudit(db, {
      actorId: user.id,
      action: 'rating.anchor',
      targetType: 'settings',
      targetId: 'rating_week_anchor',
      payload: { start: start.toISOString() },
      ip: request.ip,
    });

    return { start: start.toISOString() };
  });
}
