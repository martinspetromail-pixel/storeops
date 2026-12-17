-- StoreOps v64 (migration v44zy): filling in missing Sales Mix days safely. Additive: replaces two function bodies, no data change.
-- 1. storeops_alcohol_apply_import: a sales report only takes a product off stock for days after that product's LATEST count
--    (opening, recount or fix count), so an older day imported late never lowers a count that already included it.
-- 2. storeops_salesmix_claim: up to 120 new reports a day from one work PC (was 40), so a month or two of missing days can be sent at once.
begin;

create or replace function public.storeops_alcohol_apply_import(
 p_store uuid, p_kind text, p_sha text, p_file_name text, p_file_path text, p_doc_ref text,
 p_period_start date, p_period_end date, p_lines jsonb, p_skipped jsonb default '[]'::jsonb, p_affects_stock boolean default true)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_import uuid; v_owner boolean := public.storeops_alcohol_owner(); r record; v_first timestamptz;
 v_tz text; v_applied int := 0; v_late jsonb := '[]'::jsonb; v_src text; v_dupe record;
begin
 if p_kind not in ('sales_mix','beer_store','lcbo') then raise exception 'Unknown import type'; end if;
 if not public.storeops_alcohol_staff(p_store) then raise exception 'Not allowed for this store'; end if;
 if p_kind='sales_mix' and not v_owner then raise exception 'Only the owner can import sales reports'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Nothing to import'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol-import:'||p_store::text,0));

 select * into v_dupe from public.alcohol_imports where store_id=p_store and file_sha256=lower(p_sha);
 if found then raise exception 'DUPLICATE: this exact file was already imported on % (%).', to_char(v_dupe.created_at at time zone 'America/Toronto','YYYY-MM-DD'), coalesce(v_dupe.doc_ref, v_dupe.period_start||' to '||v_dupe.period_end); end if;
 if p_kind<>'sales_mix' then
  if p_doc_ref is null or length(trim(p_doc_ref))=0 then raise exception 'Delivery/invoice number is required'; end if;
  select * into v_dupe from public.alcohol_imports where store_id=p_store and kind=p_kind and upper(trim(doc_ref))=upper(trim(p_doc_ref));
  if found then raise exception 'DUPLICATE: delivery % was already received on %.', p_doc_ref, to_char(v_dupe.created_at at time zone 'America/Toronto','YYYY-MM-DD'); end if;
  if exists(select 1 from public.alcohol_stock_events where store_id=p_store and event_type='receipt' and upper(trim(source_ref))=upper(trim(p_doc_ref))) then
   raise exception 'DUPLICATE: delivery % was already entered manually.', p_doc_ref; end if;
 else
  if p_period_start is null or p_period_end is null or p_period_end<p_period_start then raise exception 'Report dates are missing or invalid'; end if;
  if p_period_end>=(now() at time zone 'America/Toronto')::date + 1 then raise exception 'Report period ends in the future'; end if;
  if p_affects_stock then select * into v_dupe from public.alcohol_imports where store_id=p_store and kind='sales_mix' and affects_stock
   and daterange(period_start,period_end,'[]') && daterange(p_period_start,p_period_end,'[]') limit 1;
  if found then raise exception 'DUPLICATE: sales for % to % overlap a report already imported (% to %).', p_period_start, p_period_end, v_dupe.period_start, v_dupe.period_end; end if; end if;
 end if;

 if p_kind<>'sales_mix' and not p_affects_stock then raise exception 'Deliveries always add to stock'; end if;
 insert into public.alcohol_imports(store_id,kind,file_sha256,file_name,file_path,doc_ref,period_start,period_end,skipped,created_by,affects_stock)
 values (p_store,p_kind,lower(p_sha),p_file_name,p_file_path,nullif(trim(p_doc_ref),''),p_period_start,p_period_end,coalesce(p_skipped,'[]'::jsonb),auth.uid(),p_affects_stock)
 returning id into v_import;
 select coalesce(timezone,'America/Toronto') into v_tz from public.stores where id=p_store;
 v_src := case when p_kind='sales_mix' then 'sales:'||p_period_start||':'||p_period_end else trim(p_doc_ref) end;

 for r in
  select (l->>'product_id')::uuid product_id, sum((l->>'packs')::numeric) packs
  from jsonb_array_elements(p_lines) l group by 1
 loop
  if r.packs is null or r.packs<=0 then raise exception 'Invalid quantity in import'; end if;
  if not exists(select 1 from public.alcohol_products where id=r.product_id and store_id=p_store) then raise exception 'Product does not belong to this store'; end if;
  if p_kind='sales_mix' then
   insert into public.alcohol_sales_lines(import_id,store_id,product_id,packs) values (v_import,p_store,r.product_id,round(r.packs,3));
   if not p_affects_stock then continue; end if;
   -- Only subtract sales that happened after the product's latest count (opening, recount or fix; not a transfer or
   -- write-off): a count already includes every sale before it. v44zy: was the first stock event, which let an older day
   -- sent late (e.g. filling in missing days) take stock off again after a recount.
   select max(created_at) into v_first from public.alcohol_stock_events
    where product_id=r.product_id and event_type in ('opening','adjustment') and reason is null;
   if v_first is null or (v_first at time zone v_tz)::date >= p_period_start then
    v_late := v_late || jsonb_build_object('product_id',r.product_id,'packs',r.packs,'reason',case when v_first is null then 'not counted yet' else 'counted during or after this report period' end);
    continue;
   end if;
   insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,import_id)
   values (p_store,r.product_id,'sale',-round(r.packs,3),v_src,'Bulloch sales '||p_period_start||' to '||p_period_end,auth.uid(),v_import);
  else
   insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,import_id)
   values (p_store,r.product_id,'receipt',round(r.packs,3),v_src,case p_kind when 'lcbo' then 'LCBO delivery' else 'Beer Store delivery' end,auth.uid(),v_import);
  end if;
  v_applied := v_applied+1;
 end loop;

 -- Owner confirmations teach the system how to match the same POS name / supplier code next time.
 if v_owner then
  insert into public.alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit,created_by)
  select distinct on (l->>'alias_key') p_store,(l->>'product_id')::uuid,case when p_kind='sales_mix' then 'pos' else p_kind end,
         l->>'alias_key',coalesce(nullif(l->>'packs_per_unit','')::numeric,1),auth.uid()
  from jsonb_array_elements(p_lines) l where coalesce(l->>'alias_key','')<>''
  on conflict (store_id,source,alias_key) do update set product_id=excluded.product_id, packs_per_unit=excluded.packs_per_unit;
 end if;

 update public.alcohol_imports set line_count=v_applied, skipped=skipped || v_late where id=v_import;
 return jsonb_build_object('import_id',v_import,'applied',v_applied,'not_applied',v_late,'affects_stock',p_affects_stock);
end $$;

create or replace function public.storeops_salesmix_claim(p_token_hash text, p_business_unit text, p_report_type text, p_business_date date, p_sha256 text, p_size integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.salesmix_devices; s record; m record; same record; v_recent integer;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 update public.salesmix_devices set last_seen_at=now() where id=d.id;
 if p_report_type is distinct from 'sales_mix' then return jsonb_build_object('status','invalid','error','Unknown report type'); end if;
 if p_sha256 !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid','error','Bad sha256'); end if;
 if p_business_date is null or p_business_date > (now() at time zone 'America/Toronto')::date - 1 or p_business_date < date '2024-01-01' then
  return jsonb_build_object('status','invalid','error','Business date must be yesterday or earlier'); end if;
 select id,name into s from public.stores where business_unit=p_business_unit;
 if s.id is null then return jsonb_build_object('status','unknown_store','error','Business unit '||coalesce(p_business_unit,'?')||' is not set up in StoreOps'); end if;
 select * into same from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and sha256=p_sha256;
 if same.id is not null then
  update public.sales_reports set last_received_at=now(), receive_count=receive_count+1 where id=same.id;
  return jsonb_build_object('status',case when same.review_of is null then 'duplicate' else 'review' end,'report_id',same.id,'original_report_id',same.review_of,
   'store',s.name,'business_unit',p_business_unit,'business_date',p_business_date,'sha256',p_sha256);
 end if;
 select count(*) into v_recent from public.sales_reports where device_id=d.id and received_at > now()-interval '1 day';
 if v_recent >= 120 then return jsonb_build_object('status','rate_limited','error','Too many new reports from this device today'); end if;
 select id into m from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and review_of is null;
 return jsonb_build_object('status',case when m.id is null then 'new' else 'conflict' end,'original_report_id',m.id,'store_id',s.id,'store',s.name,
  'path',s.id::text||'/'||p_business_date::text||'/'||p_sha256||'.pdf');
end $$;

commit;
