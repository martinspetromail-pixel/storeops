-- StoreOps v44m: Batch Scan Invoices — multi-image invoices, originals kept, image hashes, review flags, deposits/discounts.
-- Additive only: new nullable/defaulted columns, new functions, new storage policies; existing functions replaced with
-- supersets that behave the same for existing callers.
begin;
alter table public.invoice_submissions add column if not exists page_paths text[] not null default '{}';     -- processed pages/sections in order (page 1 = storage_path)
alter table public.invoice_submissions add column if not exists original_paths text[] not null default '{}'; -- untouched camera images
alter table public.invoice_submissions add column if not exists stitched_path text;                        -- long invoice joined into one image (viewing copy)
alter table public.invoice_submissions add column if not exists capture jsonb;                             -- mode, quality checks, overlap, etc.
alter table public.invoice_submissions add column if not exists image_sha256 text;
alter table public.invoice_submissions add column if not exists image_dhash text;                          -- 64-bit perceptual hash (hex) for "looks the same" checks
alter table public.invoice_submissions add column if not exists batch_id uuid;
alter table public.invoice_submissions add column if not exists review_flags text[] not null default '{}';
alter table public.invoice_submissions add column if not exists duplicate_of uuid;
create index if not exists invoice_submissions_batch on public.invoice_submissions(batch_id) where batch_id is not null;
create index if not exists invoice_submissions_sha on public.invoice_submissions(image_sha256) where image_sha256 is not null;

alter table public.purchase_invoices add column if not exists deposits numeric;
alter table public.purchase_invoices add column if not exists discounts numeric;

-- Attach the extra page / original files to an invoice that is still uploading. Paths must belong to this invoice.
create or replace function public.storeops_set_invoice_pages(p_id uuid, p_pages text[], p_originals text[], p_stitched text, p_capture jsonb, p_sha256 text, p_dhash text, p_batch uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.invoice_submissions; v_base text; v_p text;
begin
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status<>'uploading' or not (s.uploaded_by=auth.uid() or public.storeops_invoice_owner()) or not public.storeops_can_upload_invoice(s.store_id) then
  raise exception 'Invoice not found or not uploading';
 end if;
 v_base:=regexp_replace(s.storage_path,'\.[a-z]+$','');
 if coalesce(array_length(p_pages,1),0)<1 or p_pages[1]<>s.storage_path then raise exception 'Page 1 must be the main invoice file'; end if;
 if coalesce(array_length(p_pages,1),0)>40 or coalesce(array_length(p_originals,1),0)>40 then raise exception 'Too many pages (40 max)'; end if;
 foreach v_p in array (p_pages||coalesce(p_originals,'{}')||case when p_stitched is null then '{}'::text[] else array[p_stitched] end) loop
  if v_p<>s.storage_path and v_p not like v_base||'\_%' escape '\' then raise exception 'Invalid page path'; end if;
 end loop;
 update public.invoice_submissions set page_paths=p_pages, original_paths=coalesce(p_originals,'{}'), stitched_path=p_stitched, capture=p_capture,
  image_sha256=nullif(p_sha256,''), image_dhash=nullif(p_dhash,''), batch_id=p_batch where id=p_id;
end $$;
revoke all on function public.storeops_set_invoice_pages(uuid,text[],text[],text,jsonb,text,text,uuid) from public, anon;
grant execute on function public.storeops_set_invoice_pages(uuid,text[],text[],text,jsonb,text,text,uuid) to authenticated;

-- Extra page files: uploader may add files named <invoice>_... while the invoice is uploading, and read them later.
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='invoice_pages_upload') then
  create policy invoice_pages_upload on storage.objects for insert to authenticated with check (
   bucket_id='storeops-invoices' and exists(select 1 from public.invoice_submissions s
    where objects.name like regexp_replace(s.storage_path,'\.[a-z]+$','')||'\_%' escape '\'
      and s.uploaded_by=auth.uid() and s.status='uploading' and public.storeops_can_upload_invoice(s.store_id)));
 end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='invoice_pages_read') then
  create policy invoice_pages_read on storage.objects for select to authenticated using (
   bucket_id='storeops-invoices' and exists(select 1 from public.invoice_submissions s
    where (objects.name=any(s.page_paths) or objects.name=any(s.original_paths) or objects.name=s.stitched_path)
      and s.uploaded_by=auth.uid() and public.storeops_can_upload_invoice(s.store_id)));
 end if;
end $$;

-- Delete now returns every file of the invoice (main, pages, originals, stitched) so the app can remove them all.
create or replace function public.storeops_invoice_files(p_id uuid) returns text[] language sql stable security definer set search_path=public,pg_temp as $$
 select array(select distinct x from unnest(array[s.storage_path,s.stitched_path]||s.page_paths||s.original_paths) x where x is not null)
 from public.invoice_submissions s where s.id=p_id and public.storeops_invoice_owner()
$$;
revoke all on function public.storeops_invoice_files(uuid) from public, anon;
grant execute on function public.storeops_invoice_files(uuid) to authenticated;

-- Approval / edit also keep deposits and discounts (informational; subtotal still includes them).
create or replace function public.storeops_review_invoice(p_id uuid, p_data jsonb, p_items jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.invoice_submissions;v_id uuid;v_item jsonb;v_n integer:=0;v_sub numeric;v_hst numeric;v_gst numeric;v_other numeric;v_total numeric;v_pay text;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required';end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status not in ('review','failed','ready') then raise exception 'Invoice is not ready for approval';end if;
 if upper(coalesce(p_data->>'currency',''))<>'CAD' then raise exception 'Only CAD invoice totals supported';end if;
 if nullif(trim(p_data->>'supplier'),'') is null or nullif(trim(p_data->>'invoice_number'),'') is null or nullif(p_data->>'invoice_date','') is null then raise exception 'Supplier, invoice number and date required';end if;
 v_pay:=coalesce(nullif(p_data->>'payment_method',''),s.payment_method);
 if v_pay is not null and v_pay not in ('cash','on_account','credit_card','cheque','unsure') then raise exception 'Invalid payment method';end if;
 v_sub:=(p_data->>'subtotal')::numeric;v_hst:=(p_data->>'hst')::numeric;v_gst:=(p_data->>'gst')::numeric;v_other:=(p_data->>'other_tax')::numeric;v_total:=(p_data->>'total')::numeric;
 if v_sub is null or v_hst is null or v_gst is null or v_other is null or v_total is null or abs(v_total-v_sub-v_hst-v_gst-v_other)>0.02 then raise exception 'Enter all totals and reconcile subtotal plus taxes to total (within $0.02)';end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>300 then raise exception 'Invalid line items';end if;
 perform pg_advisory_xact_lock(hashtextextended(s.store_id::text||'|'||lower(trim(p_data->>'supplier'))||'|'||lower(trim(p_data->>'invoice_number')),0));
 if exists(select 1 from public.purchase_invoices where store_id=s.store_id and lower(trim(supplier))=lower(trim(p_data->>'supplier')) and lower(trim(invoice_number))=lower(trim(p_data->>'invoice_number'))) then raise exception 'Duplicate invoice number for this supplier and store';end if;
 insert into public.purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,subtotal,hst,gst,other_tax,total,tax_registration,expense_category,source_path,payment_method,deposits,discounts)
 values(s.store_id,trim(p_data->>'supplier'),trim(p_data->>'invoice_number'),(p_data->>'invoice_date')::date,auth.uid(),v_sub,v_hst,v_gst,v_other,v_total,p_data->>'tax_registration',p_data->>'expense_category',s.storage_path,v_pay,
        nullif(p_data->>'deposits','')::numeric,nullif(p_data->>'discounts','')::numeric) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
 v_n:=v_n+1;
 insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost) values(v_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),v_item->>'pack_size',(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 update public.invoice_submissions set status='approved',approved_invoice_id=v_id,reviewed_at=now(),reviewed_by=auth.uid(),payment_method=v_pay where id=p_id;
 return v_id;
end $$;

create or replace function public.storeops_update_approved_invoice(p_id uuid, p_data jsonb, p_items jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.invoice_submissions; v_item jsonb; v_n integer:=0; v_sub numeric; v_hst numeric; v_gst numeric; v_other numeric; v_total numeric; v_pay text;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required'; end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status<>'approved' or s.approved_invoice_id is null then raise exception 'Only approved invoices can be edited here'; end if;
 if nullif(trim(p_data->>'supplier'),'') is null or nullif(trim(p_data->>'invoice_number'),'') is null or nullif(p_data->>'invoice_date','') is null then raise exception 'Supplier, invoice number and date required'; end if;
 v_pay:=coalesce(nullif(p_data->>'payment_method',''),s.payment_method);
 if v_pay is not null and v_pay not in ('cash','on_account','credit_card','cheque','unsure') then raise exception 'Invalid payment method'; end if;
 v_sub:=(p_data->>'subtotal')::numeric; v_hst:=(p_data->>'hst')::numeric; v_gst:=coalesce((p_data->>'gst')::numeric,0); v_other:=coalesce((p_data->>'other_tax')::numeric,0); v_total:=(p_data->>'total')::numeric;
 if v_sub is null or v_hst is null or v_total is null or abs(v_total-v_sub-v_hst-v_gst-v_other)>0.02 then raise exception 'Enter all totals and reconcile subtotal plus taxes to total (within $0.02)'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>300 then raise exception 'Invalid line items'; end if;
 if exists(select 1 from public.purchase_invoices where store_id=s.store_id and id<>s.approved_invoice_id and lower(trim(supplier))=lower(trim(p_data->>'supplier')) and lower(trim(invoice_number))=lower(trim(p_data->>'invoice_number'))) then raise exception 'Duplicate invoice number for this supplier and store'; end if;
 update public.purchase_invoices set supplier=trim(p_data->>'supplier'), invoice_number=trim(p_data->>'invoice_number'), invoice_date=(p_data->>'invoice_date')::date,
  subtotal=v_sub, hst=v_hst, gst=v_gst, other_tax=v_other, total=v_total, tax_registration=p_data->>'tax_registration', expense_category=p_data->>'expense_category', payment_method=v_pay,
  deposits=nullif(p_data->>'deposits','')::numeric, discounts=nullif(p_data->>'discounts','')::numeric
 where id=s.approved_invoice_id;
 delete from public.purchase_invoice_items where invoice_id=s.approved_invoice_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_n:=v_n+1;
  insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost)
  values(s.approved_invoice_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),v_item->>'pack_size',(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 update public.invoice_submissions set payment_method=v_pay, reviewed_at=now(), reviewed_by=auth.uid() where id=p_id;
 return s.approved_invoice_id;
end $$;
commit;
select 'v44m installed' as status;
