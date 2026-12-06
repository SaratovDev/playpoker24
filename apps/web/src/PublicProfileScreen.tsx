import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type EconomyEntry,
  type ProfileHand,
  type PublicProfile,
} from './api';
import { formatChips } from './format';

interface PublicProfileScreenProps {
  nickname: string;
  onBack: () => void;
  onEditSelf: () => void;
}

const ROLE_LABEL: Record<string, string> = {
  player: 'Игрок',
  admin: 'Админ',
  dealer: 'Дилер клуба',
  super_admin: 'Супер-админ',
};

const REASON_LABEL: Record<string, string> = {
  club_purchase: 'покупка фишек',
  buyin: 'вход за стол',
  cashout: 'выход из-за стола',
  tournament_entry: 'бай-ин турнира',
  tournament_prize: 'приз турнира',
  rake: 'рейк',
  admin_adjustment: 'корректировка',
};

/**
 * Публичный профиль `/@ник`: баланс, краткая информация, последние руки.
 * История экономики видна только админам — сервер тоже это проверяет.
 */
export function PublicProfileScreen({
  nickname,
  onBack,
  onEditSelf,
}: PublicProfileScreenProps): React.JSX.Element {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [hands, setHands] = useState<ProfileHand[]>([]);
  const [ledger, setLedger] = useState<EconomyEntry[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const profileResponse = await api.getProfile(nickname);
      setProfile(profileResponse.profile);

      const handsResponse = await api.getProfileHands(nickname, 15).catch(() => ({ hands: [] }));
      setHands(handsResponse.hands);

      if (profileResponse.profile.canSeeEconomy) {
        const ledgerResponse = await api
          .getProfileLedger(nickname)
          .catch(() => ({ entries: [] as EconomyEntry[] }));
        setLedger(ledgerResponse.entries);
      }
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Профиль недоступен');
    }
  }, [nickname]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="page tab-page">
      <header className="tab-header">
        <button type="button" className="link-button tab-back" onClick={onBack}>
          ← Назад
        </button>
        <h1 className="tab-title">{profile?.nickname ?? nickname}</h1>
        <p className="tab-sub">
          {profile ? ROLE_LABEL[profile.role] ?? profile.role : 'Загрузка…'}
        </p>
      </header>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}

      {profile && (
        <>
          <section className="flat-card profile-head">
            <div className="profile-avatar" aria-hidden="true">
              {profile.nickname.slice(0, 1).toUpperCase()}
            </div>
            <div className="profile-head-text">
              <p className="profile-nickname-static">{profile.nickname}</p>
              <p className="profile-meta">
                {profile.age ? `${profile.age} лет · ` : ''}
                в клубе с {new Date(profile.createdAt).toLocaleDateString('ru-RU')}
              </p>
            </div>
            {profile.isSelf && (
              <button type="button" className="link-button" onClick={onEditSelf}>
                Редактировать
              </button>
            )}
          </section>

          <section className="profile-metrics">
            <div className="flat-card metric">
              <span className="metric-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
                  <circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
              </span>
              <p className="metric-label">Баланс</p>
              <p className="metric-value">{formatChips(profile.balance)}</p>
            </div>
            <div className="flat-card metric">
              <span className="metric-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <rect x="3" y="6" width="10" height="14" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" transform="rotate(-8 8 13)" />
                  <rect x="11" y="4" width="10" height="14" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" transform="rotate(8 16 11)" />
                </svg>
              </span>
              <p className="metric-label">Раздач</p>
              <p className="metric-value">{profile.stats.hands}</p>
            </div>
            <div className="flat-card metric">
              <span className="metric-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path
                    d="M4 17l5-6 4 3 6-8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="square"
                  />
                  <path d="M15 4h4v4" fill="none" stroke="currentColor" strokeWidth="2" />
                </svg>
              </span>
              <p className="metric-label">{profile.stats.net >= 0 ? 'Профит' : 'Минус'}</p>
              <p className={profile.stats.net >= 0 ? 'metric-value is-up' : 'metric-value is-down'}>
                {profile.stats.net > 0 ? '+' : ''}
                {formatChips(profile.stats.net)}
              </p>
            </div>
            <div className="flat-card metric">
              <span className="metric-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path
                    d="M3 9h18v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9Z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  />
                  <path d="M8 9V6a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" strokeWidth="2" />
                  <path d="M12 12.5v4M10 14.5h4" stroke="currentColor" strokeWidth="1.6" />
                </svg>
              </span>
              <p className="metric-label">Билеты</p>
              <p className="metric-value">{profile.tickets ?? 0}</p>
            </div>
          </section>

          {profile.about && (
            <section className="flat-card">
              <h3 className="flat-card-title">О себе</h3>
              <p className="flat-text">{profile.about}</p>
            </section>
          )}

          <section className="flat-card">
            <h3 className="flat-card-title">Последние руки</h3>
            {hands.length === 0 && <p className="flat-text muted">Пока нет сыгранных рук.</p>}
            <ul className="public-hands">
              {hands.map((hand) => (
                <li key={hand.id} className="public-hand">
                  <span className="public-hand-main">
                    <span className="public-hand-table">{hand.tableName}</span>
                    <span className="public-hand-meta">
                      раздача №{hand.handNumber} · банк {formatChips(hand.pot)}
                    </span>
                  </span>
                  <span className={hand.net >= 0 ? 'public-hand-net is-up' : 'public-hand-net is-down'}>
                    {hand.net > 0 ? '+' : ''}
                    {formatChips(hand.net)}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          {profile.canSeeEconomy && (
            <section className="flat-card">
              <h3 className="flat-card-title">Движение средств · только для админов</h3>
              {ledger.length === 0 && <p className="flat-text muted">Операций нет.</p>}
              <ul className="public-hands">
                {ledger.map((entry) => (
                  <li key={entry.id} className="public-hand">
                    <span className="public-hand-main">
                      <span className="public-hand-table">
                        {REASON_LABEL[entry.reason] ?? entry.reason}
                      </span>
                      <span className="public-hand-meta">
                        {new Date(entry.createdAt).toLocaleString('ru-RU')}
                        {entry.note ? ` · ${entry.note}` : ''}
                      </span>
                    </span>
                    <span className={entry.amount >= 0 ? 'public-hand-net is-up' : 'public-hand-net is-down'}>
                      {entry.amount > 0 ? '+' : ''}
                      {formatChips(entry.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
