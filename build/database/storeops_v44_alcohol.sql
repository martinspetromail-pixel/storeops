-- StoreOps v44: alcohol inventory & ordering (final). Apply after v43.
-- ADDITIVE ONLY: creates new alcohol_* objects. Does not alter, drop or rewrite any existing table or data.
-- Safe to re-run (idempotent).
begin;

-- ---------- Products (one catalogue per store) ----------
create table if not exists public.alcohol_products (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 name text not null check (length(trim(name))>0),
 upc text,
 supplier_code text,
 retail_units_per_pack integer not null default 1 check (retail_units_per_pack>0),
 supplier_packs_per_case integer not null default 1 check (supplier_packs_per_case>0),
 target_weeks numeric(5,2) not null default 2 check (target_weeks>0 and target_weeks<=26),
 weekly_sales_packs numeric(12,3) not null default 0 check (weekly_sales_packs>=0),
 active boolean not null default true,
 created_at timestamptz not null default now(),
 unique (id,store_id)
);
alter table public.alcohol_products add column if not exists supplier text not null default 'other';
alter table public.alcohol_products add column if not exists category text;
alter table public.alcohol_products add column if not exists unit_cost numeric(12,4);
alter table public.alcohol_products add column if not exists use_manual_sales boolean not null default false;
alter table public.alcohol_products add column if not exists updated_at timestamptz not null default now();
do $$ begin
 if not exists (select 1 from pg_constraint where conname='alcohol_products_supplier_chk') then
  alter table public.alcohol_products add constraint alcohol_products_supplier_chk check (supplier in ('beer_store','lcbo','other'));
 end if;
end $$;
create unique index if not exists alcohol_product_upc_store on public.alcohol_products(store_id,upc) where upc is not null and upc<>'';
create unique index if not exists alcohol_product_code_store on public.alcohol_products(store_id,supplier,supplier_code) where supplier_code is not null and supplier_code<>'';

-- ---------- Name/code mappings learned from Bulloch and supplier documents ----------
create table if not exists public.alcohol_product_aliases (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 product_id uuid not null,
 source text not null check (source in ('pos','beer_store','lcbo')),
 alias_key text not null check (length(alias_key)>0),
 packs_per_unit numeric(12,6) not null default 1 check (packs_per_unit>0),
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key (product_id,store_id) references public.alcohol_products(id,store_id),
 unique (store_id,source,alias_key)
);

-- ---------- Imported documents (sales reports and deliveries) ----------
create table if not exists public.alcohol_imports (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 kind text not null check (kind in ('sales_mix','beer_store','lcbo')),
 file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
 file_name text,
 file_path text,
 doc_ref text,
 period_start date,
 period_end date,
 line_count integer not null default 0,
 skipped jsonb not null default '[]'::jsonb,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 check (kind<>'sales_mix' or (period_start is not null and period_end is not null and period_end>=period_start)),
 check (kind='sales_mix' or (doc_ref is not null and length(trim(doc_ref))>0)),
 unique (store_id,file_sha256)
);
alter table public.alcohol_imports add column if not exists affects_stock boolean not null default true;
-- Units sold per product per sales report: used for weekly averages even when stock is not adjusted.
create table if not exists public.alcohol_sales_lines (
 import_id uuid not null references public.alcohol_imports(id),
 store_id uuid not null references public.stores(id),
 product_id uuid not null,
 packs numeric(12,3) not null check (packs>=0),
 primary key (import_id,product_id),
 foreign key (product_id,store_id) references public.alcohol_products(id,store_id)
);
create unique index if not exists alcohol_import_docref on public.alcohol_imports(store_id,kind,upper(trim(doc_ref))) where doc_ref is not null;

-- ---------- Append-only stock movements ----------
create table if not exists public.alcohol_stock_events (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 product_id uuid not null,
 event_type text not null check (event_type in ('opening','receipt','sale','adjustment')),
 quantity_packs numeric(12,3) not null,
 source_ref text, notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key (product_id,store_id) references public.alcohol_products(id,store_id),
 check (event_type<>'receipt' or quantity_packs>0),
 check (event_type<>'sale' or quantity_packs<0)
);
alter table public.alcohol_stock_events add column if not exists import_id uuid references public.alcohol_imports(id);
create unique index if not exists alcohol_event_source_unique on public.alcohol_stock_events(store_id,product_id,event_type,source_ref) where source_ref is not null and source_ref<>'';
create index if not exists alcohol_events_product_idx on public.alcohol_stock_events(product_id,created_at);
create index if not exists alcohol_events_store_idx on public.alcohol_stock_events(store_id,created_at);

-- ---------- Permission helpers ----------
create or replace function public.storeops_alcohol_owner() returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner' and p.active)
$$;
create or replace function public.storeops_alcohol_staff(p_store uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and (p.role='owner' or (p.role='employee' and p.store_id=p_store)))
$$;
revoke execute on function public.storeops_alcohol_owner() from public, anon;
revoke execute on function public.storeops_alcohol_staff(uuid) from public, anon;
grant execute on function public.storeops_alcohol_owner() to authenticated;
grant execute on function public.storeops_alcohol_staff(uuid) to authenticated;

-- ---------- Row level security ----------
alter table public.alcohol_products enable row level security;
alter table public.alcohol_product_aliases enable row level security;
alter table public.alcohol_imports enable row level security;
alter table public.alcohol_stock_events enable row level security;
alter table public.alcohol_sales_lines enable row level security;

drop policy if exists alcohol_products_read on public.alcohol_products;
create policy alcohol_products_read on public.alcohol_products for select to authenticated using (public.storeops_alcohol_staff(store_id));
drop policy if exists alcohol_products_owner_insert on public.alcohol_products;
create policy alcohol_products_owner_insert on public.alcohol_products for insert to authenticated with check (public.storeops_alcohol_owner());
drop policy if exists alcohol_products_owner_update on public.alcohol_products;
create policy alcohol_products_owner_update on public.alcohol_products for update to authenticated using (public.storeops_alcohol_owner()) with check (public.storeops_alcohol_owner());

drop policy if exists alcohol_aliases_read on public.alcohol_product_aliases;
create policy alcohol_aliases_read on public.alcohol_product_aliases for select to authenticated using (public.storeops_alcohol_staff(store_id));
drop policy if exists alcohol_aliases_owner_write on public.alcohol_product_aliases;
create policy alcohol_aliases_owner_write on public.alcohol_product_aliases for all to authenticated using (public.storeops_alcohol_owner()) with check (public.storeops_alcohol_owner());

drop policy if exists alcohol_imports_read on public.alcohol_imports;
create policy alcohol_imports_read on public.alcohol_imports for select to authenticated using (public.storeops_alcohol_staff(store_id));

drop policy if exists alcohol_sales_lines_read on public.alcohol_sales_lines;
create policy alcohol_sales_lines_read on public.alcohol_sales_lines for select to authenticated using (public.storeops_alcohol_staff(store_id));

drop policy if exists alcohol_events_read on public.alcohol_stock_events;
create policy alcohol_events_read on public.alcohol_stock_events for select to authenticated using (public.storeops_alcohol_staff(store_id));
-- Direct inserts: manual delivery receipts only. Counts, sales and document imports go through the functions below.
drop policy if exists alcohol_events_insert on public.alcohol_stock_events;
create policy alcohol_events_insert on public.alcohol_stock_events for insert to authenticated with check (
 public.storeops_alcohol_staff(store_id) and created_by=auth.uid() and event_type='receipt' and import_id is null
 and source_ref is not null and length(trim(source_ref))>0
);
-- No update/delete policies: history is append-only; corrections are owner adjustments.

-- Keep the v44 prototype's database guard (one opening count per product).
create or replace function public.storeops_alcohol_guard_opening() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.event_type='opening' and exists(select 1 from public.alcohol_stock_events where product_id=new.product_id) then
   raise exception 'An opening count already exists for this product; ask the owner to correct stock';
 end if;
 return new;
end $$;
drop trigger if exists alcohol_guard_opening on public.alcohol_stock_events;
create trigger alcohol_guard_opening before insert on public.alcohol_stock_events
for each row execute function public.storeops_alcohol_guard_opening();

create or replace function public.storeops_alcohol_touch() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at=now(); new.store_id=old.store_id; return new; end $$;
drop trigger if exists alcohol_products_touch on public.alcohol_products;
create trigger alcohol_products_touch before update on public.alcohol_products for each row execute function public.storeops_alcohol_touch();

-- ---------- Physical count (atomic) ----------
-- Staff: first (opening) count only. Owner: opening or correction adjustment to the counted total.
create or replace function public.storeops_alcohol_record_count(p_product uuid, p_counted numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_store uuid; v_current numeric; v_has boolean; v_delta numeric; v_type text;
begin
 select store_id into v_store from public.alcohol_products where id=p_product and active;
 if v_store is null then raise exception 'Product not found'; end if;
 if not public.storeops_alcohol_staff(v_store) then raise exception 'Not allowed for this store'; end if;
 if p_counted is null or p_counted<0 or p_counted<>trunc(p_counted) then raise exception 'Enter a whole number of retail packs'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select coalesce(sum(quantity_packs),0), count(*)>0 into v_current, v_has from public.alcohol_stock_events where product_id=p_product;
 if v_has and not public.storeops_alcohol_owner() then raise exception 'This product already has a count. Ask the owner to record a correction.'; end if;
 v_type := case when v_has then 'adjustment' else 'opening' end;
 v_delta := p_counted - v_current;
 if v_has and v_delta=0 then return jsonb_build_object('changed',false,'stock',v_current); end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,v_type,v_delta,coalesce(nullif(trim(p_note),''),'Physical count'),auth.uid());
 return jsonb_build_object('changed',true,'type',v_type,'delta',v_delta,'stock',p_counted);
end $$;

-- ---------- Import a sales report or delivery document (atomic, duplicate-safe) ----------
-- p_lines: [{"product_id":uuid,"packs":number,"alias_key":text?,"packs_per_unit":number?,"label":text?}]
--   packs = retail packs sold (sales_mix) or received (deliveries), always positive.
-- p_skipped: lines the user chose not to apply (stored for audit).
create or replace function public.storeops_alcohol_apply_import(
 p_store uuid, p_kind text, p_sha text, p_file_name text, p_file_path text, p_doc_ref text,
 p_period_start date, p_period_end date, p_lines jsonb, p_skipped jsonb default '[]'::jsonb, p_affects_stock boolean default true)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_import uuid; v_owner boolean := public.storeops_alcohol_owner(); r record; v_first timestamptz;
 v_tz text; v_applied int := 0; v_late jsonb := '[]'::jsonb; v_src text; v_dupe record;
begin
 if p_kind not in ('sales_mix','beer_store','lcbo') then raise exception 'Unknown import type'; end if;
 if not public.storeops_alcohol_staff(p_store) then raise exception 'Not allowed for this store'; end if;
 if p_kind='sales_mix' and not v_owner then raise exception 'Only the owner can import sales reports'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Nothing to import'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol-import:'||p_store::text,0));

 select * into v_dupe from public.alcohol_imports where store_id=p_store and file_sha256=lower(p_sha);
 if found then raise exception 'DUPLICATE: this exact file was already imported on % (%).', to_char(v_dupe.created_at at time zone 'America/Toronto','YYYY-MM-DD'), coalesce(v_dupe.doc_ref, v_dupe.period_start||' to '||v_dupe.period_end); end if;
 if p_kind<>'sales_mix' then
  if p_doc_ref is null or length(trim(p_doc_ref))=0 then raise exception 'Delivery/invoice number is required'; end if;
  select * into v_dupe from public.alcohol_imports where store_id=p_store and kind=p_kind and upper(trim(doc_ref))=upper(trim(p_doc_ref));
  if found then raise exception 'DUPLICATE: delivery % was already received on %.', p_doc_ref, to_char(v_dupe.created_at at time zone 'America/Toronto','YYYY-MM-DD'); end if;
  if exists(select 1 from public.alcohol_stock_events where store_id=p_store and event_type='receipt' and upper(trim(source_ref))=upper(trim(p_doc_ref))) then
   raise exception 'DUPLICATE: delivery % was already entered manually.', p_doc_ref; end if;
 else
  if p_period_start is null or p_period_end is null or p_period_end<p_period_start then raise exception 'Report dates are missing or invalid'; end if;
  if p_period_end>=(now() at time zone 'America/Toronto')::date + 1 then raise exception 'Report period ends in the future'; end if;
  if p_affects_stock then select * into v_dupe from public.alcohol_imports where store_id=p_store and kind='sales_mix' and affects_stock
   and daterange(period_start,period_end,'[]') && daterange(p_period_start,p_period_end,'[]') limit 1;
  if found then raise exception 'DUPLICATE: sales for % to % overlap a report already imported (% to %).', p_period_start, p_period_end, v_dupe.period_start, v_dupe.period_end; end if; end if;
 end if;

 if p_kind<>'sales_mix' and not p_affects_stock then raise exception 'Deliveries always add to stock'; end if;
 insert into public.alcohol_imports(store_id,kind,file_sha256,file_name,file_path,doc_ref,period_start,period_end,skipped,created_by,affects_stock)
 values (p_store,p_kind,lower(p_sha),p_file_name,p_file_path,nullif(trim(p_doc_ref),''),p_period_start,p_period_end,coalesce(p_skipped,'[]'::jsonb),auth.uid(),p_affects_stock)
 returning id into v_import;
 select coalesce(timezone,'America/Toronto') into v_tz from public.stores where id=p_store;
 v_src := case when p_kind='sales_mix' then 'sales:'||p_period_start||':'||p_period_end else trim(p_doc_ref) end;

 for r in
  select (l->>'product_id')::uuid product_id, sum((l->>'packs')::numeric) packs
  from jsonb_array_elements(p_lines) l group by 1
 loop
  if r.packs is null or r.packs<=0 then raise exception 'Invalid quantity in import'; end if;
  if not exists(select 1 from public.alcohol_products where id=r.product_id and store_id=p_store) then raise exception 'Product does not belong to this store'; end if;
  if p_kind='sales_mix' then
   insert into public.alcohol_sales_lines(import_id,store_id,product_id,packs) values (v_import,p_store,r.product_id,round(r.packs,3));
   if not p_affects_stock then continue; end if;
   -- Only subtract sales that happened after the product's opening count; otherwise stock would be reduced twice.
   select min(created_at) into v_first from public.alcohol_stock_events where product_id=r.product_id;
   if v_first is null or (v_first at time zone v_tz)::date >= p_period_start then
    v_late := v_late || jsonb_build_object('product_id',r.product_id,'packs',r.packs,'reason',case when v_first is null then 'not counted yet' else 'counted during or after this report period' end);
    continue;
   end if;
   insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,import_id)
   values (p_store,r.product_id,'sale',-round(r.packs,3),v_src,'Bulloch sales '||p_period_start||' to '||p_period_end,auth.uid(),v_import);
  else
   insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,import_id)
   values (p_store,r.product_id,'receipt',round(r.packs,3),v_src,case p_kind when 'lcbo' then 'LCBO delivery' else 'Beer Store delivery' end,auth.uid(),v_import);
  end if;
  v_applied := v_applied+1;
 end loop;

 -- Owner confirmations teach the system how to match the same POS name / supplier code next time.
 if v_owner then
  insert into public.alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit,created_by)
  select distinct on (l->>'alias_key') p_store,(l->>'product_id')::uuid,case when p_kind='sales_mix' then 'pos' else p_kind end,
         l->>'alias_key',coalesce(nullif(l->>'packs_per_unit','')::numeric,1),auth.uid()
  from jsonb_array_elements(p_lines) l where coalesce(l->>'alias_key','')<>''
  on conflict (store_id,source,alias_key) do update set product_id=excluded.product_id, packs_per_unit=excluded.packs_per_unit;
 end if;

 update public.alcohol_imports set line_count=v_applied, skipped=skipped || v_late where id=v_import;
 return jsonb_build_object('import_id',v_import,'applied',v_applied,'not_applied',v_late,'affects_stock',p_affects_stock);
end $$;

revoke execute on function public.storeops_alcohol_record_count(uuid,numeric,text) from public, anon;
revoke execute on function public.storeops_alcohol_apply_import(uuid,text,text,text,text,text,date,date,jsonb,jsonb,boolean) from public, anon;
grant execute on function public.storeops_alcohol_record_count(uuid,numeric,text) to authenticated;
grant execute on function public.storeops_alcohol_apply_import(uuid,text,text,text,text,text,date,date,jsonb,jsonb,boolean) to authenticated;

grant select, insert, update on public.alcohol_products to authenticated;
grant select, insert, update, delete on public.alcohol_product_aliases to authenticated;
grant select on public.alcohol_imports, public.alcohol_sales_lines to authenticated;
grant select, insert on public.alcohol_stock_events to authenticated;

-- ---------- Private storage for source documents: <store_id>/<kind>/<sha>.<ext> ----------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('storeops-alcohol','storeops-alcohol',false,15728640,array['application/pdf','image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;
create or replace function public.storeops_alcohol_doc_ok(p_name text) returns boolean language plpgsql stable security definer set search_path=public,pg_temp as $$
begin return public.storeops_alcohol_staff((split_part(p_name,'/',1))::uuid); exception when others then return false; end $$;
revoke execute on function public.storeops_alcohol_doc_ok(text) from public, anon;
grant execute on function public.storeops_alcohol_doc_ok(text) to authenticated;
drop policy if exists storeops_alcohol_docs_read on storage.objects;
create policy storeops_alcohol_docs_read on storage.objects for select to authenticated
 using (bucket_id='storeops-alcohol' and public.storeops_alcohol_doc_ok(name));
drop policy if exists storeops_alcohol_docs_insert on storage.objects;
create policy storeops_alcohol_docs_insert on storage.objects for insert to authenticated
 with check (bucket_id='storeops-alcohol' and public.storeops_alcohol_doc_ok(name));

commit;
