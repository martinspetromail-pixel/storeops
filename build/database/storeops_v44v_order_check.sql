-- StoreOps v44v: order vs delivery check (additive only).
-- Orders are saved when the owner downloads the order CSV. Every received Beer Store / LCBO delivery records
-- what the document billed and what actually arrived, linked to the most recent open order for that supplier.
create table if not exists public.alcohol_orders (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 supplier text not null check (supplier in ('beer_store','lcbo')),
 order_date date not null default ((now() at time zone 'America/Toronto')::date),
 lines jsonb not null default '[]'::jsonb,   -- [{product_id,name,code,ppc,cases,packs,unit_cost}]
 total_cases int not null default 0,
 est_cost numeric(12,2),
 status text not null default 'open' check (status in ('open','received','cancelled')),
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index if not exists alcohol_orders_store_idx on public.alcohol_orders(store_id,supplier,status,created_at desc);

create table if not exists public.alcohol_delivery_checks (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 supplier text not null check (supplier in ('beer_store','lcbo')),
 import_id uuid unique references public.alcohol_imports(id) on delete set null,
 doc_ref text,
 order_id uuid references public.alcohol_orders(id) on delete set null,
 lines jsonb not null default '[]'::jsonb,  -- [{product_id,billed,received}] packs; billed null = not on the document; {label,billed} for unmatched lines
 credits jsonb not null default '{}'::jsonb, -- product_id -> 'credited' | 'written_off'
 issues int not null default 0,
 resolved boolean not null default false,
 notes text,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());
create index if not exists alcohol_delivery_checks_store_idx on public.alcohol_delivery_checks(store_id,created_at desc);

-- owner, or a team lead with the "invoices" permission
create or replace function public.storeops_order_checker() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role='owner' and active) or public.storeops_lead_can('invoices') $$;
revoke execute on function public.storeops_order_checker() from public, anon;
grant execute on function public.storeops_order_checker() to authenticated;

alter table public.alcohol_orders enable row level security;
alter table public.alcohol_delivery_checks enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='alcohol_orders' and policyname='alcohol_orders_checker') then
  create policy alcohol_orders_checker on public.alcohol_orders for all to authenticated
   using (public.storeops_order_checker()) with check (public.storeops_order_checker() and public.storeops_alcohol_staff(store_id)); end if;
 if not exists(select 1 from pg_policies where tablename='alcohol_delivery_checks' and policyname='alcohol_checks_read') then
  create policy alcohol_checks_read on public.alcohol_delivery_checks for select to authenticated using (public.storeops_order_checker()); end if;
 if not exists(select 1 from pg_policies where tablename='alcohol_delivery_checks' and policyname='alcohol_checks_update') then
  create policy alcohol_checks_update on public.alcohol_delivery_checks for update to authenticated
   using (public.storeops_order_checker()) with check (public.storeops_order_checker()); end if;
end $$;
grant select, insert, update on public.alcohol_orders to authenticated;
grant select, update on public.alcohol_delivery_checks to authenticated;

-- Count the lines where ordered / billed / received disagree (all in retail packs).
create or replace function public.storeops_alcohol_check_issues(p_check uuid) returns int language sql stable security definer set search_path=public,pg_temp as $$
 with c as (select * from public.alcohol_delivery_checks where id=p_check),
 doc as (select exists(select 1 from c, jsonb_array_elements(c.lines) l where l->>'product_id' is not null and l->>'billed' is not null) has_doc),
 o as (select (l->>'product_id') pid, sum((l->>'packs')::numeric) packs from c join public.alcohol_orders ord on ord.id=c.order_id, jsonb_array_elements(ord.lines) l group by 1),
 d as (select (l->>'product_id') pid, sum(coalesce((l->>'billed')::numeric,0)) billed, sum(coalesce((l->>'received')::numeric,0)) received
       from c, jsonb_array_elements(c.lines) l where l->>'product_id' is not null group by 1),
 x as (select coalesce(o.pid,d.pid) pid, coalesce(o.packs,0) ordered, coalesce(d.billed,0) billed, coalesce(d.received,0) received from o full join d on o.pid=d.pid)
 select count(*) filter (where ((select has_doc from doc) and billed<>received)
   or ((select order_id from c) is not null and ordered<>(case when (select has_doc from doc) then billed else received end)))::int
 from x $$;
revoke execute on function public.storeops_alcohol_check_issues(uuid) from public, anon;
grant execute on function public.storeops_alcohol_check_issues(uuid) to authenticated;

-- Called right after a delivery is received (by whoever received it). Links the newest open order for the
-- same store and supplier from the 30 days before, marks it received and tells the owner if anything differs.
create or replace function public.storeops_alcohol_record_check(p_import uuid, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_imp record; v_order uuid; v_check uuid; v_issues int; v_store text;
begin
 select * into v_imp from public.alcohol_imports where id=p_import;
 if not found or v_imp.kind not in ('beer_store','lcbo') then raise exception 'Delivery not found'; end if;
 if not public.storeops_alcohol_staff(v_imp.store_id) then raise exception 'Not allowed for this store'; end if;
 if jsonb_typeof(p_lines)<>'array' then raise exception 'Lines must be a list'; end if;
 if exists(select 1 from public.alcohol_delivery_checks where import_id=p_import) then raise exception 'This delivery was already checked'; end if;
 if exists(select 1 from jsonb_array_elements(p_lines) l where l->>'product_id' is not null and not exists(
   select 1 from public.alcohol_products p where p.id=(l->>'product_id')::uuid and p.store_id=v_imp.store_id)) then raise exception 'Product does not belong to this store'; end if;
 select id into v_order from public.alcohol_orders where store_id=v_imp.store_id and supplier=v_imp.kind and status='open'
  and created_at<=v_imp.created_at and created_at>=v_imp.created_at-interval '30 days' order by created_at desc limit 1;
 insert into public.alcohol_delivery_checks(store_id,supplier,import_id,doc_ref,order_id,lines,created_by)
 values (v_imp.store_id,v_imp.kind,p_import,v_imp.doc_ref,v_order,p_lines,auth.uid()) returning id into v_check;
 if v_order is not null then update public.alcohol_orders set status='received',updated_at=now() where id=v_order; end if;
 v_issues := public.storeops_alcohol_check_issues(v_check);
 update public.alcohol_delivery_checks set issues=v_issues, resolved=(v_issues=0) where id=v_check;
 if v_issues>0 then
  select name into v_store from public.stores where id=v_imp.store_id;
  insert into public.notifications(employee_id,store_id,title,body,notification_type)
  select p.id,null,'🚚 Delivery doesn''t match',
   format('%s %s delivery %s: %s item%s differ from %s. Open Alcohol → Order check.',v_store,case v_imp.kind when 'lcbo' then 'LCBO' else 'Beer Store' end,
    coalesce(v_imp.doc_ref,''),v_issues,case when v_issues=1 then '' else 's' end,case when v_order is null then 'the document' else 'the order' end),'order_check'
  from public.profiles p where p.active and (p.role='owner' or (p.team_lead and 'invoices'=any(coalesce(p.lead_perms,'{}'))));
 end if;
 return jsonb_build_object('check_id',v_check,'order_id',v_order,'issues',v_issues);
end $$;
revoke execute on function public.storeops_alcohol_record_check(uuid,jsonb) from public, anon;
grant execute on function public.storeops_alcohol_record_check(uuid,jsonb) to authenticated;

-- Owner/lead links a check to a different order (or none); recounts the issues.
create or replace function public.storeops_alcohol_check_link(p_check uuid, p_order uuid) returns int
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_c record; v_n int;
begin
 if not public.storeops_order_checker() then raise exception 'Owner or team lead only'; end if;
 select * into v_c from public.alcohol_delivery_checks where id=p_check; if not found then raise exception 'Check not found'; end if;
 if p_order is not null and not exists(select 1 from public.alcohol_orders where id=p_order and store_id=v_c.store_id and supplier=v_c.supplier) then raise exception 'Order is for another store or supplier'; end if;
 if v_c.order_id is not null and v_c.order_id is distinct from p_order and not exists(select 1 from public.alcohol_delivery_checks where order_id=v_c.order_id and id<>p_check) then
  update public.alcohol_orders set status='open',updated_at=now() where id=v_c.order_id and status='received'; end if;
 update public.alcohol_delivery_checks set order_id=p_order,updated_at=now() where id=p_check;
 if p_order is not null then update public.alcohol_orders set status='received',updated_at=now() where id=p_order; end if;
 v_n := public.storeops_alcohol_check_issues(p_check);
 update public.alcohol_delivery_checks set issues=v_n where id=p_check;
 return v_n;
end $$;
revoke execute on function public.storeops_alcohol_check_link(uuid,uuid) from public, anon;
grant execute on function public.storeops_alcohol_check_link(uuid,uuid) to authenticated;
