import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type MyTableSummary, type PublicUser, type TableSummary } from './api';
import { formatChips } from './format';

interface LobbyScreenProps {
  user: PublicUser;
  onEnter: (tableId: string) => void;
  onOpenPublic: (nickname: string) => void;
}

interface Group {
  title: string;
  seats: number;
  limits: Array<{ title: string; tables: TableSummary[] }>;
}

const MIN_BB = 25;
const MAX_BB = 150;

/** Подпись по числу мест: отдельно 6-max и heads-up, остальное по числу. */
function seatsTitle(seats: number): string {
  if (seats === 2) return 'Heads-up';
  if (seats === 6) return '6-max';
  if (seats === 9) return '9-max';
  return `${seats}-max`;
}

/** Сначала по числу мест, внутри — по лимитам блайндов. */
function groupTables(tables: TableSummary[]): Group[] {
  const bySeats = new Map<number, TableSummary[]>();
  for (const table of tables) {
    const list = bySeats.get(table.maxSeats) ?? [];
    list.push(table);
    bySeats.set(table.maxSeats, list);
  }

  return [...bySeats.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([seats, items]) => {
      const byLimit = new Map<string, TableSummary[]>();
      for (const table of items) {
        const key = `${table.smallBlind}/${table.bigBlind}`;
        const list = byLimit.get(key) ?? [];
        list.push(table);
        byLimit.set(key, list);
      }
      return {
        title: seatsTitle(seats),
        seats,
        limits: [...byLimit.entries()].map(([title, list]) => ({ title, tables: list })),
      };
    });
}

/** Модальное окно закупки: от 25 до 150 больших блайндов. */
function BuyinModal({
  table,
  balance,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  table: TableSummary;
  balance: number | null;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (amount: number) => void;
}): React.JSX.Element {
  const min = table.bigBlind * MIN_BB;
  const max = table.bigBlind * MAX_BB;
  const [amount, setAmount] = useState(String(table.bigBlind * 100));

  const numeric = Number(amount) || 0;
  const valid = numeric >= min && numeric <= max && (balance === null || numeric <= balance);
  const bb = table.bigBlind > 0 ? Math.round(numeric / table.bigBlind) : 0;

  return (
    <div className="buyin-overlay" role="dialog" aria-modal="true" aria-label="Закупка за стол">
      <div className="buyin-modal">
        <h2 className="buyin-title">{table.name}</h2>
        <p className="buyin-sub">
          {table.smallBlind}/{table.bigBlind} · {table.seated}/{table.maxSeats} мест
        </p>

        <label className="brutal-field">
          <span>Закупка, фишек</span>
          <input
            className="brutal-input"
            inputMode="numeric"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/\D/g, ''))}
          />
        </label>

        <div className="buyin-presets">
          {[MIN_BB, 50, 75, 100, MAX_BB].map((preset) => {
            const value = table.bigBlind * preset;
            return (
              <button
                key={preset}
                type="button"
                className={numeric === value ? 'buyin-preset is-active' : 'buyin-preset'}
                onClick={() => setAmount(String(value))}
              >
                {preset} ББ
              </button>
            );
          })}
        </div>

        <p className="buyin-hint">
          Допустимо {formatChips(min)}–{formatChips(max)} фишек · это {MIN_BB}–{MAX_BB} ББ
          {bb > 0 ? ` · выбрано ${bb} ББ` : ''}
        </p>
        {balance !== null && <p className="buyin-hint is-dim">На балансе {formatChips(balance)} фишек</p>}
        {balance !== null && numeric > balance && (
          <p className="buyin-error">Недостаточно фишек для такой закупки</p>
        )}
        {error && <p className="buyin-error">{error}</p>}

        <div className="buyin-actions">
          <button type="button" className="brutal-button" onClick={onCancel}>
            Отмена
          </button>
          <button
            type="button"
            className="brutal-button is-primary"
            disabled={busy || !valid}
            onClick={() => onConfirm(numeric)}
          >
            Сесть за стол
          </button>
        </div>
      </div>
    </div>
  );
}

/** Кэш-лобби: столы по числу мест и лимитам, закупка в модальном окне. */
export function LobbyScreen({ user, onEnter, onOpenPublic }: LobbyScreenProps): React.JSX.Element {
  const [tables, setTables] = useState<TableSummary[] | null>(null);
  const [myTables, setMyTables] = useState<MyTableSummary[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [buyinFor, setBuyinFor] = useState<TableSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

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

  async function sit(amount: number): Promise<void> {
    if (!buyinFor) return;
    setBusy(true);
    setModalError(null);
    try {
      await api.sit(buyinFor.id, amount);
      const tableId = buyinFor.id;
      setBuyinFor(null);
      onEnter(tableId);
    } catch (cause) {
      setModalError(cause instanceof Error ? cause.message : 'Не удалось сесть за стол');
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
            <button
              type="button"
              className="profile-nickname"
              onClick={() => onOpenPublic(user.nickname)}
            >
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
        <p className="brutal-note is-error" role="alert">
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
          {group.limits.map((limit) => (
            <div key={limit.title} className="lobby-limit">
              <p className="lobby-limit-title">Блайнды {limit.title}</p>
              {limit.tables.map((table) => (
                <div key={table.id} className="flat-card table-row">
                  <span className="table-row-main">
                    <span className="table-row-name">{table.name}</span>
                    <span className="table-row-meta table-row-seats">
                      <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                        <path
                          d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 20v-1.5C2 16 4.7 14 9 14s7 2 7 4.5V20H2Zm14.5-5.3c2.7.4 5.5 2 5.5 4.3V20h-4v-1.5c0-1.4-.6-2.7-1.5-3.8Z"
                          fill="currentColor"
                        />
                      </svg>
                      {table.seated}/{table.maxSeats}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-call table-row-action"
                    disabled={table.seated >= table.maxSeats}
                    onClick={() => {
                      setModalError(null);
                      setBuyinFor(table);
                    }}
                  >
                    {table.seated >= table.maxSeats ? 'Полный' : 'Сесть'}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}

      {tables && tables.length === 0 && (
        <p className="brutal-text is-dim">Столов пока нет — их создаёт администратор.</p>
      )}

      {buyinFor && (
        <BuyinModal
          table={buyinFor}
          balance={balance}
          busy={busy}
          error={modalError}
          onCancel={() => setBuyinFor(null)}
          onConfirm={(amount) => void sit(amount)}
        />
      )}
    </main>
  );
}
