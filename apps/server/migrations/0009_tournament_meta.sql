-- Параметры турнира, которых не хватало для рейка и ребаев.
alter table tournaments add column if not exists rebuys_allowed integer not null default 0;
alter table tournaments add column if not exists rake_percent integer not null default 20;
alter table tournaments add column if not exists level_seconds integer not null default 600;

-- Дата может быть не назначена: турнир анонсирован, но день ещё не выбран.
alter table tournaments alter column starts_at drop not null;
