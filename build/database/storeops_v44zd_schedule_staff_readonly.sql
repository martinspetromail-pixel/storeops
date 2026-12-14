-- StoreOps v44zd: staff can see their store's schedule but cannot change any shift directly.
-- Before: schedules_all let anyone at a store add, change or delete any shift at that store.
-- After:  the owner (schedules_all) and team leads (schedules_lead) change shifts; staff only read their own store's shifts.
-- Staff still give away or swap their own shifts through request_shift_offer / respond_shift_offer (security definer):
-- only the shift's holder can offer it, and only the invited coworker can accept it.
-- Also adds shift_transfers, which respond_shift_offer writes when an offer is accepted but which was missing,
-- so accepting any offer failed. Read by the owner, team leads and the two people involved; written only by that function.
begin;

alter table public.schedules enable row level security;

do $$ begin
 if exists(select 1 from pg_policies where schemaname='public' and tablename='schedules' and policyname='schedules_all') then
  alter policy schedules_all on public.schedules using (public.is_owner()) with check (public.is_owner());
 else
  create policy schedules_all on public.schedules for all to authenticated using (public.is_owner()) with check (public.is_owner());
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='schedules' and policyname='schedules_staff_read') then
  create policy schedules_staff_read on public.schedules for select to authenticated using (store_id = (select public.my_store_id()));
 end if;
end $$;

create table if not exists public.shift_transfers(
 id uuid primary key default gen_random_uuid(),
 schedule_id uuid references public.schedules(id) on delete set null,
 from_employee_id uuid references public.profiles(id) on delete set null,
 to_employee_id uuid references public.profiles(id) on delete set null,
 note text,
 transferred_at timestamptz not null default now());
create index if not exists shift_transfers_when on public.shift_transfers(transferred_at desc);
alter table public.shift_transfers enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='shift_transfers' and policyname='shift_transfers_read') then
  create policy shift_transfers_read on public.shift_transfers for select to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or from_employee_id = (select auth.uid()) or to_employee_id = (select auth.uid()));
 end if;
end $$;
grant select on public.shift_transfers to authenticated;

commit;
select 'v44zd installed' as status;
