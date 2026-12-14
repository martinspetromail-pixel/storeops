-- StoreOps v44zt: staff tab prices for tobacco (typed carton cost, else Retail Item Report cost) and carton barcodes; invoices waiting for review count.
-- (Applied to production 11 Dec 2026 from another chat; copied here from supabase_migrations.)
create or replace function public.storeops_tab_price(p_barcode text)
returns table(name text, unit_cost numeric, source text)
language plpgsql stable security definer set search_path=public, extensions as $$
declare t public.tab_items; r record; a record; m record; s record; ctn int; k text:=ltrim(regexp_replace(coalesce(p_barcode,''),'\D','','g'),'0'); code text;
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
 select ap.name, ap.unit_cost into a from public.alcohol_products ap where (ap.upc=p_barcode or ltrim(ap.upc,'0')=k) and ap.active order by ap.unit_cost nulls last limit 1;
 if found then return query select a.name, round(a.unit_cost,4), case when a.unit_cost is null then null else 'alcohol catalogue' end; return; end if;
 return;
end $$;
