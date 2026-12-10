import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type MyTableSummary, type PublicUser, type TableSummary } from './api';
import { formatChips } from './format';
import { LiveStrip } from './LiveStrip';

interface LobbyScreenProps {
  user: PublicUser;
  onEnter: (tableId: string) => void;
  onOpenPublic: (nickname: string) => void;
}

/** Закупка — от 25 до 150 больших блайндов, как и на сервере. */
const MIN_BB = 25;
const MAX_BB = 150;

function BuyinModal({
  table,
  balance,
  fake,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  table: TableSummary;
  balance: number | null;
  /** Фейковые фишки: за ИИ-столом кошелёк не тратится. */
  fake?: boolean;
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
        {balance !== null && (
          <p className="buyin-hint is-dim">
            {fake ? 'Фейковый баланс: ' : 'На балансе '}
            {formatChips(balance)} фишек
          </p>
        )}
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
  const [botBalance, setBotBalance] = useState<number | null>(null);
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
    void api
      .getBotWallet()
      .then((response) => setBotBalance(response.wallet.balance))
      .catch(() => setBotBalance(null));
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);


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

      <LiveStrip />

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

      <section className="lobby-block">
        {tables?.map((table) => (
          <article key={table.id} className="table-row">
            <div className="table-card-info">
              <div className="table-card-head">
                <span className="table-card-name">{table.name}</span>
                <span className="table-card-kind">
                  {table.isBotTable ? 'ИИ · фейковые фишки' : table.maxSeats === 2 ? 'Heads-Up' : `${table.maxSeats}-max`}
                </span>
              </div>

              <span className="table-card-blinds">
                NL Blinds: {table.smallBlind}/{table.bigBlind}
              </span>

              <span className="table-card-seats">
                {table.seated}/{table.maxSeats} игроков
              </span>

              <div className="table-card-players">
                {table.players.length === 0 && (
                  <span className="table-card-empty">Стол свободен</span>
                )}
                {table.players.map((player) => (
                  <span key={player.userId} className="table-card-player">
                    <button
                      type="button"
                      className="table-card-nick"
                      onClick={() => onOpenPublic(player.nickname)}
                    >
                      {player.nickname}
                    </button>
                    {(player.role === 'admin' || player.role === 'super_admin') && (
                      <span className="role-badge is-admin">admin</span>
                    )}
                    {player.role === 'dealer' && <span className="role-badge is-dealer">dealer</span>}
                    <span className="table-card-stack">{formatChips(player.stack)}</span>
                  </span>
                ))}
              </div>
            </div>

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
          </article>
        ))}
      </section>
      {tables && tables.length === 0 && (
        <p className="brutal-text is-dim">Столов пока нет — их создаёт администратор.</p>
      )}

      {buyinFor && (
        <BuyinModal
          table={buyinFor}
          balance={buyinFor.isBotTable ? botBalance : balance}
          fake={buyinFor.isBotTable}
          busy={busy}
          error={modalError}
          onCancel={() => setBuyinFor(null)}
          onConfirm={(amount) => void sit(amount)}
        />
      )}
    </main>
  );
}
