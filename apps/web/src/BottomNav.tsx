import type { JSX } from 'react';

export type TabKey = 'cash' | 'tournaments' | 'profile' | 'support';

interface BottomNavProps {
  active: TabKey;
  onSelect: (tab: TabKey) => void;
}

/** Иконки рисуем сами: эмодзи выглядят по-разному на iOS и Android. */
function CashIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
      <rect x="3" y="7" width="12" height="13" rx="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9 7V5.6A2.6 2.6 0 0 1 11.6 3h6.8A2.6 2.6 0 0 1 21 5.6v8.8a2.6 2.6 0 0 1-2.6 2.6H18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M9 12.5v3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function TrophyIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
      <path d="M7 4h10v4a5 5 0 0 1-10 0V4Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M7 5H4.8A1.8 1.8 0 0 0 3 6.8c0 2.3 1.8 4.2 4.2 4.2M17 5h2.2A1.8 1.8 0 0 1 21 6.8c0 2.3-1.8 4.2-4.2 4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M12 13v3M8.5 20h7M10 20v-2.2a2 2 0 0 1 4 0V20" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function ProfileIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
      <circle cx="12" cy="8.5" r="3.7" stroke="currentColor" strokeWidth="1.7" />
      <path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function SupportIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
      <path d="M4 11.5C4 7.4 7.6 4 12 4s8 3.4 8 7.5c0 4.2-3.6 7.5-8 7.5-.9 0-1.8-.1-2.6-.4L5.5 20l.7-3.4A7.2 7.2 0 0 1 4 11.5Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M9 10.5h6M9 13.5h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

const ITEMS: ReadonlyArray<{ key: TabKey; label: string; icon: () => JSX.Element }> = [
  { key: 'cash', label: 'Кэш', icon: CashIcon },
  { key: 'tournaments', label: 'Турниры', icon: TrophyIcon },
  { key: 'profile', label: 'Профиль', icon: ProfileIcon },
  { key: 'support', label: 'Помощь', icon: SupportIcon },
];

/**
 * Нижняя навигация: круглая кнопка активного пункта поднимается над панелью,
 * а подложка «заливается» цветом — это и есть переезжающий фокус.
 */
export function BottomNav({ active, onSelect }: BottomNavProps): JSX.Element {
  return (
    <nav className="bottom-nav" aria-label="Основная навигация">
      {ITEMS.map((item) => {
        const isActive = item.key === active;
        const Icon = item.icon;
        return (
          <button
            key={item.key}
            type="button"
            className={isActive ? 'nav-item is-active' : 'nav-item'}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => onSelect(item.key)}
          >
            <span className="nav-circle">
              <span className="nav-fill" aria-hidden="true" />
              <span className="nav-icon">
                <Icon />
              </span>
            </span>
            <span className="nav-label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
