-- StoreOps v44r: import the POS pricebook (barcodes + names) for staff tabs, and match items to invoice products by name.
-- Matching keeps up as invoices are added: unconfirmed items are re-matched against the newest invoices. Additive only.
begin;
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

alter table public.tab_items add column if not exists barcode_key text;
alter table public.tab_items add column if not exists retail_price numeric(10,2);
alter table public.tab_items add column if not exists pb_cost numeric(10,4);        -- cost printed in the pricebook (used until an invoice is matched)
alter table public.tab_items add column if not exists department text;
alter table public.tab_items add column if not exists vendor_code text;             -- supplier item # from the pricebook, if it has one
alter table public.tab_items add column if not exists match_status text not null default 'none';  -- none | auto | ai | confirmed
alter table public.tab_items add column if not exists match_score numeric(5,3);
alter table public.tab_items add column if not exists from_pricebook boolean not null default false;
update public.tab_items set barcode_key=ltrim(regexp_replace(barcode,'\D','','g'),'0') where barcode_key is null;
update public.tab_items set match_status='confirmed' where match_status='none' and (product_code is not null or invoice_desc is not null or manual_cost is not null);
create index if not exists tab_items_key on public.tab_items(barcode_key);
create or replace function public.storeops_tab_items_key() returns trigger language plpgsql as $$
begin new.barcode_key:=ltrim(regexp_replace(coalesce(new.barcode,''),'\D','','g'),'0'); return new; end $$;
do $$ begin if not exists(select 1 from pg_trigger where tgname='tab_items_key_trg') then
 create trigger tab_items_key_trg before insert or update of barcode on public.tab_items for each row execute function public.storeops_tab_items_key(); end if; end $$;
create index if not exists pii_desc_trgm on public.purchase_invoice_items using gin (lower(description) extensions.gin_trgm_ops);

-- "COKE 591ML" / "Coca-Cola 591 ml" -> sizes {591ml}; used so a match never crosses sizes
create or replace function public.storeops_sizes(p text) returns text[] language sql immutable as $$
 select coalesce(array_agg(distinct trim_scale(m[1]::numeric * case lower(m[2]) when 'l' then 1000 when 'kg' then 1000 else 1 end)::text || case when lower(m[2]) in ('l','ml') then 'ml' when lower(m[2]) in ('g','kg') then 'g' else lower(m[2]) end),'{}')
 from regexp_matches(coalesce(p,''),'(\d+(?:\.\d+)?)\s*(ml|l|g|kg|oz|lb)\y','gi') m $$;
-- "Core-Mark-ON" / "Core-Mark", "Coca Cola National" / "Coca-Cola Canada": compare suppliers by their first letters
create or replace function public.storeops_supkey(p text) returns text language sql immutable as $$ select left(regexp_replace(lower(coalesce(p,'')),'[^a-z]','','g'),4) $$;
create or replace function public.storeops_codekey(p text) returns text language sql immutable as $$ select nullif(ltrim(upper(trim(coalesce(p,''))),'0'),'') $$;
create index if not exists pii_code_key on public.purchase_invoice_items(public.storeops_codekey(product_code));
create or replace function public.storeops_norm(p text) returns text language sql immutable as $$
 select trim(regexp_replace(regexp_replace(lower(coalesce(p,'')),'[^a-z0-9.]+',' ','g'),'\s+',' ','g')) $$;

-- Best invoice product for a pricebook name (or supplier item #). Returns nothing when not confident.
create or replace function public.storeops_tab_match(p_name text, p_vendor_code text default null, p_supplier text default null)
returns table(supplier text, product_code text, description text, unit_cost numeric, score numeric)
language plpgsql stable security definer set search_path=public, extensions as $$
declare n text:=public.storeops_norm(p_name); sz text[]:=public.storeops_sizes(p_name); best record; second numeric;
begin
 if public.storeops_codekey(p_vendor_code) is not null then
  -- the supplier's item # is on the invoice line: exact match (leading zeros ignored)
  return query select pi.supplier, i.product_code, i.description, round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4), 1.0::numeric
   from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
   where public.storeops_codekey(i.product_code)=public.storeops_codekey(p_vendor_code)
     and (p_supplier is null or public.storeops_supkey(pi.supplier)=public.storeops_supkey(p_supplier))
     and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null
   order by pi.invoice_date desc, pi.created_at desc limit 1;
  return;   -- items with a supplier # are never matched by name: their pricebook cost is used until an invoice arrives
 end if;
 if length(n)<3 then return; end if;
 -- candidates by trigram similarity, newest line per product, sizes must not conflict
 with c as (
  select distinct on (lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))))
    pi.supplier, nullif(trim(i.product_code),'') as code, i.description,
    coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) as cost,
    similarity(public.storeops_norm(i.description), n) as sim, public.storeops_sizes(i.description) as isz
  from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
  where lower(i.description) % lower(p_name) or similarity(public.storeops_norm(i.description), n) > 0.25
  order by lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))), pi.invoice_date desc, pi.created_at desc)
 select * into best from c where cost is not null and (cardinality(sz)=0 or cardinality(isz)=0 or sz && isz) order by sim desc limit 1;
 if not found then return; end if;
 select max(c2.sim) into second from (
  select similarity(public.storeops_norm(i.description), n) as sim, public.storeops_sizes(i.description) as isz, coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))) k
  from public.purchase_invoice_items i where (lower(i.description) % lower(p_name)) and coalesce(nullif(trim(i.product_code),''),lower(trim(i.description)))<>coalesce(best.code,lower(trim(best.description)))) c2
  where cardinality(sz)=0 or cardinality(c2.isz)=0 or sz && c2.isz;
 -- confident: similar enough, and clearly better than the next product
 if best.sim>=0.42 and best.sim-coalesce(second,0)>=0.06 then
  return query select best.supplier, best.code, best.description, round(best.cost,4), round(best.sim::numeric,3);
 end if;
end $$;

-- Owner: (re)match unconfirmed pricebook items that have no supplier # by name, in batches. Picks up newer invoices each time it runs.
-- (Items with a supplier # need no matching: their price is looked up by that # on every scan.)
create or replace function public.storeops_tab_automatch(p_after text default '', p_limit int default 300)
returns json language plpgsql volatile security definer set search_path=public, extensions as $$
declare t record; m record; n int:=0; done int:=0; last text:=p_after;
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 for t in select * from public.tab_items where match_status in ('none','auto') and manual_cost is null and public.storeops_codekey(vendor_code) is null and barcode>p_after order by barcode limit p_limit loop
  done:=done+1; last:=t.barcode;
  select * into m from public.storeops_tab_match(t.name, t.vendor_code, t.supplier) limit 1;
  if m.description is not null then
   update public.tab_items set supplier=coalesce(supplier,m.supplier), product_code=m.product_code, invoice_desc=case when m.product_code is null then m.description end,
     match_status='auto', match_score=m.score, updated_at=now() where barcode=t.barcode
     and (supplier is distinct from m.supplier or product_code is distinct from m.product_code or match_status<>'auto');
   n:=n+1;
  end if;
 end loop;
 return json_build_object('checked',done,'matched',n,'last',last,'more',done=p_limit);
end $$;

-- Pricing used by staff tabs: owner's typed cost > newest invoice for the item (by supplier # or confirmed link) > name match (items with no supplier #) > pricebook cost
create or replace function public.storeops_tab_price(p_barcode text)
returns table(name text, unit_cost numeric, source text)
language plpgsql stable security definer set search_path=public, extensions as $$
declare t public.tab_items; r record; a record; m record; k text:=ltrim(regexp_replace(coalesce(p_barcode,''),'\D','','g'),'0'); code text;
begin
 select * into t from public.tab_items where barcode=p_barcode;
 if not found and k<>'' then select * into t from public.tab_items where barcode_key=k order by from_pricebook desc limit 1; end if;
 -- some POS systems store UPCs without the check digit
 if not found and length(k)>1 then select * into t from public.tab_items where barcode_key=left(k,length(k)-1) and length(barcode_key)>=6 order by from_pricebook desc limit 1; end if;
 if found then
  if t.manual_cost is not null then return query select t.name, t.manual_cost, 'set by owner'::text; return; end if;
  code:=coalesce(public.storeops_codekey(t.product_code), public.storeops_codekey(t.vendor_code));
  if code is not null or t.invoice_desc is not null then
   select coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) as c, pi.invoice_date, pi.supplier into r
     from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
    where (t.supplier is null or public.storeops_supkey(pi.supplier)=public.storeops_supkey(t.supplier))
      and (case when code is not null then public.storeops_codekey(i.product_code)=code else lower(trim(coalesce(i.description,'')))=lower(trim(t.invoice_desc)) end)
      and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null
    order by pi.invoice_date desc, pi.created_at desc limit 1;
   if found then return query select t.name, round(r.c,4), ('invoice '||r.supplier||' '||r.invoice_date)::text; return; end if;
  end if;
  if code is null and t.match_status in ('none','auto') then
   select * into m from public.storeops_tab_match(t.name, null, null) limit 1;
   if m.description is not null then return query select t.name, m.unit_cost, ('matched by name: '||m.supplier||' '||m.description)::text; return; end if;
  end if;
  if t.pb_cost is not null then return query select t.name, round(t.pb_cost,4), 'pricebook cost'::text; return; end if;
  return query select t.name, null::numeric, null::text; return;
 end if;
 select ap.name, ap.unit_cost into a from public.alcohol_products ap where (ap.upc=p_barcode or ltrim(ap.upc,'0')=k) and ap.active order by ap.unit_cost nulls last limit 1;
 if found then return query select a.name, round(a.unit_cost,4), case when a.unit_cost is null then null else 'alcohol catalogue' end; return; end if;
 return;
end $$;

-- Candidate invoice products for the AI matcher (owner only): newest line per product.
create or replace function public.storeops_tab_invoice_products()
returns table(supplier text, product_code text, description text, unit_cost numeric, last_date date)
language sql stable security definer set search_path=public as $$
 select distinct on (lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))))
   pi.supplier, nullif(trim(i.product_code),''), i.description, round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4), pi.invoice_date
 from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
 where public.is_owner() and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null and coalesce(i.description,'')<>''
 order by lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))), pi.invoice_date desc, pi.created_at desc $$;

-- Owner: price every waiting tab entry that can now be priced (after a pricebook upload or new invoices).
create or replace function public.storeops_tab_reprice_all()
returns integer language plpgsql volatile security definer set search_path=public, extensions as $$
declare b text; pr record; n int:=0; c int;
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 for b in select distinct barcode from public.staff_tab_entries where unit_cost is null and deducted_period is null and barcode is not null loop
  select * into pr from public.storeops_tab_price(b) limit 1;
  if pr.unit_cost is not null then
   update public.staff_tab_entries set unit_cost=pr.unit_cost, cost_source=pr.source, item_name=coalesce(pr.name,item_name)
    where barcode=b and unit_cost is null and deducted_period is null;
   get diagnostics c=row_count; n:=n+c;
  end if;
 end loop;
 return n;
end $$;
grant execute on function public.storeops_tab_reprice_all() to authenticated;
revoke all on function public.storeops_tab_match(text,text,text) from public, anon, authenticated;
grant execute on function public.storeops_tab_automatch(text,int) to authenticated;
grant execute on function public.storeops_tab_invoice_products() to authenticated;
commit;
select 'v44r installed' as status;
