import { useCallback, useEffect, useState } from 'react';
import { api, type PublicUser, type ShopView } from './api';

interface ShopScreenProps {
  user: PublicUser;
  onBack: () => void;
  onChanged: () => void;
}

const KIND_LABEL: Record<string, string> = {
  chips: 'фишки',
  tournament_entry: 'турнир',
  cosmetic: 'косметика',
};

/**
 * Магазин недели: тратим билеты активности.
 * Цены и лимиты приходят с сервера — клиент их не пересчитывает.
 */
export function ShopScreen({ onBack, onChanged }: ShopScreenProps): React.JSX.Element {
  const [shop, setShop] = useState<ShopView | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setShop(await api.getShop());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить магазин');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function buy(itemId: string, title: string): Promise<void> {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const result = await api.buyShopItem(itemId);
      setNotice(`Куплено: ${title} · осталось ${result.balance} билетов`);
      await load();
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Покупка не прошла');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page ultra-page shop-page">
      <header className="ultra-header">
        <div className="ultra-brand">
          <span className="ultra-logo" aria-hidden="true">🎟</span>
          <span className="ultra-brand-text">МАГАЗИН <b>НЕДЕЛИ</b></span>
        </div>
        <button type="button" className="link-button" onClick={onBack}>
          В лобби
        </button>
      </header>

      <section className="ultra-card shop-balance">
        <p className="ultra-card-title">Билеты</p>
        <p className="shop-balance-value">{shop?.balance ?? '—'}</p>
        <p className="muted small">
          Билеты начисляются за каждые 50 раздач в кэше
        </p>
      </section>

      {error && (
        <p className="form-note error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="form-note" role="status">
          {notice}
        </p>
      )}

      <ul className="shop-list">
        {shop?.items.map((item) => (
          <li key={item.id} className="ultra-card shop-item">
            <div className="shop-item-main">
              <p className="shop-item-title">{item.title}</p>
              <p className="shop-item-desc">{item.description}</p>
              <p className="shop-item-meta">
                {KIND_LABEL[item.kind] ?? item.kind}
                {item.limitPerWeek !== null ? ` · лимит ${item.limitPerWeek} в неделю` : ''}
                {item.bought > 0 ? ` · куплено ${item.bought}` : ''}
              </p>
            </div>
            <div className="shop-item-side">
              <span className="shop-price">{item.price} 🎟</span>
              <button
                type="button"
                className="btn btn-call"
                disabled={busy || !item.available}
                onClick={() => void buy(item.id, item.title)}
              >
                {item.available ? 'Купить' : item.reason ?? 'Недоступно'}
              </button>
            </div>
          </li>
        ))}
      </ul>

      {shop && shop.items.length === 0 && (
        <p className="muted small">Витрина пуста — товары появятся к началу недели.</p>
      )}
    </main>
  );
}
