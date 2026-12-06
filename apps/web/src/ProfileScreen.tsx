import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type PublicProfile,
  type PublicUser,
  type TicketSummary,
} from './api';
import { formatChips } from './format';

interface ProfileScreenProps {
  user: PublicUser;
  onOpenShop: () => void;
  onOpenHistory: () => void;
  onOpenAdmin: () => void;
  onOpenPublic: (nickname: string) => void;
  onLogout: () => void;
}

const ROLE_LABEL: Record<string, string> = {
  player: 'Игрок',
  admin: 'Админ',
  super_admin: 'Супер-админ',
};

/**
 * Свой профиль: баланс, билеты, статистика и правка «о себе».
 * Экономика и билеты живут здесь, а не в главном экране.
 */
export function ProfileScreen({
  user,
  onOpenShop,
  onOpenHistory,
  onOpenAdmin,
  onOpenPublic,
  onLogout,
}: ProfileScreenProps): React.JSX.Element {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [tickets, setTickets] = useState<TicketSummary | null>(null);
  const [editing, setEditing] = useState(false);
  const [age, setAge] = useState('');
  const [about, setAbout] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [profileResponse, ticketsResponse] = await Promise.all([
        api.getProfile(user.nickname),
        api.getTickets().catch(() => null),
      ]);
      setProfile(profileResponse.profile);
      setTickets(ticketsResponse);
      setAge(profileResponse.profile.age ? String(profileResponse.profile.age) : '');
      setAbout(profileResponse.profile.about ?? '');
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить профиль');
    }
  }, [user.nickname]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateProfile({
        age: age.trim() ? Number(age) : null,
        about: about.trim() ? about.trim() : null,
      });
      setNotice('Профиль сохранён');
      setEditing(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не сохранилось');
    } finally {
      setBusy(false);
    }
  }

  const isStaff = user.role === 'admin' || user.role === 'super_admin';

  return (
    <main className="page tab-page">
      <header className="tab-header">
        <h1 className="tab-title">Профиль</h1>
        <p className="tab-sub">{ROLE_LABEL[profile?.role ?? user.role] ?? user.role}</p>
      </header>

      <section className="flat-card profile-head">
        <div className="profile-avatar" aria-hidden="true">
          {user.nickname.slice(0, 1).toUpperCase()}
        </div>
        <div className="profile-head-text">
          <button
            type="button"
            className="profile-nickname"
            onClick={() => onOpenPublic(user.nickname)}
          >
            {user.nickname}
          </button>
          <p className="profile-meta">
            {profile?.age ? `${profile.age} лет · ` : ''}
            в клубе с {new Date(profile?.createdAt ?? Date.now()).toLocaleDateString('ru-RU')}
          </p>
        </div>
      </section>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="form-note" role="status">
          {notice}
        </p>
      )}

      <section className="profile-metrics">
        <div className="flat-card metric">
          <p className="metric-label">Баланс</p>
          <p className="metric-value">{formatChips(profile?.balance ?? 0)}</p>
        </div>
        <div className="flat-card metric">
          <p className="metric-label">Раздач</p>
          <p className="metric-value">{profile?.stats.hands ?? 0}</p>
        </div>
        <div className="flat-card metric">
          <p className="metric-label">Итог</p>
          <p className={profile && profile.stats.net >= 0 ? 'metric-value is-up' : 'metric-value is-down'}>
            {profile ? `${profile.stats.net > 0 ? '+' : ''}${formatChips(profile.stats.net)}` : '—'}
          </p>
        </div>
      </section>

      <button type="button" className="flat-card profile-row" onClick={onOpenShop}>
        <span className="profile-row-text">
          <span className="profile-row-title">Магазин недели</span>
          <span className="profile-row-sub">
            {tickets ? `${tickets.balance} билетов · ещё ${tickets.toNext} раздач до билета` : 'Билеты за активность'}
          </span>
        </span>
        <span className="profile-row-arrow" aria-hidden="true">›</span>
      </button>

      <button type="button" className="flat-card profile-row" onClick={onOpenHistory}>
        <span className="profile-row-text">
          <span className="profile-row-title">История рук</span>
          <span className="profile-row-sub">Раздачи, банки и результат</span>
        </span>
        <span className="profile-row-arrow" aria-hidden="true">›</span>
      </button>

      {isStaff && (
        <button type="button" className="flat-card profile-row" onClick={onOpenAdmin}>
          <span className="profile-row-text">
            <span className="profile-row-title">Админка</span>
            <span className="profile-row-sub">Игроки, рейк, турниры, аудит</span>
          </span>
          <span className="profile-row-arrow" aria-hidden="true">›</span>
        </button>
      )}

      <section className="flat-card">
        <div className="flat-card-head">
          <h3 className="flat-card-title">О себе</h3>
          <button type="button" className="link-button" onClick={() => setEditing(!editing)}>
            {editing ? 'Отмена' : 'Редактировать'}
          </button>
        </div>

        {!editing && (
          <>
            <p className="flat-text">
              {profile?.about ? profile.about : 'Пока ничего не написано.'}
            </p>
            {profile?.age && <p className="flat-text muted">Возраст: {profile.age}</p>}
          </>
        )}

        {editing && (
          <div className="profile-edit">
            <label className="field">
              <span className="field-label">Возраст</span>
              <input
                className="input"
                inputMode="numeric"
                placeholder="необязательно"
                value={age}
                onChange={(event) => setAge(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">О себе</span>
              <textarea
                className="input profile-about"
                rows={4}
                maxLength={400}
                placeholder="Пара слов о себе"
                value={about}
                onChange={(event) => setAbout(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn btn-call admin-wide"
              disabled={busy}
              onClick={() => void save()}
            >
              Сохранить
            </button>
          </div>
        )}
      </section>

      <button type="button" className="flat-card profile-row profile-logout" onClick={onLogout}>
        <span className="profile-row-text">
          <span className="profile-row-title">Выйти</span>
          <span className="profile-row-sub">Завершить сессию на этом устройстве</span>
        </span>
      </button>
    </main>
  );
}
