import type { JSX } from 'react';

/**
 * Заглушка раздела турниров: система в разработке.
 * Кэш-игра при этом работает как обычно.
 */
export function TournamentsScreen(): JSX.Element {
  return (
    <main className="page brutal-page">
      <header className="brutal-header">
        <h1 className="brutal-title">Турниры</h1>
        <p className="brutal-sub">Раздел готовится</p>
      </header>

      <section className="brutal-block">
        <span className="brutal-mark" aria-hidden="true">🏆</span>
        <h2 className="brutal-block-title">Турнирная система в разработке</h2>
        <p className="brutal-text">
          Мы доделываем автоматический старт по времени, балансировку столов
          и финальный стол. Пока турниры недоступны — играйте в кэш.
        </p>
      </section>

      <section className="brutal-block">
        <h3 className="brutal-block-sub">Что уже готово</h3>
        <ul className="brutal-list">
          <li>Уровни блайндов с таймером и перерывом</li>
          <li>Рассадка участников и игра без зрителей</li>
          <li>Выбывания, места и призовые 50 / 30 / 20</li>
        </ul>
      </section>

      <section className="brutal-block">
        <h3 className="brutal-block-sub">Что осталось</h3>
        <ul className="brutal-list">
          <li>Балансировка столов при переходах</li>
          <li>Финальный стол на шесть мест</li>
          <li>Стабильный олл-ин со вскрытием</li>
        </ul>
      </section>
    </main>
  );
}
