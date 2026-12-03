-- Призовые игрока: пишем на заявку, чтобы результат остался в истории.
alter table tournament_entries add column if not exists prize bigint not null default 0;
