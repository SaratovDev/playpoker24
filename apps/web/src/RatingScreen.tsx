import { useCallback, useEffect, useState } from 'react';
import { api, type HallOfFameWeek, type PublicUser, type RatingResult } from './api';
import { formatChips } from './format';
import { useAnimatedNumber } from './table-timing';
import { BotArena } from './BotArena';

interface RatingScreenProps {
  user: PublicUser;
  onOpenPublic: (nickname: string) => void;
  onOpenLobby: () => void;
}

/**
 * Рейтинг клуба.
 *
 * Сверху — общий зачёт за всё время, фильтром можно переключиться на неделю
 * (Week #1, Week #2 …). В недельном зачёте участвуют только игроки
 * с 100+ раздачами: за пять раздач «лучший винрейт» ничего не значит.
 */
export function RatingScreen({ user, onOpenPublic, onOpenLobby }: RatingScreenProps): React.JSX.Element {
  const [arena, setArena] = useState(false);
  const [period, setPeriod] = useState<'all' | number>('all');
  const [rating, setRating] = useState<RatingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
const [busy, setBusy] = useState(false);
  const [prizePool, setPrizePool] = useState(0);
  const [prizeWeek, setPrizeWeek] = useState<number | null>(null);
  const [hall, setHall] = useState<HallOfFameWeek[]>([]);

  const load = useCallback(async (next: 'all' | number): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.getRating(next);
      setRating(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить рейтинг');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load(period);
  }, [period, load]);

  useEffect(() => {
    void api
      .getHallOfFame()
      .then((response) => setHall(response.weeks))
      .catch(() => setHall([]));
  }, []);

  /**
   * Живой призовой фонд. Число обновляется раз в секунду и «доезжает» до
   * нового значения плавно: фонд растёт с каждой раздачей, и это видно.
   */
  useEffect(() => {
    let cancelled = false;

    const pull = async (): Promise<void> => {
      try {
        const prize = await api.getRatingPrize();
        if (cancelled) return;
        setPrizePool(prize.pool);
        setPrizeWeek(prize.week);
      } catch {
        // молча: фонд не критичен для экрана
      }
    };

    void pull();
    const timer = window.setInterval(() => void pull(), 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const animatedPool = useAnimatedNumber(prizePool, 700);

  const rows = rating?.rows ?? [];
  const titles = rating?.titles ?? [];
  const podium = rows.filter((row) => row.place !== null && row.place <= 3);
  const weeks = rating?.weeks ?? [];
  const currentWeek = weeks.find((week) => week.current)?.number;

  if (arena) {
    return <BotArena onBack={() => setArena(false)} onOpenLobby={onOpenLobby} />;
  }

  return (
    <main className="rating-page">
      <header className="rating-head">
        <h1 className="rating-title">Рейтинг</h1>
        <button
          type="button"
          className="rating-arena-link"
          onClick={() => setArena(true)}
        >
          Игра против ИИ →
        </button>
      </header>

      {period === 'all' && (rating?.cups ?? []).length > 0 && (
        <section className="rating-cups">
          {(rating?.cups ?? []).map((cup) => (
            <div key={cup.key} className="rating-cup">
              <span className="rating-cup-title">{cup.title}</span>
              <button
                type="button"
                className="rating-cup-holder"
                onClick={() => onOpenPublic(cup.nickname)}
              >
                {cup.nickname}
              </button>
              <span className="rating-cup-value">{cup.value}</span>
              {cup.since && (
                <span className="rating-cup-since">
                  с {new Date(cup.since).toLocaleDateString('ru-RU')}
                </span>
              )}
              {cup.previousNickname && (
                <span className="rating-cup-prev">перешёл от {cup.previousNickname}</span>
              )}
            </div>
          ))}
        </section>
      )}

      <section className="prize-plaque">
        <span className="prize-plaque-label">
          Призовой фонд этой недели
          {prizeWeek ? ` (Week #${prizeWeek})` : ''}
        </span>
        <span className="prize-plaque-value">
          {formatChips(animatedPool)}
          <span className="prize-plaque-unit">фишек</span>
        </span>
      </section>

      <div className="rating-weeks">
        <button
          type="button"
          className={period === 'all' ? 'rating-week is-active' : 'rating-week'}
          onClick={() => setPeriod('all')}
        >
          Всё время
        </button>
        {weeks.map((week) => (
          <button
            key={week.number}
            type="button"
            className={period === week.number ? 'rating-week is-active' : 'rating-week'}
            onClick={() => setPeriod(week.number)}
          >
            Week #{week.number}
          </button>
        ))}
      </div>

      {error && <p className="rating-error">{error}</p>}
      {busy && !rating && <p className="rating-note">Загружаю…</p>}

      {period !== 'all' && podium.length > 0 && (
        <section className="rating-podium">
          {podium.map((row) => (
            <div key={row.userId} className={`podium-place is-${row.place}`}>
              <span className="podium-medal" aria-hidden="true">
                {row.place === 1 ? '🥇' : row.place === 2 ? '🥈' : '🥉'}
              </span>
              <button
                type="button"
                className="podium-name"
                onClick={() => onOpenPublic(row.nickname)}
              >
                {row.nickname}
              </button>
              <span className="podium-value">
                {row.profitBb > 0 ? '+' : ''}
                {row.profitBb} BB
              </span>
              <span className="podium-prize">
                {row.tickets > 0 ? `${row.tickets} билетов` : 'приз в фишках'}
              </span>
            </div>
          ))}
        </section>
      )}

      {period !== 'all' && titles.length > 0 && (
        <section className="rating-titles">
          {titles.map((title) => (
            <div key={title.key} className="rating-title-card">
              <span className="rating-title-name">{title.title}</span>
              <button
                type="button"
                className="rating-title-holder"
                onClick={() => onOpenPublic(title.nickname)}
              >
                {title.nickname}
              </button>
              <span className="rating-title-value">{title.value}</span>
            </div>
          ))}
        </section>
      )}

      {hall.length > 0 && (
        <section className="rating-hall">
          <h2 className="rating-hall-title">Зал славы</h2>
          {hall.map((week) => (
            <div key={week.week} className="rating-hall-week">
              <span className="rating-hall-week-name">Week #{week.week}</span>
              <div className="rating-hall-places">
                {week.places.map((place) => (
                  <span key={`${week.week}-${place.nickname}-${place.place}`} className="rating-hall-place">
                    {place.place === 1 ? '🥇' : place.place === 2 ? '🥈' : '🥉'} {place.nickname}
                    {place.chips > 0 ? ` · +${place.chips}` : ''}
                    {place.tickets > 0 ? ` · ${place.tickets} бил.` : ''}
                  </span>
                ))}
              </div>
              {week.titles.length > 0 && (
                <div className="rating-hall-titles">
                  {week.titles.map((title) => (
                    <span key={`${week.week}-${title.title}`} className="rating-hall-title-item">
                      {title.title}: {title.nickname}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <section className="rating-table">
        <div className="rating-row is-head">
          <span className="rating-cell is-place">#</span>
          <span className="rating-cell is-name">Игрок</span>
          <span className="rating-cell">Раздач</span>
          <span className="rating-cell">bb/100</span>
          <span className="rating-cell">Профит BB</span>
          <span className="rating-cell">Винрейт</span>
          <span className="rating-cell">Нокауты</span>
        </div>

        {rows.map((row, index) => {
          const qualified = period === 'all' || row.place !== null;
          return (
            <div
              key={row.userId}
              className={[
                'rating-row',
                row.userId === user.id ? 'is-self' : '',
                qualified ? '' : 'is-unqualified',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <span className="rating-cell is-place">{row.place ?? index + 1}</span>
              <span className="rating-cell is-name">
                <button
                  type="button"
                  className="rating-nick"
                  onClick={() => onOpenPublic(row.nickname)}
                >
                  {row.nickname}
                </button>
                {row.role === 'dealer' && <span className="role-badge is-dealer">DEALER</span>}
                {row.role !== 'player' && row.role !== 'dealer' && (
                  <span className="role-badge is-admin">ADMIN</span>
                )}
              </span>
              <span className="rating-cell">{row.hands}</span>
              <span className={row.bbPer100 >= 0 ? 'rating-cell is-up' : 'rating-cell is-down'}>
                {row.bbPer100 > 0 ? '+' : ''}
                {row.bbPer100}
              </span>
              <span className={row.profitBb >= 0 ? 'rating-cell is-up' : 'rating-cell is-down'}>
                {row.profitBb > 0 ? '+' : ''}
                {row.profitBb}
              </span>
              <span className="rating-cell">{Math.round(row.winrate * 100)}%</span>
              <span className="rating-cell">
                {row.knockoutsDealt}
                <span className="rating-cell-dim"> / -{row.knockoutsReceived}</span>
              </span>
            </div>
          );
        })}

        {rows.length === 0 && !busy && (
          <p className="rating-note">Пока никто не играл. Первый сыгранный хэнд всё начнёт.</p>
        )}
      </section>

    </main>
  );
}
