import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * Конфигурация из окружения. Валидируется один раз при старте:
 * упасть на старте лучше, чем на середине вечера клуба.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().max(65535).default(3001),

  /** Если задан — используется реальный Postgres. Иначе локальный PGlite. */
  DATABASE_URL: z.string().min(1).optional(),
  PGLITE_DIR: z.string().min(1).default('.data/pglite'),

  COOKIE_SECRET: z.string().min(32, 'COOKIE_SECRET должен быть не короче 32 символов'),

  /** Домен cookie: в проде `.club.ru`, чтобы cookie видели и фронт, и api. */
  COOKIE_DOMAIN: z.string().min(1).optional(),

  /** Срок жизни сессии в днях. */
  SESSION_TTL_DAYS: z.coerce.number().int().positive().max(365).default(30),

  WEB_ORIGIN: z.string().min(1).default('http://localhost:5173'),
});

export type Env = z.infer<typeof EnvSchema>;

function loadEnvFile(): void {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // pnpm запускает скрипты с cwd = apps/server, а .env лежит в корне проекта.
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(here, '../../../.env'),
    path.resolve(here, '../.env'),
  ];

  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      // Node 20.6+: читает .env без внешних зависимостей.
      process.loadEnvFile(candidate);
    } catch {
      // Битый .env — не повод падать здесь, валидация ниже скажет точнее.
    }
    return;
  }
}

loadEnvFile();

const parsed = EnvSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Некорректная конфигурация окружения:\n${details}`);
}

export const config: Env = parsed.data;

export const isProduction = config.NODE_ENV === 'production';
