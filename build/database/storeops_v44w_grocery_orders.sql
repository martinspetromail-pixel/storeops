-- StoreOps v44w: suggested orders for Core-Mark, Walmart and other grocery suppliers (additive only).
-- Weekly Bulloch sales (same PDF as the alcohol import) + pricebook items + invoices (which supplier you actually buy each item from).
-- Orders are a refill of what sold since the last order for that supplier, in that supplier's pack size, carrying part packs forward.

-- who may use ordering: owner, or a team lead with the new "orders" permission
create or replace function public.storeops_orders_manager() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select public.is_owner() or public.storeops_lead_can('orders') $$;
revoke execute on function public.storeops_orders_manager() from public, anon;
grant execute on function public.storeops_orders_manager() to authenticated;

-- POS names in the sales report lose their spaces ("LayClassic235gFRIL"); compare names on letters and digits only
create or replace function public.storeops_poskey(p text) returns text language sql immutable set search_path=public,pg_temp as $$
 select nullif(upper(regexp_replace(regexp_replace(coalesce(p,''),',\s*Each\s*$','','i'),'[^A-Za-z0-9%]','','g')),'') $$;

alter table public.tab_items add column if not exists pos_key text;
alter table public.tab_items add column if not exists pb_pack numeric;
alter table public.tab_items add column if not exists pb_case_cost numeric;
alter table public.tab_items add column if not exists pb_supplier text;          -- supplier as printed on the pricebook report (never changed by invoice matching)
alter table public.tab_items add column if not exists order_from text;           -- owner's choice of supplier (e.g. 'Walmart'); null = learned
alter table public.tab_items add column if not exists order_mult numeric;        -- owner's order pack size; null = from invoices / pricebook
alter table public.tab_items add column if not exists order_skip boolean not null default false;
create or replace function public.storeops_tab_poskey_trg() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.pos_key := public.storeops_poskey(new.name); return new; end $$;
drop trigger if exists tab_items_poskey on public.tab_items;
create trigger tab_items_poskey before insert or update of name on public.tab_items for each row execute function public.storeops_tab_poskey_trg();
update public.tab_items set pos_key=public.storeops_poskey(name) where pos_key is distinct from public.storeops_poskey(name);
update public.tab_items set pb_supplier=supplier where pb_supplier is null and from_pricebook;
create index if not exists tab_items_poskey_idx on public.tab_items(pos_key);

-- Weekly sales (all items, not just alcohol)
create table if not exists public.grocery_sales_imports (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 file_sha256 text not null,
 file_name text,
 period_start date not null,
 period_end date not null,
 line_count int not null default 0,
 units numeric not null default 0,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 unique (store_id, file_sha256),
 check (period_end >= period_start));
create table if not exists public.grocery_sales (
 id bigserial primary key,
 import_id uuid not null references public.grocery_sales_imports(id) on delete cascade,
 store_id uuid not null references public.stores(id),
 pos_key text not null,
 name text,
 department text,
 units numeric not null,
 net numeric);
create index if not exists grocery_sales_store_key on public.grocery_sales(store_id, pos_key);
create index if not exists grocery_sales_import on public.grocery_sales(import_id);

-- Owner-confirmed links from an invoice line (e.g. a Walmart receipt description) to a pricebook item
create table if not exists public.grocery_item_links (
 id uuid primary key default gen_random_uuid(),
 supkey text not null,
 line_key text not null,          -- supplier item # (code key) or the normalized description
 barcode text not null references public.tab_items(barcode) on delete cascade,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 unique (supkey, line_key));

-- Placed orders (or the starting point) per store and supplier
create table if not exists public.grocery_orders (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 supkey text not null,
 supplier text not null,
 kind text not null default 'placed' check (kind in ('placed','start')),
 source text not null default 'storeops' check (source in ('storeops','invoice','start')),
 placed_on date not null,
 sales_through date not null,     -- sales up to and including this day are covered by this order
 lines jsonb not null default '[]'::jsonb, -- [{barcode,name,code,mult,sold,carry_in,suggested,ordered,carry}] quantities in units; suggested/ordered in packs
 total_packs numeric not null default 0,
 est_cost numeric(12,2),
 invoice_id uuid,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now());
create index if not exists grocery_orders_store_sup on public.grocery_orders(store_id, supkey, sales_through desc, created_at desc);

alter table public.grocery_sales_imports enable row level security;
alter table public.grocery_sales enable row level security;
alter table public.grocery_item_links enable row level security;
alter table public.grocery_orders enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='grocery_sales_imports' and policyname='grocery_imports_read') then
  create policy grocery_imports_read on public.grocery_sales_imports for select to authenticated using (public.storeops_orders_manager()); end if;
 if not exists(select 1 from pg_policies where tablename='grocery_sales' and policyname='grocery_sales_read') then
  create policy grocery_sales_read on public.grocery_sales for select to authenticated using (public.storeops_orders_manager()); end if;
 if not exists(select 1 from pg_policies where tablename='grocery_item_links' and policyname='grocery_links_all') then
  create policy grocery_links_all on public.grocery_item_links for all to authenticated using (public.storeops_orders_manager()) with check (public.storeops_orders_manager()); end if;
 if not exists(select 1 from pg_policies where tablename='grocery_orders' and policyname='grocery_orders_all') then
  create policy grocery_orders_all on public.grocery_orders for all to authenticated using (public.storeops_orders_manager()) with check (public.storeops_orders_manager()); end if;
 -- ordering needs the pricebook list (names, packs, costs)
 if not exists(select 1 from pg_policies where tablename='tab_items' and policyname='tab_items_orders_read') then
  create policy tab_items_orders_read on public.tab_items for select to authenticated using (public.storeops_orders_manager()); end if;
end $$;
grant select on public.grocery_sales_imports, public.grocery_sales to authenticated;
grant select, insert, update, delete on public.grocery_item_links, public.grocery_orders to authenticated;

-- Save one sales report. p_lines: [{key,name,department,units,net}] (already summed per item).
create or replace function public.storeops_grocery_import(p_store uuid, p_sha text, p_file text, p_start date, p_end date, p_lines jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_dupe record; v_n int; v_u numeric;
begin
 if not (public.storeops_orders_manager() or public.is_owner()) then raise exception 'Owner or team lead with ordering only'; end if;
 if not public.storeops_alcohol_staff(p_store) then raise exception 'Not allowed for this store'; end if;
 if p_start is null or p_end is null or p_end<p_start then raise exception 'Report dates are missing or invalid'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'No items in the report'; end if;
 perform pg_advisory_xact_lock(hashtextextended('grocery-sales:'||p_store::text,0));
 select * into v_dupe from public.grocery_sales_imports where store_id=p_store and file_sha256=lower(p_sha);
 if found then return jsonb_build_object('import_id',v_dupe.id,'duplicate',true); end if;
 select * into v_dupe from public.grocery_sales_imports where store_id=p_store and daterange(period_start,period_end,'[]') && daterange(p_start,p_end,'[]') limit 1;
 if found then raise exception 'OVERLAP: sales for % to % overlap a report already saved for ordering (% to %).', p_start, p_end, v_dupe.period_start, v_dupe.period_end; end if;
 insert into public.grocery_sales_imports(store_id,file_sha256,file_name,period_start,period_end) values (p_store,lower(p_sha),left(p_file,200),p_start,p_end) returning id into v_id;
 insert into public.grocery_sales(import_id,store_id,pos_key,name,department,units,net)
 select v_id,p_store,public.storeops_poskey(coalesce(l->>'key',l->>'name')),left(l->>'name',160),left(l->>'department',80),(l->>'units')::numeric,nullif(l->>'net','')::numeric
 from jsonb_array_elements(p_lines) l where public.storeops_poskey(coalesce(l->>'key',l->>'name')) is not null and coalesce((l->>'units')::numeric,0)<>0;
 select count(*),coalesce(sum(units),0) into v_n,v_u from public.grocery_sales where import_id=v_id;
 update public.grocery_sales_imports set line_count=v_n,units=v_u where id=v_id;
 return jsonb_build_object('import_id',v_id,'lines',v_n,'units',v_u);
end $$;
revoke execute on function public.storeops_grocery_import(uuid,text,text,date,date,jsonb) from public, anon;
grant execute on function public.storeops_grocery_import(uuid,text,text,date,date,jsonb) to authenticated;

-- Units sold per item after p_since (exclusive) up to the newest report; a report that straddles p_since counts in proportion.
create or replace function public.storeops_grocery_sold(p_store uuid, p_since date)
returns table(pos_key text, name text, department text, units numeric, sales_through date)
language sql stable security definer set search_path=public,pg_temp as $$
 with imp as (select i.*, greatest(0,(i.period_end-greatest(i.period_start-1,p_since)))::numeric / (i.period_end-i.period_start+1) frac
              from public.grocery_sales_imports i where i.store_id=p_store and i.period_end>p_since and public.storeops_orders_manager()),
 thru as (select max(period_end) d from imp)
 select s.pos_key, max(s.name), max(s.department), round(sum(s.units*imp.frac),3), (select d from thru)
 from public.grocery_sales s join imp on imp.id=s.import_id group by s.pos_key $$;
revoke execute on function public.storeops_grocery_sold(uuid,date) from public, anon;
grant execute on function public.storeops_grocery_sold(uuid,date) to authenticated;

-- Every invoice line of the last p_days tied to a pricebook item where possible: owner link, supplier item #, or the item's matched invoice product.
create or replace function public.storeops_grocery_sources(p_days int default 180)
returns table(barcode text, supkey text, supplier text, product_code text, description text, units_per_case numeric, quantity numeric, unit_cost numeric,
              invoice_date date, store_id uuid, invoice_id uuid, line_key text)
language sql stable security definer set search_path=public,pg_temp as $$
 select coalesce(lk.barcode, pbc.barcode, tm.barcode), public.storeops_supkey(pi.supplier), pi.supplier, nullif(trim(i.product_code),''), i.description,
        nullif(i.units_per_case,0)::numeric, i.quantity_cases::numeric,
        round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4), pi.invoice_date, pi.store_id, pi.id,
        coalesce(public.storeops_codekey(i.product_code), public.storeops_norm(i.description))
 from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
 left join lateral (select l.barcode from public.grocery_item_links l where l.supkey=public.storeops_supkey(pi.supplier)
   and l.line_key in (public.storeops_codekey(i.product_code), public.storeops_norm(i.description)) limit 1) lk on true
 left join lateral (select t.barcode from public.tab_items t where public.storeops_codekey(i.product_code) is not null
   and public.storeops_codekey(t.vendor_code)=public.storeops_codekey(i.product_code)
   and public.storeops_supkey(coalesce(t.pb_supplier,t.supplier))=public.storeops_supkey(pi.supplier) limit 1) pbc on lk.barcode is null
 left join lateral (select t.barcode from public.tab_items t where t.product_code is not null and public.storeops_codekey(i.product_code)=public.storeops_codekey(t.product_code)
   and public.storeops_supkey(t.supplier)=public.storeops_supkey(pi.supplier) limit 1) tm on lk.barcode is null and pbc.barcode is null
 where public.storeops_orders_manager() and pi.invoice_date >= current_date - p_days and coalesce(i.description,'')<>''
   and public.storeops_supkey(pi.supplier) not in ('lcbo','beer','nowp','anth','open') $$;
revoke execute on function public.storeops_grocery_sources(int) from public, anon;
grant execute on function public.storeops_grocery_sources(int) to authenticated;

-- Pricebook items that look like an invoice description (for linking Walmart lines): same size, most similar name.
create or replace function public.storeops_grocery_suggest(p_desc text)
returns table(barcode text, name text, supplier text, score real)
language sql stable security definer set search_path=public,extensions,pg_temp as $$
 select t.barcode, t.name, coalesce(t.pb_supplier,t.supplier), word_similarity(public.storeops_norm(t.name), public.storeops_norm(p_desc))
 from public.tab_items t
 where public.storeops_orders_manager()
   and (cardinality(public.storeops_sizes(p_desc))=0 or public.storeops_sizes(t.name) && public.storeops_sizes(p_desc))
 order by word_similarity(public.storeops_norm(t.name), public.storeops_norm(p_desc)) desc limit 8 $$;
revoke execute on function public.storeops_grocery_suggest(text) from public, anon;
grant execute on function public.storeops_grocery_suggest(text) to authenticated;

-- Owner / lead sets where an item is ordered from, its pack size, or stops ordering it.
create or replace function public.storeops_grocery_item_set(p_barcode text, p_order_from text, p_mult numeric, p_skip boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.storeops_orders_manager() then raise exception 'Owner or team lead with ordering only'; end if;
 if p_mult is not null and (p_mult<=0 or p_mult>10000) then raise exception 'Pack size must be a positive number'; end if;
 update public.tab_items set order_from=nullif(trim(p_order_from),''), order_mult=p_mult, order_skip=coalesce(p_skip,false), updated_at=now() where barcode=p_barcode;
 if not found then raise exception 'Item not found'; end if;
end $$;
revoke execute on function public.storeops_grocery_item_set(text,text,numeric,boolean) from public, anon;
grant execute on function public.storeops_grocery_item_set(text,text,numeric,boolean) to authenticated;

create index if not exists tab_items_vcode_key on public.tab_items(public.storeops_codekey(vendor_code));
create index if not exists tab_items_pcode_key on public.tab_items(public.storeops_codekey(product_code));
