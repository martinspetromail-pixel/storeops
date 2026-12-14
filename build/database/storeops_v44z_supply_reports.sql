-- StoreOps v44z: staff report supplies that are running low, so the owner knows to order them. Additive only.
-- Staff report for their own store and see that store's open reports (so nobody reports the same thing twice).
-- The owner and team leads see both stores and mark each report ordered, restocked or not needed.
-- A trigger notifies the owner and team leads of each new report.
begin;

create table if not exists public.supply_reports(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 item text not null check (length(trim(item))>0),
 urgency text not null default 'low' check (urgency in ('low','out')),
 note text,
 status text not null default 'open' check (status in ('open','ordered','done','dismissed')),
 reported_by uuid default auth.uid(),
 reporter_name text,
 created_at timestamptz not null default now(),
 ordered_at timestamptz,
 closed_at timestamptz,
 handled_by uuid,
 owner_note text);
create index if not exists supply_reports_store_status on public.supply_reports(store_id, status);

alter table public.supply_reports enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='supply_reports' and policyname='supply_reports_read') then
  create policy supply_reports_read on public.supply_reports for select to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()));
 end if;
 if not exists(select 1 from pg_policies where tablename='supply_reports' and policyname='supply_reports_insert') then
  create policy supply_reports_insert on public.supply_reports for insert to authenticated
   with check ((select public.is_owner()) or (select public.storeops_is_lead()) or (store_id=(select public.my_store_id()) and reported_by=(select auth.uid())));
 end if;
 if not exists(select 1 from pg_policies where tablename='supply_reports' and policyname='supply_reports_update') then
  create policy supply_reports_update on public.supply_reports for update to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()))
   with check ((select public.is_owner()) or (select public.storeops_is_lead()));
 end if;
 if not exists(select 1 from pg_policies where tablename='supply_reports' and policyname='supply_reports_delete') then
  create policy supply_reports_delete on public.supply_reports for delete to authenticated using ((select public.is_owner()));
 end if;
end $$;
grant select, insert, update, delete on public.supply_reports to authenticated;

-- Notify the owner and team leads (everyone but the person who reported it).
create or replace function public.storeops_supply_notify() returns trigger language plpgsql security definer set search_path=public as $$
declare s text;
begin
 select name into s from public.stores where id=new.store_id;
 insert into public.notifications(store_id, employee_id, title, body, notification_type)
 select new.store_id, p.id,
  case when new.urgency='out' then 'Out of: ' else 'Running low: ' end || new.item,
  coalesce(s,'Store') || ' · reported by ' || coalesce(new.reporter_name,'staff') || coalesce(' — ' || nullif(trim(new.note),''), ''),
  'supply'
 from public.profiles p
 where p.active is not false and (p.role='owner' or coalesce(p.team_lead,false)) and p.id is distinct from new.reported_by;
 return new;
end $$;
do $$ begin
 if not exists(select 1 from pg_trigger where tgname='supply_reports_notify') then
  create trigger supply_reports_notify after insert on public.supply_reports for each row execute function public.storeops_supply_notify();
 end if;
end $$;

revoke execute on function public.storeops_supply_notify() from public, anon, authenticated;  -- trigger only

commit;
select 'v44z installed' as status;
