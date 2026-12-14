-- StoreOps v44h: owner-only store-to-store alcohol transfers and damaged write-offs.
-- Additive: one new nullable column; existing rows/tables untouched.
-- alcohol_stock_events.reason: null = count/sale/receipt as before; 'transfer_out' / 'transfer_in' / 'damaged'.
-- Reason rows are stored as event_type 'adjustment' (allowed by the existing check) but are never treated as counts.
begin;
alter table public.alcohol_stock_events add column if not exists reason text;

-- An opening count is refused only if the product already has a real count (transfers/damaged don't count).
create or replace function public.storeops_alcohol_guard_opening() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.event_type='opening' and exists(select 1 from public.alcohol_stock_events where product_id=new.product_id and event_type in ('opening','adjustment') and reason is null) then
   raise exception 'An opening count already exists for this product; ask the owner to correct stock';
 end if;
 return new;
end $$;

-- Counts ignore transfers / write-offs when deciding "already counted" (a transfer into an uncounted
-- product no longer blocks staff from doing its opening count).
create or replace function public.storeops_alcohol_record_count(p_product uuid, p_counted numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_store uuid; v_current numeric; v_has boolean; v_delta numeric; v_type text;
begin
 select store_id into v_store from public.alcohol_products where id=p_product and active;
 if v_store is null then raise exception 'Product not found'; end if;
 if not public.storeops_alcohol_staff(v_store) then raise exception 'Not allowed for this store'; end if;
 if p_counted is null or p_counted<0 then raise exception 'Enter the count'; end if;
 p_counted := round(p_counted,3);
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select coalesce(sum(quantity_packs),0) into v_current from public.alcohol_stock_events where product_id=p_product;
 select exists(select 1 from public.alcohol_stock_events where product_id=p_product and event_type in ('opening','adjustment') and reason is null) into v_has;
 if v_has and not public.storeops_alcohol_owner() then raise exception 'This product already has a count. Ask the owner to record a correction.'; end if;
 v_type := case when v_has then 'adjustment' else 'opening' end;
 v_delta := p_counted - v_current;
 if v_has and v_delta=0 then return jsonb_build_object('changed',false,'stock',v_current); end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,v_type,v_delta,coalesce(nullif(trim(p_note),''),'Physical count'),auth.uid());
 return jsonb_build_object('changed',true,'type',v_type,'delta',v_delta,'stock',p_counted);
end $$;

create or replace function public.storeops_alcohol_add_to_count(p_product uuid, p_add numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_store uuid; v_last_count timestamptz; v_after boolean; v_stock numeric;
begin
 select store_id into v_store from public.alcohol_products where id=p_product and active;
 if v_store is null then raise exception 'Product not found'; end if;
 if not public.storeops_alcohol_staff(v_store) then raise exception 'Not allowed for this store'; end if;
 if p_add is null or p_add<=0 then raise exception 'Enter how many you are adding'; end if;
 p_add := round(p_add,3);
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select max(created_at) into v_last_count from public.alcohol_stock_events
  where product_id=p_product and event_type in ('opening','adjustment') and reason is null;
 if v_last_count is null then raise exception 'This product has not been counted yet. Enter it as a new count.'; end if;
 if not public.storeops_alcohol_owner() then
  select exists(select 1 from public.alcohol_stock_events where product_id=p_product and created_at>v_last_count
                and (event_type in ('sale','receipt') or reason is not null)) into v_after;
  if v_last_count < now()-interval '12 hours' or v_after then
   raise exception 'This count is finished (it was done earlier or sales/deliveries have since been applied). Ask the owner to record a correction.';
  end if;
 end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,'adjustment',p_add,coalesce(nullif(trim(p_note),''),'Added to count'),auth.uid());
 select coalesce(sum(quantity_packs),0) into v_stock from public.alcohol_stock_events where product_id=p_product;
 return jsonb_build_object('changed',true,'added',p_add,'stock',v_stock);
end $$;

-- Owner: remove damaged stock.
create or replace function public.storeops_alcohol_write_off(p_product uuid, p_packs numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_store uuid; v_stock numeric;
begin
 if not public.storeops_alcohol_owner() then raise exception 'Only the owner can remove damaged stock'; end if;
 select store_id into v_store from public.alcohol_products where id=p_product and active and parent_product_id is null;
 if v_store is null then raise exception 'Product not found'; end if;
 if p_packs is null or p_packs<=0 then raise exception 'Enter how many to remove'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by,reason)
 values (v_store,p_product,'adjustment',-round(p_packs,3),coalesce(nullif(trim(p_note),''),'Damaged'),auth.uid(),'damaged');
 select coalesce(sum(quantity_packs),0) into v_stock from public.alcohol_stock_events where product_id=p_product;
 return jsonb_build_object('removed',round(p_packs,3),'stock',v_stock);
end $$;

-- Owner: move stock to the other store. The same product there is found by UPC, then supplier code;
-- if the other store doesn't carry it yet, it is added to that store's catalogue.
create or replace function public.storeops_alcohol_transfer(p_product uuid, p_to_store uuid, p_packs numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare p public.alcohol_products; v_to uuid; v_ref text := 'transfer:'||gen_random_uuid()::text; v_created boolean := false;
 v_from_name text; v_to_name text; v_from_stock numeric; v_to_stock numeric;
begin
 if not public.storeops_alcohol_owner() then raise exception 'Only the owner can transfer stock'; end if;
 select * into p from public.alcohol_products where id=p_product and active and parent_product_id is null;
 if p.id is null then raise exception 'Product not found'; end if;
 if p_to_store is null or p_to_store=p.store_id then raise exception 'Choose the other store'; end if;
 if not exists(select 1 from public.stores where id=p_to_store) then raise exception 'Store not found'; end if;
 if p_packs is null or p_packs<=0 then raise exception 'Enter how many to transfer'; end if;
 select id into v_to from public.alcohol_products where store_id=p_to_store and nullif(p.upc,'') is not null and upc=p.upc limit 1;
 if v_to is null then
  select id into v_to from public.alcohol_products where store_id=p_to_store and nullif(p.supplier_code,'') is not null and supplier=p.supplier and supplier_code=p.supplier_code limit 1;
 end if;
 if v_to is null then
  insert into public.alcohol_products(store_id,name,upc,supplier_code,supplier,retail_units_per_pack,supplier_packs_per_case,target_weeks,category,unit_cost,brand)
  values (p_to_store,p.name,p.upc,p.supplier_code,p.supplier,p.retail_units_per_pack,p.supplier_packs_per_case,p.target_weeks,p.category,p.unit_cost,p.brand)
  returning id into v_to; v_created := true;
 else
  update public.alcohol_products set active=true where id=v_to and not active;
 end if;
 if (select retail_units_per_pack from public.alcohol_products where id=v_to)<>p.retail_units_per_pack then
  raise exception 'Pack sizes differ between stores for this product. Fix the product first.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||least(p.id,v_to)::text,0));
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||greatest(p.id,v_to)::text,0));
 select name into v_from_name from public.stores where id=p.store_id;
 select name into v_to_name from public.stores where id=p_to_store;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,reason)
 values (p.store_id,p.id,'adjustment',-round(p_packs,3),v_ref,coalesce(nullif(trim(p_note),''),'Transfer to '||v_to_name),auth.uid(),'transfer_out'),
        (p_to_store,v_to,'adjustment',round(p_packs,3),v_ref,coalesce(nullif(trim(p_note),''),'Transfer from '||v_from_name),auth.uid(),'transfer_in');
 select coalesce(sum(quantity_packs),0) into v_from_stock from public.alcohol_stock_events where product_id=p.id;
 select coalesce(sum(quantity_packs),0) into v_to_stock from public.alcohol_stock_events where product_id=v_to;
 return jsonb_build_object('moved',round(p_packs,3),'to_product',v_to,'created',v_created,'from_stock',v_from_stock,'to_stock',v_to_stock,'to_store',v_to_name);
end $$;

revoke all on function public.storeops_alcohol_write_off(uuid,numeric,text) from public, anon;
revoke all on function public.storeops_alcohol_transfer(uuid,uuid,numeric,text) from public, anon;
grant execute on function public.storeops_alcohol_write_off(uuid,numeric,text) to authenticated;
grant execute on function public.storeops_alcohol_transfer(uuid,uuid,numeric,text) to authenticated;
commit;
select 'v44h installed' as status;
