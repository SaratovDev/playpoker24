/**
 * Ошибка с кодом и HTTP-статусом: приложение отвечает машиночитаемо,
 * а не только текстом. Клиент по `code` решает, что показать.
 */
export class AppError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: string, statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export const badRequest = (code: string, message: string, details?: unknown): AppError =>
  new AppError(code, 400, message, details);

export const unauthorized = (message = 'Требуется вход'): AppError =>
  new AppError('unauthorized', 401, message);

export const forbidden = (message = 'Недостаточно прав'): AppError =>
  new AppError('forbidden', 403, message);

export const notFound = (message = 'Не найдено'): AppError =>
  new AppError('not_found', 404, message);

export const conflict = (code: string, message: string): AppError =>
  new AppError(code, 409, message);

export const tooManyRequests = (code: string, message: string): AppError =>
  new AppError(code, 429, message);
