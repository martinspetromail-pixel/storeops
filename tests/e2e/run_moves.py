"""Owner-only transfers between stores and damaged write-offs."""
import os
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    bud=sql(f"insert into alcohol_products(store_id,name,upc,supplier,supplier_code,supplier_packs_per_case,retail_units_per_pack) values('{KC}','Budweiser 12X355 ml Can','062067335358','beer_store','111',2,12) returning id").splitlines()[0]
    rev=sql(f"insert into alcohol_products(store_id,name,upc,supplier_packs_per_case) values('{KC}','Rev Pet 473 ml Bottle','620213250124',24) returning id").splitlines()[0]
    rev_pe=sql(f"insert into alcohol_products(store_id,name,upc,supplier_packs_per_case) values('{PE}','Rev Pet 473ml (PE name)','620213250124',24) returning id").splitlines()[0]
    tot=lambda pid: sql(f"select coalesce(sum(quantity_packs),0) from alcohol_stock_events where product_id='{pid}'")
    as_user=lambda uid,q: subprocess.run(PSQL[:-1]+['-c',f"set role authenticated; set request.jwt.claim.sub='{uid}'; {q}"],capture_output=True,text=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54364); errs=[]
        try:
            ctx,page=new_page(b,54364,errs); login(page,'kc@test'); page.set_viewport_size({'width':412,'height':900})
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1000)
            page.evaluate(f"alcCountModal('{bud}')"); page.fill('#acCases','3'); page.fill('#acLoose','0'); page.click('#acSave'); page.wait_for_timeout(1200)
            page.evaluate(f"alcCountModal('{rev}')"); page.fill('#acCases','2'); page.fill('#acLoose','0'); page.click('#acSave'); page.wait_for_timeout(1200)
            ok('staff counted: Bud 6 twelve-packs, Rev 48 singles', tot(bud)=='6.000' and tot(rev)=='48.000')
            body=page.inner_text('#alcoholBody'); ok('staff do not see transfer / damaged buttons', 'Transfer' not in body and 'Move / remove' not in body)
            page.evaluate(f"alcMoveModal('{bud}')"); page.wait_for_timeout(300); ok('staff cannot open the transfer screen', page.is_hidden('#amSave'))
            r=as_user('00000000-0000-0000-0000-00000000000c',f"select storeops_alcohol_write_off('{bud}',1)"); ok('database refuses staff write-off', 'Only the owner' in r.stderr, r.stderr[:120])
            r=as_user('00000000-0000-0000-0000-00000000000c',f"select storeops_alcohol_transfer('{bud}','{PE}',1)"); ok('database refuses staff transfer', 'Only the owner' in r.stderr, r.stderr[:120])
            ctx.close()
            ctx,page=new_page(b,54364,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':900})
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1200)
            ok('owner sees the transfer / damaged button', page.is_visible('text=⇄ Transfer / 🗑 damaged'))
            # damaged: 5 singles of Bud
            page.click('text=⇄ Transfer / 🗑 damaged'); page.fill('#alcManual','budweiser'); page.click('#modal >> text=Find'); page.wait_for_selector('#amSave')
            ok('scan/search in transfer mode opens the move screen (damaged tab first)', 'Remove damaged' in page.inner_text('#modal'))
            page.fill('#amSingles','5'); page.fill('#amNote','leaking cans'); t=page.inner_text('#amTotal'); ok('shows what will be left', 'Removing 5 singles' in t and 'left: 5 12-packs + 7 singles' in t, t)
            page.click('#amSave'); page.wait_for_selector('#alcVideo',timeout=10000); page.click('#modal >> text=Close')
            ok('damaged removed (6 - 5/12)', tot(bud)=='5.583', tot(bud))
            # transfer Bud to PE: product not in PE -> created
            page.evaluate(f"alcMoveModal('{bud}',false,'transfer')"); page.wait_for_selector('#amTo'); page.fill('#amCases','1'); t=page.inner_text('#amTotal')
            ok('transfer preview names Port Elgin', 'Moving 2 12-packs (24 singles) to Port Elgin' in t, t); page.screenshot(path='/tmp/move.png')
            page.click('#amSave'); page.wait_for_function("()=>/Moved/.test(document.getElementById('toast').innerText)",timeout=10000); toastt=page.inner_text('#toast')
            pe_bud=sql(f"select id from alcohol_products where store_id='{PE}' and upc='062067335358'")
            ok('transfer creates the product at Port Elgin and moves 2 packs', pe_bud!='' and tot(pe_bud)=='2.000' and tot(bud)=='3.583' and 'added to its product list' in toastt, toastt)
            # transfer Rev to PE existing product (matched by UPC though different name)
            page.evaluate(f"alcMoveModal('{rev}',false,'transfer')"); page.wait_for_selector('#amTo'); page.fill('#amLoose','10'); page.click('#amSave'); page.wait_for_timeout(1500)
            ok('transfer matches the existing Port Elgin product by UPC', tot(rev_pe)=='10.000' and tot(rev)=='38.000' and sql(f"select count(*) from alcohol_products where store_id='{PE}' and upc='620213250124'")=='1')
            # more than stock asks first
            page.evaluate(f"alcMoveModal('{rev}')"); page.fill('#amCases','5'); page.once('dialog',lambda d:(d.dismiss())); page.click('#amSave'); page.wait_for_timeout(800)
            ok('removing more than in stock asks first (cancel keeps stock)', tot(rev)=='38.000')
            page.evaluate("alcHistoryModal()"); page.wait_for_timeout(800); h=page.inner_text('#modal'); print('HIST', h.replace(chr(10),' | ')[:600])
            ok('History lists transfers and damaged', '🗑 Damaged' in h and '⇄ Sent' in h and 'leaking cans' in h, h[-300:]); page.evaluate("closeModal()")
            ok('transfers/damaged do not count as counts', sql(f"select count(*) from alcohol_stock_events where product_id='{bud}' and reason is null and event_type in ('opening','adjustment')")=='1')
            ctx.close()
            # PE staff: transferred-in product still needs its opening count, and the count is the real total
            ctx,page=new_page(b,54364,errs); login(page,'pe@test'); page.set_viewport_size({'width':412,'height':900})
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1000)
            page.evaluate(f"alcCountModal('{pe_bud}')"); page.wait_for_selector('#acSave'); ok('Port Elgin staff can still do the opening count', 'Opening count' in page.inner_text('#modal'))
            page.fill('#acCases','1'); page.fill('#acLoose','1'); page.click('#acSave'); page.wait_for_timeout(1300)
            ok('opening count sets PE stock to what was counted (3)', tot(pe_bud)=='3.000', tot(pe_bud))
            ok('no browser errors', not [e for e in errs if 'shift_transfers' not in e and 'follow' not in e and 'WebSocket' not in e and 'net::' not in e and 'status of 4' not in e], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
