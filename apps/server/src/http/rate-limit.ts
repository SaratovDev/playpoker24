import { tooManyRequests } from '../lib/errors';

/**
 * Простой счётчик в памяти: ограничивает перебор по IP.
 * На один процесс и до перезапуска — этого достаточно: основной замок
 * от подбора пароля живёт в БД и переживает рестарт.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

export function checkRateLimit(key: string, limit: number, windowMs: number): void {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size > MAX_BUCKETS) buckets.clear();
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }

  if (bucket.count >= limit) {
    const seconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    throw tooManyRequests(
      'rate_limited',
      `Слишком много запросов. Повторите через ${seconds} с.`,
    );
  }

  bucket.count += 1;
}
