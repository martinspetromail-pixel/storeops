-- StoreOps v68 (migration v44zz): price comparison, Phase 1. Additive only (new tables and functions; nothing changed or dropped).
-- Where to buy each item: Core-Mark (delivery, prices from the pricebook and Core-Mark invoices) or Walmart, Food Basics,
-- No Frills (pickup, prices from saved product pages checked weekly by the work PC, or typed in by the owner from a flyer,
-- receipt or shelf tag). Every item ↔ store link is verified by the owner once; prices are only ever read from that link.
-- Owner, or a team lead with the "orders" permission (storeops_orders_manager), like the other ordering tables.
begin;

-- ---------- The stores / suppliers we buy from ----------
create table if not exists public.buy_sources (
 id uuid primary key default gen_random_uuid(),
 key text not null unique check (key ~ '^[a-z0-9_]{2,30}$'),
 name text not null check (length(trim(name)) between 1 and 60),
 kind text not null check (kind in ('wholesale','retail')),
 branch text,                               -- which location (prices can differ by store)
 address text,
 url_base text,                             -- product links must start with this (e.g. https://www.walmart.ca/)
 delivery text not null default 'pickup' check (delivery in ('delivery','pickup','in_store')),
 order_weekday int check (order_weekday between 0 and 6),   -- 0 = Sunday
 pickup_weekday int check (pickup_weekday between 0 and 6),
 order_minimum numeric(10,2),
 minimum_note text,
 fee_flat numeric(10,2) not null default 0 check (fee_flat >= 0),
 fee_note text,
 trip_threshold numeric(10,2) not null default 25 check (trip_threshold >= 0),
 price_method text not null default 'manual' check (price_method in ('pricebook','web','manual')),
 is_baseline boolean not null default false,  -- savings are shown against this store (Core-Mark)
 active boolean not null default true,
 sort int not null default 0,
 blocked_note text,                         -- set when the website refused the weekly check
 blocked_at timestamptz,
 updated_at timestamptz not null default now()
);
insert into public.buy_sources(key,name,kind,delivery,order_weekday,order_minimum,minimum_note,trip_threshold,price_method,is_baseline,sort,url_base)
values ('coremark','Core-Mark','wholesale','delivery',5,1500,'Includes cigarettes',0,'pricebook',true,1,null),
       ('walmart','Walmart','retail','pickup',null,50,null,25,'web',false,2,'https://www.walmart.ca/'),
       ('foodbasics','Food Basics','retail','pickup',null,50,null,25,'web',false,3,'https://www.foodbasics.ca/'),
       ('nofrills','No Frills','retail','pickup',null,50,null,25,'web',false,4,'https://www.nofrills.ca/')
on conflict (key) do nothing;

-- ---------- Items being compared (start with the top 20) ----------
create table if not exists public.pc_items (
 barcode text primary key references public.tab_items(barcode) on delete cascade,
 shelf_life_days int check (shelf_life_days > 0),
 note text,
 added_by uuid default auth.uid(),
 added_at timestamptz not null default now()
);

-- ---------- Verified link: my item at one store ----------
create table if not exists public.source_items (
 id uuid primary key default gen_random_uuid(),
 source_id uuid not null references public.buy_sources(id) on delete cascade,
 barcode text not null references public.tab_items(barcode) on delete cascade,
 store_sku text,                            -- Core-Mark item code / store's product number
 product_url text,
 name_seen text,                            -- the store's own product name, as checked by the owner
 size_seen text,
 gtin_seen text,                            -- UPC/GTIN shown on the store's page, if any
 units_per_pack numeric not null default 1 check (units_per_pack > 0),  -- sellable units in what the store sells
 status text not null default 'proposed' check (status in ('proposed','verified','broken','not_carried')),
 proposed_by text check (proposed_by in ('pricebook_upc','invoice','receipt','search','manual')),
 verified_by uuid,
 verified_at timestamptz,
 broken_reason text,
 broken_at timestamptz,
 note text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (source_id, barcode, units_per_pack)
);
create index if not exists source_items_barcode_idx on public.source_items(barcode);

-- ---------- Weekly check runs (work PC) ----------
create table if not exists public.price_check_runs (
 id uuid primary key default gen_random_uuid(),
 device_id uuid references public.salesmix_devices(id),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 planned int not null default 0,
 ok int not null default 0,
 failed int not null default 0,
 blocked int not null default 0,
 note text
);

-- ---------- Every price seen (history; never overwritten) ----------
create table if not exists public.price_checks (
 id bigserial primary key,
 source_item_id uuid not null references public.source_items(id) on delete cascade,
 checked_at timestamptz not null default now(),
 price_date date not null default ((now() at time zone 'America/Toronto')::date),  -- the day the price was true
 method text not null check (method in ('web','pricebook','invoice','receipt','flyer','manual')),
 regular_price numeric(10,2) check (regular_price >= 0),  -- price of one pack as the store sells it
 sale_price numeric(10,2) check (sale_price >= 0),
 multibuy_qty int check (multibuy_qty >= 2),
 multibuy_price numeric(10,2) check (multibuy_price >= 0),
 limit_qty int check (limit_qty >= 1),
 in_stock text not null default 'unknown' check (in_stock in ('yes','no','unknown')),
 sale_starts date,
 sale_ends date,
 status text not null default 'ok' check (status in ('ok','not_found','changed','blocked','error')),
 evidence text,
 run_id uuid references public.price_check_runs(id),
 created_by uuid default auth.uid(),
 check (status <> 'ok' or regular_price is not null or sale_price is not null or multibuy_price is not null),
 check ((multibuy_qty is null) = (multibuy_price is null))
);
create index if not exists price_checks_item_idx on public.price_checks(source_item_id, checked_at desc);

-- ---------- Security ----------
alter table public.buy_sources enable row level security;
alter table public.pc_items enable row level security;
alter table public.source_items enable row level security;
alter table public.price_check_runs enable row level security;
alter table public.price_checks enable row level security;
do $$ declare t text; begin
 foreach t in array array['buy_sources','pc_items','source_items','price_checks'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_orders') then
   execute format('create policy %I on public.%I for all to authenticated using (public.storeops_orders_manager()) with check (public.storeops_orders_manager())', t||'_orders', t);
  end if; end loop;
 if not exists(select 1 from pg_policies where tablename='price_check_runs' and policyname='price_check_runs_orders') then
  create policy price_check_runs_orders on public.price_check_runs for select to authenticated using (public.storeops_orders_manager()); end if;
end $$;
revoke all on public.buy_sources, public.pc_items, public.source_items, public.price_checks, public.price_check_runs from anon;
grant select, insert, update, delete on public.buy_sources, public.pc_items, public.source_items, public.price_checks to authenticated;
grant select on public.price_check_runs to authenticated;
grant usage on sequence public.price_checks_id_seq to authenticated;

-- Owner edits to a link: stamp who verified it and when; a changed link (URL, SKU, pack) needs verifying again.
create or replace function public.storeops_source_items_trg() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 new.updated_at := now();
 if tg_op='UPDATE' and old.status='verified' and new.status='verified' and
    (new.product_url is distinct from old.product_url or new.store_sku is distinct from old.store_sku or new.units_per_pack is distinct from old.units_per_pack) then
  new.status := 'proposed'; new.verified_at := null; new.verified_by := null;
 end if;
 if new.status='verified' and (tg_op='INSERT' or old.status is distinct from 'verified') then new.verified_at := now(); new.verified_by := auth.uid(); new.broken_reason := null; new.broken_at := null; end if;
 if new.status='broken' and (tg_op='INSERT' or old.status is distinct from 'broken') then new.broken_at := now(); end if;
 return new;
end $$;
drop trigger if exists source_items_stamp on public.source_items;
create trigger source_items_stamp before insert or update on public.source_items for each row execute function public.storeops_source_items_trg();

-- ---------- Items to choose from: what sold, linked to the pricebook by till name, minus tobacco, alcohol, lotto,
-- fuel and the brands that deliver themselves (Coke, Pepsi, Red Bull, Jack Link's, Great Canadian Meat, Krispy Kernels).
create or replace function public.storeops_pc_candidates(p_from date)
returns table(barcode text, name text, department text, supplier text, retail_price numeric, units numeric, net numeric,
              cost_each numeric, spend numeric, days int, compared boolean)
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_days int;
begin
 if not public.storeops_orders_manager() then raise exception 'Owner or team lead with ordering only'; end if;
 select greatest(1, max(period_end) - greatest(p_from, min(period_start)) + 1) into v_days
   from public.grocery_sales_imports where period_end >= p_from;
 return query
 with s as (select gs.pos_key, sum(gs.units) u, sum(gs.net) n, max(gs.department) dept
              from public.grocery_sales gs join public.grocery_sales_imports i on i.id=gs.import_id
             where i.period_end >= p_from group by gs.pos_key),
      t as (select distinct on (ti.pos_key) ti.* from public.tab_items ti where ti.pos_key is not null
             order by ti.pos_key, ti.from_pricebook desc, ti.updated_at desc nulls last),
      j as (select t.barcode, t.name, coalesce(t.department, s.dept) dep, coalesce(t.pb_supplier, t.supplier) sup, t.retail_price rp, s.u, s.n,
                   coalesce(t.manual_cost, case when t.pb_pack > 0 and t.pb_case_cost > 0 then t.pb_case_cost / t.pb_pack end, t.pb_cost) ce
              from s join t on t.pos_key = s.pos_key
             where s.u > 0
               and coalesce(t.pb_supplier, t.supplier, '') !~* '(coca|pepsi|red ?bull|jack ?link|great canadian meat|krispy)'
               and coalesce(t.department, '') || ' ' || coalesce(s.dept, '') !~* '(cig|tobac|vape|vuse|cigar|nicotine|liquor|alcool|beer|bi[eè]re|wine|vin |cooler|cider|lott|scratch|on-line|ticket)'
               and t.name !~* ',\s*carton')
 select j.barcode, j.name, j.dep, j.sup, j.rp, j.u, j.n, round(j.ce, 4), round(j.u * j.ce, 2), v_days,
        exists(select 1 from public.pc_items p where p.barcode = j.barcode)
   from j order by j.u * coalesce(j.ce, 0) desc nulls last, j.n desc;
end $$;
revoke execute on function public.storeops_pc_candidates(date) from public, anon;
grant execute on function public.storeops_pc_candidates(date) to authenticated;

-- ---------- Core-Mark: propose links by UPC (pricebook item code = Core-Mark item code; exact, no name matching) ----------
create or replace function public.storeops_pc_propose_coremark() returns int
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_src uuid; v_n int;
begin
 if not public.storeops_orders_manager() then raise exception 'Owner or team lead with ordering only'; end if;
 select id into v_src from public.buy_sources where key='coremark';
 insert into public.source_items(source_id, barcode, store_sku, name_seen, units_per_pack, status, proposed_by)
 select v_src, t.barcode, t.vendor_code,
        coalesce((select i.description from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
                   where pi.supplier ~* 'core.?mark' and i.product_code=t.vendor_code order by pi.invoice_date desc limit 1), t.name),
        coalesce(nullif(t.pb_pack,0),
                 (select i.units_per_case from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
                   where pi.supplier ~* 'core.?mark' and i.product_code=t.vendor_code and i.units_per_case>0 order by pi.invoice_date desc limit 1), 1),
        'proposed', 'pricebook_upc'
   from public.pc_items p join public.tab_items t on t.barcode=p.barcode
  where coalesce(t.pb_supplier, t.supplier, '') ~* 'core.?mark' and coalesce(t.vendor_code,'') <> ''
    and not exists (select 1 from public.source_items x where x.source_id=v_src and x.barcode=t.barcode)
 on conflict do nothing;
 get diagnostics v_n = row_count;
 return v_n;
end $$;
revoke execute on function public.storeops_pc_propose_coremark() from public, anon;
grant execute on function public.storeops_pc_propose_coremark() to authenticated;

-- ---------- Core-Mark prices: newest Core-Mark invoice for that item code (what you really paid), else the pricebook.
-- Adds a price row only when the price, its source or its date changed. Returns how many rows were added.
create or replace function public.storeops_pc_refresh_coremark() returns int
language plpgsql security definer set search_path=public,pg_temp as $$
declare r record; inv record; v_price numeric; v_date date; v_method text; v_ev text; last record; v_n int := 0;
begin
 if not (public.storeops_orders_manager() or session_user in ('postgres','supabase_admin')) then raise exception 'Owner or team lead with ordering only'; end if;
 for r in select si.id, si.store_sku, si.units_per_pack, t.pb_case_cost, t.pb_pack, t.updated_at
            from public.source_items si join public.buy_sources b on b.id=si.source_id and b.key='coremark'
            join public.tab_items t on t.barcode=si.barcode
           where si.status='verified' loop
  v_price := null;
  select pi.invoice_date, pi.invoice_number, i.case_cost, i.units_per_case into inv
    from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
   where pi.supplier ~* 'core.?mark' and i.product_code=r.store_sku and i.case_cost > 0
     and (i.units_per_case is null or i.units_per_case = r.units_per_pack)
   order by pi.invoice_date desc, pi.created_at desc limit 1;
  if inv.case_cost is not null and inv.invoice_date >= current_date - 120 then
   v_price := inv.case_cost; v_date := inv.invoice_date; v_method := 'invoice'; v_ev := 'Core-Mark invoice '||coalesce(inv.invoice_number,'')||' '||inv.invoice_date;
  elsif r.pb_case_cost > 0 and coalesce(r.pb_pack, r.units_per_pack) = r.units_per_pack then
   v_price := r.pb_case_cost; v_date := coalesce(r.updated_at::date, current_date); v_method := 'pricebook'; v_ev := 'Pricebook (Retail Item Report)';
  end if;
  continue when v_price is null;
  select * into last from public.price_checks where source_item_id=r.id order by checked_at desc, id desc limit 1;
  if last.id is null or last.regular_price is distinct from v_price or last.method is distinct from v_method or last.price_date is distinct from v_date then
   insert into public.price_checks(source_item_id, price_date, method, regular_price, in_stock, status, evidence)
   values (r.id, v_date, v_method, v_price, 'unknown', 'ok', v_ev);
   v_n := v_n + 1;
  end if;
 end loop;
 return v_n;
end $$;
revoke execute on function public.storeops_pc_refresh_coremark() from public, anon;
grant execute on function public.storeops_pc_refresh_coremark() to authenticated;

-- ---------- Weekly website check from the work PC (device key, same as the Sales Mix collector) ----------
-- due: verified store links with a product page, at active stores that aren't marked blocked, not checked in 6 days.
create or replace function public.storeops_pc_device_due(p_token_hash text, p_limit int default 200) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.salesmix_devices; v_run uuid; v_items jsonb;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 update public.salesmix_devices set last_seen_at=now() where id=d.id;
 select coalesce(jsonb_agg(x order by x->>'source', x->>'id'), '[]'::jsonb) into v_items from (
  select jsonb_build_object('id', si.id, 'source', b.key, 'url', si.product_url, 'sku', si.store_sku, 'name_seen', si.name_seen,
                            'gtin_seen', si.gtin_seen, 'units', si.units_per_pack) x
    from public.source_items si join public.buy_sources b on b.id=si.source_id
   where si.status='verified' and b.active and b.price_method='web' and b.blocked_at is null
     and si.product_url is not null and b.url_base is not null and position(b.url_base in si.product_url)=1
     and exists (select 1 from public.pc_items p where p.barcode=si.barcode)
     and not exists (select 1 from public.price_checks c where c.source_item_id=si.id and c.method='web' and c.checked_at > now() - interval '6 days')
   limit least(greatest(coalesce(p_limit,200),1),500)) q;
 if jsonb_array_length(v_items) > 0 then
  insert into public.price_check_runs(device_id, planned) values (d.id, jsonb_array_length(v_items)) returning id into v_run;
 end if;
 return jsonb_build_object('status','ok','run_id',v_run,'items',v_items);
end $$;

-- report: results from the work PC. A page that's gone or shows another product marks the link broken (never
-- substituted). A store that blocks the check is marked blocked and skipped until the owner clears it.
create or replace function public.storeops_pc_device_report(p_token_hash text, p_run uuid, p_results jsonb, p_note text default null) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.salesmix_devices; r jsonb; v_si record; v_status text; v_ok int := 0; v_failed int := 0; v_blocked int := 0;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 if not exists (select 1 from public.price_check_runs where id=p_run and device_id=d.id and finished_at is null) then
  return jsonb_build_object('status','invalid','error','Unknown or finished run'); end if;
 if jsonb_typeof(p_results) <> 'array' then return jsonb_build_object('status','invalid','error','results must be a list'); end if;
 for r in select * from jsonb_array_elements(p_results) loop
  select x.id, x.source_id into v_si from public.source_items x where x.id = (r->>'id')::uuid and x.status='verified';
  continue when v_si.id is null;
  v_status := coalesce(r->>'status','error');
  if v_status not in ('ok','not_found','changed','blocked','error') then v_status := 'error'; end if;
  if v_status='ok' and coalesce(r->>'regular_price', r->>'sale_price', r->>'multibuy_price') is null then v_status := 'error'; end if;
  insert into public.price_checks(source_item_id, method, regular_price, sale_price, multibuy_qty, multibuy_price, limit_qty, in_stock,
                                  sale_ends, status, evidence, run_id, created_by)
  values (v_si.id, 'web',
          case when v_status='ok' then nullif(r->>'regular_price','')::numeric end,
          case when v_status='ok' then nullif(r->>'sale_price','')::numeric end,
          case when v_status='ok' and nullif(r->>'multibuy_price','') is not null then nullif(r->>'multibuy_qty','')::int end,
          case when v_status='ok' and nullif(r->>'multibuy_qty','') is not null then nullif(r->>'multibuy_price','')::numeric end,
          case when v_status='ok' then nullif(r->>'limit_qty','')::int end,
          coalesce(nullif(r->>'in_stock',''),'unknown'),
          case when v_status='ok' then nullif(r->>'sale_ends','')::date end,
          v_status, left(r->>'evidence', 300), p_run, null);
  if v_status='ok' then v_ok := v_ok + 1;
  elsif v_status='blocked' then
   v_blocked := v_blocked + 1;
   update public.buy_sources set blocked_at=coalesce(blocked_at, now()), blocked_note=left(coalesce(r->>'evidence','The website refused the check'),300)
    where id=v_si.source_id;
  else
   v_failed := v_failed + 1;
   if v_status in ('not_found','changed') then
    update public.source_items set status='broken', broken_reason=left(coalesce(r->>'evidence', v_status),300) where id=v_si.id;
   end if;
  end if;
 end loop;
 update public.price_check_runs set ok=ok+v_ok, failed=failed+v_failed, blocked=blocked+v_blocked, finished_at=now(), note=left(p_note,300) where id=p_run;
 return jsonb_build_object('status','ok','ok',v_ok,'failed',v_failed,'blocked',v_blocked);
end $$;
revoke execute on function public.storeops_pc_device_due(text,int) from public, anon, authenticated;
revoke execute on function public.storeops_pc_device_report(text,uuid,jsonb,text) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname='service_role') then
 execute 'grant execute on function public.storeops_pc_device_due(text,int), public.storeops_pc_device_report(text,uuid,jsonb,text) to service_role';
end if; end $$;

commit;
