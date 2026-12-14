-- StoreOps v44j: safe when two people count the same item at once.
-- * New count when someone else already counted it in this session -> added to theirs, not replaced.
-- * Fix/correct total refuses if the count changed since the screen was opened.
begin;
create or replace function public.storeops_alcohol_count_new(p_product uuid, p_counted numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_store uuid; v_has boolean; v_stock numeric;
begin
 select store_id into v_store from public.alcohol_products where id=p_product and active;
 if v_store is null then raise exception 'Product not found'; end if;
 if not public.storeops_alcohol_staff(v_store) then raise exception 'Not allowed for this store'; end if;
 if p_counted is null or p_counted<0 then raise exception 'Enter the count'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select exists(select 1 from public.alcohol_stock_events where product_id=p_product and event_type in ('opening','adjustment') and reason is null) into v_has;
 if not v_has then
  return public.storeops_alcohol_record_count(p_product,p_counted,p_note) || jsonb_build_object('merged',false);
 end if;
 if not public.storeops_alcohol_owner() and not public.storeops_alcohol_count_session_open(p_product) then
  raise exception 'This product already has a count. Ask the owner to record a correction.';
 end if;
 if round(p_counted,3)>0 then
  insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
  values (v_store,p_product,'adjustment',round(p_counted,3),coalesce(nullif(trim(p_note),''),'Added to count (counted at the same time)'),auth.uid());
 end if;
 select coalesce(sum(quantity_packs),0) into v_stock from public.alcohol_stock_events where product_id=p_product;
 return jsonb_build_object('changed',true,'merged',true,'added',round(p_counted,3),'stock',v_stock);
end $$;

create or replace function public.storeops_alcohol_set_count(p_product uuid, p_counted numeric, p_expected numeric, p_note text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_current numeric;
begin
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select coalesce(sum(quantity_packs),0) into v_current from public.alcohol_stock_events where product_id=p_product;
 if p_expected is not null and abs(v_current-p_expected)>0.0005 then
  raise exception 'Someone else changed this count just now. Close this and open the item again to see the latest count.';
 end if;
 return public.storeops_alcohol_record_count(p_product,p_counted,p_note);
end $$;
revoke all on function public.storeops_alcohol_count_new(uuid,numeric,text) from public, anon;
revoke all on function public.storeops_alcohol_set_count(uuid,numeric,numeric,text) from public, anon;
grant execute on function public.storeops_alcohol_count_new(uuid,numeric,text) to authenticated;
grant execute on function public.storeops_alcohol_set_count(uuid,numeric,numeric,text) to authenticated;
commit;
select 'v44j installed' as status;
