import { useEffect, useState } from 'react';
import { formatChips, plural } from './format';
import { RANKS, rankFor } from './ranks';

/**
 * Общие части профиля: стенка, статистика, кольцо винрейта.
 *
 * Один и тот же вид у себя в профиле и в публичном профиле — иначе игрок
 * видит в двух местах разную картину и не понимает, какая из них правда.
 */

export interface BannerOption {
  key: string;
  label: string;
  color: string;
}

/** Бесплатные стенки профиля. */
export const BANNERS: readonly BannerOption[] = [
  { key: 'burgundy', label: 'Бордо', color: '#800000' },
  { key: 'crimson', label: 'Алый', color: '#c01010' },
  { key: 'emerald', label: 'Изумруд', color: '#0b6b3a' },
  { key: 'royal', label: 'Индиго', color: '#16307a' },
  { key: 'violet', label: 'Фиалка', color: '#4b0082' },
];

/** Платные стенки: открываются покупкой в магазине. */
export const PAID_BANNERS: readonly BannerOption[] = [
  { key: 'gold', label: 'Золото', color: '#a8862f' },
  { key: 'neon', label: 'Неон', color: '#0f5c5c' },
  { key: 'emerald_3d', label: 'Магия', color: '#2f2a6b' },
];

/**
 * Стенки, доступные игроку: бесплатные всегда, платные — только купленные.
 * Иначе в выборе висели бы цвета, которые нельзя включить.
 */
export function availableBanners(unlocks: readonly string[] | undefined): BannerOption[] {
  const paid = PAID_BANNERS.filter((banner) => (unlocks ?? []).includes(banner.key));
  return [...BANNERS, ...paid];
}

export function bannerColor(key: string | undefined | null): string {
  const all = [...BANNERS, ...PAID_BANNERS];
  return all.find((banner) => banner.key === key)?.color ?? BANNERS[0]!.color;
}

export const ROLE_LABEL: Record<string, string> = {
  player: 'Игрок',
  dealer: 'Дилер клуба',
  admin: 'Админ',
  super_admin: 'Супер-админ',
};

/** «29 лет, в клубе 412 дней» — возраст и точное число дней в клубе. */
export function ageLabel(age: number | null | undefined, createdAt: string | undefined): string {
  const parts: string[] = [];
  if (age) parts.push(`${age} ${plural(age, ['год', 'года', 'лет'])}`);

  if (createdAt) {
    const days = Math.max(
      0,
      Math.floor((Date.now() - new Date(createdAt).getTime()) / (24 * 60 * 60 * 1000)),
    );
    parts.push(`в клубе ${days} ${plural(days, ['день', 'дня', 'дней'])}`);
  }

  return parts.join(', ');
}

/** Длина окружности кольца: 2πr при r = 52. */
const RING_LENGTH = 2 * Math.PI * 52;

/**
 * Кольцо винрейта. Заполняется один раз при появлении — так виден прогресс,
 * а не готовая картинка. Цвет и подпись берутся из `ranks.ts`, чтобы
 * в профиле и в истории шкала была одна.
 */
export function WinrateRing({
  hands,
  wins,
}: {
  hands: number;
  wins: number;
}): React.JSX.Element {
  const [filled, setFilled] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setFilled(true), 60);
    return () => window.clearTimeout(timer);
  }, []);

  const winRate = hands > 0 ? Math.round((wins / hands) * 100) : 0;
  const rank = rankFor(winRate);

  return (
    <div className="profile-ring">
      <div className="rate-ring-wrap">
        <svg className="rate-ring" viewBox="0 0 120 120" aria-hidden="true">
          <circle className="rate-ring-track" cx="60" cy="60" r="52" />
          <circle
            className="rate-ring-fill"
            cx="60"
            cy="60"
            r="52"
            style={{
              stroke: rank.color,
              strokeDasharray: RING_LENGTH,
              strokeDashoffset: filled ? RING_LENGTH * (1 - winRate / 100) : RING_LENGTH,
            }}
          />
        </svg>
        <span className="rate-ring-value" style={{ color: rank.color }}>
          {hands > 0 ? `${winRate}%` : '—'}
        </span>
      </div>

      <div className="profile-ring-text">
        <span className="profile-ring-rank" style={{ color: rank.color }}>
          {rank.title}
        </span>
        <span className="profile-ring-note">{rank.note}</span>
        <span className="profile-ring-wins">
          {wins} из {hands} раздач
        </span>
      </div>

      <div className="history-rate-scale" aria-hidden="true">
        {RANKS.map((entry) => (
          <span
            key={entry.id}
            className={entry.id === rank.id ? 'history-scale-dot is-active' : 'history-scale-dot'}
            style={entry.id === rank.id ? { background: entry.color } : undefined}
          />
        ))}
      </div>
    </div>
  );
}

/** Четыре числа профиля: фишки, билеты, раздачи, профит. */
export function ProfileStats({
  balance,
  tickets,
  hands,
  net,
}: {
  balance: number;
  tickets: number;
  hands: number;
  net: number;
}): React.JSX.Element {
  return (
    <div className="profile-stats">
      <div className="profile-stat">
        <span>
          <svg className="stat-icon" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
            <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
            <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          Фишки
        </span>
        <strong>{formatChips(balance)}</strong>
      </div>

      <div className="profile-stat">
        <span>
          <svg className="stat-icon" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
            <path
              d="M3 9h18v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path d="M8 9V6a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          Билеты
        </span>
        <strong>{tickets}</strong>
      </div>

      <div className="profile-stat">
        <span>
          <svg className="stat-icon" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
            <rect x="3" y="6" width="9" height="13" rx="1" fill="none" stroke="currentColor" strokeWidth="2" />
            <rect x="12" y="4" width="9" height="13" rx="1" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          Сыграно раздач
        </span>
        <strong>{hands}</strong>
      </div>

      <div
        className={
          net > 0 ? 'profile-stat is-up' : net < 0 ? 'profile-stat is-down' : 'profile-stat'
        }
      >
        <span>
          <svg className="stat-icon" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
            <path
              d="M4 17l5-6 4 3 6-8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="square"
            />
            <path d="M15 4h4v4" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
          Профит
        </span>
        <strong>
          {net > 0 ? '+' : ''}
          {formatChips(net)}
        </strong>
      </div>
    </div>
  );
}
