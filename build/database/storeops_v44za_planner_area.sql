-- StoreOps v44za: planner items are Work or Personal, so the planner can show work, personal or both. Additive only.
begin;
alter table public.planner_goals  add column if not exists area text not null default 'work';
alter table public.planner_todos  add column if not exists area text not null default 'work';
alter table public.planner_events add column if not exists area text not null default 'work';
do $$ declare t text; begin
 foreach t in array array['planner_goals','planner_todos','planner_events'] loop
  if not exists(select 1 from pg_constraint where conname=t||'_area_check') then
   execute format('alter table public.%I add constraint %I check (area in (''work'',''personal''))', t, t||'_area_check');
  end if;
 end loop;
end $$;
commit;
select 'v44za installed' as status;
