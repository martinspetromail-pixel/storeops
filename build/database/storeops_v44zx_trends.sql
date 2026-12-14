-- StoreOps v44zx (app v63): 📈 Trends page — a saved stock value for each store and day, so the graphs fill in over time.
-- Beer & wine stock at cost is worked out here from the stock history (counts, deliveries, sales) and today's cost per pack.
-- Tobacco stock at cost is worked out by the app (Tobacco Stock / Trends page) and saved through storeops_trend_set_tobacco.
-- Owner only. Additive only. The nightly job is in storeops_cron_trends.sql (production only).
create table if not exists public.trend_snapshots(
 store_id uuid not null references public.stores(id),
 day date not null,
 alcohol_value numeric(12,2),      -- beer & wine on hand at cost (end of the day, Toronto time)
 alcohol_packs numeric(12,1),
 alcohol_no_cost int,              -- products on hand with no cost per pack (left out of the value)
 tobacco_value numeric(12,2),      -- tobacco on hand at cost, as the Tobacco Stock page works it out
 tobacco_count_date date,          -- the weekly count that value starts from
 updated_at timestamptz not null default now(),
 primary key (store_id, day));
alter table public.trend_snapshots enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='trend_snapshots' and policyname='trend_snapshots_owner') then
  create policy trend_snapshots_owner on public.trend_snapshots for all to authenticated using (public.is_owner()) with check (public.is_owner());
 end if; end $$;
grant select, insert, update on public.trend_snapshots to authenticated;

-- Beer & wine stock at the end of p_day for every store (or one). Run by the nightly job (no signed-in user) or the owner.
create or replace function public.storeops_trend_snapshot(p_day date default null, p_store uuid default null)
returns int language plpgsql security definer set search_path=public as $$
declare d date:=coalesce(p_day,(now() at time zone 'America/Toronto')::date); cut timestamptz; n int:=0; r record;
begin
 if auth.uid() is not null and not public.is_owner() then raise exception 'Only the owner can save trend figures'; end if;
 cut:=((d+1)::timestamp) at time zone 'America/Toronto';
 for r in
  select s.id store_id,
   coalesce(sum(greatest(x.qty,0)*p.unit_cost) filter (where p.unit_cost is not null),0) val,
   coalesce(sum(greatest(x.qty,0)),0) packs,
   count(*) filter (where x.qty>0 and p.unit_cost is null) nocost
  from public.stores s
  left join (select e.store_id, e.product_id, sum(e.quantity_packs) qty from public.alcohol_stock_events e where e.created_at<cut group by 1,2) x on x.store_id=s.id
  left join public.alcohol_products p on p.id=x.product_id
  where p_store is null or s.id=p_store
  group by s.id
 loop
  -- No stock history at all before this day: nothing to save for this store.
  if not exists(select 1 from public.alcohol_stock_events where store_id=r.store_id and created_at<cut) then continue; end if;
  insert into public.trend_snapshots(store_id,day,alcohol_value,alcohol_packs,alcohol_no_cost,updated_at)
  values (r.store_id,d,round(r.val,2),round(r.packs,1),r.nocost,now())
  on conflict (store_id,day) do update set alcohol_value=excluded.alcohol_value,alcohol_packs=excluded.alcohol_packs,alcohol_no_cost=excluded.alcohol_no_cost,updated_at=now();
  n:=n+1;
 end loop;
 return n;
end $$;

-- Every day from the first stock history up to today (used once to fill in the past; safe to run again).
create or replace function public.storeops_trend_backfill()
returns int language plpgsql security definer set search_path=public as $$
declare d date; last date:=(now() at time zone 'America/Toronto')::date; n int:=0;
begin
 if auth.uid() is not null and not public.is_owner() then raise exception 'Only the owner can save trend figures'; end if;
 select min((created_at at time zone 'America/Toronto')::date) into d from public.alcohol_stock_events;
 while d is not null and d<=last loop n:=n+public.storeops_trend_snapshot(d); d:=d+1; end loop;
 return n;
end $$;

-- Tobacco stock at cost for one store and day, from the app (owner only). Also refreshes beer & wine for that day.
create or replace function public.storeops_trend_set_tobacco(p_store uuid, p_day date, p_value numeric, p_count_date date)
returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() then raise exception 'Only the owner can save trend figures'; end if;
 if p_value is null or p_value<0 then raise exception 'Bad tobacco value'; end if;
 perform public.storeops_trend_snapshot(p_day,p_store);
 insert into public.trend_snapshots(store_id,day,tobacco_value,tobacco_count_date,updated_at) values (p_store,p_day,round(p_value,2),p_count_date,now())
 on conflict (store_id,day) do update set tobacco_value=excluded.tobacco_value,tobacco_count_date=excluded.tobacco_count_date,updated_at=now();
end $$;

revoke all on function public.storeops_trend_snapshot(date,uuid) from public;
revoke all on function public.storeops_trend_backfill() from public;
revoke all on function public.storeops_trend_set_tobacco(uuid,date,numeric,date) from public;
grant execute on function public.storeops_trend_snapshot(date,uuid) to authenticated;
grant execute on function public.storeops_trend_backfill() to authenticated;
grant execute on function public.storeops_trend_set_tobacco(uuid,date,numeric,date) to authenticated;

-- Fill in beer & wine back to the first stock history.
select public.storeops_trend_backfill();
