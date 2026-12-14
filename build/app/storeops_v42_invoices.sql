-- StoreOps v42. Run after the v41 migration. Safe to rerun.
begin;
create table if not exists public.purchase_invoices (
 id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id),
 supplier text not null, invoice_number text not null, invoice_date date not null,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(store_id,supplier,invoice_number)
);
create table if not exists public.purchase_invoice_items (
 id uuid primary key default gen_random_uuid(), invoice_id uuid not null references public.purchase_invoices(id) on delete cascade,
 line_number integer not null, product_code text, description text not null, pack_size text,
 units_per_case integer not null check(units_per_case>0), quantity_cases numeric not null check(quantity_cases>0),
 case_cost numeric(12,2) not null check(case_cost>=0), unit_cost numeric generated always as (round(case_cost/units_per_case,4)) stored,
 unique(invoice_id,line_number)
);
create index if not exists invoice_items_code_idx on public.purchase_invoice_items(product_code);
create index if not exists invoice_date_idx on public.purchase_invoices(invoice_date desc);
alter table public.purchase_invoices enable row level security;
alter table public.purchase_invoice_items enable row level security;
drop policy if exists owner_read_invoices on public.purchase_invoices;
create policy owner_read_invoices on public.purchase_invoices for select to authenticated using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner'));
drop policy if exists owner_read_invoice_items on public.purchase_invoice_items;
create policy owner_read_invoice_items on public.purchase_invoice_items for select to authenticated using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner'));
create or replace function public.storeops_approve_invoice(p_store_id uuid,p_supplier text,p_invoice_number text,p_invoice_date date,p_items jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_item jsonb; v_n integer:=0;
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and role='owner') then raise exception 'Owner access required';end if;
 if not exists(select 1 from public.stores where id=p_store_id) then raise exception 'Unknown store';end if;
 if nullif(trim(p_supplier),'') is null or nullif(trim(p_invoice_number),'') is null or p_invoice_date is null or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 300 then raise exception 'Invalid invoice';end if;
 insert into public.purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by)
 values(p_store_id,trim(p_supplier),trim(p_invoice_number),p_invoice_date,auth.uid()) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_n:=v_n+1;
  insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost)
  values(v_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),nullif(trim(v_item->>'pack_size'),''),(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 return v_id;
end $$;
revoke all on function public.storeops_approve_invoice(uuid,text,text,date,jsonb) from public,anon;
grant execute on function public.storeops_approve_invoice(uuid,text,text,date,jsonb) to authenticated;
create or replace view public.invoice_cost_changes with (security_invoker=true) as
with priced as (
 select i.store_id,i.supplier,i.invoice_number,i.invoice_date,i.created_at,t.description,t.product_code,t.pack_size,t.units_per_case,t.unit_cost,
 lag(t.unit_cost) over(partition by i.store_id,lower(i.supplier),coalesce(nullif(t.product_code,''),lower(t.description)) order by i.invoice_date,i.created_at,t.line_number) previous_unit_cost,
 lag(t.units_per_case) over(partition by i.store_id,lower(i.supplier),coalesce(nullif(t.product_code,''),lower(t.description)) order by i.invoice_date,i.created_at,t.line_number) previous_pack_units
 from public.purchase_invoice_items t join public.purchase_invoices i on i.id=t.invoice_id
)
select store_id,supplier,invoice_number,invoice_date,description,product_code,pack_size,units_per_case,unit_cost,previous_unit_cost,(previous_pack_units is distinct from units_per_case) pack_changed
from priced where previous_unit_cost is not null and (unit_cost is distinct from previous_unit_cost or previous_pack_units is distinct from units_per_case);
grant select on public.invoice_cost_changes to authenticated;
-- Remove the optional v42 scan counter if an earlier draft was applied.
drop function if exists public.storeops_reserve_invoice_scan();
drop table if exists public.invoice_scan_usage;
commit;
