-- Незавершённые раздачи после падения сервера.
--
-- Состояние руки живёт в памяти, а стеки пишутся в базу только в конце
-- раздачи. После рестарта незавершённая рука отменяется: фишки остаются
-- такими, какими были до её начала, ничего не теряется и не дублируется.

alter table hands add column if not exists aborted_at timestamptz;
alter table hands add column if not exists abort_reason text;
