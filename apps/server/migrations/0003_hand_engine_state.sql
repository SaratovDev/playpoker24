-- 0003_hand_engine_state.sql
-- Контекст сессии движка на момент начала руки.
--
-- Зачем: журнал событий содержит только действия игроков. Авто-переход
-- улиц, раздача борда и расчёт шоудауна выполняются менеджером поверх
-- событий, поэтому воспроизвести руку можно только через SessionManager.resume,
-- которому нужны config, metrics и channels. Без них рука не восстанавливается
-- после перезапуска процесса.

alter table hands
  add column if not exists engine_state jsonb;

create index if not exists hands_open_idx
  on hands (table_id)
  where ended_at is null;
