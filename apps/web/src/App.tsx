import { useCallback, useEffect, useState } from 'react';
import { api, ApiClientError, type AuthConfig, type PublicUser } from './api';
import { AuthScreen } from './AuthScreen';
import { AdminScreen } from './AdminScreen';
import { HistoryScreen } from './HistoryScreen';
import { LobbyScreen } from './LobbyScreen';
import { TableScreen } from './TableScreen';
import { ShopScreen } from './ShopScreen';
import { TournamentScreen } from './TournamentScreen';
import { resetSocket } from './socket';

type Screen =
  | { kind: 'loading' }
  | { kind: 'auth'; config: AuthConfig }
  | { kind: 'lobby'; user: PublicUser }
  | { kind: 'table'; user: PublicUser; tableId: string }
  | { kind: 'history'; user: PublicUser }
  | { kind: 'admin'; user: PublicUser }
  | { kind: 'tournament'; user: PublicUser; tournamentId: string }
  | { kind: 'shop'; user: PublicUser };

export function App(): React.JSX.Element {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  const [fatal, setFatal] = useState<string | null>(null);

  /** Куда идти после входа: сразу за стол, если игрок уже сидит. */
  const route = useCallback(async (user: PublicUser): Promise<void> => {
    const { myTable } = await api.getTables();
    if (myTable) {
      setScreen({ kind: 'table', user, tableId: myTable.tableId });
      return;
    }
    setScreen({ kind: 'lobby', user });
  }, []);

  const boot = useCallback(async (): Promise<void> => {
    setFatal(null);
    try {
      const config = await api.getConfig();
      try {
        const { user } = await api.me();
        await route(user);
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401) {
          setScreen({ kind: 'auth', config });
          return;
        }
        throw error;
      }
    } catch (error) {
      setFatal(error instanceof Error ? error.message : 'Сервер недоступен');
    }
  }, [route]);

  useEffect(() => {
    void boot();
  }, [boot]);

  if (fatal) {
    return (
      <main className="page">
        <div className="card">
          <h2 className="card-title">Нет связи</h2>
          <p className="muted">{fatal}</p>
          <p className="muted small">
            Запустите <code>pnpm dev</code> и обновите страницу.
          </p>
        </div>
      </main>
    );
  }

  if (screen.kind === 'loading') {
    return (
      <main className="page">
        <p className="muted center loading-pulse">Загрузка…</p>
      </main>
    );
  }

  if (screen.kind === 'auth') {
    return <AuthScreen config={screen.config} onDone={(user) => void route(user)} />;
  }

  if (screen.kind === 'table') {
    return (
      <TableScreen
        user={screen.user}
        tableId={screen.tableId}
        onOpenTournament={(tournamentId) =>
          setScreen({ kind: 'tournament', user: screen.user, tournamentId })
        }
        onLeave={() => {
          void route(screen.user);
        }}
      />
    );
  }

  if (screen.kind === 'shop') {
    return (
      <ShopScreen
        user={screen.user}
        onBack={() => setScreen({ kind: 'lobby', user: screen.user })}
        onChanged={() => undefined}
      />
    );
  }

  if (screen.kind === 'tournament') {
    return (
      <TournamentScreen
        user={screen.user}
        tournamentId={screen.tournamentId}
        onBack={() => setScreen({ kind: 'lobby', user: screen.user })}
        onOpenTable={(tableId) => setScreen({ kind: 'table', user: screen.user, tableId })}
      />
    );
  }

  if (screen.kind === 'admin') {
    return (
      <AdminScreen
        user={screen.user}
        onBack={() => setScreen({ kind: 'lobby', user: screen.user })}
      />
    );
  }

  if (screen.kind === 'history') {
    return (
      <HistoryScreen
        user={screen.user}
        onBack={() => setScreen({ kind: 'lobby', user: screen.user })}
      />
    );
  }

  return (
    <LobbyScreen
      user={screen.user}
      onEnter={(tableId) => setScreen({ kind: 'table', user: screen.user, tableId })}
      onHistory={() => setScreen({ kind: 'history', user: screen.user })}
      onAdmin={() => setScreen({ kind: 'admin', user: screen.user })}
      onTournament={(tournamentId) => setScreen({ kind: 'tournament', user: screen.user, tournamentId })}
      onShop={() => setScreen({ kind: 'shop', user: screen.user })}
      onLogout={() => {
        resetSocket();
        setScreen({ kind: 'loading' });
        void (async () => {
          await api.logout().catch(() => undefined);
          await boot();
        })();
      }}
    />
  );
}
