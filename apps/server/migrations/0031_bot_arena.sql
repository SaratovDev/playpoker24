-- Игра против ИИ: отдельные фейковые фишки и статистика.
--
-- Настоящие фишки равны рублям, поэтому игра с ботами живёт на отдельном
-- балансе: 500 фейковых фишек в сутки, кошелёк и журнал проводок не трогаются.
-- Статистика ведётся отдельно и попадает в свою таблицу рейтинга.

-- Баланс фейковых фишек и время последнего получения.
create table if not exists bot_wallets (
  user_id      uuid primary key references users (id) on delete cascade,
  balance      bigint not null default 500 check (balance >= 0),
  last_claim_at timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Статистика игры против ИИ: руки, победы, чистый результат.
create table if not exists bot_stats (
  user_id    uuid primary key references users (id) on delete cascade,
  hands      integer not null default 0,
  wins       integer not null default 0,
  net        bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Отдельный признак стола: за ним играют на фейковые фишки.
alter table tables add column if not exists is_bot_table boolean not null default false;

-- Стол против ИИ: маленькие блайнды, чтобы 500 фишек хватало на вечер.
insert into tables (name, small_blind, big_blind, min_buyin, max_buyin, max_seats, status, kind, is_bot_table)
select 'ИИ-стол', 1, 2, 100, 500, 6, 'open', 'cash', true
where not exists (
  select 1 from tables where is_bot_table = true and status = 'open'
);
