import type { ShopItem } from './api';

/**
 * Иконки магазина и коллекции.
 *
 * Дорогой вид: металлические диски с градиентом, насечкой по ребру и бликом,
 * а не тонкие контурные линии. Цвета золота, серебра и стали — по сериям.
 */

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
  return BY_ID[item.id] ?? item.id ?? item.kind;
}

/** Общие элементы металлического диска. */
function ChipBase({
  gradientId,
  edge,
  face,
  faceStroke,
  emblem = '♠',
}: {
  gradientId: string;
  edge: string;
  face: string;
  faceStroke: string;
  emblem?: string;
}): React.JSX.Element {
  return (
    <>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={edge} />
          <stop offset="35%" stopColor="#ffffff" stopOpacity="0.75" />
          <stop offset="55%" stopColor={edge} />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.55" />
        </linearGradient>
        <radialGradient id={`${gradientId}-face`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="45%" stopColor={face} />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.5" />
        </radialGradient>
      </defs>

      <circle cx="32" cy="32" r="27" fill={`url(#${gradientId})`} stroke="#000" strokeOpacity="0.6" />
      <circle cx="32" cy="32" r="22" fill={`url(#${gradientId}-face)`} />
      <circle cx="32" cy="32" r="22" fill="none" stroke={faceStroke} strokeWidth="1.4" opacity="0.9" />

      {/* насечка по ребру */}
      {Array.from({ length: 12 }).map((_, index) => {
        const angle = (index * Math.PI) / 6;
        const x1 = 32 + Math.cos(angle) * 22.5;
        const y1 = 32 + Math.sin(angle) * 22.5;
        const x2 = 32 + Math.cos(angle) * 26.5;
        const y2 = 32 + Math.sin(angle) * 26.5;
        return (
          <line
            key={index}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke="#000"
            strokeOpacity="0.45"
            strokeWidth="2.2"
          />
        );
      })}

      <text
        x="32"
        y="39"
        textAnchor="middle"
        fontSize="18"
        fontWeight="700"
        fill="#000"
        fillOpacity="0.55"
      >
        {emblem}
      </text>
      <text
        x="32"
        y="38"
        textAnchor="middle"
        fontSize="18"
        fontWeight="700"
        fill="#fff"
        fillOpacity="0.85"
      >
        {emblem}
      </text>

      {/* блик */}
      <path
        d="M14 22a22 22 0 0 1 30-8"
        fill="none"
        stroke="#fff"
        strokeOpacity="0.55"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </>
  );
}

function GoldChip(): React.JSX.Element {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <ChipBase gradientId="ic-gold" edge="#c9a054" face="#8a6420" faceStroke="#f3dda0" />
    </svg>
  );
}

function SilverChip(): React.JSX.Element {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <ChipBase gradientId="ic-silver" edge="#b7c0ca" face="#5f6a75" faceStroke="#eef3f7" />
    </svg>
  );
}

function BlackChip(): React.JSX.Element {
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
      <ChipBase gradientId="ic-black" edge="#6f7378" face="#151515" faceStroke="#c9ced4" />
    </svg>
  );
}

const BANNER = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <defs>
      <linearGradient id="ic-banner" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#7d0f14" />
        <stop offset="45%" stopColor="#ff3b3b" />
        <stop offset="100%" stopColor="#4d070a" />
      </linearGradient>
    </defs>
    <rect x="9" y="8" width="46" height="4" fill="#c9a054" />
    <circle cx="9" cy="10" r="3" fill="#f3dda0" />
    <circle cx="55" cy="10" r="3" fill="#f3dda0" />
    <path d="M14 12h36v30l-18 10-18-10z" fill="url(#ic-banner)" stroke="#c9a054" strokeWidth="1.4" />
    <path d="M22 20h20M22 26h12" stroke="#f3dda0" strokeWidth="1.4" opacity="0.8" />
    <path d="M14 42l4 4-4 4M50 42l-4 4 4 4" fill="none" stroke="#c9a054" strokeWidth="1.4" />
  </svg>
);

const NICKNAME = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <defs>
      <linearGradient id="ic-quill" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0%" stopColor="#8a6420" />
        <stop offset="55%" stopColor="#f3dda0" />
        <stop offset="100%" stopColor="#c9a054" />
      </linearGradient>
    </defs>
    <path d="M52 8C38 12 24 24 18 40c-2 5-3 9-3 12 3-1 7-2 12-4 16-6 27-20 31-34-2-3-4-5-6-6Z" fill="url(#ic-quill)" stroke="#3b2a10" strokeWidth="1" />
    <path d="M22 42c8-8 16-16 24-26" stroke="#3b2a10" strokeWidth="1" opacity="0.6" />
    <path d="M12 54h18" stroke="#f3dda0" strokeWidth="2" />
    <circle cx="10" cy="54" r="2" fill="#ff3b3b" />
  </svg>
);

const STATUS_CUSTOM = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <defs>
      <linearGradient id="ic-plaque" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#2b2b2b" />
        <stop offset="50%" stopColor="#0a0a0a" />
        <stop offset="100%" stopColor="#2b2b2b" />
      </linearGradient>
    </defs>
    <rect x="8" y="14" width="48" height="34" rx="2" fill="url(#ic-plaque)" stroke="#c9a054" strokeWidth="1.6" />
    <rect x="12" y="18" width="40" height="26" fill="none" stroke="#f3dda0" strokeOpacity="0.35" />
    <path d="M18 28h28M18 34h18" stroke="#f3dda0" strokeWidth="1.4" opacity="0.75" />
    <path d="M32 52l-3 4 3-1 3 1z" fill="#c9a054" />
    <circle cx="52" cy="14" r="2.4" fill="#f3dda0" />
  </svg>
);

const STATUS_PRESET = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <defs>
      <linearGradient id="ic-medal" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#c9a054" />
        <stop offset="45%" stopColor="#fff2c9" />
        <stop offset="100%" stopColor="#8a6420" />
      </linearGradient>
    </defs>
    <path d="M22 8l10 18 10-18z" fill="#7d0f14" stroke="#c9a054" strokeWidth="1" />
    <circle cx="32" cy="38" r="17" fill="url(#ic-medal)" stroke="#3b2a10" strokeWidth="1.2" />
    <circle cx="32" cy="38" r="12.5" fill="none" stroke="#3b2a10" strokeOpacity="0.4" />
    <path d="M32 28l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" fill="#3b2a10" fillOpacity="0.75" />
    <path d="M20 26a17 17 0 0 1 20-5" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const TROPHY = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <defs>
      <linearGradient id="ic-cup" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#c9a054" />
        <stop offset="40%" stopColor="#fff2c9" />
        <stop offset="100%" stopColor="#8a6420" />
      </linearGradient>
    </defs>
    <path d="M20 10h24v10a12 12 0 0 1-24 0z" fill="url(#ic-cup)" stroke="#3b2a10" strokeWidth="1.2" />
    <path d="M20 14h-6a6 6 0 0 0 6 8M44 14h6a6 6 0 0 1-6 8" fill="none" stroke="#c9a054" strokeWidth="2" />
    <path d="M32 32v8" stroke="#c9a054" strokeWidth="2.4" />
    <path d="M22 46h20l-3 8H25z" fill="#c9a054" stroke="#3b2a10" strokeWidth="1" />
    <path d="M24 14a8 8 0 0 1 8-2" stroke="#fff" strokeOpacity="0.7" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

const DEALER_HAT = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <path d="M14 38h36l-5-12a8 8 0 0 0-8-6H27a8 8 0 0 0-8 6z" fill="#101010" stroke="#c9a054" strokeWidth="1.6" />
    <path d="M10 38h44v6H10z" fill="#1c1c1c" stroke="#c9a054" strokeWidth="1.4" />
    <path d="M26 20l6 10 6-10" fill="none" stroke="#f3dda0" strokeWidth="1.8" />
  </svg>
);

const MUG = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <path d="M14 18h26v22a9 9 0 0 1-9 9H23a9 9 0 0 1-9-9z" fill="#151515" stroke="#c9a054" strokeWidth="1.6" />
    <path d="M40 24h6a6 6 0 0 1 0 12h-6" fill="none" stroke="#c9a054" strokeWidth="2" />
    <path d="M22 11v4M30 11v4M38 11v4" stroke="#f3dda0" strokeWidth="1.6" />
    <path d="M20 30h14" stroke="#f3dda0" strokeWidth="1.2" opacity="0.6" />
  </svg>
);

const FLAMINGO = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <path d="M18 52c0-12 9-20 20-20 8 0 13-5 13-12" fill="none" stroke="#e98aa6" strokeWidth="3" />
    <circle cx="53" cy="16" r="4" fill="#e98aa6" />
    <path d="M57 18l5 3-5 3" fill="none" stroke="#e98aa6" strokeWidth="2" />
    <path d="M18 52h10" stroke="#c9a054" strokeWidth="2" />
  </svg>
);

const CAP = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <path d="M12 38a20 20 0 0 1 40 0z" fill="#101010" stroke="#c9a054" strokeWidth="1.6" />
    <path d="M12 38h40v6H12z" fill="#1c1c1c" stroke="#c9a054" strokeWidth="1.2" />
    <path d="M32 18v8" stroke="#f3dda0" strokeWidth="1.6" />
  </svg>
);

const STICKER = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <path d="M14 10h26l10 10v34H14z" fill="#151515" stroke="#c9a054" strokeWidth="1.6" />
    <path d="M40 10v10h10" fill="none" stroke="#c9a054" strokeWidth="1.4" />
    <path d="M22 30h18M22 38h12" stroke="#f3dda0" strokeWidth="1.4" opacity="0.75" />
  </svg>
);

const TITLE_JOKER = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <path d="M32 8l4.5 11.5L48 24l-11.5 4.5L32 40l-4.5-11.5L16 24l11.5-4.5z" fill="#c9a054" stroke="#3b2a10" strokeWidth="1" />
    <path d="M48 42l2.5 6.5L57 51l-6.5 2.5L48 60l-2.5-6.5L39 51l6.5-2.5z" fill="#ff3b3b" />
  </svg>
);

const FALLBACK = (
  <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">
    <rect x="12" y="16" width="40" height="32" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M12 26h40M24 16v32" stroke="currentColor" strokeWidth="2" />
  </svg>
);

const ICONS: Record<string, React.JSX.Element> = {
  gold_chip: <GoldChip />,
  silver_chip: <SilverChip />,
  black_chip: <BlackChip />,
  banner: BANNER,
  nickname: NICKNAME,
  status_custom: STATUS_CUSTOM,
  status_preset: STATUS_PRESET,
  trophy: TROPHY,
  dealer_hat: DEALER_HAT,
  mug: MUG,
  flamingo: FLAMINGO,
  cap: CAP,
  sticker: STICKER,
  title_joker: TITLE_JOKER,
};

const LEGACY_KIND: Record<string, string> = {
  chips: 'gold_chip',
  banner: 'banner',
  nickname: 'nickname',
  collectible: 'gold_chip',
  status_custom: 'status_custom',
  status_preset: 'status_preset',
  trophy: 'trophy',
};

/** Иконка товара в витрине. */
export function ShopIcon({ item }: { item: ShopItem }): React.JSX.Element {
  const key = keyOf(item);
  return (
    <span className="shop-icon" aria-hidden="true">
      {ICONS[key] ?? ICONS[LEGACY_KIND[item.kind] ?? ''] ?? FALLBACK}
    </span>
  );
}

/** Иконка коллекционной фишки в профиле: по id товара. */
export function CollectibleIcon({ itemId }: { itemId: string }): React.JSX.Element {
  return (
    <span className="collectible-icon" aria-hidden="true">
      {ICONS[itemId] ?? ICONS.gold_chip}
    </span>
  );
}
