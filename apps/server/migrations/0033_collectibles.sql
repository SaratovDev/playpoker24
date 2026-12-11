-- Коллекция: серии фишек с номерами, статусы с цветом, рост цены серии.
--
-- Серии:
--   I   — Золотая фишка, 10 экземпляров, 10 000;
--   II  — Серебряная фишка, 25 экземпляров, 5 000;
--   III — Чёрная фишка, 50 экземпляров, 2 500.
-- Цена серии растёт на 10% за каждую неделю, если её не распродали.

alter table shop_purchases add column if not exists serial integer;

create unique index if not exists shop_purchases_item_serial_idx
  on shop_purchases (item_id, serial)
  where serial is not null;

alter table users add column if not exists status_color text;

-- Готовые статусы теперь с цветом.
update shop_items
   set payload = '{"presets": [
     {"text": "Лимпую с 72", "color": "#ff2a2a"},
     {"text": "Играю по дисциплине", "color": "#41ba41"},
     {"text": "Агрессивный подход", "color": "#ff7500"}
   ]}'::jsonb
 where id = 'status_preset';

-- Подсказка для витрины: базовая цена и шаг роста.
update shop_items
   set payload = coalesce(payload, '{}'::jsonb) || '{"series": "I", "metal": "gold", "growth": 0.1}'::jsonb
 where id = 'gold_chip';

insert into shop_items (id, title, description, price, kind, currency, payload, sort_order, active)
values
  (
    'silver_chip',
    'Серебряная фишка',
    'Вторая серия коллекции: 25 экземпляров с номерами. Серебро для тех, кто собирает.',
    5000,
    'collectible',
    'chips',
    '{"total": 25, "series": "II", "metal": "silver", "growth": 0.1}'::jsonb,
    11,
    true
  ),
  (
    'black_chip',
    'Чёрная фишка',
    'Третья серия: 50 экземпляров. Чёрный — новый золотой.',
    2500,
    'collectible',
    'chips',
    '{"total": 50, "series": "III", "metal": "black", "growth": 0.1}'::jsonb,
    12,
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
