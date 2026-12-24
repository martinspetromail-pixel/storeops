create or replace function public.storeops_invoice_owner() returns boolean language sql stable security definer set search_path to 'public','pg_temp' as $f$ select exists(select 1 from public.profiles where id=auth.uid() and role='owner') $f$;
create or replace function public.storeops_can_upload_invoice(p_store uuid) returns boolean language sql stable security definer set search_path to 'public','pg_temp' as $f$ select exists(select 1 from public.profiles p where p.id=auth.uid() and (p.role='owner' or (p.active and p.store_id=p_store and exists(select 1 from public.invoice_upload_permissions a where a.employee_id=p.id)))) $f$;
create or replace function public.storeops_create_invoice_upload(p_store_id uuid, p_file_name text, p_mime_type text, p_payment_method text) returns invoice_submissions language plpgsql security definer set search_path to 'public','pg_temp' as $f$
declare v_id uuid:=gen_random_uuid();v_row public.invoice_submissions;v_ext text;
begin
 if not public.storeops_can_upload_invoice(p_store_id) then raise exception 'Invoice upload permission required';end if;
 if p_payment_method is null or p_payment_method not in ('cash','on_account','credit_card','cheque','unsure') then raise exception 'Choose how the invoice was paid';end if;
 v_ext:=case p_mime_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'application/pdf' then 'pdf' end;
 if v_ext is null or nullif(trim(p_file_name),'') is null then raise exception 'Unsupported file';end if;
 insert into public.invoice_submissions(id,store_id,uploaded_by,file_name,mime_type,storage_path,payment_method) values(v_id,p_store_id,auth.uid(),left(p_file_name,255),p_mime_type,p_store_id::text||'/'||v_id::text||'.'||v_ext,p_payment_method) returning * into v_row;
 return v_row;
end $f$;
create or replace function public.storeops_mark_invoice_uploaded(p_id uuid) returns void language plpgsql security definer set search_path to 'public','pg_temp' as $f$
begin
 update public.invoice_submissions s set status='ready' where s.id=p_id and s.status='uploading' and (s.uploaded_by=auth.uid() or public.storeops_invoice_owner()) and public.storeops_can_upload_invoice(s.store_id) and exists(select 1 from storage.objects o where o.bucket_id='storeops-invoices' and o.name=s.storage_path);
 if not found then raise exception 'Saved invoice file not found or access denied';end if;
end $f$;
grant execute on all functions in schema public to authenticated;
create policy invoice_file_upload on storage.objects for insert to authenticated with check ((bucket_id = 'storeops-invoices') AND (EXISTS ( SELECT 1 FROM invoice_submissions s WHERE ((s.storage_path = objects.name) AND (s.uploaded_by = auth.uid()) AND (s.status = 'uploading') AND storeops_can_upload_invoice(s.store_id)))));
create policy invoice_file_read on storage.objects for select to authenticated using ((bucket_id = 'storeops-invoices') AND (storeops_invoice_owner() OR (EXISTS ( SELECT 1 FROM invoice_submissions s WHERE ((s.storage_path = objects.name) AND (s.uploaded_by = auth.uid()) AND storeops_can_upload_invoice(s.store_id))))));
create or replace function public.storeops_review_invoice(p_id uuid, p_data jsonb, p_items jsonb) returns uuid language plpgsql security definer set search_path to 'public','pg_temp' as $f$
declare s public.invoice_submissions;v_id uuid;v_item jsonb;v_n integer:=0;v_sub numeric;v_hst numeric;v_gst numeric;v_other numeric;v_total numeric;v_pay text;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required';end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status not in ('review','failed','ready') then raise exception 'Invoice is not ready for approval';end if;
 if upper(coalesce(p_data->>'currency',''))<>'CAD' then raise exception 'Only CAD invoice totals supported';end if;
 if nullif(trim(p_data->>'supplier'),'') is null or nullif(trim(p_data->>'invoice_number'),'') is null or nullif(p_data->>'invoice_date','') is null then raise exception 'Supplier, invoice number and date required';end if;
 v_pay:=coalesce(nullif(p_data->>'payment_method',''),s.payment_method);
 v_sub:=(p_data->>'subtotal')::numeric;v_hst:=(p_data->>'hst')::numeric;v_gst:=(p_data->>'gst')::numeric;v_other:=(p_data->>'other_tax')::numeric;v_total:=(p_data->>'total')::numeric;
 if v_sub is null or v_hst is null or v_gst is null or v_other is null or v_total is null or abs(v_total-v_sub-v_hst-v_gst-v_other)>0.02 then raise exception 'Enter all totals and reconcile subtotal plus taxes to total (within $0.02)';end if;
 if exists(select 1 from public.purchase_invoices where store_id=s.store_id and lower(trim(supplier))=lower(trim(p_data->>'supplier')) and lower(trim(invoice_number))=lower(trim(p_data->>'invoice_number'))) then raise exception 'Duplicate invoice number for this supplier and store';end if;
 insert into public.purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,subtotal,hst,gst,other_tax,total,tax_registration,expense_category,source_path,payment_method)
 values(s.store_id,trim(p_data->>'supplier'),trim(p_data->>'invoice_number'),(p_data->>'invoice_date')::date,auth.uid(),v_sub,v_hst,v_gst,v_other,v_total,p_data->>'tax_registration',p_data->>'expense_category',s.storage_path,v_pay) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) loop v_n:=v_n+1;
  insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost) values(v_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),v_item->>'pack_size',(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 update public.invoice_submissions set status='approved',approved_invoice_id=v_id,reviewed_at=now(),reviewed_by=auth.uid(),payment_method=v_pay where id=p_id;
 return v_id;
end $f$;
grant execute on function public.storeops_review_invoice(uuid,jsonb,jsonb) to authenticated;
create table if not exists public.invoice_email_log(id uuid primary key default gen_random_uuid(), submission_id uuid, store_id uuid, sha256 text, created_at timestamptz default now());
-- mirror production: calendar assignment_rule is limited to these values
do $$ begin if not exists(select 1 from pg_constraint where conname='calendar_events_assignment_rule_check') then
 alter table public.calendar_events add constraint calendar_events_assignment_rule_check check (assignment_rule = any (array['next','first','last','shift'])); end if; end $$;
-- mirror production: approved invoices are readable by the owner only (plus team leads with the invoices permission, added by v44u)
alter table public.purchase_invoices enable row level security;
alter table public.purchase_invoice_items enable row level security;
do $$ begin if not exists(select 1 from pg_policies where tablename='purchase_invoices' and policyname='owner_read_invoices') then
 create policy owner_read_invoices on public.purchase_invoices for select using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner'));
 create policy owner_read_invoice_items on public.purchase_invoice_items for select using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner')); end if; end $$;
