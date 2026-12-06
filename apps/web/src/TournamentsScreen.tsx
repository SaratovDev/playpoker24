import type { JSX } from 'react';

/**
 * Заглушка раздела турниров: система в разработке.
 * Кэш-игра при этом работает как обычно.
 */
export function TournamentsScreen(): JSX.Element {
  return (
    <main className="page tab-page">
      <header className="tab-header">
        <h1 className="tab-title">Турниры</h1>
        <p className="tab-sub">Раздел готовится</p>
      </header>

      <section className="flat-card placeholder-card">
        <span className="placeholder-mark" aria-hidden="true">🏆</span>
        <h2 className="placeholder-title">Турнирная система в разработке</h2>
        <p className="placeholder-text">
          Мы доделываем автоматический старт по времени, балансировку столов
          и финальный стол. Пока турниры недоступны — играйте в кэш.
        </p>
      </section>

      <section className="flat-card">
        <h3 className="flat-card-title">Что уже готово</h3>
        <ul className="flat-list">
          <li>Уровни блайндов с таймером и перерывом</li>
          <li>Рассадка участников и игра без зрителей</li>
          <li>Выбывания, места и призовые 50 / 30 / 20</li>
        </ul>
      </section>

      <section className="flat-card">
        <h3 className="flat-card-title">Что осталось</h3>
        <ul className="flat-list">
          <li>Балансировка столов при переходах</li>
          <li>Финальный стол на шесть мест</li>
          <li>Стабильный олл-ин со вскрытием</li>
        </ul>
      </section>
    </main>
  );
}
