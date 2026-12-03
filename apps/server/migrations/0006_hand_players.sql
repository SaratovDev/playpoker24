-- Участники каждой руки: без этой таблицы нельзя построить ни историю,
-- ни статистику игрока — поиск по JSONB в снапшоте был бы дорогим.
create table if not exists hand_players (
  hand_id     uuid not null references hands (id) on delete cascade,
  user_id     uuid not null references users (id) on delete cascade,
  seat_index  integer not null,
  net         bigint not null default 0,
  hole_cards  jsonb,
  revealed    boolean not null default false,
  primary key (hand_id, user_id)
);

create index if not exists hand_players_user_idx on hand_players (user_id, hand_id);
