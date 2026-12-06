/**
 * Константы и правила клуба, общие для сервера и клиента.
 * Единственный источник правды по рейку и лимитам.
 */

/** Рейк: 5% от банка. */
export const RAKE_PERCENT = 5;

/** Кэп рейка: 10 больших блайндов. */
export const RAKE_CAP_BB = 10;

/** Не добирать рейк, если банк не дошёл до флопа. */
export const NO_FLOP_NO_DROP = true;

/** Минимальный рейк в фишках, если он вообще начисляется. */
export const RAKE_MIN_CHIPS = 1;

export type Role = 'player' | 'dealer' | 'admin' | 'super_admin';

export const ROLES: readonly Role[] = ['player', 'dealer', 'admin', 'super_admin'];

export type UserStatus = 'active' | 'blocked';

export type VerificationStatus = 'unverified' | 'verified' | 'rejected';

export type RegistrationMode = 'invite' | 'open';

export type LedgerReason =
  | 'club_purchase'
  | 'buyin'
  | 'cashout'
  | 'tournament_entry'
  | 'tournament_prize'
  | 'rake'
  | 'admin_adjustment'
  | 'rating_prize';

export const LEDGER_REASONS: readonly LedgerReason[] = [
  'club_purchase',
  'buyin',
  'cashout',
  'tournament_entry',
  'tournament_prize',
  'rake',
  'admin_adjustment',
  'rating_prize',
];

export type TableStatus = 'open' | 'paused' | 'closed';

export type SeatStatus = 'occupied' | 'sitting_out' | 'reserved';

export type TournamentStatus =
  | 'draft'
  | 'registration'
  | 'running'
  | 'finished'
  | 'cancelled';

/**
 * Курс клуба: 1 фишка = 1 ₽. Только для кассы, в интерфейсе игры рублей нет.
 * При таком курсе блайнды 5/10 — это 5/10 ₽, бай-ин 100 ББ = 1 000 ₽.
 */
export const CHIPS_PER_RUB = 1;

/** Стек на посадке: от 100 до 200 ББ. */
export const MIN_BUYIN_BB = 100;
export const MAX_BUYIN_BB = 200;

/** Таймеры действия. */
export const DEFAULT_TURN_MS = 30_000;
export const DEFAULT_TIME_BANK_MS = 60_000;

/**
 * Рейк с банка.
 *
 * @param pot размер банка в фишках
 * @param bigBlind размер большого блайнда
 * @param sawFlop дошёл ли банк до флопа (no flop no drop)
 */
export function computeRake(pot: number, bigBlind: number, sawFlop: boolean): number {
  if (!Number.isFinite(pot) || pot <= 0) return 0;
  if (!Number.isFinite(bigBlind) || bigBlind <= 0) return 0;
  if (NO_FLOP_NO_DROP && !sawFlop) return 0;

  const cap = RAKE_CAP_BB * bigBlind;
  const raw = Math.floor((pot * RAKE_PERCENT) / 100);
  const capped = Math.min(raw, cap, pot);

  return capped >= RAKE_MIN_CHIPS ? capped : 0;
}

/** Баланс фишек не может быть отрицательным — то же ограничение стоит в БД. */
export function assertNonNegativeBalance(balance: number): void {
  if (!Number.isInteger(balance) || balance < 0) {
    throw new Error(`invalid balance: ${balance}`);
  }
}
