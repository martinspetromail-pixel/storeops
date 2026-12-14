-- StoreOps v44i: staff can fix (replace) their count during the same counting session —
-- within 12 hours of the product's last count and before any sale, delivery, transfer or write-off.
-- After that only the owner can correct. Every change stays in alcohol_stock_events with who made it.
begin;
create or replace function public.storeops_alcohol_count_session_open(p_product uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
 with last as (select max(created_at) t from public.alcohol_stock_events
               where product_id=p_product and event_type in ('opening','adjustment') and reason is null)
 select coalesce((select t>=now()-interval '12 hours' from last),false)
    and not exists(select 1 from public.alcohol_stock_events e, last where e.product_id=p_product and e.created_at>last.t
                   and (e.event_type in ('sale','receipt') or e.reason is not null))
$$;
revoke all on function public.storeops_alcohol_count_session_open(uuid) from public, anon;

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
 if v_has and not public.storeops_alcohol_owner() and not public.storeops_alcohol_count_session_open(p_product) then
  raise exception 'This product already has a count. Ask the owner to record a correction.';
 end if;
 v_type := case when v_has then 'adjustment' else 'opening' end;
 v_delta := p_counted - v_current;
 if v_has and v_delta=0 then return jsonb_build_object('changed',false,'stock',v_current); end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,v_type,v_delta,coalesce(nullif(trim(p_note),''),case when v_has then 'Count fixed' else 'Physical count' end),auth.uid());
 return jsonb_build_object('changed',true,'type',v_type,'delta',v_delta,'stock',p_counted);
end $$;
commit;
select 'v44i installed' as status;
