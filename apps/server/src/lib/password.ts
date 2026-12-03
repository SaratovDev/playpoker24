import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

/**
 * Пароли: scrypt из стандартной библиотеки Node.
 *
 * Сознательно без bcrypt/argon2: те требуют нативной сборки, а нам важна
 * установка «одной командой» на любой VPS без компилятора.
 * Параметры N=16384, r=8 — стандартная рекомендация для интерактивного входа.
 */

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const PARAMS = { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const KEY_LENGTH = 64;
const SCHEME = 'scrypt';

/** Формат: scrypt$N$r$p$saltBase64$hashBase64. Параметры внутри хеша — можно менять без миграции. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, KEY_LENGTH, PARAMS);
  return [
    SCHEME,
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString('base64'),
    derived.toString('base64'),
  ].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== SCHEME) return false;

  const n = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (n <= 1 || n > 1 << 20 || r <= 0 || p <= 0) return false;

  const salt = Buffer.from(parts[4] ?? '', 'base64');
  const expected = Buffer.from(parts[5] ?? '', 'base64');
  if (salt.length === 0 || expected.length === 0) return false;

  try {
    const derived = await scryptAsync(password, salt, expected.length, {
      N: n,
      r,
      p,
      maxmem: PARAMS.maxmem,
    });
    return derived.length === expected.length && timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Хеш-пустышка: проверяется, когда пользователь не найден.
 * Нужен, чтобы время ответа не выдавало существование никнейма.
 */
let dummyHashPromise: Promise<string> | undefined;

export async function fakeVerify(password: string): Promise<void> {
  dummyHashPromise ??= hashPassword('dummy-password-for-timing');
  await verifyPassword(password, await dummyHashPromise);
}
