-- Недельный рейтинг: нокауты, награды и роль дилера.

-- ---------------------------------------------------------------- роль дилера

-- Дилер клуба: статус и иконка, никаких дополнительных прав и фишек.
alter table users drop constraint if exists users_role_check;
alter table users
  add constraint users_role_check
  check (role in ('player', 'dealer', 'admin', 'super_admin'));

-- ---------------------------------------------------------------- нокауты

-- Нокаут = игрок выбил соперника (тот ушёл в ноль в этой раздаче).
-- Одна строка на пару «кто выбил — кого выбил» — так легко считать обе метрики:
-- «больше всех нокаутов» и «больше всех получил нокаутов».
create table if not exists knockouts (
  id         uuid primary key default gen_random_uuid(),
  hand_id    uuid not null references hands (id) on delete cascade,
  winner_id  uuid not null references users (id) on delete cascade,
  victim_id  uuid not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (hand_id, winner_id, victim_id)
);

create index if not exists knockouts_winner_idx on knockouts (winner_id, created_at);
create index if not exists knockouts_victim_idx on knockouts (victim_id, created_at);
create index if not exists knockouts_created_idx on knockouts (created_at);

-- ---------------------------------------------------------------- награды недели

-- Итоги недели: кому что выдали. Живёт отдельно, чтобы награду нельзя было
-- выдать дважды и чтобы было видно, за что именно (место или титул).
create table if not exists rating_awards (
  id          uuid primary key default gen_random_uuid(),
  week_number integer not null,
  user_id     uuid not null references users (id) on delete cascade,
  kind        text not null check (kind in ('place', 'title')),
  title       text,
  tickets     integer not null default 0,
  chips       integer not null default 0,
  created_at  timestamptz not null default now()
);

create unique index if not exists rating_awards_once_idx
  on rating_awards (week_number, user_id, kind, coalesce(title, ''));

create index if not exists rating_awards_week_idx on rating_awards (week_number);

-- ---------------------------------------------------------------- неделя №1

-- Точка отсчёта нумерации недель: с неё считается Week #1, Week #2 и так далее.
-- Если не задана, приложение поставит ближайший понедельник.
insert into settings (key, value)
values ('rating_week_anchor', '{"start": null}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- ���� ������

-- ����� �� ������ � ��������� ����� � �������, ����� � ������� ���� �����,
-- ������ ������ ������: �� ����� � �� ������, � ��������� �������.
alter table ledger_entries drop constraint if exists ledger_entries_reason_check;
alter table ledger_entries
  add constraint ledger_entries_reason_check
  check (reason in (
    'club_purchase', 'buyin', 'cashout', 'tournament_entry',
    'tournament_prize', 'rake', 'admin_adjustment', 'rating_prize'
  ));
