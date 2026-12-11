import { useCallback, useEffect, useState } from 'react';
import { api, type PublicUser, type TournamentSummary } from './api';
import { formatChips } from './format';

interface TournamentsScreenProps {
  user: PublicUser;
  onOpenTournament: (tournamentId: string) => void;
}

const STATUS_LABEL: Record<TournamentSummary['status'], string> = {
  draft: 'Черновик',
  announced: 'Анонс',
  registration: 'Регистрация',
  running: 'Идёт',
  finished: 'Завершён',
};

function formatStart(value: string | null): string {
  if (!value) return 'время не назначено';
  return new Date(value).toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Список турниров: запись, отмена и переход к турниру.
 *
 * Раньше раздел был заглушкой. Теперь здесь живые данные: статус, бай-ин,
 * число участников и кнопка записи, пока открыта регистрация.
 */
export function TournamentsScreen({ user, onOpenTournament }: TournamentsScreenProps): React.JSX.Element {
  const [tournaments, setTournaments] = useState<TournamentSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getTournaments();
      setTournaments(response.tournaments);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить турниры');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function register(tournament: TournamentSummary): Promise<void> {
    setBusyId(tournament.id);
    setError(null);
    setNotice(null);
    try {
      await api.registerTournament(tournament.id);
      setNotice(`Вы записаны: ${tournament.name}`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось записаться');
    } finally {
      setBusyId(null);
    }
  }

  async function unregister(tournament: TournamentSummary): Promise<void> {
    setBusyId(tournament.id);
    setError(null);
    setNotice(null);
    try {
      await api.unregisterTournament(tournament.id);
      setNotice(`Заявка отменена, бай-ин вернулся: ${tournament.name}`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось отменить заявку');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="page brutal-page">
      <header className="brutal-header">
        <h1 className="brutal-title">Турниры</h1>
        <p className="brutal-sub">
          Рассадка, уровни блайндов и призовой фонд 50 / 30 / 20
        </p>
      </header>

      {error && (
        <p className="brutal-note is-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="brutal-note" role="status">
          {notice}
        </p>
      )}

      {tournaments === null && <p className="brutal-text is-dim">Загружаю турниры…</p>}

      {tournaments !== null && tournaments.length === 0 && (
        <section className="brutal-block">
          <h2 className="brutal-block-title">Турниров пока нет</h2>
          <p className="brutal-text">
            Администратор создаёт их в разделе «Турниры» админки. Как только появится
            анонс — здесь будет запись.
          </p>
        </section>
      )}

      {tournaments?.map((tournament) => {
        const canRegister =
          (tournament.status === 'registration' || tournament.lateRegOpen) &&
          !tournament.registered;
        const canCancel = tournament.status === 'registration' && tournament.registered;

        return (
          <article key={tournament.id} className="tournament-row">
            <div className="tournament-row-head">
              <span className="tournament-row-name">{tournament.name}</span>
              <span className={`tournament-status is-${tournament.status}`}>
                {STATUS_LABEL[tournament.status]}
              </span>
            </div>

            <div className="tournament-row-meta">
              <span>Бай-ин: {formatChips(tournament.buyin)}</span>
              <span>Стек: {formatChips(tournament.startingStack)}</span>
              <span>Старт: {formatStart(tournament.startsAt)}</span>
              <span>Записано: {tournament.entries}</span>
            </div>

            <div className="tournament-row-actions">
              {canRegister && (
                <button
                  type="button"
                  className="brutal-button is-primary"
                  disabled={busyId !== null}
                  onClick={() => void register(tournament)}
                >
                  {busyId === tournament.id ? 'Записываю…' : 'Записаться'}
                </button>
              )}

              {canCancel && (
                <button
                  type="button"
                  className="brutal-button"
                  disabled={busyId !== null}
                  onClick={() => void unregister(tournament)}
                >
                  Отменить заявку
                </button>
              )}

              {tournament.status === 'finished' && tournament.registered && (
                <span className="tournament-result">Вы играли этот турнир</span>
              )}

              <button
                type="button"
                className="brutal-link"
                onClick={() => onOpenTournament(tournament.id)}
              >
                Открыть турнир →
              </button>
            </div>
          </article>
        );
      })}

      <p className="brutal-hint">
        {user.nickname}, бай-ин списывается с кошелька при записи и возвращается,
        если отменить заявку до старта.
      </p>
    </main>
  );
}
