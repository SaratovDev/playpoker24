-- Бэкфилл журнала рейка по уже сыгранным рукам.
-- Кэп восстанавливаем из блайнда стола (10 ББ), флоп — по наличию борда.
insert into rake_entries (hand_id, table_id, pot, amount, big_blind, cap, capped, saw_flop, created_at)
select
  h.id,
  h.table_id,
  h.pot,
  h.rake,
  t.big_blind,
  t.big_blind * 10,
  (t.big_blind * 10 > 0 and h.rake >= t.big_blind * 10),
  (h.board is not null and h.board ? 'flop'),
  h.started_at
from hands h
join tables t on t.id = h.table_id
where not exists (select 1 from rake_entries r where r.hand_id = h.id)
on conflict (hand_id) do nothing;
