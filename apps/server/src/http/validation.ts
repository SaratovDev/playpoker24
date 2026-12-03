import type { z } from 'zod';
import { badRequest } from '../lib/errors';

/**
 * Разбор тела запроса с человекочитаемой ошибкой.
 * Клиенту возвращается список полей, а не «Bad Request».
 */
export function parseBody<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw badRequest(
      'validation_error',
      'Проверьте введённые данные',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export const NICKNAME_SCHEMA = {
  min: 3,
  max: 20,
} as const;
