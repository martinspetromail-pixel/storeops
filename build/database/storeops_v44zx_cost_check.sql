-- StoreOps v44zx: 💲 Cost check (owner page). Look up what a product costs by barcode (scanned or typed) or by picking
-- a name from storeops_tab_search. Uses the same cost order as staff tabs (storeops_tab_price): owner-set cost, newest
-- invoice line, invoice waiting for review, name match, pricebook cost, tobacco cost, alcohol catalogue.
-- Adds the shelf price and pack details from the pricebook, and the last few invoice costs. Owner only. Additive only.
create or replace function public.storeops_cost_check(p_code text)
returns json language plpgsql stable security definer set search_path=public, extensions as $$
declare c text:=trim(coalesce(p_code,'')); k text; pr record; t public.tab_items; code text; hist json; sp record;
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 if c='' then return json_build_object('known',false); end if;
 k:=ltrim(regexp_replace(c,'\D','','g'),'0');
 select * into pr from public.storeops_tab_price(c) limit 1;
 if not found or pr.name is null then return json_build_object('known',false,'code',c); end if;
 -- the pricebook row behind it (same lookups as storeops_tab_price)
 if c not like 'tob:%' then
  select * into t from public.tab_items where barcode=c;
  if not found and k<>'' then select * into t from public.tab_items where barcode_key=k order by from_pricebook desc limit 1; end if;
  if not found and length(k)>1 then select * into t from public.tab_items where barcode_key=left(k,length(k)-1) and length(barcode_key)>=6 order by from_pricebook desc limit 1; end if;
 end if;
 if t.barcode is not null then
  code:=coalesce(public.storeops_codekey(t.product_code), public.storeops_codekey(t.vendor_code));
  if code is not null or t.invoice_desc is not null then
   select coalesce(json_agg(h order by h.invoice_date desc, h.created_at desc),'[]'::json) into hist from (
    select pi.invoice_date, pi.created_at, pi.supplier, i.description, i.units_per_case, i.case_cost,
           round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4) as unit_cost
      from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
     where (t.supplier is null or public.storeops_supkey(pi.supplier)=public.storeops_supkey(t.supplier))
       and (case when code is not null then public.storeops_codekey(i.product_code)=code else lower(trim(coalesce(i.description,'')))=lower(trim(t.invoice_desc)) end)
     order by pi.invoice_date desc, pi.created_at desc limit 6) h;
  end if;
 end if;
 -- tobacco: carton cost and pack count
 if c like 'tob:%' then
  select s.per_carton, coalesce(s.carton_cost,s.catalog_cost) cc into sp from public.smoke_products s where s.id::text=split_part(c,':',2);
 else
  select s.per_carton, coalesce(s.carton_cost,s.catalog_cost) cc into sp from public.smoke_products s
   where k<>'' and k=any(select ltrim(x,'0') from unnest(coalesce(s.pack_upcs,'{}')||coalesce(s.carton_upcs,'{}')) x)
   order by s.active desc limit 1;
 end if;
 return json_build_object('known',true,'code',c,'name',pr.name,'unit_cost',pr.unit_cost,'source',pr.source,
  'barcode',t.barcode,'retail_price',t.retail_price,'department',t.department,'supplier',coalesce(t.supplier,t.pb_supplier),
  'pack',t.pb_pack,'case_cost',t.pb_case_cost,'manual_cost',t.manual_cost,
  'carton_cost',sp.cc,'per_carton',sp.per_carton,'history',coalesce(hist,'[]'::json));
end $$;
revoke all on function public.storeops_cost_check(text) from public, anon;
grant execute on function public.storeops_cost_check(text) to authenticated;
