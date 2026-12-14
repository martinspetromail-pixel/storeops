-- StoreOps v44zi: Running Low takes three kinds of report: store supplies (bags, cups), products running low on the
-- shelf, and customer requests (something a customer asked for that we don't carry). Owner asked 8 Dec 2026.
-- Additive only: existing reports become 'supply'.
begin;
alter table public.supply_reports add column if not exists kind text not null default 'supply';
do $$ begin
 if not exists(select 1 from pg_constraint where conname='supply_reports_kind_check') then
  alter table public.supply_reports add constraint supply_reports_kind_check check (kind in ('supply','product','request'));
 end if;
end $$;

create or replace function public.storeops_supply_notify() returns trigger language plpgsql security definer set search_path=public as $$
declare s text;
begin
 select name into s from public.stores where id=new.store_id;
 insert into public.notifications(store_id, employee_id, title, body, notification_type)
 select new.store_id, p.id,
  case when new.kind='request' then 'Customer request: ' when new.urgency='out' then 'Out of: ' else 'Running low: ' end || new.item,
  coalesce(s,'Store') || ' · reported by ' || coalesce(new.reporter_name,'staff') || coalesce(' — ' || nullif(trim(new.note),''), ''),
  'supply'
 from public.profiles p
 where p.active is not false and (p.role='owner' or coalesce(p.team_lead,false)) and p.id is distinct from new.reported_by;
 return new;
end $$;
revoke execute on function public.storeops_supply_notify() from public, anon, authenticated;  -- trigger only
commit;
