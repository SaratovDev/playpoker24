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
  onOpenHistory: () => void;
  onOpenAdmin: () => void;
  onOpenShop: () => void;
  onOpenPublic: (nickname: string) => void;
  onLogout: () => void;
}

const ROLE_LABEL: Record<string, string> = {
  player: 'Игрок',
  admin: 'Админ',
  super_admin: 'Супер-админ',
};

/** Пять стенок профиля. Уникальные появятся в магазине. */
export const BANNERS: ReadonlyArray<{ key: string; label: string; color: string }> = [
  { key: 'burgundy', label: 'Бордо', color: '#800000' },
  { key: 'crimson', label: 'Алый', color: '#c01010' },
  { key: 'emerald', label: 'Изумруд', color: '#0b6b3a' },
  { key: 'royal', label: 'Индиго', color: '#16307a' },
  { key: 'violet', label: 'Фиалка', color: '#4b0082' },
];

function bannerColor(key: string | undefined): string {
  return BANNERS.find((banner) => banner.key === key)?.color ?? BANNERS[0]!.color;
}

export function ProfileScreen({
  user,
  onOpenHistory,
  onOpenAdmin,
  onOpenShop,
  onOpenPublic,
  onLogout,
}: ProfileScreenProps): React.JSX.Element {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [tickets, setTickets] = useState<TicketSummary | null>(null);
  const [editing, setEditing] = useState(false);
  const [age, setAge] = useState('');
  const [about, setAbout] = useState('');
  const [banner, setBanner] = useState('burgundy');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [profileResponse, ticketsResponse] = await Promise.all([
        api.getProfile(user.nickname),
        api.getTickets().catch(() => null),
      ]);
      const data = profileResponse.profile;
      setProfile(data);
      setTickets(ticketsResponse);
      setAge(data.age ? String(data.age) : '');
      setAbout(data.about ?? '');
      setBanner(data.bannerColor || 'burgundy');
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
        bannerColor: banner,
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

  /** Стенка меняется сразу по клику: это же настройка профиля. */
  async function pickBanner(key: string): Promise<void> {
    setBanner(key);
    try {
      await api.updateProfile({ bannerColor: key });
      setProfile((current) => (current ? { ...current, bannerColor: key } : current));
    } catch {
      setError('Не удалось сменить стенку');
    }
  }

  const isStaff = user.role === 'admin' || user.role === 'super_admin';
  const wall = bannerColor(profile?.bannerColor ?? banner);

  return (
    <main className="page brutal-page">
      <section className="profile-wall" style={{ background: wall }}>
        <div className="profile-wall-avatar" aria-hidden="true">
          {user.nickname.slice(0, 1).toUpperCase()}
        </div>
        <div className="profile-wall-text">
          <button
            type="button"
            className="profile-wall-name"
            onClick={() => onOpenPublic(user.nickname)}
          >
            {user.nickname}
          </button>
          <span className="profile-wall-role">{ROLE_LABEL[profile?.role ?? user.role] ?? user.role}</span>
          <span className="profile-wall-meta">
            {profile?.age ? `${profile.age} · ` : ''}
            в клубе с {new Date(profile?.createdAt ?? Date.now()).toLocaleDateString('ru-RU')}
          </span>
        </div>
      </section>

      <div className="profile-stats">
        <div className="profile-stat">
          <span>Фишки</span>
          <strong>{formatChips(profile?.balance ?? 0)}</strong>
        </div>
        <div className="profile-stat">
          <span>Билеты</span>
          <strong>{tickets?.balance ?? 0}</strong>
        </div>
        <div className="profile-stat">
          <span>Раздачи</span>
          <strong>{profile?.stats.hands ?? 0}</strong>
        </div>
        <div className={profile && profile.stats.net >= 0 ? 'profile-stat is-profit' : 'profile-stat is-loss'}>
          <span>Профит</span>
          <strong>
            {profile ? `${profile.stats.net > 0 ? '+' : ''}${formatChips(profile.stats.net)}` : '—'}
          </strong>
        </div>
      </div>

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

      <div className="profile-actions">
        <button type="button" className="brutal-button" onClick={onOpenHistory}>
          История
        </button>
        <button type="button" className="brutal-button" onClick={onOpenShop}>
          Магазин
        </button>
        {isStaff && (
          <button type="button" className="brutal-button" onClick={onOpenAdmin}>
            Админка
          </button>
        )}
        <button type="button" className="brutal-button is-danger" onClick={onLogout}>
          Выйти
        </button>
      </div>

      <section className="brutal-block">
        <div className="brutal-block-head">
          <h3 className="brutal-block-sub">Стенка профиля</h3>
          <span className="brutal-hint">уникальные — в магазине</span>
        </div>
        <div className="banner-picker">
          {BANNERS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={banner === item.key ? 'banner-swatch is-active' : 'banner-swatch'}
              style={{ background: item.color }}
              aria-label={item.label}
              title={item.label}
              onClick={() => void pickBanner(item.key)}
            />
          ))}
        </div>
      </section>

      <section className="brutal-block">
        <div className="brutal-block-head">
          <h3 className="brutal-block-sub">О себе</h3>
          <button type="button" className="brutal-link" onClick={() => setEditing(!editing)}>
            {editing ? 'Отмена' : 'Редактировать'}
          </button>
        </div>

        {!editing && (
          <>
            <p className="brutal-text">{profile?.about ? profile.about : 'Пока пусто.'}</p>
            {profile?.age && <p className="brutal-text is-dim">Возраст: {profile.age}</p>}
          </>
        )}

        {editing && (
          <div className="profile-edit">
            <label className="brutal-field">
              <span>Возраст</span>
              <input
                className="brutal-input"
                inputMode="numeric"
                placeholder="необязательно"
                value={age}
                onChange={(event) => setAge(event.target.value)}
              />
            </label>
            <label className="brutal-field">
              <span>О себе</span>
              <textarea
                className="brutal-input profile-about"
                rows={4}
                maxLength={400}
                placeholder="Пара слов о себе"
                value={about}
                onChange={(event) => setAbout(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="brutal-button is-primary"
              disabled={busy}
              onClick={() => void save()}
            >
              Сохранить
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
