-- Лист ожидания на полный стол.
-- Игрок встаёт в очередь и видит свою позицию, пока место не освободилось.
create table if not exists table_waitlist (
  id         uuid primary key default gen_random_uuid(),
  table_id   uuid not null references tables (id) on delete cascade,
  user_id    uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create unique index if not exists table_waitlist_user_idx
  on table_waitlist (table_id, user_id);

create index if not exists table_waitlist_order_idx
  on table_waitlist (table_id, created_at);
