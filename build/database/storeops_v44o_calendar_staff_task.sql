-- StoreOps v44o: calendar items can be "just for me" (no staff task) without changing the existing assignment_rule check.
begin;
alter table public.calendar_events add column if not exists staff_task boolean not null default true;
commit;
select 'v44o installed' as status;
