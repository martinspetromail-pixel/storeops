-- StoreOps v44zv: My Tab name search ranking — items whose names have the fewest extra words come first
-- (plain "RedB Ener 250ml" before "RedB Apl-Gngr 250ml"; "Player's Smooth" before "John Player Smooth"), and up to 30 results.
-- Search the price list by name (POS names are abbreviated: "RedB Ener 250ml"). Any signed-in staff member.
create or replace function public.storeops_tab_search(p_q text)
returns json language plpgsql stable security definer set search_path=public, extensions as $$
declare q text; ws text[]; digits text:=regexp_replace(coalesce(p_q,''),'\D','','g'); out json;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'Sign in required'; end if;
 q:=' '||public.storeops_norm(p_q)||' ';
 q:=replace(replace(replace(replace(q,' red bull ',' redb '),' redbull ',' redb '),' canada dry ',' cdry '),' ginger ale ',' gale ');
 q:=replace(q,' gatorade ',' gade ');
 q:=replace(replace(replace(replace(q,' powerade ',' pade '),' coca cola ',' coke '),' sugar free ',' sf '),' mountain dew ',' mtn dew ');
 q:=trim(q);
 ws:=array(select w from unnest(string_to_array(q,' ')) w where length(w)>=2);
 if coalesce(array_length(ws,1),0)=0 and length(digits)<4 then return '[]'::json; end if;
 with it as (select t.barcode, t.name, public.storeops_norm(t.name) n from public.tab_items t
   union all
   select 'tob:'||sp.id||':'||k.k, sp.name||case k.k when 'p' then ' — pack' else ' — carton' end, public.storeops_norm(sp.name)||case k.k when 'c' then ' carton' else ' pack' end
    from (select distinct on (lower(name), size) * from public.smoke_products
           where active and (store_id=(select store_id from public.profiles where id=auth.uid()) or (select store_id from public.profiles where id=auth.uid()) is null)
           order by lower(name), size, store_id) sp
    cross join lateral (select 'p' k union all select 'c' where coalesce(sp.per_carton,1)>1) k),
 sc as (select it.*, (select count(*) from unnest(ws) w where exists(select 1 from unnest(string_to_array(it.n,' ')) tok where tok like w||'%' or (length(tok)>=3 and w like tok||'%') or (w ~ '^[0-9]+$' and tok like '%x'||w))) s,
              (select count(*) from unnest(string_to_array(it.n,' ')) tok where length(tok)>=2 and not exists(select 1 from unnest(ws) w where tok like w||'%' or (length(tok)>=3 and w like tok||'%') or (w ~ '^[0-9]+$' and tok like '%x'||w))) u,
              word_similarity(q, it.n) sim from it),
 best as (select max(s) m from sc),
 top as (select sc.* from sc, best where (sc.s>0 and sc.s=best.m) or (length(digits)>=4 and sc.barcode like '%'||digits||'%')
         order by s desc, u, sim desc, (barcode like 'tob:%:c'), name limit 30)
 select coalesce(json_agg(json_build_object('barcode',top.barcode,'name',top.name,'unit_cost',p.unit_cost) order by top.s desc, top.u, top.sim desc, (top.barcode like 'tob:%:c'), top.name),'[]'::json) into out
  from top left join lateral (select * from public.storeops_tab_price(top.barcode) limit 1) p on true;
 return out;
end $$;
revoke all on function public.storeops_tab_search(text) from public, anon;
grant execute on function public.storeops_tab_search(text) to authenticated;

