import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type PublicProfile,
  type PublicUser,
  type TicketSummary,
} from './api';
import { formatChips } from './format';
import { isIosWithoutInstall } from './InstallPrompt';
import { AchievementGallery } from './AchievementGallery';
import { isSoundEnabled, playSound, setSoundEnabled, setSoundVolume, soundVolume } from './sound';
import {
  availableBanners,
  ProfileStats,
  ROLE_LABEL,
  WinrateRing,
  ageLabel,
  bannerColor,
} from './profile-shared';

const STATUS_PRESETS = ['Лимпую с 72', 'Играю по дисциплине', 'Агрессивный подход'] as const;

interface ProfileScreenProps {
  user: PublicUser;
  onOpenHistory: () => void;
  onOpenAdmin: () => void;
  onOpenShop: () => void;
  onOpenPublic: (nickname: string) => void;
  onLogout: () => void;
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
  const [newNickname, setNewNickname] = useState('');
  const [statusDraft, setStatusDraft] = useState('');
  const [statusColorDraft, setStatusColorDraft] = useState('#4c9aff');
  const [soundOn, setSoundOn] = useState(isSoundEnabled());
  const [soundLevel, setSoundLevel] = useState(Math.round(soundVolume() * 100));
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
      setStatusDraft(data.statusText ?? '');
      setStatusColorDraft(data.statusColor ?? '#4c9aff');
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
      // Смена ника — отдельная операция со своей проверкой на сервере.
      if (newNickname.trim()) {
        await api.changeNickname(newNickname.trim());
        setNewNickname('');
      }

      await api.updateProfile({
        age: age.trim() ? Number(age) : null,
        about: about.trim() ? about.trim() : null,
        bannerColor: banner,
      });

      // Статус сохраняем только если он куплен и изменился.
      if (
        profile?.statusKind &&
        statusDraft.trim() !== (profile.statusText ?? '')
      ) {
        await api.setStatus(statusDraft.trim(), statusColorDraft);
      }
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
      <section
        className={
          (profile?.role ?? user.role) === 'super_admin'
            ? 'profile-wall is-deathstar'
            : 'profile-wall'
        }
        style={{ background: wall }}
      >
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
            {(profile?.verificationStatus ?? user.verificationStatus) === 'verified' && (
              <span className="verified-badge" title="Аккаунт подтверждён">
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                  <circle cx="12" cy="12" r="10" fill="currentColor" />
                  <path d="M7 12.4l3.2 3.2L17 8.8" fill="none" stroke="#000" strokeWidth="2.4" />
                </svg>
              </span>
            )}
          </button>
          <span
            className="profile-wall-role"
            style={profile?.statusColor ? { color: profile.statusColor } : undefined}
          >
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
            {profile?.statusText
              ? profile.statusText
              : (profile?.role ?? user.role) === 'super_admin'
                ? 'Звезда Смерти'
                : (ROLE_LABEL[profile?.role ?? user.role] ?? user.role)}
          </span>
          <span className="profile-wall-meta">{ageLabel(profile?.age, profile?.createdAt)}</span>
          {profile?.goldChipNo && (
            <span className="profile-trophy is-gold" title="Золотая фишка">
              <span>№{profile.goldChipNo}</span>
            </span>
          )}
          {profile?.trophy && (
            <span className="profile-trophy" title="Коллекционная фишка">
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
                <circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M12 6.5v11M6.5 12h11" stroke="currentColor" strokeWidth="1" opacity="0.4" />
              </svg>
              <span>MONSTER</span>
            </span>
          )}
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

      <section className="brutal-block profile-about-block">
        <div className="brutal-block-head">
          <h3 className="brutal-block-sub">О себе</h3>
          {!editing && (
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
          )}
        </div>

        {editing ? (
          <div className="profile-edit">
            {(profile?.nicknameCredits ?? 0) > 0 && (
              <label className="brutal-field">
                <span>Новый ник (куплена смена: {profile?.nicknameCredits})</span>
                <input
                  className="brutal-input"
                  placeholder="оставьте пустым, чтобы не менять"
                  value={newNickname}
                  onChange={(event) => setNewNickname(event.target.value)}
                />
              </label>
            )}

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
              <span>Описание профиля</span>
              <textarea
                className="brutal-input profile-about"
                rows={4}
                maxLength={400}
                placeholder="Пара слов о себе"
                value={about}
                onChange={(event) => setAbout(event.target.value)}
              />
            </label>
            <div className="brutal-field">
              <span>Стенка профиля</span>
              <div className="banner-picker">
                {availableBanners(profile?.bannerUnlocks).map((item) => (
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
              <span className="brutal-hint">уникальные стенки — в магазине</span>
            </div>

            {profile?.statusKind === 'custom' && (
              <label className="brutal-field">
                <span>Статус (до 40 символов)</span>
                <input
                  className="brutal-input"
                  maxLength={40}
                  placeholder="Игрок"
                  value={statusDraft}
                  onChange={(event) => setStatusDraft(event.target.value)}
                />
                <span className="brutal-hint">{statusDraft.length}/40</span>
                <div className="status-colors">
                  {['#ff2a2a', '#41ba41', '#ff7500', '#4c9aff', '#e9d3a0'].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={
                        statusColorDraft === value
                          ? 'status-color is-active'
                          : 'status-color'
                      }
                      style={{ background: value }}
                      aria-label={`Цвет ${value}`}
                      onClick={() => setStatusColorDraft(value)}
                    />
                  ))}
                </div>
              </label>
            )}

            {profile?.statusKind === 'preset' && (
              <div className="brutal-field">
                <span>Готовый статус</span>
                <div className="banner-picker">
                  {STATUS_PRESETS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={statusDraft === value ? 'status-chip is-active' : 'status-chip'}
                      onClick={() => setStatusDraft(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!profile?.statusKind && (
              <p className="brutal-hint">Статус вместо «Игрок» покупается в магазине</p>
            )}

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
        ) : (
          <p className="brutal-text">
            {hasAbout ? profile?.about : 'Не заполнено. Добавьте пару слов о себе.'}
          </p>
        )}
      </section>

      <section className="brutal-block">
        <div className="brutal-block-head">
          <h3 className="brutal-block-sub">Коллекция</h3>
          <span className="brutal-hint">{profile?.collectibles?.length ?? 0} шт.</span>
        </div>
        {(profile?.collectibles?.length ?? 0) === 0 ? (
          <p className="brutal-text is-dim">
            Пока пусто. Коллекционные фишки с номерами — в магазине.
          </p>
        ) : (
          <div className="collectibles-grid">
            {(profile?.collectibles ?? []).map((chip) => (
              <div key={chip.itemId} className="collectible-chip">
                <span className="collectible-serial">№{chip.serial ?? '—'}</span>
                <span className="collectible-title">{chip.title}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="brutal-block">
        <div className="brutal-block-head">
          <h3 className="brutal-block-sub">Винрейт</h3>
          <button type="button" className="brutal-link" onClick={onOpenHistory}>
            История →
          </button>
        </div>
        <WinrateRing
          hands={profile?.stats.hands ?? 0}
          wins={profile?.stats.wins ?? 0}
        />
      </section>

      <ProfileStats
        balance={profile?.balance ?? 0}
        tickets={tickets?.balance ?? 0}
        hands={profile?.stats.hands ?? 0}
        net={profile?.stats.net ?? 0}
      />

      <section className="brutal-block">
        <AchievementGallery achievements={profile?.achievements ?? []} />
      </section>

      {isIosWithoutInstall() && (
        <section className="brutal-block">
          <h3 className="brutal-block-sub">Приложение на iPhone</h3>
          <p className="brutal-text is-dim">
            Поделиться → «На экран „Домой“». Клуб откроется без адресной строки,
            как обычное приложение.
          </p>
        </section>
      )}

      <section className="brutal-block">
        <div className="brutal-block-head">
          <h3 className="brutal-block-sub">Звук</h3>
          <button
            type="button"
            className="brutal-link"
            onClick={() => {
              const next = !soundOn;
              setSoundOn(next);
              setSoundEnabled(next);
              if (next) playSound('chip-bet');
            }}
          >
            {soundOn ? 'Включён' : 'Выключен'}
          </button>
        </div>
        <label className="sound-slider">
          <span className="sound-slider-label">Громкость</span>
          <input
            type="range"
            min="0"
            max="100"
            value={soundLevel}
            onChange={(event) => {
              const value = Number(event.target.value);
              setSoundLevel(value);
              setSoundVolume(value / 100);
            }}
            onMouseUp={() => playSound('chip-bet')}
            onTouchEnd={() => playSound('chip-bet')}
          />
          <span className="sound-slider-value">{soundLevel}%</span>
        </label>
      </section>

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


      

      <button type="button" className="brutal-button profile-logout" onClick={onLogout}>
        Выйти из профиля
      </button>
    </main>
  );
}
