-- Магазин недели: каталог и покупки. Цены хранятся на сервере,
-- клиент присылает только идентификатор товара.
create table if not exists shop_items (
  id           text primary key,
  title        text not null,
  description  text not null default '',
  price        integer not null check (price > 0),
  kind         text not null check (kind in ('chips', 'tournament_entry', 'cosmetic')),
  amount       integer,
  payload      jsonb,
  limit_per_week integer,
  sort_order   integer not null default 0,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists shop_purchases (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users (id) on delete cascade,
  item_id    text not null references shop_items (id) on delete restrict,
  price      integer not null,
  created_at timestamptz not null default now()
);

create index if not exists shop_purchases_user_idx
  on shop_purchases (user_id, created_at desc);

insert into shop_items (id, title, description, price, kind, amount, payload, limit_per_week, sort_order)
values
  ('final_entry', 'Вход в финальный турнир', 'Гарантированное место в турнире воскресенья', 5, 'tournament_entry', null, '{"tournament":"week_final"}'::jsonb, 1, 10),
  ('chips_1000', '1 000 фишек', 'Зачисляются на баланс сразу после покупки', 3, 'chips', 1000, null, 3, 20),
  ('frame_dice', 'Рамка профиля «Дикая»', 'Косметика для профиля: рамка с кубиками', 2, 'cosmetic', null, '{"frame":"dice"}'::jsonb, 1, 30),
  ('avatar_joker', 'Аватар «Джокер»', 'Косметика для профиля: аватар недели', 2, 'cosmetic', null, '{"avatar":"joker"}'::jsonb, 1, 40)
on conflict (id) do nothing;
