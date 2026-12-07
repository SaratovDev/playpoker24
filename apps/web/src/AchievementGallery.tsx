import { useEffect, useState } from 'react';
import type { AchievementView } from './api';

/**
 * Достижения как коллекция медальонов.
 *
 * Механика: закрытое достижение — приглушённый медальон с кольцом прогресса;
 * полученное — яркий, с ореолом, его хочется рассматривать. По нажатию
 * открывается карточка с легендой: не «вы сыграли 1000 рук», а история.
 */

type Tier = AchievementView['tier'];

const TIER: Record<
  Tier,
  { label: string; color: string; glow: string; glyph: string; order: number }
> = {
  comet: { label: 'Комета', color: '#8ac6ff', glow: 'rgba(138, 198, 255, 0.45)', glyph: '☄', order: 1 },
  planet: { label: 'Планета', color: '#41ba41', glow: 'rgba(65, 186, 65, 0.45)', glyph: '◉', order: 2 },
  star: { label: 'Звезда', color: '#e9d3a0', glow: 'rgba(233, 211, 160, 0.55)', glyph: '✦', order: 3 },
  singularity: {
    label: 'Сингулярность',
    color: '#b388ff',
    glow: 'rgba(179, 136, 255, 0.55)',
    glyph: '◍',
    order: 4,
  },
};

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatProgress(value: number, target: number): string {
  if (target <= 0) return String(value);
  // Профит бывает отрицательным: в прогрессе показываем 0, а не минус.
  const current = Math.max(0, Math.min(value, target));
  return `${current.toLocaleString('ru-RU')} / ${target.toLocaleString('ru-RU')}`;
}

/** Медальон: кольцо прогресса и символ уровня. */
export function Medallion({
  tier,
  earned,
  progress,
  size = 96,
}: {
  tier: Tier;
  earned: boolean;
  progress: number;
  size?: number;
}): React.JSX.Element {
  const palette = TIER[tier];
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.max(0, Math.min(1, progress));
  const dash = circumference * ratio;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={earned ? 'ach-medallion is-earned' : 'ach-medallion'}
      style={{ color: palette.color }}
      aria-hidden="true"
    >
      {/* Внешнее кольцо: пунктир как у фишки. */}
      <circle
        cx="50"
        cy="50"
        r="46"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeDasharray="4 5"
        opacity={earned ? 0.9 : 0.3}
      />

      {/* Кольцо прогресса. */}
      <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="5" />
      <circle
        cx="50"
        cy="50"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="butt"
        strokeDasharray={`${dash} ${circumference - dash}`}
        transform="rotate(-90 50 50)"
        opacity={earned ? 1 : 0.75}
      />

      {/* Тело медальона. */}
      <circle
        cx="50"
        cy="50"
        r="33"
        fill={earned ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.02)'}
        stroke="currentColor"
        strokeWidth="1.5"
        opacity={earned ? 1 : 0.5}
      />

      {/* Орбита. */}
      <ellipse
        cx="50"
        cy="50"
        rx="42"
        ry="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        opacity={earned ? 0.45 : 0.18}
        transform="rotate(-24 50 50)"
        className={earned ? 'ach-orbit' : undefined}
      />

      <text
        x="50"
        y="50"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="26"
        fill="currentColor"
        opacity={earned ? 1 : 0.55}
      >
        {palette.glyph}
      </text>
    </svg>
  );
}

/** Кольцо прогресса в процентах для карточки. */
function progressRatio(achievement: AchievementView): number {
  if (achievement.target <= 0) return 0;
  return achievement.progress / achievement.target;
}

export function AchievementGallery({
  achievements,
}: {
  achievements: AchievementView[];
}): React.JSX.Element {
  const [open, setOpen] = useState<AchievementView | null>(null);

  useEscapeClose(() => setOpen(null), open !== null);

  const sorted = [...achievements].sort(
    (a, b) =>
      Number(Boolean(b.awardedAt)) - Number(Boolean(a.awardedAt)) ||
      TIER[a.tier].order - TIER[b.tier].order,
  );

  const earned = achievements.filter((item) => item.awardedAt).length;

  return (
    <>
      <div className="brutal-block-head">
        <h3 className="brutal-block-sub">Достижения</h3>
        <span className="brutal-hint">
          {earned} из {achievements.length}
        </span>
      </div>

      <div className="ach-grid">
        {sorted.map((achievement) => {
          const palette = TIER[achievement.tier];
          const isEarned = Boolean(achievement.awardedAt);
          const ratio = progressRatio(achievement);

          return (
            <button
              key={achievement.code}
              type="button"
              className={`ach-card${isEarned ? ' is-earned' : ' is-locked'}`}
              style={
                {
                  '--ach-color': palette.color,
                  '--ach-glow': palette.glow,
                } as React.CSSProperties
              }
              onClick={() => setOpen(achievement)}
              aria-label={`${achievement.title}, ${TIER[achievement.tier].label}${isEarned ? ', получено' : ', закрыто'}`}
            >
              <Medallion tier={achievement.tier} earned={isEarned} progress={ratio} />

              <span className="ach-card-title">{achievement.title}</span>
              <span className="ach-card-tier">{TIER[achievement.tier].label}</span>

              {isEarned ? (
                <span className="ach-card-status is-done">
                  получено {formatDate(achievement.awardedAt as string)}
                </span>
              ) : (
                <span className="ach-card-status">
                  {formatProgress(achievement.progress, achievement.target)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {open && (
        <div className="ach-overlay" role="dialog" aria-modal="true" onClick={() => setOpen(null)}>
          <div
            className={`ach-detail${open.awardedAt ? ' is-earned' : ''}`}
            style={
              {
                '--ach-color': TIER[open.tier].color,
                '--ach-glow': TIER[open.tier].glow,
              } as React.CSSProperties
            }
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="ach-detail-close"
              onClick={() => setOpen(null)}
              aria-label="Закрыть"
            >
              ×
            </button>

            <div className="ach-detail-medallion">
              <Medallion
                tier={open.tier}
                earned={Boolean(open.awardedAt)}
                progress={progressRatio(open)}
                size={168}
              />
            </div>

            <span className="ach-detail-tier">{TIER[open.tier].label}</span>
            <h2 className="ach-detail-title">{open.title}</h2>

            <p className="ach-detail-legend">«{open.legend}»</p>

            <dl className="ach-detail-facts">
              <div>
                <dt>Цель</dt>
                <dd>{open.goal}</dd>
              </div>
              <div>
                <dt>Прогресс</dt>
                <dd>
                  {formatProgress(open.progress, open.target)}
                  {open.awardedAt ? ' · выполнено' : ''}
                </dd>
              </div>
              <div>
                <dt>Редкость</dt>
                <dd>
                  {open.rarity === null || open.rarity === 0
                    ? 'пока ни у кого'
                    : `${open.rarity}% игроков клуба`}
                </dd>
              </div>
              <div>
                <dt>Награда</dt>
                <dd>{open.reward}</dd>
              </div>
              {open.awardedAt && (
                <div>
                  <dt>Получено</dt>
                  <dd>{formatDate(open.awardedAt)}</dd>
                </div>
              )}
            </dl>

            {!open.awardedAt && (
              <p className="ach-detail-hint">
                До закрытия осталось{' '}
                <strong>{Math.max(0, open.target - open.progress).toLocaleString('ru-RU')}</strong>
                {open.threshold === 65 ? '%' : ''}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Закрывать карточку по Escape — привычно для модалок. */
function useEscapeClose(onClose: () => void, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, active]);
}
