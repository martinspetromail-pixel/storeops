-- StoreOps v44s (database): schedule photos for payroll, "what was sent" snapshot for the pay stub check, margin report. Additive only.
begin;

-- private, owner-only bucket for photos of marked-up paper schedules (small JPEGs, made in the browser)
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
 values ('storeops-payroll','storeops-payroll',false,3145728,array['image/jpeg','image/png','image/webp'])
 on conflict (id) do nothing;
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='payroll_photos_owner') then
  create policy payroll_photos_owner on storage.objects for all to authenticated
   using (bucket_id='storeops-payroll' and public.is_owner()) with check (bucket_id='storeops-payroll' and public.is_owner());
 end if;
end $$;
alter table public.payroll_final_weeks add column if not exists photo_paths text[];

-- what was sent to Ceridian for each person, saved when the period is marked sent
alter table public.payroll_periods add column if not exists sent_summary jsonb;

-- Margin report: every pricebook item with its retail price, the pricebook cost, and the newest + previous invoice cost (by supplier item #)
create or replace function public.storeops_margin_report()
returns table(barcode text, name text, department text, supplier text, vendor_code text, retail numeric, pb_cost numeric,
              inv_cost numeric, inv_date date, prev_cost numeric, prev_date date, manual_cost numeric)
language sql stable security definer set search_path=public as $$
 with lines as (
  select public.storeops_codekey(i.product_code) k, public.storeops_supkey(pi.supplier) s,
         round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4) c, pi.invoice_date d,
         row_number() over (partition by public.storeops_codekey(i.product_code), public.storeops_supkey(pi.supplier) order by pi.invoice_date desc, pi.created_at desc, i.line_number) rn
  from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
  where public.storeops_codekey(i.product_code) is not null and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null),
 -- one cost per invoice date (several lines of the same item on one invoice are the same cost)
 dated as (select k,s,c,d, dense_rank() over (partition by k,s order by d desc) dr from (select distinct on (k,s,d) k,s,c,d from lines order by k,s,d,rn) x)
 select t.barcode, t.name, t.department, t.supplier, t.vendor_code, t.retail_price, t.pb_cost,
        n.c, n.d, p.c, p.d, t.manual_cost
 from public.tab_items t
 left join dated n on n.k=public.storeops_codekey(coalesce(t.product_code,t.vendor_code)) and n.s=public.storeops_supkey(t.supplier) and n.dr=1
 left join dated p on p.k=n.k and p.s=n.s and p.dr=2
 where public.is_owner() and t.from_pricebook
$$;
grant execute on function public.storeops_margin_report() to authenticated;
commit;
select 'v44s db installed' as status;
