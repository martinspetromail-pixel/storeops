\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$ begin perform set_config('request.jwt.claim.sub',u,false); end $$;
create or replace function pg_temp.expect_fail(label text, q text, needle text default '') returns void language plpgsql as $$
begin
 begin execute q; exception when others then
   if needle<>'' and position(needle in sqlerrm)=0 then raise exception 'FAIL % : wrong error: %',label,sqlerrm; end if;
   raise notice 'PASS (blocked) %: %',label,sqlerrm; return; end;
 raise exception 'FAIL % : should have been blocked',label;
end $$;
grant execute on all functions in schema pg_temp to authenticated;
\set OWN '00000000-0000-0000-0000-00000000000a'
\set PES '00000000-0000-0000-0000-00000000000b'
\set KCS '00000000-0000-0000-0000-00000000000c'
\set INA '00000000-0000-0000-0000-00000000000d'
set role authenticated;
-- owner creates products
select pg_temp.as_user(:'OWN');
insert into public.alcohol_products(id,store_id,name,upc,supplier,supplier_code,supplier_packs_per_case,weekly_sales_packs)
values ('11111111-0000-0000-0000-000000000001','da554270-3212-4283-be5a-ea7b8ef0c577','Coors Light 6x355','056100000001','beer_store','1234',4,10),
       ('11111111-0000-0000-0000-000000000002','c1cfa576-5087-4a37-ac64-45384cba9a6a','Coors Light 6x355','056100000001','beer_store','1234',4,10);
\echo PASS owner created products (same UPC allowed in both stores)
select pg_temp.expect_fail('dup UPC same store',$q$insert into public.alcohol_products(store_id,name,upc) values ('da554270-3212-4283-be5a-ea7b8ef0c577','X','056100000001')$q$,'duplicate');
-- staff restrictions
select pg_temp.as_user(:'PES');
select pg_temp.expect_fail('staff create product',$q$insert into public.alcohol_products(store_id,name) values ('da554270-3212-4283-be5a-ea7b8ef0c577','X')$q$,'row-level');
do $$ begin if (select count(*) from public.alcohol_products)<>1 then raise exception 'FAIL PE staff should see 1 product'; end if; raise notice 'PASS PE staff sees only own store'; end $$;
select public.storeops_alcohol_record_count('11111111-0000-0000-0000-000000000001',30,'opening');
\echo PASS staff opening count
select pg_temp.expect_fail('staff 2nd count',$q$select public.storeops_alcohol_record_count('11111111-0000-0000-0000-000000000001',25,null)$q$,'already has a count');
select pg_temp.expect_fail('staff other store count',$q$select public.storeops_alcohol_record_count('11111111-0000-0000-0000-000000000002',5,null)$q$,'Not allowed');
select pg_temp.expect_fail('staff direct adjustment',$q$insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by) values ('da554270-3212-4283-be5a-ea7b8ef0c577','11111111-0000-0000-0000-000000000001','adjustment',100,'00000000-0000-0000-0000-00000000000b')$q$,'row-level');
select pg_temp.expect_fail('receipt without ref',$q$insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by) values ('da554270-3212-4283-be5a-ea7b8ef0c577','11111111-0000-0000-0000-000000000001','receipt',4,'00000000-0000-0000-0000-00000000000b')$q$,'row-level');
insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,created_by) values ('da554270-3212-4283-be5a-ea7b8ef0c577','11111111-0000-0000-0000-000000000001','receipt',4,'BOL-100','00000000-0000-0000-0000-00000000000b');
\echo PASS staff manual receipt with reference
select pg_temp.expect_fail('manual receipt same ref twice',$q$insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,created_by) values ('da554270-3212-4283-be5a-ea7b8ef0c577','11111111-0000-0000-0000-000000000001','receipt',4,'BOL-100','00000000-0000-0000-0000-00000000000b')$q$,'duplicate');
select pg_temp.expect_fail('staff update/delete history',$q$delete from public.alcohol_stock_events$q$,'permission');
-- delivery imports
select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','beer_store',repeat('a',64),'bs.pdf',null,'BS-555',null,null,'[{"product_id":"11111111-0000-0000-0000-000000000001","packs":8,"alias_key":"1234"}]');
\echo PASS staff delivery import
select pg_temp.expect_fail('same delivery number',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','beer_store',repeat('b',64),'bs2.pdf',null,' bs-555 ',null,null,'[{"product_id":"11111111-0000-0000-0000-000000000001","packs":8}]')$q$,'DUPLICATE');
select pg_temp.expect_fail('same file',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','lcbo',repeat('a',64),'x.pdf',null,'L-1',null,null,'[{"product_id":"11111111-0000-0000-0000-000000000001","packs":8}]')$q$,'DUPLICATE');
select pg_temp.expect_fail('import doc already entered manually',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','beer_store',repeat('c',64),'x.pdf',null,'BOL-100',null,null,'[{"product_id":"11111111-0000-0000-0000-000000000001","packs":8}]')$q$,'DUPLICATE');
select pg_temp.expect_fail('cross-store product in import',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','lcbo',repeat('d',64),'x.pdf',null,'L-2',null,null,'[{"product_id":"11111111-0000-0000-0000-000000000002","packs":8}]')$q$,'does not belong');
select pg_temp.expect_fail('staff sales import',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','sales_mix',repeat('e',64),'s.pdf',null,null,'2026-11-01','2026-11-07','[{"product_id":"11111111-0000-0000-0000-000000000001","packs":3}]')$q$,'Only the owner');
do $$ begin if (select count(*) from public.alcohol_product_aliases)<>0 then raise exception 'FAIL staff should not create aliases'; end if; raise notice 'PASS staff imports do not change mappings'; end $$;
-- inactive staff
select pg_temp.as_user(:'INA');
do $$ begin if (select count(*) from public.alcohol_products)<>0 then raise exception 'FAIL inactive sees data'; end if; raise notice 'PASS inactive staff sees nothing'; end $$;
-- sales imports
reset role;
update public.alcohol_stock_events set created_at='2026-10-20 12:00-05' where event_type='opening';
set role authenticated;
select pg_temp.as_user(:'OWN');
select public.storeops_alcohol_record_count('11111111-0000-0000-0000-000000000002',12,'KC opening');
select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','sales_mix',repeat('f',64),'s.pdf',null,null,'2026-11-01','2026-11-14','[{"product_id":"11111111-0000-0000-0000-000000000001","packs":20,"alias_key":"COORS LT 6PK","packs_per_unit":1}]') as sales;
select public.storeops_alcohol_apply_import('c1cfa576-5087-4a37-ac64-45384cba9a6a','sales_mix',repeat('9',64),'k.pdf',null,null,'2026-11-01','2026-11-14','[{"product_id":"11111111-0000-0000-0000-000000000002","packs":5}]') as kc_counted_today_not_subtracted;
select pg_temp.expect_fail('overlapping sales period',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','sales_mix',repeat('1',64),'s2.pdf',null,null,'2026-11-14','2026-11-20','[{"product_id":"11111111-0000-0000-0000-000000000001","packs":3}]')$q$,'overlap');
select pg_temp.expect_fail('future period',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','sales_mix',repeat('2',64),'s3.pdf',null,null,'2030-01-01','2030-01-07','[{"product_id":"11111111-0000-0000-0000-000000000001","packs":3}]')$q$,'future');
-- adjacent (non-overlapping) period works
select (public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','sales_mix',repeat('3',64),'s4.pdf',null,null,'2026-11-15','2026-11-21','[{"product_id":"11111111-0000-0000-0000-000000000001","packs":2}]')->>'applied') as adjacent_applied;
do $$ declare s numeric; begin select sum(quantity_packs) into s from public.alcohol_stock_events where product_id='11111111-0000-0000-0000-000000000001';
 if s<>(30+4+8-20-2) then raise exception 'FAIL PE stock %',s; end if; raise notice 'PASS PE stock = 30+4+8-20-2 = %',s;
 select sum(quantity_packs) into s from public.alcohol_stock_events where product_id='11111111-0000-0000-0000-000000000002';
 if s<>12 then raise exception 'FAIL KC stock %',s; end if; raise notice 'PASS KC stock unaffected by PE and by pre-count sales = %',s; end $$;
select public.storeops_alcohol_record_count('11111111-0000-0000-0000-000000000001',15,'owner recount');
do $$ declare s numeric; begin select sum(quantity_packs) into s from public.alcohol_stock_events where product_id='11111111-0000-0000-0000-000000000001'; if s<>15 then raise exception 'FAIL'; end if; raise notice 'PASS owner correction sets stock to counted 15'; end $$;
update public.alcohol_products set store_id='c1cfa576-5087-4a37-ac64-45384cba9a6a', target_weeks=3 where id='11111111-0000-0000-0000-000000000001';
do $$ begin if (select store_id from public.alcohol_products where id='11111111-0000-0000-0000-000000000001')<>'da554270-3212-4283-be5a-ea7b8ef0c577' then raise exception 'FAIL store moved'; end if; raise notice 'PASS product cannot move stores; per-product target saved = %',(select target_weeks from public.alcohol_products where id='11111111-0000-0000-0000-000000000001'); end $$;
do $$ begin if (select count(*) from public.alcohol_product_aliases)<>1 then raise exception 'FAIL alias'; end if; raise notice 'PASS owner sales import remembered POS name mapping'; end $$;
-- storage
select pg_temp.as_user(:'KCS');
select pg_temp.expect_fail('KC staff upload to PE folder',$q$insert into storage.objects(bucket_id,name) values ('storeops-alcohol','da554270-3212-4283-be5a-ea7b8ef0c577/beer_store/x.pdf')$q$,'row-level');
insert into storage.objects(bucket_id,name) values ('storeops-alcohol','c1cfa576-5087-4a37-ac64-45384cba9a6a/beer_store/x.pdf');
select pg_temp.expect_fail('garbage path',$q$insert into storage.objects(bucket_id,name) values ('storeops-alcohol','notauuid/x.pdf')$q$,'row-level');
\echo ALL TESTS PASSED
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','sales_mix',repeat('4',64),'ytd.pdf',null,null,'2026-01-01','2026-11-30','[{"product_id":"11111111-0000-0000-0000-000000000001","packs":480}]','[]',false) as history;
do $$ declare s numeric; begin select sum(quantity_packs) into s from public.alcohol_stock_events where product_id='11111111-0000-0000-0000-000000000001'; if s<>15 then raise exception 'FAIL history moved stock %',s; end if;
 if (select count(*) from public.alcohol_sales_lines)<>4 then raise exception 'FAIL sales lines %',(select count(*) from public.alcohol_sales_lines); end if; raise notice 'PASS history-only import overlaps fine, keeps stock 15, records sales lines for averages'; end $$;
select pg_temp.expect_fail('same YTD file twice',$q$select public.storeops_alcohol_apply_import('da554270-3212-4283-be5a-ea7b8ef0c577','sales_mix',repeat('4',64),'ytd.pdf',null,null,'2026-01-01','2026-11-30','[{"product_id":"11111111-0000-0000-0000-000000000001","packs":480}]','[]',false)$q$,'DUPLICATE');
\echo ALL HISTORY TESTS PASSED
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.storeops_alcohol_record_count('11111111-0000-0000-0000-000000000001',14.41666,'2 cases... + 5 singles');
do $$ declare s numeric; begin select sum(quantity_packs) into s from public.alcohol_stock_events where product_id='11111111-0000-0000-0000-000000000001'; if s<>14.417 then raise exception 'FAIL fractional %',s; end if; raise notice 'PASS counts accept loose singles as part-packs (14.417)'; end $$;
select pg_temp.expect_fail('product cannot be its own pack',$q$update public.alcohol_products set parent_product_id=id where id='11111111-0000-0000-0000-000000000001'$q$,'not_self');
select pg_temp.expect_fail('pack must be in the same store',$q$update public.alcohol_products set parent_product_id='11111111-0000-0000-0000-000000000002' where id='11111111-0000-0000-0000-000000000001'$q$,'parent_fk');
\echo ALL SINGLES TESTS PASSED
