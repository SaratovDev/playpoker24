-- Билеты активности: начисляем за каждые 50 раздач, тратим в магазине недели.
create table if not exists ticket_entries (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users (id) on delete cascade,
  amount     integer not null,
  reason     text not null check (reason in ('activity', 'shop', 'bonus', 'adjust')),
  milestone  integer,
  note       text,
  created_at timestamptz not null default now()
);

-- Один билет на веху: повторная раздача не начислит второй раз.
create unique index if not exists ticket_entries_milestone_idx
  on ticket_entries (user_id, milestone)
  where milestone is not null;

create index if not exists ticket_entries_user_idx
  on ticket_entries (user_id, created_at desc);
