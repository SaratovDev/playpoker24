import { useState } from 'react';
import { api, type ShopItem } from './api';

const STATUS_COLORS = ['#ff2a2a', '#41ba41', '#ff7500', '#4c9aff', '#e9d3a0'];
const MAX_LENGTH = 40;

interface StatusPickerProps {
  item: ShopItem;
  onClose: () => void;
  onSaved: (text: string) => void;
}

/**
 * Выбор статуса сразу после покупки.
 *
 * Игрок только что купил «Свой статус» или «Готовый статус» — не отправляем
 * его в профиль искать настройку, а сразу предлагаем ввести текст или выбрать
 * готовый вариант.
 */
export function StatusPicker({ item, onClose, onSaved }: StatusPickerProps): React.JSX.Element {
  const presetItem = item.kind === 'status_preset';
  const presets = presetItem ? item.presets : [];

  const [text, setText] = useState(presetItem ? (presets[0]?.text ?? '') : '');
  const [color, setColor] = useState(presetItem ? (presets[0]?.color ?? STATUS_COLORS[0]) : '#4c9aff');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(): Promise<void> {
    const value = text.trim();
    if (!presetItem && (value.length < 1 || value.length > MAX_LENGTH)) {
      setError(`Статус — от 1 до ${MAX_LENGTH} символов`);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await api.setStatus(value, presetItem ? undefined : color);
      onSaved(value);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить статус');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="status-overlay" role="dialog" aria-modal="true" aria-label="Выберите статус">
      <div className="status-modal">
        <span className="status-kicker">Статус куплен</span>
        <h2 className="status-title">
          {presetItem ? 'Выберите готовый статус' : 'Напишите свой статус'}
        </h2>
        <p className="status-text">
          {presetItem
            ? 'Показывается в профиле вместо «Игрок». Переключаться можно бесплатно.'
            : `До ${MAX_LENGTH} символов. Показывается вместо «Игрок», менять можно когда угодно.`}
        </p>

        {presetItem ? (
          <div className="status-presets">
            {presets.map((preset) => (
              <button
                key={preset.text}
                type="button"
                className={text === preset.text ? 'status-preset is-active' : 'status-preset'}
                onClick={() => {
                  setText(preset.text);
                  setColor(preset.color);
                }}
              >
                <span className="status-dot" style={{ background: preset.color }} />
                {preset.text}
              </button>
            ))}
          </div>
        ) : (
          <>
            <input
              className="brutal-input status-input"
              maxLength={MAX_LENGTH}
              placeholder="Например: ловлю карты на ривере"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <span className="brutal-hint">{text.length}/{MAX_LENGTH}</span>

            <div className="status-colors">
              {STATUS_COLORS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={color === value ? 'status-color is-active' : 'status-color'}
                  style={{ background: value }}
                  aria-label={`Цвет ${value}`}
                  onClick={() => setColor(value)}
                />
              ))}
            </div>
          </>
        )}

        {error && (
          <p className="brutal-note is-error" role="alert">
            {error}
          </p>
        )}

        <div className="status-actions">
          <button type="button" className="brutal-button is-primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Сохраняю…' : 'Поставить статус'}
          </button>
          <button type="button" className="brutal-button" onClick={onClose}>
            Позже
          </button>
        </div>
      </div>
    </div>
  );
}
