-- StoreOps v44zr: a tobacco barcode learned while counting at one store is saved for the same product at the other store
-- too (same SKU, or the same name and pack size), so each store doesn't have to learn every barcode. Additive only.
-- (Applied to production 11 Dec 2026 from another chat; copied here from supabase_migrations.)
create or replace function public.storeops_smoke_learn_barcode(p_product uuid, p_code text, p_carton boolean)
returns void language plpgsql security definer set search_path=public as $$
declare v_store uuid; v_sku text; v_name text; v_size int; v_code text:=regexp_replace(coalesce(p_code,''),'\D','','g'); r record;
begin
 select store_id,sku,name,size into v_store,v_sku,v_name,v_size from public.smoke_products where id=p_product;
 if v_store is null then raise exception 'Product not found'; end if;
 if not (public.is_owner() or public.storeops_is_lead() or v_store=public.my_store_id()) then raise exception 'Not allowed'; end if;
 if length(v_code)<6 or length(v_code)>14 then raise exception 'That does not look like a barcode'; end if;
 for r in select id,store_id from public.smoke_products
   where id=p_product or (store_id<>v_store and ((v_sku is not null and sku=v_sku) or (v_sku is null and sku is null and name=v_name and size is not distinct from v_size)))
 loop
  update public.smoke_products set pack_upcs=array_remove(pack_upcs,v_code),carton_upcs=array_remove(carton_upcs,v_code)
   where store_id=r.store_id and id<>r.id and (v_code=any(pack_upcs) or v_code=any(carton_upcs));
  update public.smoke_products set
   pack_upcs=case when p_carton then array_remove(pack_upcs,v_code) when v_code=any(pack_upcs) then pack_upcs else pack_upcs||v_code end,
   carton_upcs=case when not p_carton then array_remove(carton_upcs,v_code) when v_code=any(carton_upcs) then carton_upcs else carton_upcs||v_code end
  where id=r.id;
 end loop;
end $$;
revoke all on function public.storeops_smoke_learn_barcode(uuid,text,boolean) from public, anon;
grant execute on function public.storeops_smoke_learn_barcode(uuid,text,boolean) to authenticated;
