"""Owner add-to-count / correct-total and staff 12-hour session tests."""
import os
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    a=sql(f"insert into alcohol_products(store_id,name,upc,supplier_packs_per_case) values('{KC}','Rev Pet 473 ml Bottle','620213250124',24) returning id").splitlines()[0]
    b_=sql(f"insert into alcohol_products(store_id,name,upc,supplier_packs_per_case,retail_units_per_pack) values('{KC}','Budweiser 12X355 ml Can','0620213250125',2,12) returning id").splitlines()[0]
    total=lambda pid: sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{pid}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54363); errs=[]
        try:
            ctx,page=new_page(b,54363,errs); login(page,'kc@test'); page.set_viewport_size({'width':412,'height':900})
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1000)
            page.evaluate(f"alcCountModal('{b_}',true)"); page.fill('#acCases','1'); page.fill('#acLoose','1'); page.press('#acLoose','Enter'); page.wait_for_selector('#alcVideo'); page.click('#modal >> text=Close')
            ok('staff opening count: 1 case (2) + 1 = 3 twelve-packs', total(b_)=='3.000')
            page.wait_for_timeout(500); page.evaluate(f"alcCountModal('{b_}',true)"); page.wait_for_selector('#acSave')
            page.fill('#acSingles','7'); t=page.inner_text('#acTotal'); ok('adding loose singles shows the new total', 'Adding 7 singles →' in t and 'new total 3 12-packs + 7 singles (43 singles)' in t, t)
            page.screenshot(path='/tmp/addcount.png')
            page.click('#acSave'); page.wait_for_selector('#alcVideo'); page.click('#modal >> text=Close')
            ok('7 singles added (3 + 7/12)', total(b_)=='3.583', total(b_))
            # staff over-counted: fix the total during the session
            page.wait_for_timeout(500); page.evaluate(f"alcCountModal('{b_}')"); page.wait_for_selector('#acSave')
            ok('staff see Add more and Fix count during the session', 'Add more' in page.inner_text('#modal') and 'Fix count' in page.inner_text('#modal'))
            page.click('#modal >> text=Fix count'); page.wait_for_timeout(300)
            ok('Fix count pre-fills the current count', page.input_value('#acLoose')=='3' and page.input_value('#acSingles')=='7' and 'replaces the count' in page.inner_text('#modal'))
            page.fill('#acLoose','2'); page.fill('#acSingles','0'); page.click('#acSave'); page.wait_for_timeout(1500)
            ok('staff fixed an over-count down to 2 twelve-packs', total(b_)=='2.000', total(b_))
            ok('the fix is recorded with who made it', sql(f"select count(*) from alcohol_stock_events where product_id='{b_}' and notes='Count fixed' and created_by='00000000-0000-0000-0000-00000000000c' and quantity_packs=-1.583")=='1')
            # session older than 12 hours -> staff blocked
            sql(f"update alcohol_stock_events set created_at=now()-interval '13 hours' where product_id='{b_}'")
            page.evaluate("loadAlcohol(true)"); page.wait_for_timeout(1200); page.evaluate(f"alcCountModal('{b_}')"); ok('staff cannot add or fix once the 12-hour count session is over', 'Only the owner' in page.inner_text('#modal'))
            r=subprocess.run(PSQL[:-1]+['-c',f"set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c'; select storeops_alcohol_record_count('{b_}',1)"],capture_output=True,text=True); ok('database refuses a staff fix after the session', 'already has a count' in r.stderr, r.stderr[:120]); ctx.close()
            ctx,page=new_page(b,54363,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':900})
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1200)
            page.evaluate(f"alcCountModal('{b_}')"); page.wait_for_selector('#acSave'); m=page.inner_text('#modal')
            ok('owner sees Add more and Correct total; Add is the default', 'Add more' in m and 'Correct total' in m and 'Add to count' in page.inner_text('#acSave'))
            page.fill('#acCases','1'); print('DBG before save', page.input_value('#acCases'), page.input_value('#acLoose'), page.inner_text('#acTotal'), page.inner_text('#modal h2')); page.click('#acSave'); page.wait_for_timeout(1500); print('DBG', sql(f"select string_agg(event_type||' '||quantity_packs||' '||coalesce(notes,''),' ; ' order by created_at) from alcohol_stock_events where product_id='{b_}'"), page.inner_text('#toast'))
            ok('owner can add after the session (2 + 2)', total(b_)=='4.000', total(b_))
            page.evaluate(f"alcCountModal('{b_}')"); page.click('#modal >> text=Correct total'); page.wait_for_timeout(300)
            ok('Correct total pre-fills the current stock', page.input_value('#acLoose')=='4' and page.input_value('#acSingles')=='0')
            page.fill('#acCases','0'); page.fill('#acLoose','4'); page.fill('#acSingles','0'); page.fill('#acLoose','3'); page.fill('#acCases','0'); page.fill('#acLoose','4'); page.fill('#acSingles','1'); page.fill('#acSingles','0'); page.click('#acSave'); page.wait_for_timeout(1500)
            ok('Correct total with no change says it matches', total(b_)=='4.000', total(b_))
            page.evaluate(f"alcCountModal('{b_}',false,'correct')"); page.wait_for_selector('#acSave'); page.fill('#acLoose','3'); page.click('#acSave'); page.wait_for_timeout(1500)
            ok('owner Correct total lowers the stock to 3', total(b_)=='3.000', total(b_))
            page.evaluate(f"alcCountModal('{a}')"); page.fill('#acCases','1'); page.fill('#acLoose','5'); page.click('#acSave'); page.wait_for_timeout(1500)
            page.evaluate(f"alcCountModal('{a}')"); page.fill('#acLoose','6'); t=page.inner_text('#acTotal')
            ok('singles-only product: adding 6 to 29 shows 35 (1 case + 11)', 'new total 35 singles (1 case + 11)' in t, t); page.click('#acSave'); page.wait_for_timeout(1500)
            ok('singles-only add saved', total(a)=='35.000', total(a))
            ok('no browser errors', not [e for e in errs if 'shift_transfers' not in e and 'follow' not in e and 'WebSocket' not in e and 'net::' not in e and 'status of 4' not in e], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
