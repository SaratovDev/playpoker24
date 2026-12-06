import type { JSX } from 'react';

/**
 * Магазин пока заглушка: витрина откроется вместе с «Дикой неделей».
 * Серверная часть магазина уже готова, включать будем после приёмки дизайна.
 */
export function ShopScreen(): JSX.Element {
  return (
    <main className="page brutal-page">
      <header className="brutal-header">
        <h1 className="brutal-title">Магазин</h1>
        <p className="brutal-sub">Витрина готовится</p>
      </header>

      <section className="brutal-block">
        <span className="brutal-mark" aria-hidden="true">🛒</span>
        <h2 className="brutal-block-title">Магазин в разработке</h2>
        <p className="brutal-text">
          Здесь появятся вход в финальный турнир, фишки и уникальные стенки
          профиля. Пока копятся билеты за раздачи — их видно в профиле.
        </p>
      </section>

      <section className="brutal-block">
        <h3 className="brutal-block-sub">Что готово</h3>
        <ul className="brutal-list">
          <li>Билет за каждые 50 раздач</li>
          <li>Каталог товаров и лимиты на сервере</li>
          <li>Списание билетов с журналом</li>
        </ul>
      </section>
    </main>
  );
}
