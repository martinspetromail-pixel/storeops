-- StoreOps v44k: richer store calendar. Additive only.
-- calendar_events gets a type, a supplier, repeat-every-N-weeks (anchored at starts_on) and an optional end date.
-- calendar_event_done records each occurrence that was ticked off (order sent, delivery checked in, ...).
begin;
alter table public.calendar_events add column if not exists event_type text not null default 'other';
alter table public.calendar_events add column if not exists supplier text;
alter table public.calendar_events add column if not exists repeat_weeks integer not null default 1;
alter table public.calendar_events add column if not exists starts_on date;
alter table public.calendar_events add column if not exists ends_on date;
alter table public.calendar_events add column if not exists group_id uuid;   -- same event created for several stores

create table if not exists public.calendar_event_done(
 event_id uuid not null references public.calendar_events(id) on delete cascade,
 occurrence_date date not null,
 store_id uuid not null,
 done_by uuid default auth.uid(),
 done_at timestamptz not null default now(),
 note text,
 primary key(event_id, occurrence_date));
alter table public.calendar_event_done enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='calendar_event_done' and policyname='calendar_event_done_all') then
  create policy calendar_event_done_all on public.calendar_event_done for all to authenticated
   using (public.is_owner() or store_id=public.my_store_id())
   with check (public.is_owner() or store_id=public.my_store_id());
 end if;
end $$;
grant select, insert, update, delete on public.calendar_event_done to authenticated;
commit;
select 'v44k installed' as status;
