-- Новые виды товаров: коллекционные и статусы.
alter table shop_items drop constraint if exists shop_items_kind_check;
alter table shop_items add constraint shop_items_kind_check
  check (kind in ('chips', 'tournament_entry', 'cosmetic', 'banner', 'trophy', 'nickname', 'collectible', 'status_custom', 'status_preset'));

-- Магазин: коллекционные фишки и статусы профиля.
--
-- Тестовые шуточные товары убираем. Оставляем настоящие вещи:
--   * Золотая фишка — 10 экземпляров с номерами, 10 000 фишек;
--   * Свой статус — до 40 символов вместо «Игрок», 2 500 фишек;
--   * Готовый статус — один из трёх, 1 500 фишек.

alter table users add column if not exists status_kind text;
alter table users add column if not exists status_text text;
alter table users add column if not exists gold_chip_no integer;

create unique index if not exists users_gold_chip_no_idx
  on users (gold_chip_no)
  where gold_chip_no is not null;

update shop_items set active = false where id like 'joke_%';

insert into shop_items (id, title, description, price, kind, currency, payload, sort_order, active)
values
  (
    'gold_chip',
    'Золотая фишка',
    'Коллекционная фишка с личным номером: всего 10 штук. Вторая серия будет, но этих номеров больше не будет.',
    10000,
    'collectible',
    'chips',
    '{"total": 10, "series": "I"}'::jsonb,
    10,
    true
  ),
  (
    'status_custom',
    'Свой статус',
    'Своя строка в профиле вместо «Игрок» — до 40 символов. Можно менять текст когда угодно.',
    2500,
    'status_custom',
    'chips',
    '{}'::jsonb,
    20,
    true
  ),
  (
    'status_preset',
    'Готовый статус',
    'Один из трёх статусов клуба. Дальше можно переключаться между ними бесплатно.',
    1500,
    'status_preset',
    'chips',
    '{"presets": ["Лимпую с 72", "Играю по дисциплине", "Агрессивный подход"]}'::jsonb,
    30,
    true
  )
on conflict (id) do update set
  title = excluded.title,
  description = excluded.description,
  price = excluded.price,
  kind = excluded.kind,
  currency = excluded.currency,
  payload = excluded.payload,
  sort_order = excluded.sort_order,
  active = true;
