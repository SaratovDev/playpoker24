import { useCallback, useEffect, useState } from 'react';
import { api, type PublicUser, type TournamentOverview } from './api';
import { formatChips } from './format';

interface TournamentScreenProps {
  user: PublicUser;
  tournamentId: string;
  onBack: () => void;
  onOpenTable: (tableId: string) => void;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

const STATUS_LABEL: Record<string, string> = {
  draft: 'Черновик',
  announced: 'Анонс',
  registration: 'Регистрация',
  running: 'Идёт',
  finished: 'Завершён',
};

/**
 * Страница турнира: уровень и таймер, призовой фонд, участники и столы.
 * Обновляется раз в 5 секунд, пока открыта.
 */
export function TournamentScreen({
  user,
  tournamentId,
  onBack,
  onOpenTable,
}: TournamentScreenProps): React.JSX.Element {
  const [data, setData] = useState<TournamentOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getTournamentOverview(tournamentId);
      setData(response);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить турнир');
    }
  }, [tournamentId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  const level = data?.level ?? null;
  const myTable = data?.tables.find((table) => table.seated > 0) ?? null;

  return (
    <main className="page ultra-page tournament-page">
      <header className="ultra-header">
        <div className="ultra-brand">
          <span className="ultra-logo" aria-hidden="true">♠</span>
          <span className="ultra-brand-text">POKER <b>CLUB</b></span>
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

      {!data && <p className="muted small">Загрузка…</p>}

      {data && (
        <>
          <section className="ultra-card tournament-hero">
            <p className="ultra-card-title">
              {STATUS_LABEL[data.tournament.status] ?? data.tournament.status}
            </p>
            <h1 className="tournament-title">{data.tournament.name}</h1>

            <div className="tournament-clock">
              <div className="clock-cell">
                <span className="clock-label">Уровень</span>
                <span className="clock-value">{level?.level ?? '—'}</span>
              </div>
              <div className="clock-cell">
                <span className="clock-label">Блайнды</span>
                <span className="clock-value">
                  {level ? `${level.smallBlind}/${level.bigBlind}` : '—'}
                </span>
              </div>
              <div className="clock-cell">
                <span className="clock-label">{level?.onBreak ? 'Перерыв' : 'До повышения'}</span>
                <span className={level?.onBreak ? 'clock-value is-break' : 'clock-value'}>
                  {level ? formatClock(level.secondsLeft) : '—'}
                </span>
              </div>
            </div>
          </section>

          {data.tournament.status === 'finished' && (
            <section className="ultra-card tournament-result">
              <p className="ultra-card-title">Турнир завершён</p>
              {data.myPlace ? (
                <>
                  <p className="tournament-result-place">{data.myPlace} место</p>
                  <p className="tournament-result-prize">
                    {data.myPrize > 0
                      ? `Приз ${formatChips(data.myPrize)} зачислен на баланс`
                      : 'Призовое место не оплачивается'}
                  </p>
                </>
              ) : (
                <p className="tournament-result-prize">Вы не участвовали в этом турнире</p>
              )}
            </section>
          )}
          <section className="kpi-grid">
            <article className="ultra-card kpi">
              <p className="ultra-card-title">В игре</p>
              <p className="kpi-value">
                {data.alive}
                <span className="kpi-sub"> / {data.total}</span>
              </p>
            </article>
            <article className="ultra-card kpi">
              <p className="ultra-card-title">Средний стек</p>
              <p className="kpi-value">{formatChips(data.averageStack)}</p>
            </article>
            <article className="ultra-card kpi">
              <p className="ultra-card-title">Призовой</p>
              <p className="kpi-value">{formatChips(data.prizePool)}</p>
            </article>
          </section>

          <section className="ultra-card">
            <p className="ultra-card-title">
              Призы · фонд {formatChips(data.fund)}, рейк {data.tournament.rakePercent}%
            </p>
            <ul className="prize-list">
              {data.prizes.map((prize) => (
                <li key={prize.place}>
                  <span className="prize-place">{prize.place} место</span>
                  <span className="prize-amount">{formatChips(prize.amount)}</span>
                </li>
              ))}
              {data.prizes.length === 0 && <li className="muted small">Призы не заданы</li>}
            </ul>
          </section>

          {data.tables.length > 0 && (
            <section className="ultra-card">
              <p className="ultra-card-title">Столы</p>
              <ul className="tournament-tables">
                {data.tables.map((table) => (
                  <li key={table.id}>
                    <span>{table.name}</span>
                    <span className="muted small">
                      {table.seated}/{table.maxSeats}
                    </span>
                    <button
                      type="button"
                      className="admin-action"
                      onClick={() => onOpenTable(table.id)}
                    >
                      Открыть
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="ultra-card">
            <p className="ultra-card-title">Участники · {data.total}</p>
            <ul className="tournament-players">
              {data.players.map((player) => (
                <li key={player.nickname}>
                  <span className="player-name-cell">
                    {player.nickname}
                    {player.reentries > 0 ? ` · re-entry ${player.reentries}` : ''}
                  </span>
                  <span className={player.status === 'eliminated' ? 'player-stack is-out' : 'player-stack'}>
                    {player.status === 'eliminated'
                      ? `${player.place ?? '—'} место`
                      : formatChips(player.stack)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {myTable && data.tournament.status === 'running' && (
            <button
              type="button"
              className="btn btn-call admin-wide"
              onClick={() => onOpenTable(myTable.id)}
            >
              Вернуться за стол
            </button>
          )}

          <p className="tournament-footer muted small">
            {user.nickname} · обновляется каждые 5 секунд
          </p>
        </>
      )}
    </main>
  );
}
