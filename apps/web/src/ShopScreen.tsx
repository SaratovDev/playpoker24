import { useCallback, useEffect, useState } from 'react';
import { api, type PublicUser, type ShopItem, type ShopView } from './api';
import { ChipScene } from './ChipScene';

interface ShopScreenProps {
  user: PublicUser;
}

/** Сцена по умолчанию: если у товара не заданы параметры. */
const DEFAULT_SCENE = {
  face: ['CHECK', 'CHECK'] as [string, string],
  back: 'Saratov',
  rim: 'CHECK-CHECK POKER CLUB SARATOV',
  engraving: 'POKER CLUB',
  accent: '#e9d3a0',
  velvet: '#3b0816',
};

/**
 * Витрина магазина.
 *
 * Каждый товар — карточка с собственной 3D-сценой: параметры (надписи и цвета)
 * приходят из каталога, поэтому новый товар добавляется строкой в базе,
 * а не новым кодом. Покупка идёт с сервера: цена каталога — единственный
 * источник правды, клиент её только показывает.
 */
export function ShopScreen({ user }: ShopScreenProps): React.JSX.Element {
  const [shop, setShop] = useState<ShopView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      const response = await api.getShop();
      setShop(response);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить магазин');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function buy(item: ShopItem): Promise<void> {
    if (busyId) return;
    setBusyId(item.id);
    setError(null);
    setNotice(null);

    try {
      await api.buyShopItem(item.id);
      setNotice(`Куплено: ${item.title}`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось купить');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <main className="page brutal-page">
      <header className="brutal-header shop-head">
        <div>
          <h1 className="brutal-title">Магазин</h1>
          <p className="brutal-sub">Приколы за билеты и фишки</p>
        </div>
        <div className="shop-wallet">
          <span className="shop-wallet-item">
            <span className="shop-wallet-label">Билеты</span>
            <strong>{shop?.balance ?? '—'}</strong>
          </span>
          <span className="shop-wallet-item">
            <span className="shop-wallet-label">Фишки</span>
            <strong>{shop?.chips ?? '—'}</strong>
          </span>
        </div>
      </header>

      {error && (
        <p className="brutal-note is-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="brutal-note" role="status">
          {notice}
        </p>
      )}

      <section className="shop-grid">
        {(shop?.items ?? []).map((item) => {
          const scene = item.scene ?? DEFAULT_SCENE;
          const currencyLabel = item.currency === 'chips' ? 'фишек' : 'билетов';

          return (
            <article key={item.id} className="shop-card">
              <div className="shop-card-scene">
                <ChipScene
                  face={scene.face}
                  back={scene.back}
                  rim={scene.rim}
                  engraving={scene.engraving}
                  accent={scene.accent}
                  velvet={scene.velvet}
                />
              </div>

              <div className="shop-card-body">
                <h3 className="shop-card-title">{item.title}</h3>
                <p className="shop-card-text">{item.description}</p>

                <div className="shop-card-foot">
                  <span className="shop-card-price">
                    {item.price}
                    <span className="shop-card-currency">{currencyLabel}</span>
                  </span>

                  <button
                    type="button"
                    className="brutal-button is-primary shop-card-buy"
                    disabled={!item.available || busyId !== null}
                    onClick={() => void buy(item)}
                  >
                    {busyId === item.id ? 'Покупаю…' : item.limitPerWeek && item.bought > 0 && !item.available ? 'Куплено' : 'Купить'}
                  </button>
                </div>

                {item.reason && <p className="shop-card-reason">{item.reason}</p>}
                {item.limitPerWeek !== null && (
                  <p className="shop-card-limit">
                    {item.bought}/{item.limitPerWeek} за неделю
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {shop !== null && shop.items.length === 0 && (
        <p className="brutal-text is-dim">Витрина пока пуста.</p>
      )}

      <p className="shop-hint">
        {user.nickname}, билеты капают за каждые 50 раздач и за недельный рейтинг.
        Фишки — это рубли, ими платим только за то, что не возвращает фишки обратно.
      </p>
    </main>
  );
}
