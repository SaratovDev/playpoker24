import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  api,
  type ClientTableView,
  type MyTableSummary,
  type PublicUser,
  type TableSummary,
  type TicketSummary,
  type TournamentSummary,
} from './api';
import { Cashier } from './Cashier';
import { formatChips } from './format';

interface LobbyScreenProps {
  user: PublicUser;
  onEnter: (tableId: string) => void;
  onHistory: () => void;
  onAdmin: () => void;
  onTournament: (tournamentId: string) => void;
  onShop: () => void;
  onLogout: () => void;
}

interface TableGroup {
  key: string;
  title: string;
  subtitle: string;
  tables: TableSummary[];
}

/** Заголовок группы: лимит, число мест и формат игры. */
function groupTitle(table: TableSummary): { key: string; title: string; subtitle: string } {
  const headsUp = table.maxSeats === 2;
  const limit = `${table.smallBlind}/${table.bigBlind}`;
  return {
    key: `${table.smallBlind}-${table.bigBlind}-${table.maxSeats}`,
    title: headsUp ? `Heads Up · ${limit}` : `No Limit Hold'em · ${limit}`,
    subtitle: headsUp ? '2-max · кэш' : '6-max · кэш',
  };
}

function groupTables(tables: TableSummary[]): TableGroup[] {
  const map = new Map<string, TableGroup>();
  for (const table of tables) {
    const meta = groupTitle(table);
    const existing = map.get(meta.key);
    if (existing) {
      existing.tables.push(table);
      continue;
    }
    map.set(meta.key, { ...meta, tables: [table] });
  }

  // Сначала дорогие лимиты — так привычнее в живом руме.
  return [...map.values()].sort(
    (a, b) =>
      b.tables[0]!.bigBlind - a.tables[0]!.bigBlind ||
      b.tables[0]!.maxSeats - a.tables[0]!.maxSeats,
  );
}

/** Раскрытая карточка: кто сидит и с каким стеком. */
function TablePreview({ tableId }: { tableId: string }): React.JSX.Element {
  const [view, setView] = useState<ClientTableView | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api
      .getTable(tableId)
      .then(({ view: next }) => {
        if (!cancelled) setView(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [tableId]);

  if (!view) return <p className="muted small lobby-preview">Загрузка…</p>;

  const seated = view.seats.filter((seat) => seat.userId !== null);
  if (seated.length === 0) {
    return <p className="muted small lobby-preview">Пока пусто — садитесь первым.</p>;
  }

  return (
    <ul className="lobby-preview">
      {seated.map((seat) => (
        <li key={seat.seatIndex}>
          <span className={seat.isSittingOut ? 'lobby-player is-out' : 'lobby-player'}>
            {seat.nickname}
            {seat.isSittingOut ? ' · сидаут' : ''}
          </span>
          <span className="lobby-stack">{formatChips(seat.stack)}</span>
        </li>
      ))}
    </ul>
  );
}

export function LobbyScreen({
  user,
  onEnter,
  onHistory,
  onAdmin,
  onTournament,
  onShop,
  onLogout,
}: LobbyScreenProps): React.JSX.Element {
  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [myTables, setMyTables] = useState<MyTableSummary[]>([]);
  const [tournaments, setTournaments] = useState<TournamentSummary[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [tickets, setTickets] = useState<TicketSummary | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [tablesResponse, walletResponse, tournamentsResponse, ticketsResponse] = await Promise.all([
        api.getTables(),
        api.getWallet(),
        api.getTournaments().catch(() => ({ tournaments: [] as TournamentSummary[] })),
        api.getTickets().catch(() => null),
      ]);
      setTables(tablesResponse.tables);
      setMyTables(tablesResponse.myTables ?? []);
      setTournaments(tournamentsResponse.tournaments ?? []);
      setBalance(walletResponse.wallet.balance);
      setTickets(ticketsResponse ?? null);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить столы');
    }
  }, []);

  useEffect(() => {
    void load();
    // Лобби живо: столы заполняются, пока экран открыт.
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  // Турнир стартовал, пока игрок в лобби — открываем его стол автоматически
  // (один раз за сессию на турнир, чтобы не выдёргивать из лобби повторно).
  useEffect(() => {
    const running = new Set(
      tournaments.filter((entry) => entry.status === 'running').map((entry) => entry.id),
    );
    const seat = myTables.find(
      (entry) => entry.tournamentId && running.has(entry.tournamentId),
    );
    if (!seat) return;

    const key = `tournament-auto-open:${seat.tournamentId}`;
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, '1');
    onEnter(seat.tableId);
  }, [myTables, tournaments, onEnter]);
  const groups = useMemo(() => groupTables(tables ?? []), [tables]);

  async function toggleRegistration(tournament: TournamentSummary): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      if (tournament.registered) {
        await api.unregisterTournament(tournament.id);
      } else {
        await api.registerTournament(tournament.id);
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось изменить заявку');
    } finally {
      setBusy(false);
    }
  }
  async function sit(table: TableSummary): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await api.sit(table.id, table.minBuyin);
      onEnter(table.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сесть за стол');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page ultra-page">
      <header className="ultra-header">
        <div className="ultra-brand">
          <span className="ultra-logo" aria-hidden="true">♠</span>
          <span className="ultra-brand-text">POKER <b>CLUB</b></span>
        </div>
        <div className="ultra-header-actions">
          {user.role !== 'player' && (
            <button type="button" className="link-button" onClick={onAdmin}>
              Админка
            </button>
          )}
          <button type="button" className="link-button" onClick={onHistory}>
            История
          </button>
          <button type="button" className="link-button" onClick={onLogout}>
            Выйти
          </button>
        </div>
      </header>

      <section className="lobby-hero">
        <p className="lobby-hero-label">Баланс</p>
        <p className="lobby-hero-value">
          {balance === null ? '…' : formatChips(balance)}
          <span> фишек</span>
        </p>
        <p className="lobby-hero-nick">{user.nickname}</p>
        {tickets && (
          <div className="lobby-tickets">
            <div className="lobby-tickets-head">
              <span className="lobby-tickets-label">🎟 Билеты недели</span>
              <span className="lobby-tickets-count">{tickets.balance}</span>
            </div>
            <div className="lobby-tickets-bar" aria-hidden="true">
              <span
                className="lobby-tickets-fill"
                style={{ width: `${Math.round(((50 - tickets.toNext) / 50) * 100)}%` }}
              />
            </div>
            <p className="lobby-tickets-hint">
              Ещё {tickets.toNext} раздач до билета · всего отыграно {tickets.handsPlayed}
            </p>
            
          </div>
        )}
      </section>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}

      <button type="button" className="lobby-shop-tile" onClick={onShop}>
        <span className="lobby-shop-icon" aria-hidden="true">🎟</span>
        <span className="lobby-shop-text">
          <span className="lobby-shop-title">Магазин недели</span>
          <span className="lobby-shop-sub">
            {tickets
              ? `Трать билеты: турнир, фишки, косметика · у вас ${tickets.balance}`
              : 'Трать билеты: турнир, фишки, косметика'}
          </span>
        </span>
        <span className="lobby-shop-arrow" aria-hidden="true">›</span>
      </button>
      {myTables.length > 0 && (
        <section className="lobby-section">
          <header className="lobby-section-head">
            <h2>Мои столы</h2>
          </header>
          {myTables.map((entry) => (
            <button
              key={entry.tableId}
              type="button"
              className="lobby-my"
              onClick={() => onEnter(entry.tableId)}
            >
              <span className="lobby-my-name">{entry.name}</span>
              <span className="lobby-my-stack">{formatChips(entry.stack)}</span>
              <span className="lobby-my-return">
                {entry.sittingOut ? 'Сидаут · вернуться' : 'Вернуться'}
              </span>
            </button>
          ))}
        </section>
      )}

      {tournaments.length > 0 && (
        <section className="lobby-section">
          <header className="lobby-section-head">
            <div>
              <h2>Турниры</h2>
              <p>Анонсы клуба</p>
            </div>
          </header>

          {tournaments.map((tournament) => (
            <article key={tournament.id} className="lobby-table tournament-teaser">
              <div className="lobby-table-row">
                <button
                  type="button"
                  className="lobby-table-main"
                  onClick={() => onTournament(tournament.id)}
                >
                  <span className="lobby-table-name">{tournament.name}</span>
                  <span className="lobby-table-meta">
                    {tournament.startingBb} ББ · уровни{' '}
                    {Math.round(tournament.levelSeconds / 60)} мин · re-entry ×
                    {tournament.rebuysAllowed} · рейк {tournament.rakePercent}%
                  </span>
                </button>
                {tournament.status === 'registration' ? (
                  <button
                    type="button"
                    className={tournament.registered ? 'lobby-sit is-here' : 'lobby-sit'}
                    onClick={() => void toggleRegistration(tournament)}
                    disabled={busy}
                  >
                    {tournament.registered ? 'Отменить' : 'Записаться'}
                  </button>
                ) : (
                  <span className="lobby-sit is-locked">
                    {tournament.status === 'announced' ? 'Скоро' : 'Идёт'}
                  </span>
                )}
              </div>
              <div className="lobby-table-body">
                <p className="lobby-buyin">
                  Бай-ин {formatChips(tournament.buyin)} ₽ · записалось{' '}
                  {tournament.entries} ·{' '}
                  {tournament.startsAt
                    ? new Date(tournament.startsAt).toLocaleString('ru-RU', {
                        day: '2-digit',
                        month: 'long',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'дата уточняется'}
                  {tournament.registered ? ' · вы записаны' : ''}
                </p>
              </div>
            </article>
          ))}
        </section>
      )}

      {tables === null && <p className="muted small">Загрузка…</p>}

      {groups.map((group) => {
        const seated = group.tables.reduce((total, table) => total + table.seated, 0);
        const capacity = group.tables.reduce((total, table) => total + table.maxSeats, 0);

        return (
          <section key={group.key} className="lobby-section">
            <header className="lobby-section-head">
              <div>
                <h2>{group.title}</h2>
                <p>{group.subtitle}</p>
              </div>
              <span className="lobby-section-capacity">
                {seated}/{capacity}
              </span>
            </header>

            {group.tables.map((table) => {
              const isOpen = expanded === table.id;
              const full = table.seated >= table.maxSeats;
              const seatedHere = myTables.some((entry) => entry.tableId === table.id);

              return (
                <article key={table.id} className={isOpen ? 'lobby-table is-open' : 'lobby-table'}>
                  <div className="lobby-table-row">
                    <button
                      type="button"
                      className="lobby-table-main"
                      onClick={() => setExpanded(isOpen ? null : table.id)}
                    >
                      <span className="lobby-table-name">{table.name}</span>
                      <span className="lobby-table-meta">
                        {table.seated}/{table.maxSeats} мест
                        {table.waitlist > 0 ? ` · очередь ${table.waitlist}` : ''}
                      </span>
                    </button>

                    {seatedHere ? (
                      <button
                        type="button"
                        className="lobby-sit is-here"
                        onClick={() => onEnter(table.id)}
                      >
                        Вернуться
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="lobby-sit"
                        onClick={() => void sit(table)}
                        disabled={busy}
                      >
                        {full
                          ? `Очередь${table.myWaitlistPosition ? ` №${table.myWaitlistPosition}` : ''}`
                          : 'Сесть'}
                      </button>
                    )}
                  </div>

                  {isOpen && (
                    <div className="lobby-table-body">
                      <TablePreview tableId={table.id} />
                      <p className="lobby-buyin">
                        Вход {formatChips(table.minBuyin)} — {formatChips(table.maxBuyin)}
                      </p>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        );
      })}

      <Cashier onChanged={() => void load()} />
    </main>
  );
}
