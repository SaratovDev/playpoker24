-- Журнал рейка: каждая раздача, с которой клуб взял (или не взял) рейк.
-- Нужен для полного лога и графиков: из hands.rake агрегаты считать можно,
-- но нельзя увидеть, где сработал кэп и сколько рук прошло без флопа.
create table if not exists rake_entries (
  id          uuid primary key default gen_random_uuid(),
  hand_id     uuid not null references hands (id) on delete cascade,
  table_id    uuid not null references tables (id) on delete cascade,
  pot         bigint not null,
  amount      bigint not null,
  big_blind   bigint not null,
  cap         bigint not null,
  capped      boolean not null default false,
  saw_flop    boolean not null default false,
  created_at  timestamptz not null default now()
);

create unique index if not exists rake_entries_hand_idx on rake_entries (hand_id);
create index if not exists rake_entries_created_idx on rake_entries (created_at);
create index if not exists rake_entries_table_idx on rake_entries (table_id, created_at);
