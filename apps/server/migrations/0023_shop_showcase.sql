-- Витрина магазина: две валюты, 3D-сцены товаров и разблокировки.

-- Чем платим: билеты (активность) или фишки (рубли).
alter table shop_items add column if not exists currency text not null default 'tickets';
alter table shop_items drop constraint if exists shop_items_currency_check;
alter table shop_items
  add constraint shop_items_currency_check check (currency in ('tickets', 'chips'));

-- Параметры 3D-сцены карточки: надписи и цвета. Новый товар = новая строка.
alter table shop_items add column if not exists scene jsonb;

-- Виды товаров: добавляем стенки, фишки и смену ника.
alter table shop_items drop constraint if exists shop_items_kind_check;
alter table shop_items
  add constraint shop_items_kind_check
  check (kind in ('chips', 'tournament_entry', 'cosmetic', 'banner', 'trophy', 'nickname'));

-- Что уже куплено и чем владеет игрок.
alter table users add column if not exists banner_unlocks jsonb not null default '[]'::jsonb;
alter table users add column if not exists trophy text;
-- Право на смену ника: покупается в магазине, тратится в профиле.
alter table users add column if not exists nickname_change_credits integer not null default 0;

-- ---------------------------------------------------------------- каталог

insert into shop_items (id, title, description, price, kind, currency, payload, limit_per_week, sort_order, active, scene)
values
  (
    'banner_gold',
    'Золотая стенка',
    'Уникальная золотая рамка профиля. Видна всем, кто открывает вашу страницу.',
    12,
    'banner',
    'tickets',
    '{"banner":"gold"}'::jsonb,
    1,
    10,
    true,
    '{"face":["GOLD","BANNER"],"back":"Saratov","rim":"CHECK-CHECK POKER CLUB SARATOV","engraving":"GOLD BANNER","accent":"#e9d3a0","velvet":"#3b0816"}'::jsonb
  ),
  (
    'trophy_blackberry',
    'Фишка Monster Winrate',
    'Объёмная фишка на стенке профиля — та самая, с гравировкой Blackberry.',
    15,
    'trophy',
    'tickets',
    '{"trophy":"blackberry"}'::jsonb,
    1,
    20,
    true,
    '{"face":["MONSTER","WINRATE"],"back":"Blackberry","rim":"CHECK-CHECK POKER CLUB SARATOV","engraving":"MONSTER WINRATE","accent":"#e9d3a0","velvet":"#3b0816"}'::jsonb
  ),
  (
    'nickname_change',
    'Смена ника',
    'Один раз сменить ник. Ссылка /@новый-ник заработает сразу.',
    500,
    'nickname',
    'chips',
    '{"changes":1}'::jsonb,
    1,
    30,
    true,
    '{"face":["NEW","NAME"],"back":"Saratov","rim":"CHECK-CHECK POKER CLUB SARATOV","engraving":"NEW NAME","accent":"#8ac6ff","velvet":"#0b1a2a"}'::jsonb
  )
on conflict (id) do nothing;
