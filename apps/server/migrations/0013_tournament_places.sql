-- Место выбывания и время: нужно для выплат и рейтинга.
alter table tournament_entries add column if not exists place integer;
alter table tournament_entries add column if not exists eliminated_at timestamptz;
