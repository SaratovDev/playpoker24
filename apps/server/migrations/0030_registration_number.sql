-- Номер регистрации: порядковый номер игрока в клубе.
--
-- Задумка владельца: первым ста игрокам — памятные жетоны с номером.
-- Номер получают только новые регистрации; старые аккаунты остаются без него.
-- Номер 1 закреплён за Blackberry.

alter table users add column if not exists registration_number integer;

create unique index if not exists users_registration_number_idx
  on users (registration_number)
  where registration_number is not null;

-- Последовательность начинается с 2: первый номер уже занят.
create sequence if not exists registration_number_seq start with 2;

update users
   set registration_number = 1
 where lower(nickname) = lower('Blackberry')
   and registration_number is null;
