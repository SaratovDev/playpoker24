/**
 * 3D-сцена товара на чистом SVG.
 *
 * Раньше здесь был three.js: красиво, но каждая карточка — свой WebGL-контекст,
 * и витрина грузилась секундами. Теперь это низкополигональная изометрия:
 * фишка на пьедестале из полигонов и градиентов. Весит килобайты, рисуется
 * сразу, масштабируется без потерь и не ест батарею.
 */

export interface ShopSceneProps {
  /** Две строки на лицевой стороне фишки. */
  face: [string, string];
  /** Гравировка на пьедестале. */
  engraving: string;
  /** Акцентный цвет: золото, неон, изумруд. */
  accent: string;
  /** Цвет бархата под фишкой. */
  velvet: string;
  className?: string;
}

/** Идентификатор градиентов должен быть уникальным на странице. */
function useId(prefix: string, seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 100000;
  }
  return `${prefix}${hash}`;
}

export function ShopSceneSvg({
  face,
  engraving,
  accent,
  velvet,
  className,
}: ShopSceneProps): React.JSX.Element {
  const seed = `${face.join('')}${engraving}${accent}`;
  const bodyId = useId('body', seed);
  const metalId = useId('metal', seed);
  const glowId = useId('glow', seed);
  const shadowId = useId('shadow', seed);

  const spots = Array.from({ length: 8 }, (_, index) => index);

  return (
    <svg
      className={className ? `shop-scene-svg ${className}` : 'shop-scene-svg'}
      viewBox="0 0 320 240"
      role="img"
      aria-label={`${face[0]} ${face[1]}`}
    >
      <defs>
        {/* Бархатный фон: тёмный центр, свет по краям. */}
        <radialGradient id={glowId} cx="50%" cy="42%" r="70%">
          <stop offset="0%" stopColor={velvet} />
          <stop offset="55%" stopColor={velvet} stopOpacity="0.55" />
          <stop offset="100%" stopColor="#080506" />
        </radialGradient>

        {/* Металл пьедестала: три тона под изометрию. */}
        <linearGradient id={metalId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#1a1514" />
          <stop offset="45%" stopColor="#3a322e" />
          <stop offset="100%" stopColor="#100d0c" />
        </linearGradient>

        {/* Тело фишки: бархат с блеском. */}
        <linearGradient id={bodyId} x1="20%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stopColor={velvet} />
          <stop offset="48%" stopColor="#000000" stopOpacity="0.35" />
          <stop offset="100%" stopColor={velvet} />
        </linearGradient>

        <radialGradient id={shadowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#000000" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="320" height="240" fill={`url(#${glowId})`} />

      {/* Тень под пьедесталом */}
      <ellipse cx="160" cy="206" rx="120" ry="26" fill={`url(#${shadowId})`} />

      {/* Пьедестал: верхняя площадка и боковая стенка */}
      <ellipse cx="160" cy="188" rx="84" ry="09" fill={`url(#${metalId})`} />
      <path
        d="M76 188 L76 206 A84 18 0 0 0 244 206 L244 188"
        fill={`url(#${metalId})`}
        opacity="0.95"
      />
      <ellipse
        cx="160"
        cy="188"
        rx="84"
        ry="18"
        fill="none"
        stroke={accent}
        strokeOpacity="0.28"
        strokeWidth="1.5"
      />

      {/* Гравировка на стенке пьедестала */}
      <text
        x="160"
        y="201"
        textAnchor="middle"
        fontSize="10"
        fontFamily="Georgia, serif"
        fontWeight="700"
        letterSpacing="1.4"
        fill={accent}
        opacity="0.85"
      >
        {engraving}
      </text>

      {/* Фишка: цилиндр с наклоном */}
      <g transform="translate(160 104) rotate(-7)">
        {/* боковая толщина */}
        <ellipse cx="7" cy="2" rx="60" ry="60" fill="#000000" opacity="0.45" />
        <ellipse cx="7" cy="2" rx="60" ry="60" fill="none" stroke={accent} strokeWidth="3" opacity="0.5" />

        <circle r="60" fill={`url(#${bodyId})`} />
        <circle r="60" fill="none" stroke={accent} strokeWidth="3.5" />
        <circle r="52" fill="none" stroke={accent} strokeWidth="1" opacity="0.55" />
        <circle r="47" fill="none" stroke={accent} strokeWidth="0.7" opacity="0.28" />

        {/* восемь меток по краю */}
        {spots.map((index) => (
          <rect
            key={index}
            x="-4.2"
            y="-59"
            width="8.4"
            height="12"
            rx="1.2"
            fill={accent}
            opacity="0.92"
            transform={`rotate(${(index * 360) / 8})`}
          />
        ))}

        {/* блик сверху-слева */}
        <path
          d="M-42 -30 A52 52 0 0 1 -10 -50 A44 44 0 0 0 -34 -24 Z"
          fill="#ffffff"
          opacity="0.16"
        />

        {/* надписи */}
        <text
          y="-9"
          textAnchor="middle"
          fontFamily="Georgia, serif"
          fontWeight="700"
          fontSize="19"
          fill={accent}
        >
          {face[0]}
        </text>
        <text
          y="15"
          textAnchor="middle"
          fontFamily="Georgia, serif"
          fontWeight="700"
          fontSize="19"
          fill={accent}
        >
          {face[1]}
        </text>

        {/* разделители и ромб */}
        <path d="M-30 2 H-8 M8 2 H30" stroke={accent} strokeWidth="1.2" opacity="0.75" />
        <rect x="-3" y="-1" width="6" height="6" fill={accent} transform="rotate(45)" />
      </g>
    </svg>
  );
}
