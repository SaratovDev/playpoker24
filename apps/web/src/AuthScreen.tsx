import { useState } from 'react';
import { api, type AuthConfig, type PublicUser } from './api';

interface AuthScreenProps {
  config: AuthConfig;
  onDone: (user: PublicUser) => void;
}

type Mode = 'login' | 'register';

interface Welcome {
  number: number;
  chips: number;
}

/** Порядковый номер: «2-й зарегистрированный». */
function ordinal(value: number): string {
  return `${value}-й`;
}

/**
 * Вход и регистрация в брутальном стиле клуба.
 *
 * После регистрации показываем приветствие с номером игрока — первым ста
 * достанутся памятные жетоны с этим номером.
 */
export function AuthScreen({ config, onDone }: AuthScreenProps): React.JSX.Element {
  const [mode, setMode] = useState<Mode>(() =>
    new URLSearchParams(window.location.search).get('invite') ? 'register' : 'login',
  );
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(() => {
    // Ссылка из QR: /?invite=CODE — код подставляется сразу.
    const fromUrl = new URLSearchParams(window.location.search).get('invite') ?? '';
    return fromUrl.trim().toUpperCase().slice(0, 32);
  });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<Welcome | null>(null);
  const [registeredUser, setRegisteredUser] = useState<PublicUser | null>(null);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      if (mode === 'login') {
        const { user } = await api.login(nickname.trim(), password);
        onDone(user);
        return;
      }

      const result = await api.register({
        nickname: nickname.trim(),
        password,
        ...(config.registrationMode === 'invite' ? { inviteCode: inviteCode.trim() } : {}),
        consent,
      });

      // Новичкам клуба показываем приветствие с номером.
      if (result.user.registrationNumber) {
        setRegisteredUser(result.user);
        setWelcome({
          number: result.user.registrationNumber,
          chips: result.startBalance ?? 0,
        });
        return;
      }

      onDone(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не получилось');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-grid" aria-hidden="true" />

      <section className="auth-card">
        <header className="auth-head">
          <div className="auth-brand">
            <span className="auth-logo" aria-hidden="true">
              ♠
            </span>
            <span className="auth-brand-text">
              POKER <b>CLUB</b>
            </span>
          </div>
          <h1 className="auth-title">Клубный покер</h1>
          <p className="auth-subtitle">Столы только для своих. Вход по инвайту.</p>
        </header>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={mode === 'login' ? 'auth-tab is-active' : 'auth-tab'}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
          >
            Вход
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={mode === 'register' ? 'auth-tab is-active' : 'auth-tab'}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
          >
            Регистрация
          </button>
        </div>

        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <label className="auth-field">
            <span className="auth-label">Никнейм</span>
            <input
              className="auth-input"
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="next"
              required
              minLength={3}
              maxLength={20}
            />
          </label>

          <label className="auth-field">
            <span className="auth-label">Пароль</span>
            <input
              className="auth-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={8}
              maxLength={128}
            />
          </label>

          {mode === 'register' && config.registrationMode === 'invite' && (
            <label className="auth-field">
              <span className="auth-label">Инвайт-код</span>
              <input
                className="auth-input is-code"
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value.toUpperCase())}
                placeholder="ИЗ КАССЫ КЛУБА"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                required
                maxLength={32}
              />
            </label>
          )}

          {mode === 'register' && (
            <label className="auth-checkbox">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>
                Согласен на обработку персональных данных (152-ФЗ, редакция{' '}
                {config.consentVersion})
              </span>
            </label>
          )}

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="auth-submit" disabled={busy}>
            {busy ? '…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
          </button>

          {mode === 'register' && config.registrationMode === 'invite' && (
            <p className="auth-note">Код выдаёт администратор клуба</p>
          )}
        </form>
      </section>

      {welcome && registeredUser && (
        <div className="welcome-overlay" role="dialog" aria-modal="true" aria-label="Добро пожаловать">
          <div className="welcome-card">
            <div className="welcome-glow" aria-hidden="true" />
            <span className="welcome-kicker">Добро пожаловать в клуб</span>
            <span className="welcome-number">{ordinal(welcome.number)}</span>
            <span className="welcome-number-label">зарегистрированный игрок</span>

            <div className="welcome-facts">
              <div className="welcome-fact">
                <span className="welcome-fact-value">{welcome.chips.toLocaleString('ru-RU')}</span>
                <span className="welcome-fact-label">фишек на баланс</span>
              </div>
              <div className="welcome-fact">
                <span className="welcome-fact-value">✓</span>
                <span className="welcome-fact-label">верификация профиля</span>
              </div>
              <div className="welcome-fact">
                <span className="welcome-fact-value">∞</span>
                <span className="welcome-fact-label">доступ ко всем функциям</span>
              </div>
            </div>

            <p className="welcome-text">
              Вы {ordinal(welcome.number)} зарегистрированный игрок клуба. Ваш номер
              сохранится в профиле — первым ста игрокам достанутся памятные жетоны с ним.
            </p>

            <button
              type="button"
              className="welcome-button"
              onClick={() => onDone(registeredUser)}
            >
              Войти в клуб
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
