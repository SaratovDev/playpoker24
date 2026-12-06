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

  /**
   * Резервные копии. Без них один сбой диска стирает балансы игроков,
   * поэтому бэкап включён по умолчанию и выключается только явно.
   */
  BACKUP_ENABLED: z
    .string()
    .default('true')
    .transform((value) => value !== 'false' && value !== '0'),
  /** Час суток (0–23) по местному времени, когда снимается копия. */
  BACKUP_HOUR: z.coerce.number().int().min(0).max(23).default(4),
  /** Сколько последних копий хранить. */
  BACKUP_KEEP: z.coerce.number().int().min(1).max(365).default(14),
  /** Каталог для копий. По умолчанию `<apps/server>/backups`. */
  BACKUP_DIR: z.string().min(1).optional(),
  /**
   * Второй носитель: сюда дублируется каждая копия. Диск может умереть
   * вместе с базой, поэтому копия должна лежать в двух местах.
   * Пример: `E:\club-backups` или папка облачного диска.
   */
  BACKUP_MIRROR_DIR: z.string().min(1).optional(),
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
