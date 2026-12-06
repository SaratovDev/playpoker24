import type { JSX } from 'react';

/** Техподдержка: как связаться и что делать, если что-то сломалось. */
export function SupportScreen(): JSX.Element {
  return (
    <main className="page brutal-page">
      <header className="brutal-header">
        <h1 className="brutal-title">Техподдержка</h1>
        <p className="brutal-sub">Поможем с фишками, доступом и столами</p>
      </header>

      <section className="brutal-block">
        <h3 className="brutal-block-sub">Написать нам</h3>
        <p className="brutal-text">
          Пишите администратору клуба в Telegram — отвечаем в течение дня.
        </p>
        <p className="brutal-text">
          Укажите ник и время: так мы быстрее найдём раздачу или операцию.
        </p>
      </section>

      <section className="brutal-block">
        <h3 className="brutal-block-sub">Частые вопросы</h3>
        <ul className="brutal-list">
          <li>Фишки покупаются у администратора, 1 фишка = 1 ₽.</li>
          <li>Вывод фишек в деньги не предусмотрен правилами клуба.</li>
          <li>Если связь прервалась — зайдите снова, раздача продолжится.</li>
          <li>Рейк 5% с банка, не больше 10 больших блайндов.</li>
        </ul>
      </section>

      <section className="brutal-block">
        <h3 className="brutal-block-sub">Проблема с доступом</h3>
        <p className="brutal-text">
          Вход только по инвайт-коду. Если код не подходит — проверьте срок
          действия или попросите новый у администратора.
        </p>
      </section>
    </main>
  );
}
