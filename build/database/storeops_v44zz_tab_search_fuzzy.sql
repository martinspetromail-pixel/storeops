-- StoreOps v44zz (app v73): My Tab / Cost check / Shelf tags name search finds items by their everyday names.
-- The price list uses Core-Mark's short names ("Bar Hazel 90G FS MDLZ", "DM Frwrks 90G MDLZ", "KitKat 45G RS NEST").
-- Before, only items matching the MOST search words were shown, so "dairy milk hazelnut 90g" showed the five
-- "Dairy Milk … 90g" bars and hid "Bar Hazel 90G". Now:
--  * every item matching any word can show; rarer words count more ("hazelnut" beats "milk"), top 30 shown
--  * abbreviations match their full word ("almd" = almond, "frwrks" = fireworks, "hzlnt" = hazelnut)
--  * two words written as one match ("kit kat" = KitKat, "dairy milk" = DairyMilk / DM)
--  * brand names match the supplier tag at the end (cadbury = MDLZ, hershey = HERS, nestle = NEST, pepsi = PEPS)
-- Same inputs and output as before. Additive only (replaces the function; nothing dropped).

create or replace function public.storeops_tab_alias(p text) returns text language sql immutable as $$
 -- phrases written several ways → one word (applied to both the search and the item names)
 select trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
   regexp_replace(regexp_replace(regexp_replace(' '||coalesce(p,'')||' ',
   ' red ?bull ',' redb ','g'), ' canada dry ',' cdry ','g'), ' ginger ale ',' gale ','g'), ' coca ?cola ',' coke ','g'),
   ' sugar free ',' sf ','g'), ' mountain dew ',' mtn dew ','g'), ' (dairy milk|dm) ',' dairymilk ','g'),
   ' peanut butter ',' pb ','g'), ' mldz ',' mdlz ','g'), '\s+',' ','g')) $$;

create or replace function public.storeops_tab_search(p_q text)
returns json language plpgsql stable security definer set search_path=public, extensions as $$
declare q text; ws text[]; n int; digits text:=regexp_replace(coalesce(p_q,''),'\D','','g'); out json; my_store uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'Sign in required'; end if;
 select store_id into my_store from public.profiles where id=auth.uid();
 q:=public.storeops_tab_alias(public.storeops_norm(p_q));
 ws:=array(select w from unnest(string_to_array(q,' ')) w where length(w)>=2);
 n:=coalesce(array_length(ws,1),0);
 if n=0 and length(digits)<4 then return '[]'::json; end if;
 with w as (
   -- each search word, with the other spellings it may have on the list
   select u.ord, u.w,
          array_remove(array[case when u.ord<n then u.w||ws[u.ord+1] end, case when u.ord>1 then ws[u.ord-1]||u.w end], null) joins, -- "kit" + "kat" → kitkat
          array[u.w] ||
          case u.w when 'gatorade' then array['gade'] when 'powerade' then array['pade']
                   when 'cadbury' then array['cadb','mdlz'] when 'hershey' then array['hers'] when 'hersheys' then array['hers']
                   when 'nestle' then array['nest'] when 'pepsi' then array['peps'] when 'dairymilk' then array['dairy']
                   when 'chocolate' then array['choc'] when 'original' then array['orig'] else '{}'::text[] end alts
     from unnest(ws) with ordinality u(w,ord)),
 it as (select t.barcode, t.name, public.storeops_tab_alias(public.storeops_norm(t.name)) n from public.tab_items t
   union all
   select 'tob:'||sp.id||':'||k.k, sp.name||case k.k when 'p' then ' — pack' else ' — carton' end, public.storeops_tab_alias(public.storeops_norm(sp.name))||case k.k when 'c' then ' carton' else ' pack' end
    from (select distinct on (lower(name), size) * from public.smoke_products
           where active and (store_id=my_store or my_store is null)
           order by lower(name), size, store_id) sp
    cross join lateral (select 'p' k union all select 'c' where coalesce(sp.per_carton,1)>1) k),
 itt as (select it.*, string_to_array(it.n,' ') toks from it),
 -- how well each item matches each word: 1 = word start, 0.7 = inside a word or an abbreviation
 hit as (select itt.barcode, w.ord, coalesce(m.v,1.0) v from itt cross join w
   cross join lateral (select max(case
       when tok like a||'%' or (length(tok)>=3 and a like tok||'%') or (a ~ '^[0-9]+$' and tok like '%x'||a) then 1.0
       when length(a)>=4 and position(a in tok)>1 then 0.7
       when tok ~ '^[a-z]{3,}$' and left(tok,1)=left(a,1) and length(tok)*2>=length(a) and a ~ ('^'||regexp_replace(tok,'(.)','\1.*','g')) then 0.7
     end) v from unnest(itt.toks) tok, unnest(w.alts) a) m
   where m.v is not null or exists(select 1 from unnest(itt.toks) tok, unnest(w.joins) j where tok like j||'%')),
 df as (select ord, count(*) c from hit group by ord),
 tot as (select count(*)::numeric+1 c from it),
 sc as (select h.barcode, sum(h.v*ln((select c from tot)/df.c)) s, array_agg(h.ord) ords from hit h join df using(ord) group by h.barcode),
 top as (select itt.barcode, itt.name, coalesce(sc.s,0) s,
              -- words in the name that the search didn't ask for (fewer = better)
              (select count(*) from unnest(itt.toks) tok where length(tok)>=2 and not exists(select 1 from w where tok like w.w||'%' or (length(tok)>=3 and w.w like tok||'%'))) u,
              word_similarity(q, itt.n) sim
         from itt left join sc using(barcode)
        where sc.s>0 or (length(digits)>=4 and itt.barcode like '%'||digits||'%')
        order by 3 desc, 4, 5 desc, (itt.barcode like 'tob:%:c'), itt.name limit 30)
 select coalesce(json_agg(json_build_object('barcode',top.barcode,'name',top.name,'unit_cost',p.unit_cost) order by top.s desc, top.u, top.sim desc, (top.barcode like 'tob:%:c'), top.name),'[]'::json) into out
  from top left join lateral (select * from public.storeops_tab_price(top.barcode) limit 1) p on true;
 return out;
end $$;
revoke all on function public.storeops_tab_search(text) from public, anon;
grant execute on function public.storeops_tab_search(text) to authenticated;
