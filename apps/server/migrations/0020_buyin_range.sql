-- За стол пускают от 25 до 150 ББ: приводим существующие столы к этому правилу.
update tables
set min_buyin = big_blind * 25,
    max_buyin = big_blind * 150
where kind = 'cash'
  and big_blind > 0;
