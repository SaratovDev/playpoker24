-- Турнир можно скрыть из лобби, не удаляя.
alter table tournaments add column if not exists hidden boolean not null default false;
