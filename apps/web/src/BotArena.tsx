import { useCallback, useEffect, useState } from 'react';
import { api, type BotArenaMe, type BotLeaderRow } from './api';
import { formatChips } from './format';

interface BotArenaProps {
  onBack: () => void;
  onOpenLobby: () => void;
}

/**
 * «Игра против ИИ» — отдельный зачёт клуба.
 *
 * Фейковые фишки не связаны с рублёвым кошельком: раз в сутки начисляем 500,
 * статистика считается только по раздачам с ботами и живёт отдельно от
 * настоящего рейтинга.
 */
export function BotArena({ onBack, onOpenLobby }: BotArenaProps): React.JSX.Element {
  const [rows, setRows] = useState<BotLeaderRow[]>([]);
  const [me, setMe] = useState<BotArenaMe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    try {
      const result = await api.getBotLeaderboard();
      setRows(result.rows);
      setMe(result.me);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = useCallback(async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.claimBotChips();
      setNotice(`Получено 500 фейковых фишек. Баланс: ${formatChips(result.wallet.balance)}`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось получить фишки');
    } finally {
      setBusy(false);
    }
  }, [load]);

  const winrate = me && me.hands > 0 ? Math.round((me.wins / me.hands) * 100) : 0;

  return (
    <main className="rating-page bot-arena">
      <header className="rating-head">
        <button type="button" className="brutal-link" onClick={onBack}>
          ← Рейтинг клуба
        </button>
        <h1 className="rating-title">Игра против ИИ</h1>
      </header>

      <section className="arena-wallet">
        <div className="arena-balance">
          <span className="arena-balance-value">{formatChips(me?.balance ?? 0)}</span>
          <span className="arena-balance-label">фейковых фишек</span>
        </div>

        <div className="arena-actions">
          <button
            type="button"
            className="brutal-button is-primary"
            disabled={busy || !me?.canClaim}
            onClick={() => void claim()}
          >
            {me?.canClaim ? 'Получить 500 фишек' : 'На сегодня получено'}
          </button>
          <button type="button" className="brutal-button" onClick={onOpenLobby}>
            К ИИ-столу
          </button>
        </div>

        <p className="arena-hint">
          500 фишек раз в сутки. Это фейковые фишки: кошелёк, рейтинг клуба и достижения
          не затрагиваются.
        </p>
      </section>

      {notice && <p className="brutal-note">{notice}</p>}
      {error && <p className="brutal-note is-error">{error}</p>}

      {me && (
        <section className="arena-me">
          <div className="arena-me-item">
            <span className="arena-me-value">{me.rank ?? '—'}</span>
            <span className="arena-me-label">место</span>
          </div>
          <div className="arena-me-item">
            <span className="arena-me-value">{me.hands}</span>
            <span className="arena-me-label">раздач</span>
          </div>
          <div className="arena-me-item">
            <span className="arena-me-value">{me.wins}</span>
            <span className="arena-me-label">побед</span>
          </div>
          <div className="arena-me-item">
            <span className="arena-me-value">{winrate}%</span>
            <span className="arena-me-label">винрейт</span>
          </div>
          <div className="arena-me-item">
            <span className={me.net >= 0 ? 'arena-me-value is-plus' : 'arena-me-value is-minus'}>
              {me.net > 0 ? '+' : ''}
              {formatChips(me.net)}
            </span>
            <span className="arena-me-label">результат</span>
          </div>
        </section>
      )}

      <section className="rating-table-wrap">
        <div className="arena-table-head">
          <span>#</span>
          <span>Игрок</span>
          <span>Раздачи</span>
          <span>Победы</span>
          <span>Результат</span>
        </div>

        {rows.length === 0 && (
          <p className="rating-note">
            Пока никто не играл с ИИ. Сядьте за «ИИ-стол» в лобби — и вы будете первым.
          </p>
        )}

        {rows.map((row, index) => (
          <div key={row.userId} className={`arena-row${row.nickname === me?.nickname ? ' is-me' : ''}`}>
            <span className="arena-rank">{index + 1}</span>
            <span className="arena-nick">{row.nickname}</span>
            <span className="arena-num">{row.hands}</span>
            <span className="arena-num">
              {row.hands > 0 ? Math.round((row.wins / row.hands) * 100) : 0}%
            </span>
            <span className={row.net >= 0 ? 'arena-net is-plus' : 'arena-net is-minus'}>
              {row.net > 0 ? '+' : ''}
              {formatChips(row.net)}
            </span>
          </div>
        ))}
      </section>
    </main>
  );
}
