-- Уведомления о достижениях: показываем игроку один раз.

alter table achievements add column if not exists seen boolean not null default false;

create index if not exists achievements_unseen_idx
  on achievements (user_id, seen);
