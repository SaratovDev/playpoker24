const SUIT_SYMBOL: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_NAME: Record<string, string> = {
  s: 'пики',
  h: 'черви',
  d: 'бубны',
  c: 'трефы',
};

type CardSize = 'normal' | 'big' | 'small';

interface PlayingCardProps {
  card: string;
  size?: CardSize;
  dim?: boolean;
}

/**
 * Карта в стиле живого рума: достоинство в углу, крупная масть по центру
 * и перевёрнутый угол внизу — так она читается и в борде, и в руке.
 */
export function PlayingCard({
  card,
  size = 'normal',
  dim = false,
}: PlayingCardProps): React.JSX.Element {
  const rank = card.slice(0, -1);
  const suit = card.slice(-1);
  const red = suit === 'h' || suit === 'd';
  const symbol = SUIT_SYMBOL[suit] ?? '?';
  const label = `${rank === 'T' ? '10' : rank} ${SUIT_NAME[suit] ?? ''}`;

  return (
    <div
      className={[
        'pcard',
        size === 'big' ? 'is-big' : '',
        size === 'small' ? 'is-small' : '',
        red ? 'is-red' : 'is-black',
        dim ? 'is-dim' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={label}
    >
      <span className="pcard-corner">
        <span className="pcard-rank">{rank === 'T' ? '10' : rank}</span>
        <span className="pcard-mini">{symbol}</span>
      </span>
      <span className="pcard-center">{symbol}</span>
      <span className="pcard-corner is-bottom">
        <span className="pcard-rank">{rank === 'T' ? '10' : rank}</span>
        <span className="pcard-mini">{symbol}</span>
      </span>
    </div>
  );
}

/** Рубашка: карты соперников, пока они не вскрыты. */
export function CardBack({ dim = false }: { dim?: boolean }): React.JSX.Element {
  return (
    <div
      className={dim ? 'pcard is-back is-small is-dim' : 'pcard is-back is-small'}
      aria-label="закрытая карта"
    >
      <span className="pcard-back-mark" aria-hidden="true" />
    </div>
  );
}

export function CardSlot(): React.JSX.Element {
  return <div className="pcard pcard-slot" aria-hidden="true" />;
}
