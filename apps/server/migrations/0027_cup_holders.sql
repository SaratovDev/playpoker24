-- Кубы: история держателей.
--
-- Кубок переходящий: таблица хранит текущего держателя, с какого момента он им
-- стал и кто был до него. Это даёт ленту «перешёл от …» без пересчёта всей
-- истории на каждый запрос.

create table if not exists cup_holders (
  /** gravity | light_year | pulsar */
  cup           text primary key,
  user_id       uuid references users (id) on delete set null,
  since         timestamptz not null default now(),
  /** Предыдущий держатель — для ленты переходов. */
  prev_user_id  uuid references users (id) on delete set null,
  prev_since    timestamptz
);
