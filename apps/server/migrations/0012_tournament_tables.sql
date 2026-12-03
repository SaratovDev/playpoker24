-- Турнирные столы: 9 мест, привязка к турниру.
alter table tables add column if not exists kind text not null default 'cash';
alter table tables add column if not exists tournament_id uuid references tournaments (id) on delete cascade;

create index if not exists tables_tournament_idx on tables (tournament_id);
