-- Run after v37 and v38, before deploying v39.
-- Tasks targeted to an individual schedule row retain existing tasks RLS.
alter table public.tasks add column if not exists target_schedule_id uuid;
do $$ begin
 if not exists (select 1 from pg_constraint where conname='tasks_target_schedule_id_fkey' and conrelid='public.tasks'::regclass) then
  alter table public.tasks add constraint tasks_target_schedule_id_fkey
   foreign key (target_schedule_id) references public.schedules(id);
 end if;
end $$;
create index if not exists tasks_target_schedule_id_idx on public.tasks(target_schedule_id) where target_schedule_id is not null;
