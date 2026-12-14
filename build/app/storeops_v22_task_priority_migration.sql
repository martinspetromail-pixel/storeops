-- StoreOps v22: task priority
-- Run AFTER the existing StoreOps migrations.

alter table public.tasks
  add column if not exists priority text not null default 'normal';

alter table public.tasks
  drop constraint if exists tasks_priority_check;

alter table public.tasks
  add constraint tasks_priority_check
  check (priority in ('low','normal','high','critical'));
