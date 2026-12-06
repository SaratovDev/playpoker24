-- Публичный профиль: краткая информация, заполняется по желанию.
alter table users add column if not exists age integer;
alter table users add column if not exists about text;
