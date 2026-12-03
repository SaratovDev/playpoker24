-- 0001_init.sql
-- Схема клуба. Append-only таблицы защищены триггерами.
-- Та же схема описана типизированно в src/db/schema.ts — держать в согласии.

create extension if not exists plpgsql;

-- ---------------------------------------------------------------- пользователи

create table users (
  id                  uuid primary key default gen_random_uuid(),
  nickname            text not null,
  password_hash       text not null,
  role                text not null default 'player'
                        check (role in ('player', 'admin', 'super_admin')),
  status              text not null default 'active'
                        check (status in ('active', 'blocked')),
  verification_status text not null default 'unverified'
                        check (verification_status in ('unverified', 'verified', 'rejected')),
  verified_by         uuid references users (id) on delete set null,
  verified_at         timestamptz,
  consent_version     text,
  consent_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create unique index users_nickname_lower_idx on users (lower(nickname));
create index users_role_idx on users (role);

create table auth_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users (id) on delete cascade,
  token_hash   text not null,
  user_agent   text,
  ip           text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz
);

create unique index auth_sessions_token_hash_idx on auth_sessions (token_hash);
create index auth_sessions_user_idx on auth_sessions (user_id);

create table invites (
  id         uuid primary key default gen_random_uuid(),
  code       text not null,
  created_by uuid references users (id) on delete set null,
  note       text,
  used_by    uuid references users (id) on delete set null,
  used_at    timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index invites_code_idx on invites (code);

-- ------------------------------------------------------------------ кошелёк

create table wallets (
  user_id    uuid primary key references users (id) on delete cascade,
  balance    bigint not null default 0 check (balance >= 0),
  version    integer not null default 0,
  updated_at timestamptz not null default now()
);

create table ledger_entries (
  id            bigserial primary key,
  user_id       uuid not null references users (id) on delete restrict,
  delta         bigint not null check (delta <> 0),
  balance_after bigint not null check (balance_after >= 0),
  reason        text not null check (reason in (
                  'club_purchase', 'buyin', 'cashout', 'tournament_entry',
                  'tournament_prize', 'rake', 'admin_adjustment')),
  ref_type      text,
  ref_id        text,
  admin_id      uuid references users (id) on delete set null,
  note          text,
  created_at    timestamptz not null default now()
);

create index ledger_entries_user_created_idx on ledger_entries (user_id, created_at);
create index ledger_entries_reason_idx on ledger_entries (reason);

-- -------------------------------------------------------------------- столы

create table tables (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  small_blind integer not null check (small_blind > 0),
  big_blind   integer not null check (big_blind > 0),
  min_buyin   bigint not null check (min_buyin > 0),
  max_buyin   bigint not null check (max_buyin >= min_buyin),
  max_seats   integer not null default 6 check (max_seats between 2 and 9),
  status      text not null default 'open'
                check (status in ('open', 'paused', 'closed')),
  created_at  timestamptz not null default now(),
  constraint tables_blinds_check check (big_blind >= small_blind)
);

create table table_seats (
  id         uuid primary key default gen_random_uuid(),
  table_id   uuid not null references tables (id) on delete cascade,
  seat_index integer not null check (seat_index >= 0),
  user_id    uuid not null references users (id) on delete restrict,
  status     text not null default 'occupied'
               check (status in ('occupied', 'sitting_out', 'reserved')),
  stack      bigint not null default 0 check (stack >= 0),
  joined_at  timestamptz not null default now()
);

create unique index table_seats_position_idx on table_seats (table_id, seat_index);
create unique index table_seats_user_idx on table_seats (table_id, user_id);

-- --------------------------------------------------------------------- руки

create table hands (
  id               uuid primary key default gen_random_uuid(),
  table_id         uuid not null references tables (id) on delete restrict,
  hand_number      integer not null,
  initial_snapshot jsonb not null,
  board            jsonb,
  pot              bigint not null default 0 check (pot >= 0),
  rake             bigint not null default 0 check (rake >= 0),
  started_at       timestamptz not null default now(),
  ended_at         timestamptz
);

create index hands_table_number_idx on hands (table_id, hand_number);

create table hand_events (
  hand_id     uuid not null references hands (id) on delete restrict,
  event_index integer not null check (event_index >= 0),
  payload     jsonb not null,
  occurred_at timestamptz not null default now(),
  primary key (hand_id, event_index)
);

-- ------------------------------------------------------------------ турниры

create table tournaments (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null,
  status               text not null default 'draft'
                         check (status in ('draft', 'registration', 'running', 'finished', 'cancelled')),
  buyin                bigint not null check (buyin >= 0),
  fee                  bigint not null default 0 check (fee >= 0),
  starting_stack       bigint not null check (starting_stack > 0),
  addon_price          bigint not null default 0 check (addon_price >= 0),
  addon_stack          bigint not null default 0 check (addon_stack >= 0),
  guarantee            bigint not null default 0 check (guarantee >= 0),
  starts_at            timestamptz not null,
  blind_structure      jsonb not null,
  payout_structure     jsonb not null,
  late_reg_until_level integer not null default 0 check (late_reg_until_level >= 0),
  max_entries          integer check (max_entries is null or max_entries > 0),
  created_at           timestamptz not null default now()
);

create table tournament_entries (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments (id) on delete cascade,
  user_id       uuid not null references users (id) on delete restrict,
  reentries     integer not null default 0 check (reentries >= 0),
  addons        integer not null default 0 check (addons >= 0),
  stack         bigint not null default 0 check (stack >= 0),
  status        text not null default 'registered'
                  check (status in ('registered', 'playing', 'eliminated', 'paid')),
  registered_at timestamptz not null default now()
);

create unique index tournament_entries_user_idx on tournament_entries (tournament_id, user_id);

create table tournament_seats (
  tournament_id uuid not null references tournaments (id) on delete cascade,
  user_id       uuid not null references users (id) on delete restrict,
  table_no      integer not null check (table_no >= 0),
  seat_no       integer not null check (seat_no >= 0),
  assigned_at   timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

create unique index tournament_seats_position_idx
  on tournament_seats (tournament_id, table_no, seat_no);

-- -------------------------------------------------------------------- аудит

create table audit_log (
  id          bigserial primary key,
  actor_id    uuid references users (id) on delete set null,
  action      text not null,
  target_type text,
  target_id   text,
  payload     jsonb,
  ip          text,
  created_at  timestamptz not null default now()
);

create index audit_log_created_idx on audit_log (created_at);
create index audit_log_actor_idx on audit_log (actor_id);

-- ---------------------------------------------------------------- настройки

create table settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

insert into settings (key, value)
values ('registration_mode', '{"mode":"invite"}'::jsonb);

-- ------------------------------------------------- защита append-only таблиц

create or replace function forbid_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'Таблица % доступна только на добавление: изменения запрещены',
    tg_table_name;
end;
$$;

create trigger ledger_entries_append_only
  before update or delete on ledger_entries
  for each row execute function forbid_mutation();

create trigger hand_events_append_only
  before update or delete on hand_events
  for each row execute function forbid_mutation();

create trigger audit_log_append_only
  before update or delete on audit_log
  for each row execute function forbid_mutation();
