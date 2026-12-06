import { useEffect, useState } from 'react';
import { api, type LiveMetrics } from './api';
import { formatChips } from './format';
import { useAnimatedNumber } from './table-timing';

/**
 * Живая полоса клуба на экране кэш-столов.
 *
 * Смысл — показать, что клуб не витрина, а живое место: сколько людей на
 * связи, сколько раздач идёт, какой рейк собрался и кто только что выиграл.
 * Опрос раз в 10 секунд, цифры «докручиваются» плавно.
 */

function agoLabel(seconds: number): string {
  if (seconds < 60) return 'только что';
  if (seconds < 3600) return `${Math.round(seconds / 60)} мин`;
  return `${Math.round(seconds / 3600)} ч`;
}

function Metric({
  label,
  value,
  suffix,
}: {
  label: string;
  value: number;
  suffix?: string;
}): React.JSX.Element {
  const animated = useAnimatedNumber(value, 600);

  return (
    <div className="live-metric">
      <span className="live-metric-value">
        {formatChips(animated)}
        {suffix && <span className="live-metric-suffix">{suffix}</span>}
      </span>
      <span className="live-metric-label">{label}</span>
    </div>
  );
}

export function LiveStrip(): React.JSX.Element | null {
  const [metrics, setMetrics] = useState<LiveMetrics | null>(null);

  useEffect(() => {
    let cancelled = false;

    const pull = async (): Promise<void> => {
      try {
        const response = await api.getLive();
        if (!cancelled) setMetrics(response);
      } catch {
        // тихо: полоса не критична для игры
      }
    };

    void pull();
    const timer = window.setInterval(() => void pull(), 10_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  if (!metrics) return null;

  const hot = metrics.online > 0 || metrics.seated > 0;
  const wins = metrics.recentWins;

  return (
    <section className={hot ? 'live-strip is-hot' : 'live-strip'} aria-label="Живая статистика клуба">
      <div className="live-strip-head">
        <span className={hot ? 'live-dot is-on' : 'live-dot'} aria-hidden="true" />
        <span className="live-strip-title">
          {hot ? 'Клуб играет' : 'Клуб просыпается'}
        </span>
        <span className="live-strip-sub">
          {metrics.tables.active} из {metrics.tables.open} столов с игроками
        </span>
      </div>

      <div className="live-metrics">
        <Metric label="на связи" value={metrics.online} />
        <Metric label="за столом" value={metrics.seated} />
        <Metric label="раздач за час" value={metrics.handsLastHour} />
        <Metric label="раздач за сегодня" value={metrics.handsToday} />
        <Metric label="рейк за сегодня" value={metrics.rakeToday} />
        {metrics.biggestPot && <Metric label="банк дня" value={metrics.biggestPot.pot} />}
        <Metric label="фишек в игре" value={metrics.chipsInPlay} />
      </div>

      {wins.length > 0 && (
        <div className="live-ticker" aria-label="Последние выигрыши">
          <span className="live-ticker-label">Крупные банки</span>
          <div className="live-ticker-window">
            <div className="live-ticker-track">
              {[0, 1].map((copy) => (
                <div className="live-ticker-group" key={copy} aria-hidden={copy === 1}>
                  {wins.map((win) => (
                    <span key={`${copy}-${win.nickname}-${win.ago}`} className="live-win">
                      <strong>{win.nickname}</strong>
                      <span className="live-win-amount">+{formatChips(win.amount)}</span>
                      <span className="live-win-meta">
                        {win.table} · {agoLabel(win.ago)}
                      </span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
