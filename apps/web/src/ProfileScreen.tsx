import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type PublicProfile,
  type PublicUser,
  type TicketSummary,
} from './api';
import { formatChips, plural } from './format';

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
  dealer: 'Дилер клуба',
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

/** «29 лет, в клубе 412 дней» — возраст и точное число дней в клубе. */
function ageLabel(age: number | null | undefined, createdAt: string | undefined): string {
  const parts: string[] = [];
  if (age) parts.push(`${age} ${plural(age, ['год', 'года', 'лет'])}`);

  if (createdAt) {
    const days = Math.max(
      0,
      Math.floor((Date.now() - new Date(createdAt).getTime()) / (24 * 60 * 60 * 1000)),
    );
    parts.push(`в клубе ${days} ${plural(days, ['день', 'дня', 'дней'])}`);
  }

  return parts.join(', ');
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
  const profit = profile?.stats.net ?? 0;
  const hasAbout = Boolean(profile?.about);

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
          <span className="profile-wall-role">
            {(profile?.role ?? user.role) === 'dealer' && (
              <span className="dealer-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="14" height="14">
                  <path
                    d="M12 2c2.5 3.2 5 6.2 5 9.4A5 5 0 0 1 7 11.4C7 8.2 9.5 5.2 12 2Z"
                    fill="currentColor"
                  />
                  <path d="M11 13h2l1.2 8h-4.4L11 13Z" fill="currentColor" />
                </svg>
              </span>
            )}
            {ROLE_LABEL[profile?.role ?? user.role] ?? user.role}
          </span>
          <span className="profile-wall-meta">{ageLabel(profile?.age, profile?.createdAt)}</span>
        </div>
      </section>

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

      {/* О себе — сразу под стенкой; на своей странице блок виден всегда. */}
      {!editing && (
        <section className="brutal-block profile-about-block">
          <div className="brutal-block-head">
            <h3 className="brutal-block-sub">О себе</h3>
            <button type="button" className="brutal-link edit-link" onClick={() => setEditing(true)}>
              <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                <path
                  d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Zm8.4 3.5c0-.5-.05-1-.14-1.45l1.75-1.3-1.9-3.3-2.1.8a7.7 7.7 0 0 0-2.5-1.45L14.9 3h-3.8l-.6 2.3a7.7 7.7 0 0 0-2.5 1.45l-2.1-.8-1.9 3.3 1.75 1.3a7.6 7.6 0 0 0 0 2.9L3.9 14.8l1.9 3.3 2.1-.8a7.7 7.7 0 0 0 2.5 1.45l.6 2.3h3.8l.6-2.3a7.7 7.7 0 0 0 2.5-1.45l2.1.8 1.9-3.3-1.75-1.3c.09-.45.14-.95.14-1.45Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
              </svg>
              Редактировать
            </button>
          </div>
          <p className="brutal-text">
            {hasAbout ? profile?.about : 'Не заполнено. Добавьте пару слов о себе.'}
          </p>
        </section>
      )}

      <div className="profile-stats">
        <div className="profile-stat">
          <span>
            <svg className="stat-icon" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7v10M9.5 9.5h4a1.6 1.6 0 0 1 0 3.2h-3a1.6 1.6 0 0 0 0 3.2h3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
            </svg>
            Фишки
          </span>
          <strong>{formatChips(profile?.balance ?? 0)}</strong>
        </div>
        <div className="profile-stat">
          <span>
            <svg className="stat-icon" viewBox="0 0 24 24" width="11" height="11" aria-hidden="true">
              <path d="M3 7h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4V7Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
              <path d="M11 7v10" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2" />
            </svg>
            Билеты
          </span>
          <strong>{tickets?.balance ?? 0}</strong>
        </div>
        <div className="profile-stat">
          <span>Сыграно раздач</span>
          <strong>{profile?.stats.hands ?? 0}</strong>
        </div>
        <div
          className={
            profit > 0
              ? 'profile-stat is-up'
              : profit < 0
                ? 'profile-stat is-down'
                : 'profile-stat'
          }
        >
          <span>Профит</span>
          <strong>
            {profile ? `${profit > 0 ? '+' : ''}${formatChips(profit)}` : '—'}
          </strong>
        </div>
      </div>

      <div className="profile-actions">
        <button type="button" className="brutal-button" onClick={onOpenHistory}>
          История
        </button>
        {isStaff && (
          <button type="button" className="brutal-button" onClick={onOpenAdmin}>
            Админка
          </button>
        )}
        
      </div>

      {editing && (
        <section className="brutal-block">
          <h3 className="brutal-block-sub">Редактировать профиль</h3>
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
            <div className="profile-edit-actions">
              <button
                type="button"
                className="brutal-button is-primary"
                disabled={busy}
                onClick={() => void save()}
              >
                Сохранить
              </button>
              <button type="button" className="brutal-button" onClick={() => setEditing(false)}>
                Отмена
              </button>
            </div>
          </div>
        </section>
      )}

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

      <button type="button" className="brutal-button profile-logout" onClick={onLogout}>
        Выйти из профиля
      </button>
    </main>
  );
}
