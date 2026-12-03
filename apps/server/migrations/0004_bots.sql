-- 0004_bots.sql
-- Боты: отдельный флаг у пользователя.
--
-- Бот — полноценный участник стола (нужен для внешних ключей мест и рук),
-- но с флагом is_bot: его фишки живут только за столом и не связаны
-- с кошельком. Как только за столом два живых игрока, боты убираются.

alter table users
  add column if not exists is_bot boolean not null default false;

create index if not exists users_is_bot_idx on users (is_bot) where is_bot;

-- Место, занятое ботом, помечается, чтобы его можно было убрать одним запросом.
alter table table_seats
  add column if not exists is_bot boolean not null default false;
