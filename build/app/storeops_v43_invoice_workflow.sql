-- StoreOps v42. Run after the v41 migration. Safe to rerun.
begin;
create table if not exists public.purchase_invoices (
 id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id),
 supplier text not null, invoice_number text not null, invoice_date date not null,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(store_id,supplier,invoice_number)
);
create table if not exists public.purchase_invoice_items (
 id uuid primary key default gen_random_uuid(), invoice_id uuid not null references public.purchase_invoices(id) on delete cascade,
 line_number integer not null, product_code text, description text not null, pack_size text,
 units_per_case integer not null check(units_per_case>0), quantity_cases numeric not null check(quantity_cases>0),
 case_cost numeric(12,2) not null check(case_cost>=0), unit_cost numeric generated always as (round(case_cost/units_per_case,4)) stored,
 unique(invoice_id,line_number)
);
create index if not exists invoice_items_code_idx on public.purchase_invoice_items(product_code);
create index if not exists invoice_date_idx on public.purchase_invoices(invoice_date desc);
alter table public.purchase_invoices enable row level security;
alter table public.purchase_invoice_items enable row level security;
drop policy if exists owner_read_invoices on public.purchase_invoices;
create policy owner_read_invoices on public.purchase_invoices for select to authenticated using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner'));
drop policy if exists owner_read_invoice_items on public.purchase_invoice_items;
create policy owner_read_invoice_items on public.purchase_invoice_items for select to authenticated using (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner'));
create or replace function public.storeops_approve_invoice(p_store_id uuid,p_supplier text,p_invoice_number text,p_invoice_date date,p_items jsonb)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_item jsonb; v_n integer:=0;
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and role='owner') then raise exception 'Owner access required';end if;
 if not exists(select 1 from public.stores where id=p_store_id) then raise exception 'Unknown store';end if;
 if nullif(trim(p_supplier),'') is null or nullif(trim(p_invoice_number),'') is null or p_invoice_date is null or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 300 then raise exception 'Invalid invoice';end if;
 insert into public.purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by)
 values(p_store_id,trim(p_supplier),trim(p_invoice_number),p_invoice_date,auth.uid()) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_n:=v_n+1;
  insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost)
  values(v_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),nullif(trim(v_item->>'pack_size'),''),(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 return v_id;
end $$;
revoke all on function public.storeops_approve_invoice(uuid,text,text,date,jsonb) from public,anon;
grant execute on function public.storeops_approve_invoice(uuid,text,text,date,jsonb) to authenticated;
create or replace view public.invoice_cost_changes with (security_invoker=true) as
with priced as (
 select i.store_id,i.supplier,i.invoice_number,i.invoice_date,i.created_at,t.description,t.product_code,t.pack_size,t.units_per_case,t.unit_cost,
 lag(t.unit_cost) over(partition by i.store_id,lower(i.supplier),coalesce(nullif(t.product_code,''),lower(t.description)) order by i.invoice_date,i.created_at,t.line_number) previous_unit_cost,
 lag(t.units_per_case) over(partition by i.store_id,lower(i.supplier),coalesce(nullif(t.product_code,''),lower(t.description)) order by i.invoice_date,i.created_at,t.line_number) previous_pack_units
 from public.purchase_invoice_items t join public.purchase_invoices i on i.id=t.invoice_id
)
select store_id,supplier,invoice_number,invoice_date,description,product_code,pack_size,units_per_case,unit_cost,previous_unit_cost,(previous_pack_units is distinct from units_per_case) pack_changed
from priced where previous_unit_cost is not null and (unit_cost is distinct from previous_unit_cost or previous_pack_units is distinct from units_per_case);
grant select on public.invoice_cost_changes to authenticated;
-- Remove the optional v42 scan counter if an earlier draft was applied.
drop function if exists public.storeops_reserve_invoice_scan();
drop table if exists public.invoice_scan_usage;
commit;

begin;
create table if not exists public.invoice_upload_permissions(employee_id uuid primary key references public.profiles(id) on delete cascade);
alter table public.invoice_upload_permissions enable row level security;
create or replace function public.storeops_invoice_owner() returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select exists(select 1 from public.profiles where id=auth.uid() and role='owner') $$;
create or replace function public.storeops_can_upload_invoice(p_store uuid) returns boolean language sql stable security definer set search_path=public,pg_temp as $$ select exists(select 1 from public.profiles p where p.id=auth.uid() and (p.role='owner' or (p.active and p.store_id=p_store and exists(select 1 from public.invoice_upload_permissions a where a.employee_id=p.id)))) $$;
drop policy if exists invoice_permission_read on public.invoice_upload_permissions;
create policy invoice_permission_read on public.invoice_upload_permissions for select to authenticated using(employee_id=auth.uid() or public.storeops_invoice_owner());
drop policy if exists invoice_permission_manage on public.invoice_upload_permissions;
create policy invoice_permission_manage on public.invoice_upload_permissions for all to authenticated using(public.storeops_invoice_owner()) with check(public.storeops_invoice_owner());
create table if not exists public.invoice_submissions(
 id uuid primary key default gen_random_uuid(),store_id uuid not null references public.stores(id),uploaded_by uuid not null references auth.users(id),
 file_name text not null,mime_type text not null,storage_path text not null unique,
 status text not null default 'uploading' check(status in ('uploading','ready','processing','review','failed','approved','rejected')),
 extracted_data jsonb,scan_error text,scan_started_at timestamptz,approved_invoice_id uuid references public.purchase_invoices(id),
 created_at timestamptz not null default now(),reviewed_at timestamptz,reviewed_by uuid references auth.users(id)
);
alter table public.invoice_submissions enable row level security;
drop policy if exists invoice_submission_read on public.invoice_submissions;
create policy invoice_submission_read on public.invoice_submissions for select to authenticated using(public.storeops_invoice_owner() or (uploaded_by=auth.uid() and public.storeops_can_upload_invoice(store_id)));
alter table public.purchase_invoices add column if not exists subtotal numeric(12,2);
alter table public.purchase_invoices add column if not exists hst numeric(12,2);
alter table public.purchase_invoices add column if not exists gst numeric(12,2);
alter table public.purchase_invoices add column if not exists other_tax numeric(12,2);
alter table public.purchase_invoices add column if not exists total numeric(12,2);
alter table public.purchase_invoices add column if not exists tax_registration text;
alter table public.purchase_invoices add column if not exists expense_category text;
alter table public.purchase_invoices add column if not exists source_path text;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('storeops-invoices','storeops-invoices',false,8388608,array['image/jpeg','image/png','image/webp','application/pdf']) on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists invoice_file_upload on storage.objects;
create policy invoice_file_upload on storage.objects for insert to authenticated with check(bucket_id='storeops-invoices' and exists(select 1 from public.invoice_submissions s where s.storage_path=name and s.uploaded_by=auth.uid() and s.status='uploading' and public.storeops_can_upload_invoice(s.store_id)));
drop policy if exists invoice_file_read on storage.objects;
create policy invoice_file_read on storage.objects for select to authenticated using(bucket_id='storeops-invoices' and (public.storeops_invoice_owner() or exists(select 1 from public.invoice_submissions s where s.storage_path=name and s.uploaded_by=auth.uid() and public.storeops_can_upload_invoice(s.store_id))));
-- Originals cannot be overwritten or deleted through the staff app.
create or replace function public.storeops_create_invoice_upload(p_store_id uuid,p_file_name text,p_mime_type text) returns public.invoice_submissions language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid:=gen_random_uuid();v_row public.invoice_submissions;v_ext text;
begin
 if not public.storeops_can_upload_invoice(p_store_id) then raise exception 'Invoice upload permission required';end if;
 v_ext:=case p_mime_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'application/pdf' then 'pdf' end;
 if v_ext is null or nullif(trim(p_file_name),'') is null then raise exception 'Unsupported file';end if;
 insert into public.invoice_submissions(id,store_id,uploaded_by,file_name,mime_type,storage_path) values(v_id,p_store_id,auth.uid(),left(p_file_name,255),p_mime_type,p_store_id::text||'/'||v_id::text||'.'||v_ext) returning * into v_row;
 return v_row;
end $$;
create or replace function public.storeops_mark_invoice_uploaded(p_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.invoice_submissions s set status='ready' where s.id=p_id and s.status='uploading' and (s.uploaded_by=auth.uid() or public.storeops_invoice_owner()) and public.storeops_can_upload_invoice(s.store_id) and exists(select 1 from storage.objects o where o.bucket_id='storeops-invoices' and o.name=s.storage_path);
 if not found then raise exception 'Saved invoice file not found or access denied';end if;
end $$;
create or replace function public.storeops_review_invoice(p_id uuid,p_data jsonb,p_items jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.invoice_submissions;v_id uuid;v_item jsonb;v_n integer:=0;v_sub numeric;v_hst numeric;v_gst numeric;v_other numeric;v_total numeric;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required';end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status not in ('review','failed','ready') then raise exception 'Invoice is not ready for approval';end if;
 if upper(coalesce(p_data->>'currency',''))<>'CAD' then raise exception 'Only CAD invoice totals supported';end if;
 if nullif(trim(p_data->>'supplier'),'') is null or nullif(trim(p_data->>'invoice_number'),'') is null or nullif(p_data->>'invoice_date','') is null then raise exception 'Supplier, invoice number and date required';end if;
 v_sub:=(p_data->>'subtotal')::numeric;v_hst:=(p_data->>'hst')::numeric;v_gst:=(p_data->>'gst')::numeric;v_other:=(p_data->>'other_tax')::numeric;v_total:=(p_data->>'total')::numeric;
 if v_sub is null or v_hst is null or v_gst is null or v_other is null or v_total is null or abs(v_total-v_sub-v_hst-v_gst-v_other)>0.02 then raise exception 'Enter all totals and reconcile subtotal plus taxes to total (within $0.02)';end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>300 then raise exception 'Invalid line items';end if;
 perform pg_advisory_xact_lock(hashtextextended(s.store_id::text||'|'||lower(trim(p_data->>'supplier'))||'|'||lower(trim(p_data->>'invoice_number')),0));
 if exists(select 1 from public.purchase_invoices where store_id=s.store_id and lower(trim(supplier))=lower(trim(p_data->>'supplier')) and lower(trim(invoice_number))=lower(trim(p_data->>'invoice_number'))) then raise exception 'Duplicate invoice number for this supplier and store';end if;
 insert into public.purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,subtotal,hst,gst,other_tax,total,tax_registration,expense_category,source_path)
 values(s.store_id,trim(p_data->>'supplier'),trim(p_data->>'invoice_number'),(p_data->>'invoice_date')::date,auth.uid(),v_sub,v_hst,v_gst,v_other,v_total,p_data->>'tax_registration',p_data->>'expense_category',s.storage_path) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
 v_n:=v_n+1;
 insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost) values(v_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),v_item->>'pack_size',(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 update public.invoice_submissions set status='approved',approved_invoice_id=v_id,reviewed_at=now(),reviewed_by=auth.uid() where id=p_id;
 return v_id;
end $$;
create or replace function public.storeops_reject_invoice(p_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$ begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required';end if;
 update public.invoice_submissions set status='rejected',reviewed_at=now(),reviewed_by=auth.uid() where id=p_id and status in ('review','failed','ready');
 if not found then raise exception 'Invoice cannot be rejected in its current state';end if;
end $$;
revoke all on function public.storeops_create_invoice_upload(uuid,text,text),public.storeops_mark_invoice_uploaded(uuid),public.storeops_review_invoice(uuid,jsonb,jsonb),public.storeops_reject_invoice(uuid) from public,anon;
grant execute on function public.storeops_create_invoice_upload(uuid,text,text),public.storeops_mark_invoice_uploaded(uuid),public.storeops_review_invoice(uuid,jsonb,jsonb),public.storeops_reject_invoice(uuid) to authenticated;
commit;
