-- Настраиваемые перерывы турнира.
--
-- Раньше перерыв был жёстко после 6-го уровня на 10 минут. Теперь это поля
-- турнира: после какого уровня и сколько секунд.

alter table tournaments add column if not exists break_after_level integer not null default 6;
alter table tournaments add column if not exists break_seconds integer not null default 600;
