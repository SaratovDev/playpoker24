const chipFormatter = new Intl.NumberFormat('ru-RU');

/** Фишки: разряды через неразрывный пробел, как в кассе. */
export function formatChips(value: number): string {
  return chipFormatter.format(Math.trunc(value));
}

export function formatSigned(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatChips(Math.abs(value))}`;
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const REASON_LABEL: Record<string, string> = {
  club_purchase: 'Покупка в клубе',
  buyin: 'Бай-ин за стол',
  cashout: 'Кассаут',
  tournament_entry: 'Взнос турнира',
  tournament_prize: 'Приз турнира',
  rake: 'Рейк',
  admin_adjustment: 'Корректировка',
};

export const ROLE_LABEL: Record<string, string> = {
  player: 'Игрок',
  admin: 'Администратор',
  super_admin: 'Супер-админ',
};

export const VERIFICATION_LABEL: Record<string, string> = {
  unverified: 'не подтверждён',
  verified: 'подтверждён',
  rejected: 'отклонён',
};
/**
 * Русская форма слова по числу: plural(2, ['год', 'года', 'лет']) → «года».
 */
export function plural(count: number, forms: readonly [string, string, string]): string {
  const abs = Math.abs(Math.trunc(count)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}