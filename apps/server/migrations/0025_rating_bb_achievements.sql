-- Рейтинг в блайндах: большой блайнд раздачи и постоянные достижения.

-- Профит в фишках нельзя сравнивать между лимитами: +3000 на 1/2 и +3000
-- на 25/50 — это +1500 BB и +60 BB. Храним блайнд каждой раздачи, чтобы
-- рейтинг считался в больших блайндах и не зависел от лимита.
alter table hands add column if not exists big_blind integer not null default 0;

-- Старым раздачам подставляем блайнд стола: он почти никогда не менялся,
-- а другой информации об исторических блайндах у нас нет.
update hands h
   set big_blind = t.big_blind
  from tables t
 where h.table_id = t.id
   and h.big_blind = 0;

create index if not exists hands_ended_idx on hands (ended_at);

-- ---------------------------------------------------------------- достижения

-- Постоянные ачивки: выдаются один раз, живут в профиле навсегда.
create table if not exists achievements (
  user_id    uuid not null references users (id) on delete cascade,
  code       text not null,
  /** Уровень: comet (Комета), planet (Планета), star (Звезда), singularity. */
  tier       text not null check (tier in ('comet', 'planet', 'star', 'singularity')),
  awarded_at timestamptz not null default now(),
  /** Число, с которым достижение получено: «150 BB в банке». */
  progress   integer,
  primary key (user_id, code)
);

create index if not exists achievements_code_idx on achievements (code);
