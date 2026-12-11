import { useCallback, useEffect, useState } from 'react';
import {
  api,
  type EconomyEntry,
  type ProfileHand,
  type PublicProfile,
} from './api';
import { formatChips } from './format';
import { Medallion } from './AchievementGallery';
import {
  ProfileStats,
  ROLE_LABEL,
  WinrateRing,
  ageLabel,
  bannerColor,
} from './profile-shared';

interface PublicProfileScreenProps {
  nickname: string;
  onBack: () => void;
  onEditSelf: () => void;
}

const REASON_LABEL: Record<string, string> = {
  club_purchase: 'покупка фишек',
  buyin: 'вход за стол',
  cashout: 'выход из-за стола',
  tournament_entry: 'бай-ин турнира',
  tournament_prize: 'приз турнира',
  rake: 'рейк',
  admin_adjustment: 'корректировка',
  rating_prize: 'приз недели',
};

/**
 * Публичный профиль `/@ник`.
 *
 * Тот же вид, что у себя в профиле: стенка, числа, кольцо винрейта и руки.
 * Отличие одно — вместо редактирования истории экономики видит только админ,
 * и сервер это проверяет отдельно.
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить профиль');
    }
  }, [nickname]);

  useEffect(() => {
    void load();
  }, [load]);

  const wall = bannerColor(profile?.bannerColor);
  const role = profile?.role ?? 'player';
const statusLine = profile?.statusText ?? ROLE_LABEL[role] ?? role;

  return (
    <main className="page brutal-page">
      <header className="brutal-header">
        <button type="button" className="brutal-link" onClick={onBack}>
          ← Назад
        </button>
        <h1 className="brutal-title">Профиль</h1>
        <p className="brutal-sub">Статистика, винрейт и последние раздачи</p>
      </header>

      {error && (
        <p className="brutal-note is-error" role="alert">
          {error}
        </p>
      )}

      {profile && (
        <>
          <section className="profile-wall" style={{ background: wall }}>
            <div className="profile-wall-avatar" aria-hidden="true">
              {profile.nickname.slice(0, 1).toUpperCase()}
            </div>
            <div className="profile-wall-text">
              <span className="profile-wall-name is-static">{profile.nickname}</span>
              <span className="profile-wall-role">
                {role === 'dealer' && (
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
                {statusLine}
              </span>
              <span className="profile-wall-meta">
                {ageLabel(profile.age, profile.createdAt)}
              </span>
            </div>
            {profile.isSelf && (
              <button type="button" className="brutal-link edit-link" onClick={onEditSelf}>
                Редактировать
              </button>
            )}
          </section>

          <ProfileStats
            balance={profile.balance}
            tickets={profile.tickets ?? 0}
            hands={profile.stats.hands}
            net={profile.stats.net}
          />

          {profile.achievements.length > 0 && (
            <section className="brutal-block">
              <div className="brutal-block-head">
                <h3 className="brutal-block-sub">Достижения</h3>
                <span className="brutal-hint">
                  {profile.achievements.filter((item) => item.awardedAt).length} из{' '}
                  {profile.achievements.length}
                </span>
              </div>
              <div className="ach-strip">
                {profile.achievements
                  .filter((item) => item.awardedAt)
                  .map((item) => (
                    <span key={item.code} className="ach-strip-item" title={item.description}>
                      <Medallion tier={item.tier} earned progress={1} size={40} />
                      <span className="ach-strip-title">{item.title}</span>
                    </span>
                  ))}
                {profile.achievements.every((item) => !item.awardedAt) && (
                  <span className="brutal-text is-dim">Пока ни одного — путь только начинается.</span>
                )}
              </div>
            </section>
          )}

          <section className="brutal-block">
            <div className="brutal-block-head">
              <h3 className="brutal-block-sub">Винрейт</h3>
              <span className="brutal-hint">{profile.stats.wins} побед</span>
            </div>
            <WinrateRing hands={profile.stats.hands} wins={profile.stats.wins} />
          </section>

          {profile.about && (
            <section className="brutal-block">
              <h3 className="brutal-block-sub">О себе</h3>
              <p className="brutal-text">{profile.about}</p>
            </section>
          )}

          <section className="brutal-block">
            <h3 className="brutal-block-sub">Последние раздачи</h3>
            {hands.length === 0 ? (
              <p className="brutal-text is-dim">Пока нет сыгранных рук.</p>
            ) : (
              <ul className="profile-hand-list">
                {hands.map((hand) => (
                  <li key={hand.id} className="profile-hand-row">
                    <span className="profile-hand-main">
                      <span className="profile-hand-table">{hand.tableName}</span>
                      <span className="profile-hand-meta">
                        №{hand.handNumber} · банк {formatChips(hand.pot)}
                      </span>
                    </span>
                    <span
                      className={
                        hand.net >= 0 ? 'profile-hand-net is-up' : 'profile-hand-net is-down'
                      }
                    >
                      {hand.net > 0 ? '+' : ''}
                      {formatChips(hand.net)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {profile.canSeeEconomy && (
            <section className="brutal-block">
              <h3 className="brutal-block-sub">Движение средств · только для админов</h3>
              {ledger.length === 0 ? (
                <p className="brutal-text is-dim">Операций нет.</p>
              ) : (
                <ul className="profile-hand-list">
                  {ledger.map((entry) => (
                    <li key={entry.id} className="profile-hand-row">
                      <span className="profile-hand-main">
                        <span className="profile-hand-table">
                          {REASON_LABEL[entry.reason] ?? entry.reason}
                        </span>
                        <span className="profile-hand-meta">
                          {new Date(entry.createdAt).toLocaleString('ru-RU')}
                          {entry.note ? ` · ${entry.note}` : ''}
                        </span>
                      </span>
                      <span
                        className={
                          entry.amount >= 0 ? 'profile-hand-net is-up' : 'profile-hand-net is-down'
                        }
                      >
                        {entry.amount > 0 ? '+' : ''}
                        {formatChips(entry.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
