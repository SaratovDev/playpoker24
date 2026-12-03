import { useState } from 'react';
import { api, type AdminUser } from './api';
import { formatChips, VERIFICATION_LABEL } from './format';

interface CashierProps {
  onChanged: () => void;
}

type Message = { kind: 'ok' | 'error'; text: string } | null;

export function Cashier({ onChanged }: CashierProps): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AdminUser[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  async function search(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || searching) return;

    setSearching(true);
    setMessage(null);
    try {
      const { users } = await api.searchUsers(trimmed);
      setResults(users);
      if (users.length === 0) {
        setMessage({ kind: 'error', text: 'Никого не нашли. Проверьте написание ника.' });
      }
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Ошибка поиска' });
    } finally {
      setSearching(false);
    }
  }

  async function move(kind: 'credit' | 'debit'): Promise<void> {
    if (!selected || busy) return;

    const value = Number(amount.replace(/\s/g, '').replace(',', '.'));
    if (!Number.isInteger(value) || value <= 0) {
      setMessage({ kind: 'error', text: 'Сумма — целое число фишек больше нуля' });
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const response =
        kind === 'credit'
          ? await api.credit({ userId: selected.id, amount: value, note: note.trim() || undefined })
          : await api.debit({ userId: selected.id, amount: value, note: note.trim() || undefined });

      setMessage({
        kind: 'ok',
        text: `${kind === 'credit' ? 'Начислено' : 'Списано'} ${formatChips(value)} · баланс ${formatChips(
          response.wallet.balance,
        )}`,
      });

      setSelected({ ...selected, balance: response.wallet.balance });
      setResults((current) =>
        current
          ? current.map((row) =>
              row.id === selected.id ? { ...row, balance: response.wallet.balance } : row,
            )
          : current,
      );
      setAmount('');
      setNote('');
      onChanged();
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'Не получилось' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2 className="card-title">Касса</h2>

      <form className="search" onSubmit={(event) => void search(event)}>
        <input
          className="input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Никнейм игрока"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          aria-label="Поиск игрока по никнейму"
        />
        <button type="submit" className="icon-button" disabled={searching} aria-label="Найти">
          {searching ? '…' : 'Найти'}
        </button>
      </form>

      {results && results.length > 0 && (
        <ul className="user-list">
          {results.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className={selected?.id === row.id ? 'user-row is-selected' : 'user-row'}
                onClick={() => {
                  setSelected(row);
                  setMessage(null);
                }}
              >
                <span className="user-name">{row.nickname}</span>
                <span className="user-meta">
                  {VERIFICATION_LABEL[row.verificationStatus] ?? row.verificationStatus} ·{' '}
                  {formatChips(row.balance)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {selected && (
        <div className="cashier-form">
          <div className="selected-head">
            <span className="selected-name">{selected.nickname}</span>
            <span className="muted small">{formatChips(selected.balance)} фишек</span>
          </div>

          <label className="field">
            <span className="field-label">Сумма, фишки</span>
            <input
              className="input"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder="10 000"
              aria-label="Сумма в фишках"
            />
          </label>

          <label className="field">
            <span className="field-label">Комментарий (виден в журнале)</span>
            <input
              className="input"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="покупка: 10 000 за 1 000 ₽"
              maxLength={200}
            />
          </label>

          <div className="button-row">
            <button
              type="button"
              className="primary"
              onClick={() => void move('credit')}
              disabled={busy}
            >
              Начислить
            </button>
            <button
              type="button"
              className="ghost"
              onClick={() => void move('debit')}
              disabled={busy}
            >
              Списать
            </button>
          </div>
        </div>
      )}

      {message && (
        <p className={message.kind === 'ok' ? 'form-note ok' : 'form-note error'} role="status">
          {message.text}
        </p>
      )}
    </section>
  );
}
