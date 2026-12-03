import { useCallback, useEffect, useState } from 'react';
import { api, type LedgerEntry, type PublicUser, type Wallet } from './api';
import { Cashier } from './Cashier';
import {
  formatChips,
  formatDate,
  formatDateTime,
  formatSigned,
  REASON_LABEL,
  ROLE_LABEL,
  VERIFICATION_LABEL,
} from './format';

interface HomeScreenProps {
  user: PublicUser;
  onLogout: () => void;
}

export function HomeScreen({ user, onLogout }: HomeScreenProps): React.JSX.Element {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const isStaff = user.role === 'admin' || user.role === 'super_admin';

  const load = useCallback(async (): Promise<void> => {
    try {
      const [walletResponse, ledgerResponse] = await Promise.all([
        api.getWallet(),
        api.getLedger(),
      ]);
      setWallet(walletResponse.wallet);
      setEntries(ledgerResponse.entries);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить кошелёк');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function logout(): Promise<void> {
    setLoggingOut(true);
    try {
      await api.logout();
    } finally {
      onLogout();
    }
  }

  return (
    <main className="page">
      <header className="header header-row">
        <div>
          <h1 className="nickname">{user.nickname}</h1>
          <p className="subtitle">{ROLE_LABEL[user.role] ?? user.role}</p>
        </div>
        <button type="button" className="link-button" onClick={() => void logout()} disabled={loggingOut}>
          Выйти
        </button>
      </header>

      <section className="balance-card">
        <span className="balance-label">Баланс</span>
        <span className="balance-value">
          {wallet ? formatChips(wallet.balance) : '—'}
          <span className="balance-unit">фишек</span>
        </span>
        {user.verificationStatus === 'unverified' && (
          <span className="balance-hint">
            Купите фишки в кассе клуба — после этого профиль подтвердят
          </span>
        )}
      </section>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}

      {isStaff && <Cashier onChanged={() => void load()} />}

      <section className="card">
        <h2 className="card-title">История операций</h2>

        {entries === null && <p className="muted small">Загрузка…</p>}

        {entries !== null && entries.length === 0 && (
          <p className="muted small">
            Пока пусто. Купите фишки в кассе клуба — операция появится здесь.
          </p>
        )}

        {entries !== null && entries.length > 0 && (
          <ul className="ledger">
            {entries.map((entry) => (
              <li key={entry.id} className="ledger-row">
                <div className="ledger-main">
                  <span className="ledger-reason">
                    {REASON_LABEL[entry.reason] ?? entry.reason}
                  </span>
                  <span className="ledger-meta">
                    {formatDateTime(entry.createdAt)}
                    {entry.note ? ` · ${entry.note}` : ''}
                  </span>
                </div>
                <span className={entry.delta > 0 ? 'ledger-delta is-plus' : 'ledger-delta is-minus'}>
                  {formatSigned(entry.delta)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">Профиль</h2>
        <ul className="rows">
          <li className="row">
            <span className="label">Верификация</span>
            <span className={user.verificationStatus === 'verified' ? 'value good' : 'value muted-value'}>
              {VERIFICATION_LABEL[user.verificationStatus] ?? user.verificationStatus}
            </span>
          </li>
          <li className="row">
            <span className="label">В клубе с</span>
            <span className="value">{formatDate(user.createdAt)}</span>
          </li>
        </ul>
      </section>
    </main>
  );
}
