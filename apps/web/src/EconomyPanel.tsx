import { useEffect, useState } from 'react';
import { api, type AdminReport } from './api';
import { formatChips } from './format';

/**
 * Экономика клуба: как менялся объём фишек, кто держит больше всех и откуда
 * берутся билеты. Всё считается на сервере, здесь только рисуем.
 */

function shortDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date}.${month}`;
}

/** Мини-график: столбики «создано» и линия «кошельки». */
function EmissionChart({
  rows,
}: {
  rows: AdminReport['emission'];
}): React.JSX.Element | null {
  if (rows.length < 2) return null;

  const width = 720;
  const height = 200;
  const padding = { top: 16, right: 12, bottom: 24, left: 12 };
  const innerWidth = width - padding.left - padding.right;
  const innerHeight = height - padding.top - padding.bottom;

  const maxCreated = Math.max(1, ...rows.map((row) => row.created));
  const minWallets = Math.min(...rows.map((row) => row.wallets));
  const maxWallets = Math.max(...rows.map((row) => row.wallets));
  const walletsRange = Math.max(1, maxWallets - minWallets);

  const step = innerWidth / Math.max(1, rows.length - 1);
  const barWidth = Math.max(2, innerWidth / rows.length - 2);

  const linePoints = rows
    .map((row, index) => {
      const x = padding.left + index * step;
      const y =
        padding.top + innerHeight - ((row.wallets - minWallets) / walletsRange) * innerHeight;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="economy-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Динамика фишек по дням">
        {/* Столбики: сколько фишек вошло в клуб за день. */}
        {rows.map((row, index) => {
          const barHeight = (row.created / maxCreated) * innerHeight * 0.55;
          const x = padding.left + index * step - barWidth / 2;
          const y = padding.top + innerHeight - barHeight;
          return (
            <rect
              key={row.day}
              x={x}
              y={y}
              width={barWidth}
              height={Math.max(0, barHeight)}
              className="economy-bar"
            />
          );
        })}

        {/* Линия: накопленные фишки на кошельках. */}
        <polyline points={linePoints} className="economy-line" />

        {rows.map((row, index) => {
          const x = padding.left + index * step;
          const y =
            padding.top + innerHeight - ((row.wallets - minWallets) / walletsRange) * innerHeight;
          return <circle key={row.day} cx={x} cy={y} r="2.5" className="economy-dot" />;
        })}

        {/* Подписи: первый, средний и последний день. */}
        {[0, Math.floor(rows.length / 2), rows.length - 1].map((index) => {
          const row = rows[index];
          if (!row) return null;
          const x = padding.left + index * step;
          return (
            <text
              key={`label-${row.day}`}
              x={x}
              y={height - 6}
              textAnchor={index === 0 ? 'start' : index === rows.length - 1 ? 'end' : 'middle'}
              className="economy-axis"
            >
              {shortDay(row.day)}
            </text>
          );
        })}
      </svg>

      <div className="economy-legend">
        <span className="economy-legend-item">
          <span className="economy-legend-line" /> на кошельках
        </span>
        <span className="economy-legend-item">
          <span className="economy-legend-bar" /> создано за день
        </span>
      </div>
    </div>
  );
}

function minutesLabel(minutes: number): string {
  if (minutes <= 0) return '—';
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} ч ${rest} мин` : `${hours} ч`;
}

const REASON_LABEL: Record<string, string> = {
  activity: 'За раздачи',
  rating_prize: 'Рейтинг недели',
  adjust: 'Выдал админ',
  bonus: 'Бонус',
  shop: 'Магазин (списания)',
};

export function EconomyPanel({ report }: { report: AdminReport | null }): React.JSX.Element {
  const [shopMode, setShopMode] = useState<'soon' | 'live' | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [startBalance, setStartBalanceState] = useState('0');

  useEffect(() => {
    void api
      .getStartBalance()
      .then((row) => setStartBalanceState(String(row.amount)))
      .catch(() => undefined);

    void api
      .getShop()
      .then((shop) => setShopMode(shop.mode))
      .catch(() => setShopMode(null));
  }, []);

  const toggleShop = async (): Promise<void> => {
    const next = shopMode === 'live' ? 'soon' : 'live';
    setBusy(true);
    setNotice(null);
    try {
      await api.setShopMode(next);
      setShopMode(next);
      setNotice(next === 'live' ? 'Магазин открыт' : 'Магазин переведён в режим «скоро»');
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'Не удалось переключить магазин');
    } finally {
      setBusy(false);
    }
  };
  if (!report) {
    return <p className="brutal-text is-dim">Загружаю экономику…</p>;
  }

  return (
    <div className="economy-panel">
      <section className="ultra-card">
        <div className="card-head">
          <h3 className="card-title">Магазин</h3>
          <button
            type="button"
            className="admin-action"
            disabled={busy}
            onClick={() => void toggleShop()}
          >
            {shopMode === 'live' ? 'Закрыть магазин' : 'Открыть магазин'}
          </button>
        </div>
        <p className="admin-meta">
          Сейчас:{' '}
          {shopMode === 'live' ? 'открыт, покупки работают' : '«скоро», покупки закрыты'}.
          {notice ? ` ${notice}` : ''}
        </p>
      </section>

      <section className="ultra-card">
        <div className="card-head">
          <h3 className="card-title">Стартовый баланс</h3>
        </div>
        <p className="admin-meta">
          Сколько фишек получает новичок при регистрации. Ноль — не выдаём.
        </p>
        <div className="field-row" style={{ marginTop: 10 }}>
          <input
            className="input"
            inputMode="numeric"
            value={startBalance}
            onChange={(event) => setStartBalanceState(event.target.value.replace(/\D/g, ''))}
          />
          <button
            type="button"
            className="admin-action"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const amount = Number(startBalance) || 0;
                await api.setStartBalance(amount);
                setNotice(`Стартовый баланс: ${amount}`);
              } catch (cause) {
                setNotice(cause instanceof Error ? cause.message : 'Не удалось сохранить');
              } finally {
                setBusy(false);
              }
            }}
          >
            Сохранить
          </button>
        </div>
      </section>

      <section className="ultra-card">
        <div className="card-head">
          <h3 className="card-title">Фишки по дням</h3>
          <span className="admin-meta">последние 30 дней</span>
        </div>
        <EmissionChart rows={report.emission} />
      </section>

      <section className="ultra-card">
        <div className="card-head">
          <h3 className="card-title">Топ игроков по фишкам</h3>
        </div>
        <div className="economy-table">
          <div className="economy-row is-head">
            <span>Игрок</span>
            <span>Кошелёк</span>
            <span>За столом</span>
            <span>Сидит</span>
            <span>Билеты</span>
            <span>Раздач 7д</span>
          </div>
          {report.topPlayers.map((player) => (
            <div key={player.userId} className="economy-row">
              <span className="economy-name">{player.nickname}</span>
              <span>{formatChips(player.balance)}</span>
              <span className={player.stack > 0 ? 'is-up' : 'is-dim'}>
                {player.stack > 0 ? `${formatChips(player.stack)} · ${player.tableName ?? ''}` : '—'}
              </span>
              <span>{minutesLabel(player.sittingMinutes)}</span>
              <span>{player.tickets}</span>
              <span>{player.hands}</span>
            </div>
          ))}
          {report.topPlayers.length === 0 && (
            <p className="brutal-text is-dim">Пока нет игроков с балансом.</p>
          )}
        </div>
      </section>

      <section className="ultra-card">
        <div className="card-head">
          <h3 className="card-title">Билеты по источникам</h3>
        </div>
        <div className="economy-table">
          <div className="economy-row is-head is-tickets">
            <span>Источник</span>
            <span>Операций</span>
            <span>Билетов</span>
          </div>
          {report.ticketsBySource.map((source) => (
            <div key={source.reason} className="economy-row is-tickets">
              <span className="economy-name">
                {REASON_LABEL[source.reason] ?? source.reason}
              </span>
              <span>{source.count}</span>
              <span className={source.total >= 0 ? 'is-up' : 'is-down'}>
                {source.total > 0 ? '+' : ''}
                {formatChips(source.total)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
