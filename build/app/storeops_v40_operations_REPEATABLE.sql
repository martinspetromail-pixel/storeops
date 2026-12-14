-- StoreOps v40. Run after v37, v39 and the updated v38 migrations.
-- All new tables have RLS enabled. Authenticated staff see only their own records.
create table if not exists public.time_off_requests (
 id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id),
 employee_id uuid not null references public.profiles(id), start_date date not null,end_date date not null,
 reason text, status text not null default 'pending' check(status in ('pending','approved','denied')),
 manager_note text, reviewed_by uuid references public.profiles(id), reviewed_at timestamptz,
 created_at timestamptz not null default now(), check(end_date>=start_date)
);
alter table public.time_off_requests enable row level security;
drop policy if exists time_off_read on public.time_off_requests;
create policy time_off_read on public.time_off_requests for select to authenticated using(public.is_owner() or employee_id=auth.uid());
drop policy if exists time_off_add on public.time_off_requests;
create policy time_off_add on public.time_off_requests for insert to authenticated with check(employee_id=auth.uid() and store_id=public.my_store_id() and status='pending');
drop policy if exists time_off_owner_update on public.time_off_requests;
create policy time_off_owner_update on public.time_off_requests for update to authenticated using(public.is_owner()) with check(public.is_owner());
drop policy if exists time_off_own_cancel on public.time_off_requests;
create policy time_off_own_cancel on public.time_off_requests for delete to authenticated using(employee_id=auth.uid() and status='pending');
create index if not exists time_off_dates_idx on public.time_off_requests(store_id,start_date,end_date,status);
create table if not exists public.staff_availability (
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores(id),
 employee_id uuid not null references public.profiles(id),day_of_week integer not null check(day_of_week between 0 and 6),
 available boolean not null default true,start_time time,end_time time,
 updated_at timestamptz not null default now(),unique(employee_id,day_of_week),
 check(not available or (start_time is not null and end_time is not null and end_time>start_time))
);
alter table public.staff_availability enable row level security;
drop policy if exists availability_read on public.staff_availability;
create policy availability_read on public.staff_availability for select to authenticated using(public.is_owner() or employee_id=auth.uid());
drop policy if exists availability_add on public.staff_availability;
create policy availability_add on public.staff_availability for insert to authenticated with check(employee_id=auth.uid() and store_id=public.my_store_id());
drop policy if exists availability_change on public.staff_availability;
create policy availability_change on public.staff_availability for update to authenticated using(employee_id=auth.uid()) with check(employee_id=auth.uid() and store_id=public.my_store_id());
drop policy if exists availability_remove on public.staff_availability;
create policy availability_remove on public.staff_availability for delete to authenticated using(employee_id=auth.uid());
create table if not exists public.time_entries (
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores(id),
 employee_id uuid not null references public.profiles(id),schedule_id uuid references public.schedules(id) on delete set null,
 clock_in timestamptz not null default now(),clock_out timestamptz,break_minutes integer not null default 0 check(break_minutes between 0 and 720),
 status text not null default 'open' check(status in ('open','pending','approved')),
 manager_note text,reviewed_by uuid references public.profiles(id),reviewed_at timestamptz,
 created_at timestamptz not null default now(),check(clock_out is null or clock_out>clock_in)
);
alter table public.time_entries enable row level security;
drop policy if exists time_entries_read on public.time_entries;
create policy time_entries_read on public.time_entries for select to authenticated using(public.is_owner() or employee_id=auth.uid());
create unique index if not exists one_open_time_entry on public.time_entries(employee_id) where status='open';
create index if not exists time_entries_range on public.time_entries(store_id,clock_in);
create or replace function public.clock_shift(p_schedule_id uuid default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare entry public.time_entries%rowtype; sh public.schedules%rowtype; sid uuid;begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 select * into entry from public.time_entries where employee_id=auth.uid() and status='open' for update;
 if found then
   update public.time_entries set clock_out=now(),status='pending' where id=entry.id;
   return entry.id;
 end if;
 if not exists(select 1 from public.profiles where id=auth.uid() and role='employee' and active=true) then raise exception 'Only active staff can clock in';end if;
 if p_schedule_id is not null then
  select * into sh from public.schedules where id=p_schedule_id and employee_id=auth.uid();
  if not found then raise exception 'That shift is not assigned to you';end if;
  if sh.work_date not between (now() at time zone 'America/Toronto')::date-1 and (now() at time zone 'America/Toronto')::date then raise exception 'Select a current shift';end if;
 end if;
 insert into public.time_entries(employee_id,store_id,schedule_id) values(auth.uid(),public.my_store_id(),p_schedule_id) returning id into sid;
 return sid;
end $$;
create or replace function public.review_time_entry(p_id uuid,p_clock_in timestamptz,p_clock_out timestamptz,p_break_minutes integer,p_note text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'Owner access required';end if;
 if p_clock_in is null or p_clock_out is null or p_clock_out<=p_clock_in or p_break_minutes<0 or p_break_minutes>720 or extract(epoch from p_clock_out-p_clock_in)/60<=p_break_minutes then raise exception 'Enter valid times and break minutes';end if;
 update public.time_entries set clock_in=p_clock_in,clock_out=p_clock_out,break_minutes=p_break_minutes,status='approved',manager_note=nullif(trim(p_note),''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_id and status='pending';
 if not found then raise exception 'Entry is no longer awaiting approval';end if;
end $$;
revoke all on function public.clock_shift(uuid),public.review_time_entry(uuid,timestamptz,timestamptz,integer,text) from public;
grant execute on function public.clock_shift(uuid),public.review_time_entry(uuid,timestamptz,timestamptz,integer,text) to authenticated;
create table if not exists public.follow_up_issues (
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores(id),
 reported_by uuid not null references public.profiles(id),category text not null,description text not null,
 status text not null default 'open' check(status in ('open','resolved')),
 resolution text,assigned_to uuid references public.profiles(id),target_date date,resolved_by uuid references public.profiles(id),resolved_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.follow_up_issues enable row level security;
drop policy if exists follow_up_read on public.follow_up_issues;
create policy follow_up_read on public.follow_up_issues for select to authenticated using(public.is_owner() or reported_by=auth.uid());
drop policy if exists follow_up_add on public.follow_up_issues;
create policy follow_up_add on public.follow_up_issues for insert to authenticated with check(reported_by=auth.uid() and store_id=public.my_store_id() and status='open');
drop policy if exists follow_up_owner_update on public.follow_up_issues;
create policy follow_up_owner_update on public.follow_up_issues for update to authenticated using(public.is_owner()) with check(public.is_owner());
create table if not exists public.follow_up_reviews (
 assignment_id uuid primary key references public.task_assignments(id) on delete cascade,
 reviewed_by uuid not null references public.profiles(id),note text,reviewed_at timestamptz not null default now()
);
alter table public.follow_up_reviews enable row level security;
drop policy if exists follow_up_reviews_read on public.follow_up_reviews;
create policy follow_up_reviews_read on public.follow_up_reviews for select to authenticated using(public.is_owner());
drop policy if exists follow_up_reviews_add on public.follow_up_reviews;
create policy follow_up_reviews_add on public.follow_up_reviews for insert to authenticated with check(public.is_owner() and reviewed_by=auth.uid());
create table if not exists public.training_signoffs (
 id uuid primary key default gen_random_uuid(),article_id uuid not null references public.training_articles(id) on delete cascade,
 employee_id uuid not null references public.profiles(id),assigned_at timestamptz not null default now(),
 due_date date,signed_at timestamptz,unique(article_id,employee_id)
);
alter table public.training_signoffs enable row level security;
drop policy if exists training_signoffs_read on public.training_signoffs;
create policy training_signoffs_read on public.training_signoffs for select to authenticated using(public.is_owner() or employee_id=auth.uid());
drop policy if exists training_signoffs_assign on public.training_signoffs;
create policy training_signoffs_assign on public.training_signoffs for insert to authenticated with check(public.is_owner());
create or replace function public.sign_training(p_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and active=true) then raise exception 'Active account required';end if;
 update public.training_signoffs set signed_at=now() where id=p_id and employee_id=auth.uid() and signed_at is null;
 if not found then raise exception 'Training assignment is not available';end if;
end $$;
revoke all on function public.sign_training(uuid) from public;
grant execute on function public.sign_training(uuid) to authenticated;
