-- Идемпотентность турнирных призов:
-- один игрок не может получить приз одного турнира дважды, даже если выплата
-- запустится повторно после сбоя.
--
-- Если в базе уже есть дубли (следствие старого бага), индекс не создаём:
-- выплату защищает атомарный claim в finishTournamentIfOver, а деплой не
-- должен падать из-за исторических данных.

do $$
begin
  create unique index if not exists ledger_entries_tournament_prize_idx
    on ledger_entries (ref_id, user_id)
    where reason = 'tournament_prize' and ref_type = 'tournament';
exception
  when unique_violation then
    raise warning 'ledger_entries: есть дубли турнирных призов, уникальный индекс пропущен';
end $$;
