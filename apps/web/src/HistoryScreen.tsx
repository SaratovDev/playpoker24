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
import { RANKS, nextRank, rankFor } from './ranks';

interface HistoryScreenProps {
  user: PublicUser;
  onBack: () => void;
}

type Filter = 'all' | 'win' | 'lose';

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
 * История рук и статистика игрока.
 *
 * Мобильный приоритет: сверху главный показатель — винрейт и звание,
 * ниже три числа, затем лента раздач. Всё, что не нужно каждый день,
 * спрятано в разбор руки.
 */
export function HistoryScreen({ user, onBack }: HistoryScreenProps): React.JSX.Element {
  const [items, setItems] = useState<HandSummary[] | null>(null);
  const [stats, setStats] = useState<HandStats | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<HandDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  const rank = rankFor(winRate);
  const upcoming = nextRank(winRate);

  // Лента последних рук для мини-графика: только результат каждой раздачи.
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
    <main className="page ultra-page">
      <header className="ultra-header">
        <div className="ultra-brand">
          <span className="ultra-logo" aria-hidden="true">
            ♠
          </span>
          <span className="ultra-brand-text">
            POKER <b>CLUB</b>
          </span>
        </div>
        <button type="button" className="link-button" onClick={onBack}>
          В лобби
        </button>
      </header>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}

      {/* Главный показатель: винрейт и звание */}
      <section className="ultra-card gauge-card">
        <p className="ultra-card-title">Winrate</p>

        <div
          className="gauge"
          style={{
            background: `conic-gradient(${rank.color} ${winRate}%, #232a3b ${winRate}% 100%)`,
          }}
        >
          <div className="gauge-inner">
            <span className="gauge-value">{stats ? `${winRate}%` : '—'}</span>
            <span className="gauge-rank" style={{ color: rank.color }}>
              {rank.title}
            </span>
          </div>
        </div>

        <p className="gauge-note">
          {rank.note}
          {upcoming ? ` · до «${upcoming.title}» ${upcoming.min - winRate}%` : ''}
        </p>

        <div className="scale-bars" aria-hidden="true">
          {RANKS.map((entry) => (
            <span
              key={entry.id}
              className={entry.id === rank.id ? 'scale-bar is-active' : 'scale-bar'}
              style={
                entry.id === rank.id
                  ? { background: entry.color, boxShadow: `0 0 10px ${entry.color}80` }
                  : undefined
              }
            />
          ))}
        </div>
        <div className="scale-labels">
          {RANKS.map((entry) => (
            <span key={entry.id}>{entry.label}</span>
          ))}
        </div>
      </section>

      {/* Три числа */}
      <section className="kpi-grid">
        <article className="ultra-card kpi">
          <p className="ultra-card-title">Hands</p>
          <p className="kpi-value">{stats?.hands ?? '—'}</p>
        </article>
        <article className="ultra-card kpi">
          <p className="ultra-card-title">Net</p>
          <p className={`kpi-value ${stats ? netClass(stats.net) : ''}`}>
            {stats ? `${stats.net > 0 ? '+' : ''}${formatChips(stats.net)}` : '—'}
          </p>
        </article>
        <article className="ultra-card kpi">
          <p className="ultra-card-title">Biggest pot</p>
          <p className="kpi-value">{stats ? formatChips(stats.biggestPot) : '—'}</p>
        </article>
      </section>

      {/* Результат последних раздач */}
      {chartBars.length > 1 && (
        <section className="ultra-card chart-card">
          <p className="ultra-card-title">Последние раздачи</p>
          <div className="mini-chart">
            {chartBars.map((bar) => (
              <span
                key={bar.id}
                className={bar.positive ? 'mini-bar is-up' : 'mini-bar is-down'}
                style={{ height: `${bar.height}%` }}
              />
            ))}
          </div>
        </section>
      )}

      <div className="filter-row ultra-filters">
        {(['all', 'win', 'lose'] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={filter === value ? 'filter-chip is-active' : 'filter-chip'}
            onClick={() => setFilter(value)}
          >
            {value === 'all' ? 'Все' : value === 'win' ? 'Выигранные' : 'Проигранные'}
          </button>
        ))}
      </div>

      {items === null && <p className="muted small">Загрузка…</p>}

      {items !== null && items.length === 0 && (
        <div className="ultra-card empty-state">
          <p className="muted">Пока нет сыгранных рук.</p>
          <p className="muted small">Сыграйте раздачу — она появится здесь.</p>
        </div>
      )}

      <ul className="hand-feed">
        {items?.map((hand, index) => {
          const board = BOARD_CARDS(hand.board);
          const hole = (hand.holeCards ?? []) as string[];
          return (
            <li key={hand.id} style={{ animationDelay: `${Math.min(index, 10) * 25}ms` }}>
              <button
                type="button"
                className="ultra-card hand-feed-item"
                onClick={() => setSelected(hand.id)}
              >
                <span className="hand-feed-cards">
                  {hole.length > 0 ? (
                    hole.map((card) => <PlayingCard key={card} card={card} size="small" />)
                  ) : (
                    <span className="muted small">—</span>
                  )}
                  <span className="hand-feed-board">
                    {board.length > 0
                      ? board.map((card) => <PlayingCard key={card} card={card} size="small" />)
                      : 'без флопа'}
                  </span>
                </span>

                <span className="hand-feed-meta">
                  <span className="hand-feed-table">
                    {hand.tableName} · {hand.smallBlind}/{hand.bigBlind}
                  </span>
                  <span className="hand-feed-time">{formatDate(hand.startedAt)}</span>
                </span>

                <span className={`hand-result ${hand.net >= 0 ? 'win' : 'loss'}`}>
                  {hand.net > 0 ? '+' : ''}
                  {formatChips(hand.net)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {selected && (
        <div className="hand-detail-overlay" role="dialog" aria-modal="true">
          <div className="hand-detail">
            <button
              type="button"
              className="hand-detail-close"
              onClick={() => setSelected(null)}
              aria-label="Закрыть"
            >
              ✕
            </button>

            {!detail && <p className="muted small">Загрузка руки…</p>}

            {detail && (
              <>
                <header className="hand-detail-head">
                  <div>
                    <p className="eyebrow">Hand #{detail.hand.handNumber}</p>
                    <h2 className="hand-detail-title">
                      {detail.hand.tableName} · {detail.hand.smallBlind}/{detail.hand.bigBlind}
                    </h2>
                    <p className="muted small">{formatDate(detail.hand.startedAt)}</p>
                  </div>
                  <div className={`hand-detail-net ${netClass(detail.myNet)}`}>
                    {detail.myNet > 0 ? '+' : ''}
                    {formatChips(detail.myNet)}
                  </div>
                </header>

                <div className="hand-detail-board">
                  {BOARD_CARDS(detail.hand.board).length === 0 ? (
                    <span className="muted small">Флопа не было</span>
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
                  <span>Pot {formatChips(detail.hand.pot)}</span>
                  <span>Rake {formatChips(detail.hand.rake)}</span>
                </div>

                <h3 className="hand-section-title">Players</h3>
                <ul className="hand-players">
                  {detail.players.map((player) => (
                    <li
                      key={`${player.seatIndex}-${player.nickname}`}
                      className={player.isSelf ? 'hand-player is-self' : 'hand-player'}
                    >
                      <span className="hand-player-name">
                        {player.nickname}
                        {player.isSelf ? ' (you)' : ''}
                      </span>
                      <span className="hand-player-cards">
                        {player.holeCards && player.holeCards.length > 0 ? (
                          player.holeCards.map((card) => (
                            <PlayingCard key={card} card={card} size="small" />
                          ))
                        ) : (
                          <span className="muted small">mucked</span>
                        )}
                      </span>
                      <span className={`hand-player-net ${netClass(player.net)}`}>
                        {player.net > 0 ? '+' : ''}
                        {formatChips(player.net)}
                      </span>
                    </li>
                  ))}
                </ul>

                <h3 className="hand-section-title">Actions</h3>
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
