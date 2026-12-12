import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { getDb } from '../db/client';
import {
  authenticate,
  clearSessionCookie,
  getAuth,
  readSessionToken,
  setSessionCookie,
} from '../http/auth';
import { checkRateLimit } from '../http/rate-limit';
import { NICKNAME_SCHEMA, parseBody } from '../http/validation';
import { unauthorized } from '../lib/errors';
import { CONSENT_VERSION, loginUser, logoutSession, registerUser } from '../services/auth';
import { getRegistrationMode } from '../services/settings';
import { disconnectRealtimeToken } from '../realtime';

const Nickname = z
  .string()
  .trim()
  .min(NICKNAME_SCHEMA.min, `Никнейм от ${NICKNAME_SCHEMA.min} символов`)
  .max(NICKNAME_SCHEMA.max, `Никнейм до ${NICKNAME_SCHEMA.max} символов`)
  .regex(/^[\p{L}\p{N}_-]+$/u, 'Только буквы, цифры, дефис и подчёркивание');

const Password = z
  .string()
  .min(8, 'Пароль от 8 символов')
  .max(128, 'Пароль до 128 символов');

const RegisterBody = z.object({
  nickname: Nickname,
  password: Password,
  inviteCode: z.string().trim().max(32).optional(),
  consent: z
    .boolean()
    .refine((value) => value === true, {
      message: 'Без согласия на обработку персональных данных регистрация невозможна',
    }),
});

const LoginBody = z.object({
  nickname: z.string().trim().min(1, 'Укажите никнейм').max(32),
  password: z.string().min(1, 'Укажите пароль').max(128),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  /** Что нужно знать клиенту до регистрации: режим и версия согласия. */
  app.get('/api/auth/config', async () => {
    const db = await getDb();
    return {
      registrationMode: await getRegistrationMode(db),
      consentVersion: CONSENT_VERSION,
    };
  });

  app.post('/api/auth/register', async (request, reply) => {
    checkRateLimit(`register:${request.ip}`, 10, 10 * 60 * 1000);

    const body = parseBody(RegisterBody, request.body);
    const result = await registerUser({
      nickname: body.nickname,
      password: body.password,
      inviteCode: body.inviteCode,
      ip: request.ip,
      userAgent: request.headers['user-agent'],
    });

    setSessionCookie(reply, result.token, result.expiresAt);
    return reply.code(201).send({
      user: result.user,
      startBalance: result.startBalance ?? 0,
    });
  });

  app.post('/api/auth/login', async (request, reply) => {
    checkRateLimit(`login:${request.ip}`, 30, 10 * 60 * 1000);

    const body = parseBody(LoginBody, request.body);
    const result = await loginUser({
      nickname: body.nickname,
      password: body.password,
      ip: request.ip,
      userAgent: request.headers['user-agent'],
    });

    setSessionCookie(reply, result.token, result.expiresAt);
    return { user: result.user };
  });

  app.post(
    '/api/auth/logout',
    { preHandler: authenticate },
    async (request, reply) => {
      const token = readSessionToken(request);
      if (!token) throw unauthorized();

      await logoutSession(token, request.ip);
      // Открытый сокет не должен пережить logout.
      disconnectRealtimeToken(token);
      clearSessionCookie(reply);
      return reply.code(204).send();
    },
  );

  app.get('/api/auth/me', { preHandler: authenticate }, async (request) => {
    const { user } = getAuth(request);
    return { user };
  });
}
