import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  type HandDetailData,
  type HandSummary,
  type HandStats,
  type PublicUser,
} from './api';
import { CardSlot, PlayingCard } from './PlayingCard';
import { formatChips } from './format';
import { RANKS, rankFor } from './ranks';

interface HistoryScreenProps {
  user: PublicUser;
  onBack: () => void;
  /** Ники в истории ведут в публичный профиль. */
  onOpenPublic: (nickname: string) => void;
}

type Filter = 'all' | 'win' | 'lose';

/** Длина окружности кольца: 2πr при r = 52. */
const RING_LENGTH = 2 * Math.PI * 52;

const BOARD_CARDS = (board: HandSummary['board']): string[] => {
  if (!board) return [];
  return [
    ...(board.flop ?? []),
    ...(board.turn ? [board.turn] : []),
    ...(board.river ? [board.river] : []),
  ];
};

function formatDate(value: string): string {
  return new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function netClass(value: number): string {
  if (value > 0) return 'is-win';
  if (value < 0) return 'is-loss';
  return 'is-even';
}

/**
 * История рук в брутальном стиле: винрейт, три числа, график и лента.
 * Винрейт заполняется полосой при загрузке — сразу видно прогресс.
 */
export function HistoryScreen({ onBack, onOpenPublic }: HistoryScreenProps): React.JSX.Element {
  const [items, setItems] = useState<HandSummary[] | null>(null);
  const [stats, setStats] = useState<HandStats | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<HandDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filled, setFilled] = useState(false);

  const load = useCallback(async (next: Filter): Promise<void> => {
    try {
      const response = await api.getHands({ result: next, limit: 40 });
      setItems(response.hands);
      setStats(response.stats);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить историю');
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    void api
      .getHand(selected)
      .then((response) => {
        if (!cancelled) setDetail(response);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : 'Не удалось открыть руку');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const winRate = useMemo(() => {
    if (!stats || stats.hands === 0) return 0;
    return Math.round((stats.wins / stats.hands) * 100);
  }, [stats]);

  // Полоса винрейта заполняется сама, когда данные пришли.
  useEffect(() => {
    if (!stats) return;
    const timer = window.setTimeout(() => setFilled(true), 120);
    return () => window.clearTimeout(timer);
  }, [stats]);

  const rank = rankFor(winRate);

  const chartBars = useMemo(() => {
    const list = (items ?? []).slice(0, 24).reverse();
    const max = Math.max(1, ...list.map((hand) => Math.abs(hand.net)));
    return list.map((hand) => ({
      id: hand.id,
      height: Math.max(6, Math.round((Math.abs(hand.net) / max) * 100)),
      positive: hand.net >= 0,
    }));
  }, [items]);

  return (
    <main className="page brutal-page">
      <header className="brutal-header">
        <button type="button" className="brutal-link" onClick={onBack}>
          ← Назад
        </button>
        <h1 className="brutal-title">История рук</h1>
        <p className="brutal-sub">Винрейт, итог и последние раздачи</p>
      </header>

      {error && (
        <p className="brutal-note is-error" role="alert">
          {error}
        </p>
      )}

      <section className="brutal-block">
        <div className="history-rate-head">
          <span className="brutal-block-sub">Винрейт</span>
          
          <span className="history-rate-rank" style={{ color: rank.color }}>
            {rank.title}
          </span>
        </div>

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
            {stats ? `${winRate}%` : '—'}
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
      </section>

      <section className="history-stats">
        <div className="history-stat">
          <span>Раздачи</span>
          <strong>{stats?.hands ?? '—'}</strong>
        </div>
        <div className="history-stat">
          <span>Итог</span>
          <strong className={stats ? netClass(stats.net) : ''}>
            {stats ? `${stats.net > 0 ? '+' : ''}${formatChips(stats.net)}` : '—'}
          </strong>
        </div>
        <div className="history-stat">
          <span>Банк</span>
          <strong>{stats ? formatChips(stats.biggestPot) : '—'}</strong>
        </div>
      </section>

      {chartBars.length > 1 && (
        <section className="brutal-block">
          <span className="brutal-block-sub">Последние раздачи</span>
          <div className="history-chart">
            {chartBars.map((bar) => (
              <span
                key={bar.id}
                className={bar.positive ? 'history-bar is-up' : 'history-bar is-down'}
                style={{ height: `${bar.height}%` }}
              />
            ))}
          </div>
        </section>
      )}

      <div className="history-filters">
        {(['all', 'win', 'lose'] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={filter === value ? 'history-filter is-active' : 'history-filter'}
            onClick={() => setFilter(value)}
          >
            {value === 'all' ? 'Все' : value === 'win' ? 'Выигранные' : 'Проигранные'}
          </button>
        ))}
      </div>

      {items === null && <p className="brutal-text is-dim">Загрузка…</p>}

      {items !== null && items.length === 0 && (
        <p className="brutal-text is-dim">Пока нет сыгранных рук.</p>
      )}

      <ul className="history-feed">
        {items?.map((hand) => {
          const board = BOARD_CARDS(hand.board);
          const hole = (hand.holeCards ?? []) as string[];
          return (
            <li key={hand.id}>
              <button
                type="button"
                className="history-row"
                onClick={() => setSelected(hand.id)}
              >
                <span className="history-cards">
                  {hole.length > 0
                    ? hole.map((card) => <PlayingCard key={card} card={card} size="small" />)
                    : null}
                  {board.length > 0 && (
                    <span className="history-board">
                      {board.map((card) => (
                        <PlayingCard key={card} card={card} size="small" />
                      ))}
                    </span>
                  )}
                </span>

                <span className="history-bottom">
                  <span className="history-meta">
                    <span className="history-table">
                      {hand.tableName} · {hand.smallBlind}/{hand.bigBlind}
                    </span>
                    <span className="history-time">{formatDate(hand.startedAt)}</span>
                  </span>
                  <span className={`history-net ${netClass(hand.net)}`}>
                    {hand.net > 0 ? '+' : ''}
                    {formatChips(hand.net)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {selected && (
        <div className="buyin-overlay" role="dialog" aria-modal="true">
          <div className="hand-detail">
            <button
              type="button"
              className="hand-detail-close"
              onClick={() => setSelected(null)}
              aria-label="Закрыть"
            >
              ✕
            </button>

            {!detail && <p className="brutal-text is-dim">Загрузка руки…</p>}

            {detail && (
              <>
                <header className="hand-detail-head">
                  <div>
                    <p className="brutal-sub">Раздача #{detail.hand.handNumber}</p>
                    <h2 className="hand-detail-title">
                      {detail.hand.tableName} · {detail.hand.smallBlind}/{detail.hand.bigBlind}
                    </h2>
                    <p className="brutal-text is-dim">{formatDate(detail.hand.startedAt)}</p>
                  </div>
                  <div className={`history-net ${netClass(detail.myNet)}`}>
                    {detail.myNet > 0 ? '+' : ''}
                    {formatChips(detail.myNet)}
                  </div>
                </header>

                <div className="hand-detail-board">
                  {BOARD_CARDS(detail.hand.board).length === 0 ? (
                    <span className="brutal-text is-dim">Флопа не было</span>
                  ) : (
                    BOARD_CARDS(detail.hand.board).map((card) => (
                      <PlayingCard key={card} card={card} />
                    ))
                  )}
                  {BOARD_CARDS(detail.hand.board).length > 0 &&
                    Array.from({ length: 5 - BOARD_CARDS(detail.hand.board).length }).map(
                      (_, slot) => <CardSlot key={`slot-${slot}`} />,
                    )}
                </div>

                <div className="hand-detail-money">
                  <span>Банк {formatChips(detail.hand.pot)}</span>
                  <span>Рейк {formatChips(detail.hand.rake)}</span>
                </div>

                <h3 className="hand-section-title">Игроки</h3>
                <ul className="hand-players">
                  {detail.players.map((player) => (
                    <li
                      key={`${player.seatIndex}-${player.nickname}`}
                      className={player.isSelf ? 'hand-player is-self' : 'hand-player'}
                    >
                      <span className="hand-player-name">
                        <button
                          type="button"
                          className="nick-link"
                          onClick={() => onOpenPublic(player.nickname)}
                        >
                          {player.nickname}
                        </button>
                        {player.isSelf ? ' (вы)' : ''}
                      </span>
                      <span className="hand-player-cards">
                        {player.holeCards && player.holeCards.length > 0 ? (
                          player.holeCards.map((card) => (
                            <PlayingCard key={card} card={card} size="small" />
                          ))
                        ) : (
                          <span className="brutal-text is-dim">скрыто</span>
                        )}
                      </span>
                      <span className={`history-net ${netClass(player.net)}`}>
                        {player.net > 0 ? '+' : ''}
                        {formatChips(player.net)}
                      </span>
                    </li>
                  ))}
                </ul>

                <h3 className="hand-section-title">Действия</h3>
                <ol className="hand-actions">
                  {detail.actions.map((action) => {
                    const player = detail.players.find((entry) => entry.userId === action.actor);
                    return (
                      <li key={action.index} className="hand-action">
                        <span className="hand-action-actor">
                          {player?.nickname ?? action.actor ?? '—'}
                        </span>
                        <span className="hand-action-type">{action.type ?? '—'}</span>
                        <span className="hand-action-amount">
                          {action.amount ? formatChips(action.amount) : ''}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
