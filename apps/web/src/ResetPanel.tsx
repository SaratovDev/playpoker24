import { useState } from 'react';
import { api } from './api';

/**
 * Сброс демонстрационных данных.
 *
 * Сценарий владельца: показать заказчику клуб с живой статистикой, получить
 * одобрение и при нём обнулить всё, начав регистрировать людей.
 *
 * Поэтому кнопки разнесены по смыслу и защищены словом подтверждения:
 * случайно нажать «всё под ноль» невозможно.
 */

type ResetKind = 'wallets' | 'achievements' | 'hands' | 'everything';

interface ResetOption {
  kind: ResetKind;
  title: string;
  description: string;
  result: string;
  danger: 'normal' | 'high' | 'critical';
}

const OPTIONS: ResetOption[] = [
  {
    kind: 'wallets',
    title: 'Обнулить кошельки',
    description:
      'Столы освобождаются, все балансы становятся нулевыми. Каждому списанию пишется проводка — журнал не ломается.',
    result: 'Профили, достижения, история раздач и билеты остаются.',
    danger: 'high',
  },
  {
    kind: 'achievements',
    title: 'Обнулить достижения',
    description: 'Убирает все выданные достижения и уведомления о них.',
    result: 'Рейтинг, раздачи, кошельки и билеты не затрагиваются.',
    danger: 'normal',
  },
  {
    kind: 'hands',
    title: 'Обнулить статистику раздач',
    description:
      'Удаляет историю рук, рейк, нокауты и награды прошлых недель. Столы освобождаются.',
    result: 'Игроки, кошельки, достижения и билеты остаются.',
    danger: 'high',
  },
  {
    kind: 'everything',
    title: 'Полный сброс клуба',
    description:
      'Удаляет всех игроков, историю, достижения, билеты, покупки, инвайты и турниры. Остаются только супер-админы, столы и настройки.',
    result: 'Это состояние «клуб только открылся».',
    danger: 'critical',
  },
];

function resultText(kind: ResetKind, result: Record<string, number | undefined>): string {
  switch (kind) {
    case 'wallets':
      return `Обнулено кошельков: ${result.users ?? 0}. Списанные фишки: ${result.writtenOff ?? 0}.`;
    case 'achievements':
      return `Удалено достижений: ${result.removed ?? 0}.`;
    case 'hands':
      return `Удалено раздач: ${result.hands ?? 0}. Записей рейка: ${result.rake ?? 0}.`;
    case 'everything':
      return `Удалено игроков: ${result.removedUsers ?? 0}, раздач: ${result.hands ?? 0}, достижений: ${result.achievements ?? 0}, операций с билетами: ${result.tickets ?? 0}.`;
    default:
      return 'Готово.';
  }
}

export function ResetPanel(): React.JSX.Element {
  const [dialog, setDialog] = useState<ResetOption | null>(null);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const run = async (): Promise<void> => {
    if (!dialog) return;
    setBusy(true);
    setError(null);

    try {
      const payload = { confirm };
      const result =
        dialog.kind === 'wallets'
          ? await api.resetWallets(payload)
          : dialog.kind === 'achievements'
            ? await api.resetAchievements(payload)
            : dialog.kind === 'hands'
              ? await api.resetHands(payload)
              : await api.resetEverything(payload);

      setNotice(resultText(dialog.kind, result as Record<string, number>));
      setDialog(null);
      setConfirm('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось выполнить сброс');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="reset-panel">
      <p className="reset-warning">
        Операции необратимы. Перед сбросом снимите резервную копию: раздел «Бэкапы» →
        «Создать копию».
      </p>

      {notice && <p className="admin-notice">{notice}</p>}
      {error && <p className="form-note error">{error}</p>}

      <div className="reset-list">
        {OPTIONS.map((option) => (
          <section key={option.kind} className={`reset-card is-${option.danger}`}>
            <div className="reset-main">
              <h3 className="reset-title">{option.title}</h3>
              <p className="reset-text">{option.description}</p>
              <p className="reset-result">{option.result}</p>
            </div>
            <button
              type="button"
              className="reset-button"
              onClick={() => {
                setDialog(option);
                setConfirm('');
                setError(null);
              }}
            >
              Сбросить
            </button>
          </section>
        ))}
      </div>

      {dialog && (
        <div className="ach-overlay" role="dialog" aria-modal="true" onClick={() => setDialog(null)}>
          <div className="reset-dialog" onClick={(event) => event.stopPropagation()}>
            <h3 className="reset-dialog-title">{dialog.title}</h3>
            <p className="reset-dialog-text">{dialog.description}</p>
            <p className="reset-dialog-hint">
              Напишите <strong>СБРОС</strong>, чтобы подтвердить.
            </p>
            <input
              className="input reset-input"
              value={confirm}
              autoFocus
              placeholder="СБРОС"
              onChange={(event) => setConfirm(event.target.value)}
            />
            <div className="reset-dialog-actions">
              <button type="button" className="brutal-button" onClick={() => setDialog(null)}>
                Отмена
              </button>
              <button
                type="button"
                className="brutal-button is-danger"
                disabled={busy || confirm.trim() !== 'СБРОС'}
                onClick={() => void run()}
              >
                {busy ? 'Сбрасываю…' : 'Подтвердить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
