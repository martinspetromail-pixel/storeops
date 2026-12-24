-- StoreOps v83: a product that is new on a Beer Store / LCBO delivery is added to the store's alcohol list when the
-- delivery is confirmed, by whoever receives it (staff cannot insert into alcohol_products directly).
-- Same code already in the store's list (or remembered) = that product is returned, switched back on if it was inactive.
-- A new product starts with an opening count of 0, so the delivery that follows is its stock on hand.
-- Additive only: one new function.
create or replace function public.storeops_alcohol_delivery_product(
 p_store uuid, p_kind text, p_name text, p_code text, p_code_is_alias boolean, p_units integer, p_case integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.alcohol_products; v_twin public.alcohol_products; v_code text := nullif(ltrim(regexp_replace(coalesce(p_code,''),'\D','','g'),'0'),''); v_name text := left(trim(regexp_replace(coalesce(p_name,''),'\s+',' ','g')),120); v_was text;
begin
 if auth.uid() is null or not public.storeops_alcohol_staff(p_store) then raise exception 'Not allowed for this store'; end if;
 if p_kind is null or p_kind not in ('beer_store','lcbo') then raise exception 'Unknown supplier'; end if;
 if length(v_name)<3 then raise exception 'The new product needs a name'; end if;
 if p_units is null or p_units not between 1 and 48 or p_case is null or p_case not between 1 and 200 then raise exception 'Check the pack and case size of %', v_name; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol-new-product:'||p_store::text,0));
 if v_code is not null then
  select * into v from public.alcohol_products where store_id=p_store and ltrim(supplier_code,'0')=v_code order by active desc, (supplier=p_kind) desc limit 1;
  if not found then
   select p.* into v from public.alcohol_product_aliases a join public.alcohol_products p on p.id=a.product_id
    where a.store_id=p_store and a.source<>'pos' and ltrim(a.alias_key,'0')=v_code order by p.active desc limit 1;
  end if;
 end if;
 if v.id is null then select * into v from public.alcohol_products where store_id=p_store and lower(trim(name))=lower(v_name) order by active desc limit 1; end if;
 if v.id is not null then
  v_was := case when v.active then 'existing' else 'reactivated' end;
  if not v.active then update public.alcohol_products set active=true where id=v.id returning * into v; end if;
 else
  -- the other store may already carry it: take its UPC, cost, brand and category
  if v_code is not null and not coalesce(p_code_is_alias,false) then
   select * into v_twin from public.alcohol_products where store_id<>p_store and ltrim(supplier_code,'0')=v_code order by active desc limit 1;
  end if;
  insert into public.alcohol_products(store_id,name,supplier,supplier_code,retail_units_per_pack,supplier_packs_per_case,category,brand,unit_cost,upc)
  values (p_store,v_name,p_kind,case when coalesce(p_code_is_alias,false) then null else v_code end,p_units,p_case,
   coalesce(v_twin.category,case when p_kind='beer_store' then 'Beer' end),v_twin.brand,v_twin.unit_cost,
   case when v_twin.upc is not null and not exists(select 1 from public.alcohol_products where store_id=p_store and upc=v_twin.upc) then v_twin.upc end)
  returning * into v;
  insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
  values (p_store,v.id,'opening',0,'New product on a delivery',auth.uid());
  v_was := 'added';
 end if;
 if v_code is not null and ltrim(coalesce(v.supplier_code,''),'0')<>v_code then
  insert into public.alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit,created_by)
  values (p_store,v.id,p_kind,v_code,1,auth.uid()) on conflict (store_id,source,alias_key) do nothing;
 end if;
 return jsonb_build_object('status',v_was,'product',to_jsonb(v));
end $$;
revoke execute on function public.storeops_alcohol_delivery_product(uuid,text,text,text,boolean,integer,integer) from public, anon;
grant execute on function public.storeops_alcohol_delivery_product(uuid,text,text,text,boolean,integer,integer) to authenticated;
