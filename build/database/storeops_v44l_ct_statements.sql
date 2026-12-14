-- StoreOps v44l: Canadian Tire weekly Retailer Charge Summaries (royalties & commission). Owner only. Additive.
begin;
create table if not exists public.ct_charge_summaries(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 location_code text,
 customer_no text,
 summary_no integer not null,
 statement_date date,
 period_start date,
 period_end date not null,
 week_no integer,
 allowances numeric(12,2) not null default 0,      -- Commissions & allowances subtotal (credit to retailer, stored positive)
 allowances_hst numeric(12,2) not null default 0,
 allowances_pst numeric(12,2) not null default 0,
 royalties numeric(12,2) not null default 0,       -- Licence fees by category subtotal (charge)
 royalties_hst numeric(12,2) not null default 0,
 royalties_pst numeric(12,2) not null default 0,
 adjustments numeric(12,2) not null default 0,     -- Miscellaneous charges pre-tax (as printed: rebates are negative)
 adjustments_hst numeric(12,2) not null default 0,
 adjustments_pst numeric(12,2) not null default 0,
 lines jsonb not null default '[]'::jsonb,         -- every line item, for detail / checking
 warnings text[] not null default '{}',
 file_path text,
 file_name text,
 uploaded_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 unique(store_id, summary_no));
create index if not exists ct_charge_summaries_period on public.ct_charge_summaries(period_end);
alter table public.ct_charge_summaries enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='ct_charge_summaries' and policyname='ct_charge_summaries_owner') then
  create policy ct_charge_summaries_owner on public.ct_charge_summaries for all to authenticated using (public.is_owner()) with check (public.is_owner());
 end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='ct_statement_file_upload') then
  create policy ct_statement_file_upload on storage.objects for insert to authenticated
   with check (bucket_id='storeops-invoices' and name like 'ct-statements/%' and public.is_owner());
 end if;
end $$;
grant select, insert, update, delete on public.ct_charge_summaries to authenticated;
commit;
select 'v44l installed' as status;
