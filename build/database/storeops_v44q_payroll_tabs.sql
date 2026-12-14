-- StoreOps v44q: payroll settings + stat holiday table + "not sure" day flag; staff tabs (items staff take, charged at cost).
-- Additive only.
begin;

-- payroll settings (overtime threshold, vacation pay in stat pay), owner-only
create table if not exists public.payroll_settings(key text primary key, value text not null, updated_at timestamptz not null default now());
alter table public.payroll_settings enable row level security;
do $$ begin if not exists(select 1 from pg_policies where tablename='payroll_settings' and policyname='payroll_settings_owner') then
 create policy payroll_settings_owner on public.payroll_settings for all to authenticated using (public.is_owner()) with check (public.is_owner()); end if; end $$;
grant select, insert, update, delete on public.payroll_settings to authenticated;
insert into public.payroll_settings(key,value) values ('ot_threshold_hours','44'),('stat_include_vacation','true') on conflict (key) do nothing;

-- Ontario public holidays (verified). The app falls back to its built-in list for years not here.
create table if not exists public.stat_holidays(holiday_date date primary key, name text not null);
alter table public.stat_holidays enable row level security;
do $$ begin if not exists(select 1 from pg_policies where tablename='stat_holidays' and policyname='stat_holidays_owner') then
 create policy stat_holidays_owner on public.stat_holidays for all to authenticated using (public.is_owner()) with check (public.is_owner()); end if; end $$;
grant select, insert, update, delete on public.stat_holidays to authenticated;
insert into public.stat_holidays(holiday_date,name) values
 ('2026-01-01','New Year''s Day'),('2026-02-16','Family Day'),('2026-04-03','Good Friday'),('2026-05-18','Victoria Day'),('2026-07-01','Canada Day'),
 ('2026-09-07','Labour Day'),('2026-10-12','Thanksgiving'),('2026-12-25','Christmas Day'),('2026-12-26','Boxing Day'),
 ('2027-01-01','New Year''s Day'),('2027-02-15','Family Day'),('2027-03-26','Good Friday'),('2027-05-24','Victoria Day'),('2027-07-01','Canada Day'),
 ('2027-09-06','Labour Day'),('2027-10-11','Thanksgiving'),('2027-12-25','Christmas Day'),('2027-12-26','Boxing Day')
 on conflict (holiday_date) do nothing;

-- a day the owner isn't sure about (e.g. a hard-to-read sticker on the paper schedule)
alter table public.payroll_fixes add column if not exists uncertain boolean not null default false;

-- ---------- staff tabs ----------
-- Barcode -> what it is and where its cost comes from (an invoice product, or a typed cost). Owner-only.
create table if not exists public.tab_items(
 barcode text primary key,
 name text not null,
 supplier text,
 product_code text,
 invoice_desc text,
 manual_cost numeric(10,4),
 updated_at timestamptz not null default now());
alter table public.tab_items enable row level security;
do $$ begin if not exists(select 1 from pg_policies where tablename='tab_items' and policyname='tab_items_owner') then
 create policy tab_items_owner on public.tab_items for all to authenticated using (public.is_owner()) with check (public.is_owner()); end if; end $$;
grant select, insert, update, delete on public.tab_items to authenticated;

create table if not exists public.staff_tab_entries(
 id uuid primary key default gen_random_uuid(),
 employee_id uuid not null references public.profiles(id) on delete cascade,
 store_id uuid references public.stores(id),
 barcode text,
 item_name text not null,
 qty numeric(8,2) not null default 1 check (qty > 0 and qty <= 100),
 unit_cost numeric(10,4),
 cost_source text,
 taken_on date not null default (now() at time zone 'America/Toronto')::date,
 deducted_period date,            -- pay period it was taken off in (set when payroll is marked sent)
 created_at timestamptz not null default now());
create index if not exists staff_tab_emp on public.staff_tab_entries(employee_id, taken_on);
create index if not exists staff_tab_barcode on public.staff_tab_entries(barcode) where unit_cost is null;
alter table public.staff_tab_entries enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='staff_tab_entries' and policyname='staff_tab_owner') then
  create policy staff_tab_owner on public.staff_tab_entries for all to authenticated using (public.is_owner()) with check (public.is_owner()); end if;
 if not exists(select 1 from pg_policies where tablename='staff_tab_entries' and policyname='staff_tab_own_read') then
  create policy staff_tab_own_read on public.staff_tab_entries for select to authenticated using (employee_id = auth.uid()); end if;
end $$;
grant select, insert, update, delete on public.staff_tab_entries to authenticated;

-- Most recent cost for a barcode: typed cost, else the newest approved invoice line for the linked product, else the alcohol catalogue cost.
create or replace function public.storeops_tab_price(p_barcode text)
returns table(name text, unit_cost numeric, source text)
language plpgsql stable security definer set search_path=public as $$
declare t public.tab_items; r record; a record;
begin
 select * into t from public.tab_items where barcode=p_barcode;
 if found then
  if t.manual_cost is not null then return query select t.name, t.manual_cost, 'set by owner'::text; return; end if;
  if t.product_code is not null or t.invoice_desc is not null then
   select coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) as c, pi.invoice_date, pi.supplier into r
     from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
    where lower(trim(coalesce(pi.supplier,'')))=lower(trim(coalesce(t.supplier,'')))
      and (case when coalesce(t.product_code,'')<>'' then trim(coalesce(i.product_code,''))=trim(t.product_code) else lower(trim(coalesce(i.description,'')))=lower(trim(t.invoice_desc)) end)
      and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null
    order by pi.invoice_date desc, pi.created_at desc limit 1;
   if found then return query select t.name, round(r.c,4), ('invoice '||r.supplier||' '||r.invoice_date)::text; return; end if;
  end if;
  return query select t.name, null::numeric, null::text; return;
 end if;
 select ap.name, ap.unit_cost into a from public.alcohol_products ap where ap.upc=p_barcode and ap.active order by ap.unit_cost nulls last limit 1;
 if found then return query select a.name, round(a.unit_cost,4), case when a.unit_cost is null then null else 'alcohol catalogue' end; return; end if;
 return;
end $$;

-- Preview for the person scanning (name + their price), and adding to their own tab.
create or replace function public.storeops_tab_lookup(p_barcode text)
returns json language plpgsql stable security definer set search_path=public as $$
declare r record;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'Sign in required'; end if;
 select * into r from public.storeops_tab_price(trim(p_barcode));
 if not found then return json_build_object('known',false); end if;
 return json_build_object('known',true,'name',r.name,'unit_cost',r.unit_cost);
end $$;

create or replace function public.storeops_tab_add(p_barcode text, p_qty numeric, p_name text)
returns json language plpgsql volatile security definer set search_path=public as $$
declare me public.profiles; v_id uuid; v_name text; v_cost numeric; v_src text; b text:=nullif(trim(coalesce(p_barcode,'')),'');
begin
 select * into me from public.profiles where id=auth.uid() and active;
 if not found then raise exception 'Sign in required'; end if;
 if p_qty is null or p_qty<=0 or p_qty>100 then raise exception 'Quantity must be between 1 and 100'; end if;
 if b is not null then select pr.name, pr.unit_cost, pr.source into v_name, v_cost, v_src from public.storeops_tab_price(b) pr; end if;
 if v_name is null then v_name:=left(coalesce(nullif(trim(p_name),''),'Item '||coalesce(b,'without barcode')),120); end if;
 insert into public.staff_tab_entries(employee_id,store_id,barcode,item_name,qty,unit_cost,cost_source)
  values (me.id, me.store_id, b, v_name, p_qty, v_cost, v_src) returning id into v_id;
 return json_build_object('id',v_id,'name',v_name,'unit_cost',v_cost);
end $$;

-- Staff can take back their own entry on the same day, until it has been deducted.
create or replace function public.storeops_tab_remove(p_id uuid)
returns void language plpgsql volatile security definer set search_path=public as $$
begin
 delete from public.staff_tab_entries where id=p_id and employee_id=auth.uid() and deducted_period is null
   and taken_on=(now() at time zone 'America/Toronto')::date;
 if not found then raise exception 'Only today''s entries can be removed — ask the owner'; end if;
end $$;

-- Owner: after linking a barcode, price the entries that were waiting for a cost (not yet deducted).
create or replace function public.storeops_tab_reprice(p_barcode text)
returns integer language plpgsql volatile security definer set search_path=public as $$
declare v_name text; v_cost numeric; v_src text; n integer;
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 select pr.name, pr.unit_cost, pr.source into v_name, v_cost, v_src from public.storeops_tab_price(p_barcode) pr;
 if v_cost is null then return 0; end if;
 update public.staff_tab_entries set unit_cost=v_cost, cost_source=v_src, item_name=coalesce(v_name,item_name)
  where barcode=p_barcode and unit_cost is null and deducted_period is null;
 get diagnostics n=row_count; return n;
end $$;
revoke all on function public.storeops_tab_price(text) from public, anon, authenticated;
grant execute on function public.storeops_tab_reprice(text) to authenticated;
grant execute on function public.storeops_tab_lookup(text) to authenticated;
grant execute on function public.storeops_tab_add(text,numeric,text) to authenticated;
grant execute on function public.storeops_tab_remove(uuid) to authenticated;
commit;
select 'v44q installed' as status;
