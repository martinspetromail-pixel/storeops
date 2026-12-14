-- One-time, production only: put back the invoice lines the app left out at approval because units-per-case or cost was blank.
-- Goods suppliers only (Core-Mark, LCBO, Imperial Tobacco). A line is added only if that invoice has no line with the same description.
with x as (
 select s.approved_invoice_id inv, e.value it, e.ordinality n
 from public.invoice_submissions s, jsonb_array_elements(case when jsonb_typeof(s.extracted_data->'items')='array' then s.extracted_data->'items' else '[]' end) with ordinality e
 where s.status='approved' and s.approved_invoice_id is not null and public.storeops_supkey(s.extracted_data->>'supplier') in ('core','lcbo','impe')),
y as (select inv, n, nullif(trim(it->>'description'),'') d, nullif(trim(it->>'product_code'),'') code, nullif(trim(it->>'pack_size'),'') pack,
  case when (it->>'quantity_cases') ~ '^\d+(\.\d+)?$' then (it->>'quantity_cases')::numeric end q,
  case when (it->>'units_per_case') ~ '^\d+$' and (it->>'units_per_case')::int>=1 then (it->>'units_per_case')::int end u,
  case when (it->>'case_cost') ~ '^\d+(\.\d+)?$' then (it->>'case_cost')::numeric end c from x),
todo as (select y.*, row_number() over (partition by inv order by n) k from y
 where d is not null and q>0 and (u is null or c is null)
   and not exists(select 1 from public.purchase_invoice_items p where p.invoice_id=y.inv and lower(p.description)=lower(y.d)))
insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost)
select t.inv, coalesce((select max(line_number) from public.purchase_invoice_items p where p.invoice_id=t.inv),0)+t.k, t.code, t.d, t.pack, t.u, t.q, t.c
from todo t;
