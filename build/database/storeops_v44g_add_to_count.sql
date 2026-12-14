-- StoreOps v44g: "Add to count" — when an item is scanned again during a count (cooler, then backroom),
-- staff enter only what they're counting now and it is added to the earlier count.
-- Staff may add only during the same counting session: within 12 hours of the product's last count
-- and before any sales report or delivery has touched the product. The owner can always add.
-- Additive only: no tables or data are changed or removed.
begin;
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
  where product_id=p_product and event_type in ('opening','adjustment');
 if v_last_count is null then raise exception 'This product has not been counted yet. Enter it as a new count.'; end if;
 if not public.storeops_alcohol_owner() then
  select exists(select 1 from public.alcohol_stock_events where product_id=p_product and event_type in ('sale','receipt') and created_at>v_last_count) into v_after;
  if v_last_count < now()-interval '12 hours' or v_after then
   raise exception 'This count is finished (it was done earlier or sales/deliveries have since been applied). Ask the owner to record a correction.';
  end if;
 end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,'adjustment',p_add,coalesce(nullif(trim(p_note),''),'Added to count'),auth.uid());
 select coalesce(sum(quantity_packs),0) into v_stock from public.alcohol_stock_events where product_id=p_product;
 return jsonb_build_object('changed',true,'added',p_add,'stock',v_stock);
end $$;
revoke all on function public.storeops_alcohol_add_to_count(uuid,numeric,text) from public, anon;
grant execute on function public.storeops_alcohol_add_to_count(uuid,numeric,text) to authenticated;
commit;
select 'v44g installed' as status;
