-- Названия столов и новый лимит heads-up 25/50.
--
-- Столы получили имена вместо «NL 5/10»: Starter, Raiser, Titan, Duel, Deadlock.
-- Дополнительные столы того же лимита сохраняют номер («Raiser #2»).

update tables
   set name = (case
         when max_seats = 6 and small_blind = 1  and big_blind = 2  then 'Starter'
         when max_seats = 6 and small_blind = 5  and big_blind = 10 then 'Raiser'
         when max_seats = 6 and small_blind = 25 and big_blind = 50 then 'Titan'
         when max_seats = 2 and small_blind = 5  and big_blind = 10 then 'Duel'
         when max_seats = 2 and small_blind = 25 and big_blind = 50 then 'Deadlock'
         else name
       end)
       || coalesce(' ' || substring(name from '(#[0-9]+)$'), '')
 where status = 'open';
