import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type MyTableSummary, type PublicUser, type TableSummary } from './api';
import { formatChips } from './format';

interface LobbyScreenProps {
  user: PublicUser;
  onEnter: (tableId: string) => void;
  onOpenPublic: (nickname: string) => void;
}

/** Группируем столы по блайндам: так список читается как прайс-лист. */
function groupTables(tables: TableSummary[]): Array<{ title: string; items: TableSummary[] }> {
  const map = new Map<string, TableSummary[]>();
  for (const table of tables) {
    const title = `${table.smallBlind} / ${table.bigBlind}`;
    const list = map.get(title) ?? [];
    list.push(table);
    map.set(title, list);
  }
  return [...map.entries()].map(([title, items]) => ({ title, items }));
}

/** Кэш-лобби: главный экран с балансом и столами. */
export function LobbyScreen({ user, onEnter, onOpenPublic }: LobbyScreenProps): React.JSX.Element {
  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [myTables, setMyTables] = useState<MyTableSummary[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [tablesResponse, walletResponse] = await Promise.all([
        api.getTables(),
        api.getWallet(),
      ]);
      setTables(tablesResponse.tables);
      setMyTables(tablesResponse.myTables ?? []);
      setBalance(walletResponse.wallet.balance);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить столы');
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const groups = useMemo(() => groupTables(tables ?? []), [tables]);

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
    <main className="page brutal-page">
      <header className="brutal-header">
        <div className="lobby-top">
          <div>
            <p className="brutal-sub">Кэш-столы</p>
            <button type="button" className="profile-nickname" onClick={() => onOpenPublic(user.nickname)}>
              {user.nickname}
            </button>
          </div>
          <div className="lobby-balance">
            <span className="lobby-balance-value">
              {balance === null ? '…' : formatChips(balance)}
            </span>
            <span className="lobby-balance-unit">фишек</span>
          </div>
        </div>
      </header>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}

      {myTables.length > 0 && (
        <section className="lobby-block">
          <h2 className="lobby-block-title">Мои столы</h2>
          {myTables.map((entry) => (
            <button
              key={entry.tableId}
              type="button"
              className="flat-card table-row is-mine"
              onClick={() => onEnter(entry.tableId)}
            >
              <span className="table-row-main">
                <span className="table-row-name">{entry.name}</span>
                <span className="table-row-meta">ваш стек {formatChips(entry.stack)}</span>
              </span>
              <span className="table-row-arrow" aria-hidden="true">›</span>
            </button>
          ))}
        </section>
      )}

      {groups.map((group) => (
        <section key={group.title} className="lobby-block">
          <h2 className="lobby-block-title">{group.title}</h2>
          {group.items.map((table) => (
            <div key={table.id} className="flat-card table-row">
              <span className="table-row-main">
                <span className="table-row-name">{table.name}</span>
                <span className="table-row-meta">
                  {table.seated}/{table.maxSeats} мест · бай-ин от {formatChips(table.minBuyin)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-call table-row-action"
                disabled={busy || table.seated >= table.maxSeats}
                onClick={() => void sit(table)}
              >
                {table.seated >= table.maxSeats ? 'Полный' : 'Сесть'}
              </button>
            </div>
          ))}
        </section>
      ))}

      {tables && tables.length === 0 && (
        <p className="flat-text muted">Столов пока нет — их создаёт администратор.</p>
      )}
    </main>
  );
}
