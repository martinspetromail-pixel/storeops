-- StoreOps v44f: owner can delete invoices and edit approved ones. Additive (new functions + one storage policy).

-- Delete an invoice and everything tied to it. Returns the stored file path so the app can remove the original.
create or replace function public.storeops_delete_invoice(p_id uuid) returns text
language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare s public.invoice_submissions; v_inv uuid;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required'; end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null then raise exception 'Invoice not found'; end if;
 v_inv:=s.approved_invoice_id;
 update public.invoice_submissions set approved_invoice_id=null where id=p_id;
 if v_inv is not null then delete from public.purchase_invoices where id=v_inv; end if; -- items cascade
 delete from public.invoice_email_log where submission_id=p_id; -- lets the same email be forwarded again later if wanted
 delete from public.invoice_submissions where id=p_id;
 return s.storage_path;
end $$;

-- Edit an approved invoice. Same rules as approval: supplier, number and date required; amounts reconcile within $0.02.
create or replace function public.storeops_update_approved_invoice(p_id uuid, p_data jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path to 'public','pg_temp' as $$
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
  subtotal=v_sub, hst=v_hst, gst=v_gst, other_tax=v_other, total=v_total, tax_registration=p_data->>'tax_registration', expense_category=p_data->>'expense_category', payment_method=v_pay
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

revoke execute on function public.storeops_delete_invoice(uuid) from public, anon;
revoke execute on function public.storeops_update_approved_invoice(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.storeops_delete_invoice(uuid) to authenticated;
grant execute on function public.storeops_update_approved_invoice(uuid,jsonb,jsonb) to authenticated;

-- Owner may delete original invoice files.
create policy invoice_file_owner_delete on storage.objects for delete to authenticated
 using (bucket_id='storeops-invoices' and public.storeops_invoice_owner());
