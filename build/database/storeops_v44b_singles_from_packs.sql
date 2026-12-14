-- StoreOps v44b: singles sold out of 12-packs (or 6-packs). ADDITIVE ONLY. Safe to re-run.
begin;
alter table public.alcohol_products add column if not exists brand text;
alter table public.alcohol_products add column if not exists parent_product_id uuid;
do $$ begin
 if not exists (select 1 from pg_constraint where conname='alcohol_products_parent_fk') then
  alter table public.alcohol_products add constraint alcohol_products_parent_fk foreign key (parent_product_id,store_id) references public.alcohol_products(id,store_id);
 end if;
 if not exists (select 1 from pg_constraint where conname='alcohol_products_parent_not_self') then
  alter table public.alcohol_products add constraint alcohol_products_parent_not_self check (parent_product_id is null or parent_product_id<>id);
 end if;
end $$;

-- Counts may now include loose singles from an opened pack (e.g. 5 cans of a 12-pack = 0.417 packs).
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
 select coalesce(sum(quantity_packs),0), count(*)>0 into v_current, v_has from public.alcohol_stock_events where product_id=p_product;
 if v_has and not public.storeops_alcohol_owner() then raise exception 'This product already has a count. Ask the owner to record a correction.'; end if;
 v_type := case when v_has then 'adjustment' else 'opening' end;
 v_delta := p_counted - v_current;
 if v_has and v_delta=0 then return jsonb_build_object('changed',false,'stock',v_current); end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,v_type,v_delta,coalesce(nullif(trim(p_note),''),'Physical count'),auth.uid());
 return jsonb_build_object('changed',true,'type',v_type,'delta',v_delta,'stock',p_counted);
end $$;
commit;
select 'v44b installed' as status;
