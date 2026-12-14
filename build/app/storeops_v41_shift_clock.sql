-- Run after v40. Shift-linked punches, operating-hours flags, audited removal.
alter table public.time_entries add column if not exists work_date date;
alter table public.time_entries add column if not exists shift_name text;
alter table public.time_entries add column if not exists outside_operating_hours boolean not null default false;
alter table public.time_entries add column if not exists deleted_at timestamptz;
alter table public.time_entries add column if not exists deleted_by uuid references public.profiles(id);
alter table public.time_entries add column if not exists deletion_reason text;
update public.time_entries e set work_date=coalesce(s.work_date,(e.clock_in at time zone 'America/Toronto')::date),shift_name=s.shift_name
from (select e0.id,e0.clock_in,sh.work_date,sh.shift_name from public.time_entries e0 left join public.schedules sh on sh.id=e0.schedule_id) s
where e.id=s.id and e.work_date is null;
drop index if exists public.one_open_time_entry;
create unique index one_open_time_entry on public.time_entries(employee_id) where status='open' and deleted_at is null;
create index if not exists time_entries_work_date_idx on public.time_entries(store_id,work_date) where deleted_at is null;

create or replace function public.store_operating_at(p_store_id uuid,p_at timestamptz)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 with local_clock as (
  select (p_at at time zone 'America/Toronto')::time as local_time,
    extract(dow from (p_at at time zone 'America/Toronto'))::int as weekday
 ), matched as (
  select h.*,c.local_time,c.weekday from public.store_hours h cross join local_clock c
  where h.store_id=p_store_id and h.day_of_week in (c.weekday,(c.weekday+6)%7)
 )
 select case when count(*)=0 then null else bool_or(
  (day_of_week=weekday and (open_time=close_time or
     (open_time<close_time and local_time>=open_time and local_time<close_time) or
     (open_time>close_time and local_time>=open_time)))
  or (day_of_week=(weekday+6)%7 and open_time>close_time and local_time<close_time)
 ) end from matched
$$;
revoke all on function public.store_operating_at(uuid,timestamptz) from public;

create or replace function public.clock_shift(p_schedule_id uuid default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare entry public.time_entries%rowtype; sh public.schedules%rowtype; sid uuid;
 shift_start timestamptz;shift_end timestamptz;at_time timestamptz:=now();open_now boolean;
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 select * into entry from public.time_entries where employee_id=auth.uid() and status='open' and deleted_at is null for update;
 if found then
  if p_schedule_id is not null and entry.schedule_id is distinct from p_schedule_id then raise exception 'Clock out of the shift you clocked into';end if;
  open_now:=public.store_operating_at(entry.store_id,at_time);
  update public.time_entries set clock_out=at_time,status='pending',outside_operating_hours=outside_operating_hours or open_now is false where id=entry.id;
  return entry.id;
 end if;
 if p_schedule_id is null then raise exception 'Select one of your scheduled shifts to clock in';end if;
 if not exists(select 1 from public.profiles where id=auth.uid() and role='employee' and active=true) then raise exception 'Only active staff can clock in';end if;
 select * into sh from public.schedules where id=p_schedule_id and employee_id=auth.uid();
 if not found then raise exception 'This shift is no longer assigned to you';end if;
 shift_start:=(sh.work_date+sh.start_time) at time zone 'America/Toronto';
 shift_end:=((sh.work_date+sh.end_time)+case when sh.end_time<=sh.start_time then interval '1 day' else interval '0 days' end) at time zone 'America/Toronto';
 if at_time<shift_start-interval '90 minutes' or at_time>shift_end then raise exception 'You can clock into this shift from 90 minutes before its start until it ends; ask your manager to correct a missed punch';end if;
 open_now:=public.store_operating_at(sh.store_id,at_time);
 insert into public.time_entries(employee_id,store_id,schedule_id,work_date,shift_name,clock_in,outside_operating_hours)
 values(auth.uid(),sh.store_id,sh.id,sh.work_date,sh.shift_name,at_time,open_now is false) returning id into sid;
 return sid;
end $$;

create or replace function public.remove_time_entry(p_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare entry public.time_entries%rowtype;
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 select * into entry from public.time_entries where id=p_id for update;
 if not found or entry.deleted_at is not null then raise exception 'Punch no longer available';end if;
 if not public.is_owner() and (entry.employee_id<>auth.uid() or entry.status='approved') then
  raise exception 'Only a manager can remove an approved punch or another staff member''s punch';
 end if;
 if nullif(trim(p_reason),'') is null then raise exception 'Enter a reason for removing the punch';end if;
 update public.time_entries set deleted_at=now(),deleted_by=auth.uid(),deletion_reason=trim(p_reason) where id=p_id;
end $$;
revoke all on function public.remove_time_entry(uuid,text) from public;
grant execute on function public.remove_time_entry(uuid,text) to authenticated;

-- Prevent a manager from approving a removed punch.
create or replace function public.review_time_entry(p_id uuid,p_clock_in timestamptz,p_clock_out timestamptz,p_break_minutes integer,p_note text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'Owner access required';end if;
 if p_clock_in is null or p_clock_out is null or p_clock_out<=p_clock_in or p_break_minutes is null or p_break_minutes<0 or p_break_minutes>720 or extract(epoch from p_clock_out-p_clock_in)/60<=p_break_minutes then raise exception 'Enter valid times and break minutes';end if;
 update public.time_entries set clock_in=p_clock_in,clock_out=p_clock_out,break_minutes=p_break_minutes,status='approved',manager_note=nullif(trim(p_note),''),reviewed_by=auth.uid(),reviewed_at=now()
 where id=p_id and status='pending' and deleted_at is null;
 if not found then raise exception 'Entry is no longer awaiting approval';end if;
end $$;

-- Owner correction for a missed punch, linked to its original scheduled shift.
create or replace function public.add_time_entry_for_shift(p_schedule_id uuid,p_clock_in timestamptz,p_clock_out timestamptz,p_break_minutes integer,p_note text)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare sh public.schedules%rowtype; sid uuid; open_in boolean; open_out boolean;
begin
 if not public.is_owner() then raise exception 'Owner access required';end if;
 select * into sh from public.schedules where id=p_schedule_id;
 if not found then raise exception 'Scheduled shift not found';end if;
 if p_clock_in is null or p_clock_out is null or p_clock_out<=p_clock_in or p_break_minutes is null or p_break_minutes<0 or p_break_minutes>720 or extract(epoch from p_clock_out-p_clock_in)/60<=p_break_minutes then raise exception 'Enter valid times and break minutes';end if;
 if p_clock_in < ((sh.work_date+sh.start_time) at time zone 'America/Toronto')-interval '1 day'
    or p_clock_in > ((sh.work_date+sh.start_time) at time zone 'America/Toronto')+interval '1 day'
    or p_clock_out>p_clock_in+interval '24 hours' then raise exception 'Times must be close to the selected shift and less than 24 hours apart';end if;
 if nullif(trim(p_note),'') is null then raise exception 'Enter a correction note';end if;
 open_in:=public.store_operating_at(sh.store_id,p_clock_in);open_out:=public.store_operating_at(sh.store_id,p_clock_out);
 insert into public.time_entries(employee_id,store_id,schedule_id,work_date,shift_name,clock_in,clock_out,break_minutes,status,manager_note,reviewed_by,reviewed_at,outside_operating_hours)
 values(sh.employee_id,sh.store_id,sh.id,sh.work_date,sh.shift_name,p_clock_in,p_clock_out,p_break_minutes,'approved',trim(p_note),auth.uid(),now(),open_in is false or open_out is false)
 returning id into sid;
 return sid;
end $$;
revoke all on function public.add_time_entry_for_shift(uuid,timestamptz,timestamptz,integer,text) from public;
grant execute on function public.add_time_entry_for_shift(uuid,timestamptz,timestamptz,integer,text) to authenticated;
