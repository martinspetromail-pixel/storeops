-- StoreOps v44zj: the owner's private staff file (owner asked 8 Dec 2026).
--  * staff_sick_calls  – who called in sick, which day(s), the reason.
--  * staff_notes       – personal notes: birthday, how they take their coffee, hobbies, anything else.
--  * staff_shift_moves – every time a shift changes hands (a coworker accepting a swap / give-away, or the owner moving it),
--                        with the shift's date and times copied in so the record survives the shift being edited or deleted.
-- Owner only: team leads and staff can't read or write any of it. Additive only.
begin;

create table if not exists public.staff_sick_calls(
 id uuid primary key default gen_random_uuid(),
 employee_id uuid not null references public.profiles(id) on delete cascade,
 store_id uuid references public.stores(id) on delete set null,
 sick_date date not null,
 until_date date check (until_date is null or until_date>=sick_date),
 reason text not null default 'Sick' check (length(trim(reason))>0),
 note text,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now());
create index if not exists staff_sick_calls_emp on public.staff_sick_calls(employee_id, sick_date desc);

create table if not exists public.staff_notes(
 employee_id uuid primary key references public.profiles(id) on delete cascade,
 birthday date,
 coffee text,
 hobbies text,
 notes text,
 updated_at timestamptz not null default now());

create table if not exists public.staff_shift_moves(
 id uuid primary key default gen_random_uuid(),
 schedule_id uuid references public.schedules(id) on delete set null,
 store_id uuid,
 work_date date not null,
 start_time time,
 end_time time,
 from_employee_id uuid references public.profiles(id) on delete set null,
 to_employee_id uuid references public.profiles(id) on delete set null,
 kind text not null check (kind in ('swap','moved')),
 moved_by uuid,
 moved_at timestamptz not null default now());
create index if not exists staff_shift_moves_from on public.staff_shift_moves(from_employee_id, work_date desc);
create index if not exists staff_shift_moves_to on public.staff_shift_moves(to_employee_id, work_date desc);

alter table public.staff_sick_calls enable row level security;
alter table public.staff_notes enable row level security;
alter table public.staff_shift_moves enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='staff_sick_calls' and policyname='staff_sick_calls_owner') then
  create policy staff_sick_calls_owner on public.staff_sick_calls for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner())); end if;
 if not exists(select 1 from pg_policies where tablename='staff_notes' and policyname='staff_notes_owner') then
  create policy staff_notes_owner on public.staff_notes for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner())); end if;
 if not exists(select 1 from pg_policies where tablename='staff_shift_moves' and policyname='staff_shift_moves_owner_read') then
  create policy staff_shift_moves_owner_read on public.staff_shift_moves for select to authenticated using ((select public.is_owner())); end if;
 if not exists(select 1 from pg_policies where tablename='staff_shift_moves' and policyname='staff_shift_moves_owner_delete') then
  create policy staff_shift_moves_owner_delete on public.staff_shift_moves for delete to authenticated using ((select public.is_owner())); end if;
end $$;
grant select, insert, update, delete on public.staff_sick_calls, public.staff_notes to authenticated;
grant select, delete on public.staff_shift_moves to authenticated;

-- Log every change of who works a shift. A coworker taking it themselves (accepting a swap / give-away) is a swap;
-- anything else (the owner transferring or editing it) is a move.
create or replace function public.storeops_log_shift_move() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.employee_id is distinct from old.employee_id then
  insert into public.staff_shift_moves(schedule_id,store_id,work_date,start_time,end_time,from_employee_id,to_employee_id,kind,moved_by)
  values(new.id,new.store_id,new.work_date,new.start_time,new.end_time,old.employee_id,new.employee_id,
         case when auth.uid() is not null and auth.uid()=new.employee_id then 'swap' else 'moved' end, auth.uid());
 end if;
 return new;
end $$;
revoke execute on function public.storeops_log_shift_move() from public, anon, authenticated;  -- trigger only
do $$ begin if not exists(select 1 from pg_trigger where tgname='schedules_log_shift_move') then
 create trigger schedules_log_shift_move after update of employee_id on public.schedules for each row execute function public.storeops_log_shift_move(); end if; end $$;

commit;
