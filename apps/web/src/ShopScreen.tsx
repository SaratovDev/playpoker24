import { useCallback, useEffect, useState } from 'react';
import { api, type PublicUser, type ShopItem, type ShopView } from './api';
import { ShopIcon } from './ShopIcons';
import { StatusPicker } from './StatusPicker';

interface ShopScreenProps {
  user: PublicUser;
}

/** Иконка по идентификатору товара: каталог живёт в базе, виджет — здесь. */
function iconKey(item: ShopItem): string {
  const byId: Record<string, string> = {
    joke_gold_chip: 'gold_chip',
    joke_dealer_hat: 'dealer_hat',
    joke_mug: 'mug',
    joke_flamingo: 'flamingo',
    joke_cap: 'cap',
    joke_sticker: 'sticker',
    joke_title: 'title_joker',
    banner_gold: 'banner',
    trophy_blackberry: 'trophy',
    nickname_change: 'nickname',
  };
  return byId[item.id] ?? 'sticker';
}

/**
 * Витрина магазина.
 *
 * Сейчас магазин в разработке: товары показываются как витрина, покупка
 * закрыта анонсом. Когда режим переключится в `live`, кнопки оживут без
 * переписывания экрана.
 */
export function ShopScreen({ user }: ShopScreenProps): React.JSX.Element {
  const [shop, setShop] = useState<ShopView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Статус сразу после покупки: не отправляем игрока в профиль.
  const [statusItem, setStatusItem] = useState<ShopItem | null>(null);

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

  const soon = shop?.mode !== 'live';

  async function buy(item: ShopItem): Promise<void> {
    if (busyId || soon) return;
    setBusyId(item.id);
    setError(null);
    setNotice(null);

    try {
      await api.buyShopItem(item.id);

      // Статус покупают, чтобы сразу его поставить — открываем выбор.
      if (item.kind === 'status_custom' || item.kind === 'status_preset') {
        setStatusItem(item);
      } else {
        setNotice(`Куплено: ${item.title}`);
      }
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
          <p className="brutal-sub">Клубные вещи за билеты</p>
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

      {soon && (
        <section className="shop-soon" role="status">
          <span className="shop-soon-badge">Скоро</span>
          <h2 className="shop-soon-title">Магазин в разработке</h2>
          <p className="shop-soon-text">
            Скоро вы сможете им пользоваться: билеты уже копятся за раздачи,
            а витрина готовится к открытию. Ниже — примеры того, что появится.
          </p>
        </section>
      )}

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
          const currencyLabel = item.currency === 'chips' ? 'фишек' : 'билетов';
          const disabled = soon || !item.available || busyId !== null;

          return (
            <article key={item.id} className={soon ? 'shop-item is-soon' : 'shop-item'}>
              <div className="shop-item-visual">
                <ShopIcon item={item} />
                {soon && <span className="shop-item-ribbon">Скоро</span>}
              </div>

              <div className="shop-item-body">
                <h3 className="shop-item-title">{item.title}</h3>
                <p className="shop-item-text">{item.description}</p>

                <div className="shop-item-foot">
                  <span className="shop-item-price">
                    {item.price}
                    <span className="shop-item-currency">{currencyLabel}</span>
                  </span>

                  <button
                    type="button"
                    className="shop-item-buy"
                    disabled={disabled}
                    onClick={() => void buy(item)}
                  >
                    {soon
                      ? 'Скоро'
                      : busyId === item.id
                        ? 'Покупаю…'
                        : item.owned
                          ? 'Куплено'
                          : item.remaining === 0
                            ? 'Распродано'
                            : item.available
                              ? 'Купить'
                              : 'Недоступно'}
                  </button>
                </div>

                {!soon && item.series && (
                  <p className="shop-item-limit">
                    серия {item.series} · металл: {item.metal ?? '—'}
                    {item.priceWeeks > 0 ? ` · +10% за ${item.priceWeeks} нед.` : ''}
                  </p>
                )}
                {!soon && item.maxTotal !== null && (
                  <p className="shop-item-limit">
                    {item.owned
                      ? 'Уже у вас'
                      : `осталось ${item.remaining ?? 0} из ${item.maxTotal}`}
                  </p>
                )}
                {!soon && item.reason && <p className="shop-item-reason">{item.reason}</p>}
                {!soon && item.limitPerWeek !== null && (
                  <p className="shop-item-limit">
                    {item.bought}/{item.limitPerWeek} за неделю
                  </p>
                )}
              </div>
            </article>
          );
        })}
      </section>

      {statusItem && (
        <StatusPicker
          item={statusItem}
          onClose={() => setStatusItem(null)}
          onSaved={(value) => {
            setStatusItem(null);
            setNotice(`Статус установлен: ${value}`);
          }}
        />
      )}

      {shop !== null && shop.items.length === 0 && (
        <p className="brutal-text is-dim">Витрина пока пуста.</p>
      )}

    </main>
  );
}
