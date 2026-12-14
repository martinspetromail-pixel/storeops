-- StoreOps v44p: payroll worksheet + Ceridian pay stubs. Additive only (new tables, new private bucket, new policies).
begin;

-- Ceridian employee numbers, matched to StoreOps people. Rate and vacation pay are learned from each stub upload.
create table if not exists public.payroll_employees(
 employee_no text primary key,
 full_name text not null,
 profile_id uuid references public.profiles(id) on delete set null,
 hourly_rate numeric(10,3),
 salaried boolean not null default false,
 no_login boolean not null default false,     -- owner said this person has no StoreOps login (stubs stay owner-only)
 vac_mode text not null default 'paid',      -- 'paid' = VAC.PAY on every cheque, 'banked' = VACACC
 vac_pct numeric(5,2) not null default 4,
 stub_payday date,                            -- payday of the newest stub the rate came from
 updated_at timestamptz not null default now());
create unique index if not exists payroll_employees_profile on public.payroll_employees(profile_id) where profile_id is not null;

-- One row per pay stub (one page of the Ceridian PDF). Staff can read only their own.
create table if not exists public.pay_stubs(
 id uuid primary key default gen_random_uuid(),
 sequence_no text not null unique,            -- Ceridian "Sequence" (one per stub) – stops double uploads
 employee_no text not null,
 profile_id uuid references public.profiles(id) on delete set null,
 full_name text,
 period_start date not null,
 period_end date not null,
 payday date not null,
 reg_hours numeric(10,2) not null default 0,
 reg_amount numeric(12,2) not null default 0,
 vac_amount numeric(12,2) not null default 0,
 stat_amount numeric(12,2) not null default 0,
 gross numeric(12,2),
 net numeric(12,2),
 lines jsonb not null default '[]'::jsonb,
 file_path text not null,
 uploaded_by uuid default auth.uid(),
 created_at timestamptz not null default now());
create index if not exists pay_stubs_profile on public.pay_stubs(profile_id, payday desc);
create index if not exists pay_stubs_period on public.pay_stubs(period_start);

-- Hours from the finalized schedule uploaded for payroll (kept apart from the live schedule).
create table if not exists public.payroll_final_weeks(
 store_id uuid not null references public.stores(id),
 week_start date not null,
 file_name text,
 uploaded_at timestamptz not null default now(),
 primary key(store_id, week_start));
create table if not exists public.payroll_hours(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 week_start date not null,
 employee_id uuid not null references public.profiles(id) on delete cascade,
 work_date date not null,
 start_time time not null,
 end_time time not null,
 label text,
 created_at timestamptz not null default now());
create index if not exists payroll_hours_week on public.payroll_hours(store_id, week_start);
create index if not exists payroll_hours_emp on public.payroll_hours(employee_id, work_date);

-- Owner fixes for one person's day: hours actually worked, or a missed shift.
create table if not exists public.payroll_fixes(
 employee_id uuid not null references public.profiles(id) on delete cascade,
 work_date date not null,
 minutes integer not null check (minutes >= 0 and minutes <= 1440),
 missed boolean not null default false,
 note text,
 updated_at timestamptz not null default now(),
 primary key(employee_id, work_date));

-- Which pay periods have been sent to Ceridian.
create table if not exists public.payroll_periods(
 period_start date primary key,
 submitted_at timestamptz,
 submitted_by uuid default auth.uid(),
 note text);

alter table public.payroll_employees enable row level security;
alter table public.pay_stubs enable row level security;
alter table public.payroll_final_weeks enable row level security;
alter table public.payroll_hours enable row level security;
alter table public.payroll_fixes enable row level security;
alter table public.payroll_periods enable row level security;

do $$ declare t text; begin
 foreach t in array array['payroll_employees','pay_stubs','payroll_final_weeks','payroll_hours','payroll_fixes','payroll_periods'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_owner') then
   execute format('create policy %I on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t||'_owner', t);
  end if;
 end loop;
 if not exists(select 1 from pg_policies where tablename='pay_stubs' and policyname='pay_stubs_own') then
  create policy pay_stubs_own on public.pay_stubs for select to authenticated using (profile_id = auth.uid());
 end if;
end $$;
grant select, insert, update, delete on public.payroll_employees, public.pay_stubs, public.payroll_final_weeks, public.payroll_hours, public.payroll_fixes, public.payroll_periods to authenticated;

-- Private bucket for the stub PDFs.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
 values ('storeops-paystubs','storeops-paystubs',false,5242880,array['application/pdf'])
 on conflict (id) do nothing;
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='paystubs_owner_all') then
  create policy paystubs_owner_all on storage.objects for all to authenticated
   using (bucket_id='storeops-paystubs' and public.is_owner()) with check (bucket_id='storeops-paystubs' and public.is_owner());
 end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='paystubs_own_read') then
  create policy paystubs_own_read on storage.objects for select to authenticated
   using (bucket_id='storeops-paystubs' and exists(select 1 from public.pay_stubs s where s.file_path = storage.objects.name and s.profile_id = auth.uid()));
 end if;
end $$;
commit;
select 'v44p installed' as status;
