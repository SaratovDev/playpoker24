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
  /** Карта только что легла на стол: играем короткий влёт из центра. */
  dealt?: boolean;
  /** Вскрытие: карта переворачивается лицом вверх. */
  flip?: boolean;
}

/**
 * Карта крупным планом: номинал сверху, масть под ним.
 * Никаких мелких угловых индексов — на телефоне читается с одного взгляда.
 */
export function PlayingCard({
  card,
  size = 'normal',
  dim = false,
  dealt = false,
  flip = false,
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
        dealt ? 'is-dealt' : '',
        flip ? 'is-flip' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label={label}
    >
      <span className="pcard-body">
        <span className="pcard-rank">{rank === 'T' ? '10' : rank}</span>
        <span className="pcard-suit">{symbol}</span>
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
