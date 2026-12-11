import { useCallback, useEffect, useState } from 'react';
import { api, ApiClientError, type AuthConfig, type PublicUser } from './api';
import { AuthScreen } from './AuthScreen';
import { AdminScreen } from './AdminScreen';
import { BottomNav, type TabKey } from './BottomNav';
import { HistoryScreen } from './HistoryScreen';
import { LobbyScreen } from './LobbyScreen';
import { ProfileScreen } from './ProfileScreen';
import { PublicProfileScreen } from './PublicProfileScreen';

import { ShopScreen } from './ShopScreen';
import { InstallPrompt } from './InstallPrompt';
import { RatingScreen } from './RatingScreen';
import { TournamentsScreen } from './TournamentsScreen';
import { TournamentScreen } from './TournamentScreen';
import { TableScreen } from './TableScreen';
import { resetSocket } from './socket';

type Route =
  | { kind: 'loading' }
  | { kind: 'tab'; tab: TabKey }
  | { kind: 'table'; tableId: string }
  | { kind: 'history' }
  | { kind: 'admin' }
  | { kind: 'tournament'; tournamentId: string }
  | { kind: 'public'; nickname: string };

/** Адрес для строки браузера: кириллица кодируется, `@` остаётся. */
function pathFor(route: Route): string {
  switch (route.kind) {
    case 'tab':
      return route.tab === 'cash' ? '/' : `/${route.tab}`;
    case 'table':
      return `/table/${route.tableId}`;
    case 'history':
      return '/history';
    case 'admin':
      return '/admin';
    case 'tournament':
      return `/tournament/${route.tournamentId}`;
    case 'public':
      return `/@${encodeURIComponent(route.nickname)}`;
    default:
      return '/';
  }
}

/** Обратный разбор адреса. Битую кодировку не роняем — уходим в кэш. */
function routeFromPath(pathname: string): Route {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    path = pathname;
  }

  if (path.startsWith('/@')) {
    const nickname = path.slice(2).trim();
    if (nickname) return { kind: 'public', nickname };
  }
  if (path === '/tournaments') return { kind: 'tab', tab: 'tournaments' };
  if (path === '/profile') return { kind: 'tab', tab: 'profile' };
  if (path === '/rating') return { kind: 'tab', tab: 'rating' };
  if (path === '/history') return { kind: 'history' };
  if (path === '/admin') return { kind: 'admin' };
  if (path === '/shop') return { kind: 'tab', tab: 'shop' };
  if (path.startsWith('/table/')) return { kind: 'table', tableId: path.slice(7) };
  if (path.startsWith('/tournament/')) {
    return { kind: 'tournament', tournamentId: path.slice(12) };
  }
  return { kind: 'tab', tab: 'cash' };
}

export function App(): React.JSX.Element {
  const [route, setRoute] = useState<Route>({ kind: 'loading' });
  const [user, setUser] = useState<PublicUser | null>(null);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);

  /** Переход: меняем экран и адрес, чтобы ссылки работали и обновлялись. */
  const nav = useCallback((next: Route, replace = false): void => {
    setRoute(next);
    const path = pathFor(next);
    if (window.location.pathname !== path) {
      if (replace) window.history.replaceState({}, '', path);
      else window.history.pushState({}, '', path);
    }
  }, []);

  const boot = useCallback(async (): Promise<void> => {
    setFatal(null);
    try {
      const configResponse = await api.getConfig();
      setConfig(configResponse);

      let me: PublicUser | null = null;
      try {
        me = (await api.me()).user;
      } catch (error) {
        if (!(error instanceof ApiClientError) || error.status !== 401) throw error;
      }

      if (!me) {
        setRoute({ kind: 'loading' });
        return;
      }

      setUser(me);

      // Прямая ссылка (например, /@ник) важнее автоматического входа за стол.
      const initial = routeFromPath(window.location.pathname);
      if (initial.kind !== 'tab' || initial.tab !== 'cash') {
        nav(initial, true);
        return;
      }

      const { myTable } = await api.getTables();
      nav(myTable ? { kind: 'table', tableId: myTable.tableId } : { kind: 'tab', tab: 'cash' }, true);
    } catch (error) {
      setFatal(error instanceof Error ? error.message : 'Сервер недоступен');
    }
  }, [nav]);

  useEffect(() => {
    void boot();
  }, [boot]);

  // Кнопки «назад/вперёд» в браузере должны работать.
  useEffect(() => {
    const onPop = (): void => setRoute(routeFromPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

const goTab = useCallback((tab: TabKey): void => nav({ kind: 'tab', tab }), [nav]);

  /**
   * Новые достижения. Опрашиваем раз в 20 секунд: сервер выдаёт их незаметно
   * после раздачи, а игрок должен узнать об этом без перезагрузки.
   */
  const [achievementToast, setAchievementToast] = useState<string[]>([]);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;

    const pull = async (): Promise<void> => {
      try {
        const response = await api.getUnseenAchievements();
        if (cancelled || response.items.length === 0) return;
        setAchievementToast(response.items.map((item) => item.title));
      } catch {
        // тихо: уведомления не критичны для игры
      }
    };

    void pull();
    const timer = window.setInterval(() => void pull(), 20_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user]);

  const dismissAchievementToast = useCallback((): void => {
    setAchievementToast([]);
    void api.markAchievementsSeen().catch(() => undefined);
  }, []);

  if (fatal) {
    return (
      <main className="page">
        <div className="flat-card">
          <h2 className="flat-card-title">Нет связи</h2>
          <p className="flat-text">{fatal}</p>
          <p className="flat-text muted">
            {typeof navigator !== 'undefined' && !navigator.onLine
              ? 'Похоже, интернет пропал. Проверьте подключение и обновите страницу — клуб откроется снова.'
              : 'Сервер клуба не отвечает. Попробуйте обновить страницу через минуту.'}
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    if (route.kind === 'loading' && !config) {
      return (
        <main className="page">
          <p className="muted center loading-pulse">Загрузка…</p>
        </main>
      );
    }
    if (!config) {
      return (
        <main className="page">
          <p className="muted center loading-pulse">Загрузка…</p>
        </main>
      );
    }
    return <AuthScreen config={config} onDone={(next) => void bootWithUser(next)} />;
  }

  async function bootWithUser(next: PublicUser): Promise<void> {
    setUser(next);

    const initial = routeFromPath(window.location.pathname);
    if (initial.kind !== 'tab' || initial.tab !== 'cash') {
      nav(initial, true);
      return;
    }

    // Игрок уже сидит за столом — сразу туда, а не в лобби.
    const { myTable } = await api.getTables().catch(() => ({ myTable: null }));
    if (myTable) {
      nav({ kind: 'table', tableId: myTable.tableId }, true);
      return;
    }

    nav({ kind: 'tab', tab: 'cash' }, true);
  }

  const activeTab: TabKey =
    route.kind === 'tab' ? route.tab : route.kind === 'public' ? 'profile' : 'cash';

  return (
    <>
      {route.kind === 'tab' && route.tab === 'tournaments' && (
        <TournamentsScreen
          user={user}
          onOpenTournament={(tournamentId) => nav({ kind: 'tournament', tournamentId })}
        />
      )}
      {route.kind === 'tab' && route.tab === 'rating' && <RatingScreen
        user={user}
        onOpenPublic={(nickname) => nav({ kind: 'public', nickname })}
        onOpenLobby={() => nav({ kind: 'tab', tab: 'cash' })}
      />}

      {route.kind === 'tab' && route.tab === 'shop' && (
          <ShopScreen user={user} />
      )}

      {route.kind === 'tab' && route.tab === 'cash' && (
        <LobbyScreen
          user={user}
          onEnter={(tableId) => nav({ kind: 'table', tableId })}
          onOpenPublic={(nickname) => nav({ kind: 'public', nickname })}
        />
      )}

      {route.kind === 'tab' && route.tab === 'profile' && (
        <ProfileScreen
          user={user}
          onOpenShop={() => nav({ kind: 'tab', tab: 'shop' })}
          onOpenHistory={() => nav({ kind: 'history' })}
          onOpenAdmin={() => nav({ kind: 'admin' })}
          onOpenPublic={(nickname) => nav({ kind: 'public', nickname })}
          onLogout={() => {
            resetSocket();
            setUser(null);
            setRoute({ kind: 'loading' });
            void (async () => {
              await api.logout().catch(() => undefined);
              await boot();
            })();
          }}
        />
      )}

      {route.kind === 'public' && (
        <PublicProfileScreen
          nickname={route.nickname}
          onBack={() => {
            if (window.history.length > 1) window.history.back();
            else nav({ kind: 'tab', tab: 'cash' });
          }}
          onEditSelf={() => nav({ kind: 'tab', tab: 'profile' })}
        />
      )}

      {route.kind === 'table' && (
        <TableScreen
          user={user}
          tableId={route.tableId}
          onOpenTournament={(tournamentId) => nav({ kind: 'tournament', tournamentId })}
          onLeave={() => nav({ kind: 'tab', tab: 'cash' })}
          onOpenPublic={(nickname) => nav({ kind: 'public', nickname })}
        />
      )}

      {route.kind === 'history' && (
        <HistoryScreen
          user={user}
          onBack={() => nav({ kind: 'tab', tab: 'profile' })}
          onOpenPublic={(nickname) => nav({ kind: 'public', nickname })}
        />
      )}

      {route.kind === 'admin' && (
        <AdminScreen user={user} onBack={() => nav({ kind: 'tab', tab: 'profile' })} />
      )}

      {route.kind === 'tournament' && (
        <TournamentScreen
          user={user}
          tournamentId={route.tournamentId}
          onBack={() => nav({ kind: 'tab', tab: 'cash' })}
          onOpenTable={(tableId) => nav({ kind: 'table', tableId })}
        />
      )}

      {(route.kind === 'tab' || route.kind === 'public') && (
        <BottomNav active={activeTab} onSelect={goTab} />
      )}

      <InstallPrompt />

      {achievementToast.length > 0 && (
        <div className="achievement-toast" role="status">
          <span className="achievement-toast-icon" aria-hidden="true">
            ★
          </span>
          <span className="achievement-toast-text">
            Новое достижение: <strong>{achievementToast.join(', ')}</strong>
          </span>
          <button
            type="button"
            className="achievement-toast-close"
            onClick={dismissAchievementToast}
          >
            Ок
          </button>
        </div>
      )}
    </>
  );
}
