import { useEffect, useState } from 'react';

/**
 * Приглашение установить клуб на экран.
 *
 * Chrome/Android присылают `beforeinstallprompt` — показываем свою кнопку и
 * вызываем системное окно по клику. iOS такого события не даёт, поэтому в
 * профиле есть короткая инструкция «Поделиться → На экран Домой».
 */

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'club.install.dismissed';

export function InstallPrompt(): React.JSX.Element | null {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (window.localStorage.getItem(DISMISS_KEY) === '1') return;

    const onPrompt = (raw: Event): void => {
      raw.preventDefault();
      setEvent(raw as InstallEvent);
      // Не перебиваем первый экран: показываем через пару секунд.
      window.setTimeout(() => setVisible(true), 2500);
    };

    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  if (!visible || !event) return null;

  const install = async (): Promise<void> => {
    await event.prompt();
    await event.userChoice;
    setVisible(false);
    setEvent(null);
  };

  const dismiss = (): void => {
    window.localStorage.setItem(DISMISS_KEY, '1');
    setVisible(false);
  };

  return (
    <div className="install-prompt" role="dialog" aria-label="Установка приложения">
      <span className="install-prompt-icon" aria-hidden="true">
        <img src="/icon-64.png" alt="" width="28" height="28" />
      </span>
      <span className="install-prompt-text">
        Клуб на экране телефона — открывается без браузера
      </span>
      <button type="button" className="install-prompt-action" onClick={() => void install()}>
        Установить
      </button>
      <button
        type="button"
        className="install-prompt-close"
        onClick={dismiss}
        aria-label="Не предлагать"
      >
        ×
      </button>
    </div>
  );
}

/** Подсказка для iPhone: системного окна установки там нет. */
export function isIosWithoutInstall(): boolean {
  const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return isIos && !standalone;
}
