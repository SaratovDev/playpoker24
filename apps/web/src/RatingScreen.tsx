import { useCallback, useEffect, useState } from 'react';
import { api, type PublicUser, type RatingResult } from './api';
import { formatChips } from './format';

interface RatingScreenProps {
  user: PublicUser;
}

/**
 * Рейтинг клуба.
 *
 * Сверху — общий зачёт за всё время, фильтром можно переключиться на неделю
 * (Week #1, Week #2 …). В недельном зачёте участвуют только игроки
 * с 100+ раздачами: за пять раздач «лучший винрейт» ничего не значит.
 */
export function RatingScreen({ user }: RatingScreenProps): React.JSX.Element {
  const [period, setPeriod] = useState<'all' | number>('all');
  const [rating, setRating] = useState<RatingResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  const rows = rating?.rows ?? [];
  const titles = rating?.titles ?? [];
  const weeks = rating?.weeks ?? [];
  const currentWeek = weeks.find((week) => week.current)?.number;

  return (
    <main className="rating-page">
      <header className="rating-head">
        <h1 className="rating-title">Рейтинг</h1>
        <p className="rating-sub">
          {period === 'all'
            ? 'За всё время'
            : `Week #${period}${period === currentWeek ? ' · идёт сейчас' : ''}`}
          {rating ? ` · порог ${rating.minHands} раздач для недели` : ''}
        </p>
      </header>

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

      {titles.length > 0 && (
        <section className="rating-titles">
          {titles.map((title) => (
            <div key={title.key} className="rating-title-card">
              <span className="rating-title-name">{title.title}</span>
              <span className="rating-title-holder">{title.nickname}</span>
              <span className="rating-title-value">{title.value}</span>
            </div>
          ))}
        </section>
      )}

      {rating?.prize && (
        <section className="rating-prize">
          <div className="rating-prize-head">
            <span className="rating-prize-label">Призовой фонд недели</span>
            <span className="rating-prize-pool">{formatChips(rating.prize.pool)} фишек</span>
          </div>
          <p className="rating-prize-note">
            10% рейка за неделю ({formatChips(rating.prize.rake)}) делится 50/30/20.
            Остальным местам — билеты: 4–6 по 15, 7–9 по 10, дальше по 5.
          </p>
          <ul className="rating-prize-list">
            {rating.prize.places.map((place) => (
              <li key={place.userId} className="rating-prize-row">
                <span className="rating-prize-place">{place.place}</span>
                <span className="rating-prize-name">{place.nickname}</span>
                <span className="rating-prize-chips">+{formatChips(place.chips)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rating-table">
        <div className="rating-row is-head">
          <span className="rating-cell is-place">#</span>
          <span className="rating-cell is-name">Игрок</span>
          <span className="rating-cell">Раздач</span>
          <span className="rating-cell">Профит</span>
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
                {row.nickname}
                {row.role === 'dealer' && <span className="role-badge is-dealer">DEALER</span>}
                {row.role !== 'player' && row.role !== 'dealer' && (
                  <span className="role-badge is-admin">ADMIN</span>
                )}
              </span>
              <span className="rating-cell">{row.hands}</span>
              <span className={row.profit >= 0 ? 'rating-cell is-up' : 'rating-cell is-down'}>
                {row.profit > 0 ? '+' : ''}
                {formatChips(row.profit)}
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

      <p className="rating-footnote">
        Профит считается по результатам раздач, а не по балансу: вклад и вывод фишек
        рейтинг не двигают.
      </p>
    </main>
  );
}
