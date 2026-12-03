-- 0002_auth.sql
-- Блокировка входа после перебора и учёт неудачных попыток.
-- Счётчик живёт в БД, а не в памяти: перезапуск сервера не должен
-- сбрасывать защиту от подбора пароля.

alter table users
  add column if not exists failed_login_attempts integer not null default 0,
  add column if not exists locked_until timestamptz,
  add column if not exists last_login_at timestamptz;

create index if not exists users_locked_idx
  on users (locked_until)
  where locked_until is not null;
