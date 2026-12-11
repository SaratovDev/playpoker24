import type { ShopItem } from './api';

/**
 * Иконки товаров магазина.
 *
 * Линейные SVG в цвете товара: витрина должна выглядеть собранно, без
 * случайных картинок. Ключ берём из `payload.cosmetic`, если его нет —
 * из вида товара.
 */

/** Иконка по идентификатору товара: каталог живёт в базе, виджет — здесь. */
const BY_ID: Record<string, string> = {
  joke_gold_chip: 'gold_chip',
  joke_dealer_hat: 'dealer_hat',
  joke_mug: 'mug',
  joke_flamingo: 'flamingo',
  joke_cap: 'cap',
  joke_sticker: 'sticker',
  joke_title: 'title_joker',
  banner_gold: 'banner',
  trophy_blackberry: 'trophy',
  nickname_change: 'nickname',
};

function keyOf(item: ShopItem): string {
  return BY_ID[item.id] ?? item.kind;
}

const PATHS: Record<string, React.JSX.Element> = {
  silver_chip: (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="24" cy="24" r="15" />
      <circle cx="24" cy="24" r="9" strokeDasharray="3 3" />
      <path d="M24 15v18M15 24h18" opacity="0.5" />
    </svg>
  ),
  black_chip: (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="24" cy="24" r="15" fill="currentColor" fillOpacity="0.35" />
      <circle cx="24" cy="24" r="8" />
      <path d="M24 16v16" opacity="0.6" />
    </svg>
  ),
  status_custom: (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="9" y="12" width="30" height="24" />
      <path d="M14 19h20M14 25h13M14 31h8" strokeLinecap="square" />
    </svg>
  ),
  status_preset: (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M24 8l4.7 9.6 10.6 1.5-7.7 7.5 1.8 10.5L24 32.2l-9.4 4.9 1.8-10.5-7.7-7.5 10.6-1.5L24 8Z" />
    </svg>
  ),
  gold_chip: (
    <>
      <circle cx="24" cy="24" r="16" />
      <circle cx="24" cy="24" r="10" />
      <path d="M24 8v8M24 32v8M8 24h8M32 24h8" />
    </>
  ),
  trophy: (
    <>
      <path d="M16 10h16v8a8 8 0 0 1-16 0z" />
      <path d="M16 12h-4a4 4 0 0 0 4 6M32 12h4a4 4 0 0 1-4 6" />
      <path d="M24 26v6M18 38h12M20 32h8l2 6H18z" />
    </>
  ),
  banner: (
    <>
      <path d="M12 8v32" />
      <path d="M12 10h20l-4 6 4 6H12" />
    </>
  ),
  nickname: (
    <>
      <path d="M12 32l4-10 14-14 6 6-14 14z" />
      <path d="M28 10l6 6M10 38h28" />
    </>
  ),
  dealer_hat: (
    <>
      <path d="M10 30h28l-3-8a6 6 0 0 0-6-4h-10a6 6 0 0 0-6 4z" />
      <path d="M8 30h32v4H8z" />
      <path d="M20 18l4 6 4-6" />
    </>
  ),
  mug: (
    <>
      <path d="M12 14h20v16a6 6 0 0 1-6 6H18a6 6 0 0 1-6-6z" />
      <path d="M32 18h4a4 4 0 0 1 0 8h-4" />
      <path d="M18 8v3M24 8v3M30 8v3" />
    </>
  ),
  flamingo: (
    <>
      <path d="M16 38c0-8 6-14 14-14 6 0 10-4 10-9" />
      <circle cx="40" cy="12" r="3" />
      <path d="M40 15l4 3-4 2" />
      <path d="M16 38h8" />
    </>
  ),
  cap: (
    <>
      <path d="M10 28a14 14 0 0 1 28 0z" />
      <path d="M10 28h28v4H10z" />
      <path d="M24 14v6" />
    </>
  ),
  sticker: (
    <>
      <path d="M12 10h18l6 6v22H12z" />
      <path d="M30 10v6h6" />
      <path d="M18 24h12M18 30h8" />
    </>
  ),
  title_joker: (
    <>
      <path d="M24 8l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" />
      <path d="M36 30l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
    </>
  ),
};

const FALLBACK = (
  <>
    <rect x="10" y="12" width="28" height="24" rx="2" />
    <path d="M10 20h28M18 12v24" />
  </>
);

export function ShopIcon({ item }: { item: ShopItem }): React.JSX.Element {
  const path = PATHS[keyOf(item)] ?? FALLBACK;

  return (
    <svg
      viewBox="0 0 48 48"
      width="56"
      height="56"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
    >
      {path}
    </svg>
  );
}
