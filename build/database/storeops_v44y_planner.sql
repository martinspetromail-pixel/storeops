-- StoreOps v44y: the owner's personal planner. Additive only.
-- Goals (long or short term), to-dos (short or long term, optionally tied to a goal), personal calendar events,
-- and one row per day recording that the "What do you want to accomplish today?" prompt was answered or skipped.
-- Everything is private to the owner who wrote it: team leads and staff cannot read or write any of it.
begin;

create table if not exists public.planner_goals(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 title text not null,
 notes text,
 horizon text not null default 'short' check (horizon in ('short','long')),
 target_date date,
 progress integer not null default 0 check (progress between 0 and 100),
 status text not null default 'active' check (status in ('active','done','dropped')),
 done_at timestamptz,
 created_at timestamptz not null default now());

create table if not exists public.planner_todos(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 title text not null,
 notes text,
 horizon text not null default 'short' check (horizon in ('short','long')),
 due_date date,
 goal_id uuid references public.planner_goals(id) on delete set null,
 status text not null default 'open' check (status in ('open','done','dropped')),
 done_at timestamptz,
 from_checkin date,
 created_at timestamptz not null default now());

create table if not exists public.planner_events(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 title text not null,
 event_date date not null,
 start_time time,
 end_time time,
 notes text,
 created_at timestamptz not null default now());

create table if not exists public.planner_days(
 owner_id uuid not null default auth.uid(),
 day date not null,
 skipped boolean not null default false,
 answered_at timestamptz not null default now(),
 primary key(owner_id, day));

create index if not exists planner_todos_owner_due on public.planner_todos(owner_id, due_date);
create index if not exists planner_events_owner_date on public.planner_events(owner_id, event_date);
create index if not exists planner_todos_goal on public.planner_todos(goal_id);

do $$ declare t text; begin
 foreach t in array array['planner_goals','planner_todos','planner_events','planner_days'] loop
  execute format('alter table public.%I enable row level security', t);
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_own') then
   execute format('create policy %I on public.%I for all to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner())) with check (owner_id = (select auth.uid()) and (select public.is_owner()))', t||'_own', t);
  end if;
  execute format('grant select, insert, update, delete on public.%I to authenticated', t);
 end loop;
end $$;

commit;
select 'v44y installed' as status;
