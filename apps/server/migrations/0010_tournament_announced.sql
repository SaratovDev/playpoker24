-- Турнир может быть анонсирован до открытия регистрации.
alter table tournaments drop constraint if exists tournaments_status_check;
alter table tournaments add constraint tournaments_status_check
  check (status in ('draft', 'announced', 'registration', 'running', 'finished', 'cancelled'));
