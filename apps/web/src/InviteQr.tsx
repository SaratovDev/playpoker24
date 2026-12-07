import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/**
 * Инвайт с QR-кодом.
 *
 * Ссылка `/?invite=CODE` открывает регистрацию с уже подставленным кодом —
 * человеку достаточно навести камеру телефона. Тот же код можно продиктовать
 * или скопировать текстом.
 */
export function InviteQr({ code }: { code: string }): React.JSX.Element {
  const [image, setImage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const link = `${window.location.origin}/?invite=${encodeURIComponent(code)}`;

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(link, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setImage(url);
      })
      .catch(() => {
        if (!cancelled) setImage(null);
      });

    return () => {
      cancelled = true;
    };
  }, [link]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Буфер обмена недоступен — остаётся QR и текст кода.
    }
  };

  return (
    <div className="invite-card">
      <div className="invite-qr">
        {image ? (
          <img src={image} alt={`QR-код для инвайта ${code}`} width={140} height={140} />
        ) : (
          <span className="invite-qr-placeholder">QR</span>
        )}
      </div>

      <div className="invite-info">
        <span className="invite-code">{code}</span>
        <span className="invite-hint">Наведите камеру или откройте ссылку</span>
        <button type="button" className="admin-action" onClick={() => void copy()}>
          {copied ? 'Скопировано' : 'Копировать ссылку'}
        </button>
      </div>
    </div>
  );
}
