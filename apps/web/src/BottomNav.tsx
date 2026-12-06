import type { JSX } from 'react';

export type TabKey = 'cash' | 'tournaments' | 'shop' | 'profile' | 'support';

interface NavProps {
  active: TabKey;
  onSelect: (tab: TabKey) => void;
}

function CashIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d="M3 6h18v4H3V6Zm0 6h18v6H3v-6Z" fill="currentColor" />
    </svg>
  );
}

function TrophyIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M7 3h10v5a5 5 0 0 1-10 0V3Zm0 2H5v2a3 3 0 0 0 2 2.8V5Zm12 0h-2v4.8A3 3 0 0 0 19 7V5Zm-7 8h2v4h3v2H8v-2h3v-4Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ShopIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M4 4h2l1 3h13l-2 8H8L6 5H4V4Zm4 15a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm9 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ProfileIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 10c-4.4 0-8 2.2-8 5v3h16v-3c0-2.8-3.6-5-8-5Z"
        fill="currentColor"
      />
    </svg>
  );
}

function HelpIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 15h-2v2h2v-2Zm1.8-7.3-.9.9c-.6.6-.9 1.2-.9 2.4h-2v-.5c0-1.1.4-2.1 1.1-2.8l1.3-1.3c.4-.4.6-.9.6-1.4a2 2 0 1 0-4 0H8a4 4 0 1 1 8 0c0 .8-.4 1.6-.9 2.2Z"
        fill="currentColor"
      />
    </svg>
  );
}

const ITEMS: ReadonlyArray<{ key: TabKey; label: string; icon: () => JSX.Element }> = [
  { key: 'cash', label: 'Кэш', icon: CashIcon },
  { key: 'tournaments', label: 'Турниры', icon: TrophyIcon },
  { key: 'shop', label: 'Магазин', icon: ShopIcon },
  { key: 'profile', label: 'Профиль', icon: ProfileIcon },
  { key: 'support', label: 'Помощь', icon: HelpIcon },
];

/**
 * Две формы одной навигации: верхняя панель для десктопа и нижняя для телефона.
 * Показ переключает CSS — в разметке всегда одна и та же активная вкладка.
 */
export function BottomNav({ active, onSelect }: NavProps): JSX.Element {
  return (
    <>
      <nav className="top-nav" aria-label="Основная навигация">
        {ITEMS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={item.key === active ? 'top-nav-item is-active' : 'top-nav-item'}
            onClick={() => onSelect(item.key)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <nav className="mobile-nav" aria-label="Основная навигация">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              className={item.key === active ? 'mobile-nav-item is-active' : 'mobile-nav-item'}
              onClick={() => onSelect(item.key)}
            >
              <Icon />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
