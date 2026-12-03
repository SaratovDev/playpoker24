import type { FastifyReply, FastifyRequest } from 'fastify';
import { config, isProduction } from '../config';
import { forbidden, unauthorized } from '../lib/errors';
import { resolveSession, type PublicUser, type Role } from '../services/auth';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: AuthContext;
  }
}

export const SESSION_COOKIE = 'club_sid';

export interface AuthContext {
  user: PublicUser;
  token: string;
}

export function setSessionCookie(
  reply: FastifyReply,
  token: string,
  expiresAt: Date,
): void {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, // недоступна из JS — XSS не утащит сессию
    sameSite: 'lax', // внешний POST с чужого сайта не отправит cookie
    secure: isProduction,
    path: '/',
    expires: expiresAt,
    ...(config.COOKIE_DOMAIN ? { domain: config.COOKIE_DOMAIN } : {}),
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, {
    path: '/',
    ...(config.COOKIE_DOMAIN ? { domain: config.COOKIE_DOMAIN } : {}),
  });
}

export function readSessionToken(request: FastifyRequest): string | undefined {
  return request.cookies[SESSION_COOKIE];
}

/** preHandler: требует действующую сессию, иначе 401. */
export async function authenticate(request: FastifyRequest): Promise<void> {
  const token = readSessionToken(request);
  if (!token) throw unauthorized();
  const user = await resolveSession(token);
  if (!user) throw unauthorized('Сессия истекла, войдите заново');
  request.auth = { user, token };
}

/** preHandler: требует одну из ролей. Сначала аутентификация, потом роль. */
export function requireRole(...roles: readonly Role[]) {
  return async (request: FastifyRequest): Promise<void> => {
    await authenticate(request);
    const role = request.auth?.user.role;
    if (!role || !roles.includes(role)) throw forbidden();
  };
}

export const requireAdmin = requireRole('admin', 'super_admin');
export const requireSuperAdmin = requireRole('super_admin');

/** Достаёт контекст там, где preHandler уже отработал. */
export function getAuth(request: FastifyRequest): AuthContext {
  if (!request.auth) throw unauthorized();
  return request.auth;
}
