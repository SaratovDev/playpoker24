import { createHash, randomBytes } from 'node:crypto';

/** Токен сессии: 256 бит случайности. В БД хранится только его хеш. */
export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Код приглашения: 10 символов без похожих друг на друга.
 * Исключены 0/O и 1/I/L — код диктуют голосом в кассе клуба.
 */
const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function createInviteCode(): string {
  const bytes = randomBytes(10);
  let code = '';
  for (const byte of bytes) {
    code += INVITE_ALPHABET.charAt(byte % INVITE_ALPHABET.length);
  }
  return code;
}
