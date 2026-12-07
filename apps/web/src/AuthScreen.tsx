import { useState } from 'react';
import { api, type AuthConfig, type PublicUser } from './api';

interface AuthScreenProps {
  config: AuthConfig;
  onDone: (user: PublicUser) => void;
}

type Mode = 'login' | 'register';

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

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      if (mode === 'login') {
        const { user } = await api.login(nickname.trim(), password);
        onDone(user);
      } else {
        const { user } = await api.register({
          nickname: nickname.trim(),
          password,
          ...(config.registrationMode === 'invite' ? { inviteCode: inviteCode.trim() } : {}),
          consent,
        });
        onDone(user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не получилось');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page ultra-page">
      <header className="auth-hero">
        <div className="ultra-brand">
          <span className="ultra-logo" aria-hidden="true">♠</span>
          <span className="ultra-brand-text">POKER <b>CLUB</b></span>
        </div>
        <h1 className="auth-title">Клубный покер</h1>
        <p className="auth-subtitle">Столы только для своих. Вход по инвайту.</p>
      </header>

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'login'}
          className={mode === 'login' ? 'tab is-active' : 'tab'}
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
          className={mode === 'register' ? 'tab is-active' : 'tab'}
          onClick={() => {
            setMode('register');
            setError(null);
          }}
        >
          Регистрация
        </button>
      </div>

      <form className="card" onSubmit={(event) => void submit(event)}>
        <label className="field">
          <span className="field-label">Никнейм</span>
          <input
            className="input"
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

        <label className="field">
          <span className="field-label">Пароль</span>
          <input
            className="input"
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
          <label className="field">
            <span className="field-label">Инвайт-код</span>
            <input
              className="input code-input"
              value={inviteCode}
              onChange={(event) => setInviteCode(event.target.value.toUpperCase())}
              placeholder="из кассы клуба"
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
          <label className="checkbox">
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
          <p className="form-note error" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="primary" disabled={busy}>
          {busy ? '…' : mode === 'login' ? 'Войти' : 'Зарегистрироваться'}
        </button>

        {mode === 'register' && config.registrationMode === 'invite' && (
          <p className="muted small center">Код выдаёт администратор клуба</p>
        )}
      </form>
    </main>
  );
}
