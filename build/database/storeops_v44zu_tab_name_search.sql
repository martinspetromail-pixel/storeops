-- StoreOps v44zu: My Tab — find an item by name when its barcode isn't in the price list.
-- Staff pick the item; the scanned barcode is saved as a link for the owner to confirm (or mark wrong).
-- Tobacco products can be picked too (a confirmed match also adds the barcode to the tobacco list), and short UPC-E barcodes are expanded.
-- Additive only: new table tab_barcode_links, new functions; storeops_tab_price gains tobacco picks, the link step and UPC-E.

create table if not exists public.tab_barcode_links(
 id uuid primary key default gen_random_uuid(),
 scanned text not null,
 scanned_key text not null,
 item_barcode text not null,          -- a tab_items barcode, or 'tob:<smoke_products id>:p|c' (tobacco pack / carton)
 item_name text,
 status text not null default 'pending' check (status in ('pending','confirmed','wrong')),
 suggested_by uuid references public.profiles(id),
 suggested_at timestamptz not null default now(),
 decided_by uuid references public.profiles(id),
 decided_at timestamptz
);
create unique index if not exists tab_barcode_links_open on public.tab_barcode_links(scanned_key) where status<>'wrong';
alter table public.tab_barcode_links enable row level security;
drop policy if exists tab_barcode_links_manager_read on public.tab_barcode_links;
create policy tab_barcode_links_manager_read on public.tab_barcode_links for select to authenticated using (public.storeops_tab_manager());
grant select on public.tab_barcode_links to authenticated;

-- Short UPC-E barcodes (8 digits, e.g. Player's "0 593713 5") → the full 12-digit UPC-A the price lists use.
create or replace function public.storeops_upce_to_upca(p text) returns text language plpgsql immutable as $$
declare e text:=regexp_replace(coalesce(p,''),'\D','','g'); d text; l text; m text; pr text;
begin
 if length(e)<>8 or left(e,1) not in ('0','1') then return null; end if;
 d:=substr(e,2,6); l:=substr(d,6,1);
 if l in ('0','1','2') then m:=substr(d,1,2)||l||'00'; pr:='00'||substr(d,3,3);
 elsif l='3' then m:=substr(d,1,3)||'00'; pr:='000'||substr(d,4,2);
 elsif l='4' then m:=substr(d,1,4)||'0'; pr:='0000'||substr(d,5,1);
 else m:=substr(d,1,5); pr:='0000'||l; end if;
 return left(e,1)||m||pr||right(e,1);
end $$;
grant execute on function public.storeops_upce_to_upca(text) to authenticated;

-- Search the price list by name (POS names are abbreviated: "RedB Ener 250ml"). Any signed-in staff member.
create or replace function public.storeops_tab_search(p_q text)
returns json language plpgsql stable security definer set search_path=public, extensions as $$
declare q text; ws text[]; digits text:=regexp_replace(coalesce(p_q,''),'\D','','g'); out json;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'Sign in required'; end if;
 q:=' '||public.storeops_norm(p_q)||' ';
 q:=replace(replace(replace(replace(q,' red bull ',' redb '),' redbull ',' redb '),' canada dry ',' cdry '),' ginger ale ',' gale ');
 q:=replace(q,' gatorade ',' gade ');
 q:=replace(replace(replace(replace(q,' powerade ',' pade '),' coca cola ',' coke '),' sugar free ',' sf '),' mountain dew ',' mtn dew ');
 q:=trim(q);
 ws:=array(select w from unnest(string_to_array(q,' ')) w where length(w)>=2);
 if coalesce(array_length(ws,1),0)=0 and length(digits)<4 then return '[]'::json; end if;
 with it as (select t.barcode, t.name, public.storeops_norm(t.name) n from public.tab_items t
   union all
   select 'tob:'||sp.id||':'||k.k, sp.name||case k.k when 'p' then ' — pack' else ' — carton' end, public.storeops_norm(sp.name)||case k.k when 'c' then ' carton' else ' pack' end
    from (select distinct on (lower(name), size) * from public.smoke_products
           where active and (store_id=(select store_id from public.profiles where id=auth.uid()) or (select store_id from public.profiles where id=auth.uid()) is null)
           order by lower(name), size, store_id) sp
    cross join lateral (select 'p' k union all select 'c' where coalesce(sp.per_carton,1)>1) k),
 sc as (select it.*, (select count(*) from unnest(ws) w where exists(select 1 from unnest(string_to_array(it.n,' ')) tok where tok like w||'%' or (length(tok)>=3 and w like tok||'%') or (w ~ '^[0-9]+$' and tok like '%x'||w))) s,
              word_similarity(q, it.n) sim from it),
 best as (select max(s) m from sc),
 top as (select sc.* from sc, best where (sc.s>0 and sc.s=best.m) or (length(digits)>=4 and sc.barcode like '%'||digits||'%')
         order by s desc, sim desc, name limit 12)
 select coalesce(json_agg(json_build_object('barcode',top.barcode,'name',top.name,'unit_cost',p.unit_cost) order by top.s desc, top.sim desc, top.name),'[]'::json) into out
  from top left join lateral (select * from public.storeops_tab_price(top.barcode) limit 1) p on true;
 return out;
end $$;
revoke all on function public.storeops_tab_search(text) from public, anon;
grant execute on function public.storeops_tab_search(text) to authenticated;

-- Add to my tab using an item picked by name; remembers the scanned barcode for next time.
create or replace function public.storeops_tab_add_linked(p_scanned text, p_item text, p_qty numeric)
returns json language plpgsql security definer set search_path=public as $$
declare me public.profiles; v_id uuid; pr record; b text:=regexp_replace(coalesce(p_scanned,''),'\D','','g'); k text; mgr boolean:=public.storeops_tab_manager();
begin
 select * into me from public.profiles where id=auth.uid() and active;
 if not found then raise exception 'Sign in required'; end if;
 if p_qty is null or p_qty<=0 or p_qty>100 then raise exception 'Quantity must be between 1 and 100'; end if;
 if length(b)<6 or length(b)>14 then raise exception 'That does not look like a barcode'; end if;
 if coalesce(p_item,'') !~ '^(tob:[0-9a-f-]{36}:[pc]|[0-9]{6,14})$' then raise exception 'Pick an item from the list'; end if;
 select * into pr from public.storeops_tab_price(p_item) limit 1;
 if pr.name is null then raise exception 'Pick an item from the list'; end if;
 insert into public.staff_tab_entries(employee_id,store_id,barcode,item_name,qty,unit_cost,cost_source)
  values (me.id, me.store_id, b, left(pr.name,120), p_qty, pr.unit_cost, case when pr.unit_cost is null then null else left(coalesce(pr.source,'')||' · picked by name',200) end)
  returning id into v_id;
 k:=ltrim(b,'0');
 if not exists(select 1 from public.tab_items where barcode_key=k)
    and not exists(select 1 from public.tab_barcode_links where scanned_key=k and status<>'wrong') then
  insert into public.tab_barcode_links(scanned,scanned_key,item_barcode,item_name,status,suggested_by,decided_by,decided_at)
   values (b,k,p_item,left(pr.name,120),case when mgr then 'confirmed' else 'pending' end,me.id,case when mgr then me.id end,case when mgr then now() end)
   on conflict do nothing;
  if mgr and p_item like 'tob:%' then perform public.storeops_smoke_learn_barcode(split_part(p_item,':',2)::uuid, b, split_part(p_item,':',3)='c'); end if;
 end if;
 return json_build_object('id',v_id,'name',pr.name,'unit_cost',pr.unit_cost);
end $$;
revoke all on function public.storeops_tab_add_linked(text,text,numeric) from public, anon;
grant execute on function public.storeops_tab_add_linked(text,text,numeric) to authenticated;

-- Owner / team lead with tabs: confirm a staff match, or mark it wrong (its open tab lines go back to "price to be set").
create or replace function public.storeops_tab_link_decide(p_id uuid, p_ok boolean)
returns json language plpgsql security definer set search_path=public as $$
declare l public.tab_barcode_links; n int:=0;
begin
 if not public.storeops_tab_manager() then raise exception 'Owner only'; end if;
 select * into l from public.tab_barcode_links where id=p_id for update;
 if not found then raise exception 'Not found'; end if;
 update public.tab_barcode_links set status=case when p_ok then 'confirmed' else 'wrong' end, decided_by=auth.uid(), decided_at=now() where id=p_id;
 if p_ok and l.item_barcode like 'tob:%' then perform public.storeops_smoke_learn_barcode(split_part(l.item_barcode,':',2)::uuid, l.scanned, split_part(l.item_barcode,':',3)='c'); end if;
 if not p_ok then
  update public.staff_tab_entries set unit_cost=null, cost_source=null
   where deducted_period is null and ltrim(regexp_replace(coalesce(barcode,''),'\D','','g'),'0')=l.scanned_key and cost_source like '%picked by name%';
  get diagnostics n=row_count;
 end if;
 return json_build_object('status',case when p_ok then 'confirmed' else 'wrong' end,'unpriced',n);
end $$;
revoke all on function public.storeops_tab_link_decide(uuid,boolean) from public, anon;
grant execute on function public.storeops_tab_link_decide(uuid,boolean) to authenticated;

-- Price lookup: same as v44zt plus the link step.
create or replace function public.storeops_tab_price(p_barcode text)
returns table(name text, unit_cost numeric, source text)
language plpgsql stable security definer set search_path=public, extensions as $$
declare t public.tab_items; r record; a record; m record; s record; ctn int; k text:=ltrim(regexp_replace(coalesce(p_barcode,''),'\D','','g'),'0'); code text;
begin
 -- v44zu: a tobacco product picked by name ('tob:<id>:p' pack / ':c' carton)
 if p_barcode like 'tob:%' then
  select sp.name, sp.per_carton, coalesce(sp.carton_cost,sp.catalog_cost) as cc into s from public.smoke_products sp where sp.id::text=split_part(p_barcode,':',2);
  if not found then return; end if;
  if split_part(p_barcode,':',3)='c' then return query select s.name||' (carton)', round(s.cc,4), case when s.cc is null then null else 'tobacco cost' end;
  else return query select s.name, case when s.cc is null or coalesce(s.per_carton,0)<=0 then null else round(s.cc/s.per_carton,4) end, case when s.cc is null then null else 'tobacco cost' end; end if;
  return;
 end if;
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
   -- a carton barcode ("…, Carton 10") costs the whole carton: invoices are per pack
   ctn:=nullif(substring(t.name from '(?i)carton\s*(\d+)\s*$'),'')::int;
   if found then return query select t.name, round(r.c*coalesce(ctn,1),4), ('invoice '||r.supplier||' '||r.invoice_date)::text; return; end if;
   -- invoices you haven't approved yet count too (same as Tobacco Profit), until an approved one is there
   select coalesce(nullif(x->>'unit_cost','')::numeric, case when nullif(x->>'units_per_case','')::numeric>0 then nullif(x->>'case_cost','')::numeric/nullif(x->>'units_per_case','')::numeric end) as c,
          coalesce(case when (s0.extracted_data->>'invoice_date') ~ '^\d{4}-\d{2}-\d{2}$' then (s0.extracted_data->>'invoice_date')::date end, s0.created_at::date) as invoice_date, s0.extracted_data->>'supplier' as supplier into r
     from public.invoice_submissions s0, jsonb_array_elements(coalesce(s0.extracted_data->'items','[]'::jsonb)) x
    where s0.status='review'
      and (t.supplier is null or public.storeops_supkey(s0.extracted_data->>'supplier')=public.storeops_supkey(t.supplier))
      and (case when code is not null then public.storeops_codekey(x->>'product_code')=code else lower(trim(coalesce(x->>'description','')))=lower(trim(t.invoice_desc)) end)
      and coalesce(nullif(x->>'unit_cost','')::numeric, case when nullif(x->>'units_per_case','')::numeric>0 then nullif(x->>'case_cost','')::numeric/nullif(x->>'units_per_case','')::numeric end) is not null
    order by 2 desc limit 1;
   if found then return query select t.name, round(r.c*coalesce(ctn,1),4), ('invoice waiting for review '||r.supplier||' '||r.invoice_date)::text; return; end if;
  end if;
  if code is null and t.match_status in ('none','auto') then
   select * into m from public.storeops_tab_match(t.name, null, null) limit 1;
   if m.description is not null then return query select t.name, m.unit_cost, ('matched by name: '||m.supplier||' '||m.description)::text; return; end if;
  end if;
  if t.pb_cost is not null then return query select t.name, round(t.pb_cost,4), 'pricebook cost'::text; return; end if;
  return query select t.name, null::numeric, null::text; return;
 end if;
 -- tobacco: barcodes on the tobacco count list, priced from the typed carton cost, else the Retail Item Report cost
 select sp.name, sp.per_carton, coalesce(sp.carton_cost,sp.catalog_cost) as cc, (p_barcode=any(coalesce(sp.carton_upcs,'{}')) or k=any(select ltrim(x,'0') from unnest(coalesce(sp.carton_upcs,'{}')) x)) as is_carton into s
   from public.smoke_products sp
  where coalesce(sp.carton_cost,sp.catalog_cost) is not null and sp.per_carton>0
    and (p_barcode=any(coalesce(sp.pack_upcs,'{}')||coalesce(sp.carton_upcs,'{}')) or k=any(select ltrim(x,'0') from unnest(coalesce(sp.pack_upcs,'{}')||coalesce(sp.carton_upcs,'{}')) x))
  order by sp.active desc limit 1;
 if found then return query select s.name||case when s.is_carton then ' (carton)' else '' end, round(case when s.is_carton then s.cc else s.cc/s.per_carton end,4), 'tobacco cost'::text; return; end if;
 -- v44zu: a barcode staff matched to a price-list item by name (pending or confirmed by the owner; not ones marked wrong)
 select l.item_barcode, l.status into s from public.tab_barcode_links l
  where l.status<>'wrong' and (l.scanned_key=k or (length(k)>1 and l.scanned_key=left(k,length(k)-1)))
  order by (l.status='confirmed') desc, l.suggested_at desc limit 1;
 if found and s.item_barcode is distinct from p_barcode then
  select * into r from public.storeops_tab_price(s.item_barcode) limit 1;
  if r.name is not null then return query select r.name, r.unit_cost, (coalesce(r.source,'no price yet')||case when s.status='pending' then ' · matched by staff, waiting for your OK' else ' · same item as '||s.item_barcode end)::text; return; end if;
 end if;
 select ap.name, ap.unit_cost into a from public.alcohol_products ap where (ap.upc=p_barcode or ltrim(ap.upc,'0')=k) and ap.active order by ap.unit_cost nulls last limit 1;
 if found then return query select a.name, round(a.unit_cost,4), case when a.unit_cost is null then null else 'alcohol catalogue' end; return; end if;
 -- v44zu: a short UPC-E barcode typed or scanned as 8 digits → try the full 12-digit code
 if public.storeops_upce_to_upca(p_barcode) is not null then return query select * from public.storeops_tab_price(public.storeops_upce_to_upca(p_barcode)); return; end if;
 return;
end $$;
