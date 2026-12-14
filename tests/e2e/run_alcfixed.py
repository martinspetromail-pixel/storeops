"""Alcohol fixed on-hand target per product (v44zk): set on the product screen or the order list, wins over weeks of
sales and over the order's day override, shown with a 📌 and its own filter; works before the database change too."""
import os
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    mk=lambda name,code,wk: sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,supplier_packs_per_case,retail_units_per_pack,use_manual_sales,weekly_sales_packs,target_weeks) values('{KC}','{name}','beer_store','{code}',4,6,true,{wk},2) returning id").splitlines()[0]
    a=mk('Bud Light 6X355 ml Can','201',2); b_=mk('Coors Light 6X355 ml Can','202',2)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54399); errs=[]
        try:
            ctx,page=new_page(b,54399,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1200)
            for pid in (a,b_):
                page.evaluate(f"alcCountModal('{pid}')"); page.fill('#acCases','0'); page.fill('#acLoose','2'); page.click('#acSave'); page.wait_for_timeout(1200)
                if page.is_visible('#modal >> text=Close'): page.click('#modal >> text=Close')
            plan=lambda pid,days=0: page.evaluate(f"(()=>{{const p=ALC.products.find(x=>x.id==='{pid}');const r=alcPlan(p,null,{days});return [r.cases,r.fixed,r.target]}})()")
            ok('weeks target: 2/wk x 2 wk - 2 on hand = 2 packs -> 1 case', plan(a)[:2]==[1,False], plan(a))
            page.evaluate(f"alcProductModal('{a}')"); page.wait_for_selector('#apFixed')
            page.fill('#apFixed','3'); page.select_option('#apFixedUnit','cases'); page.click('#modal >> text=Save'); page.wait_for_timeout(1800)
            ok('fixed 3 cases saved as 12 packs', sql(f"select target_packs from alcohol_products where id='{a}'") in ('12','12.0','12.00','12.000'))
            ok('order fills up to it: 12 - 2 = 10 packs -> 3 cases', plan(a)==[3,True,12], plan(a))
            ok('minimum still fills up with the day override (28 days: sales need 8 < 12)', plan(a,28)[:2]==[3,True] and plan(b_,28)[0]==2, (plan(a,28),plan(b_,28)))
            page.wait_for_selector('.alcohol-row'); row=page.locator(".alcohol-row:has-text('Bud Light')").inner_text()
            ok('product list shows the minimum', '3 cases' in row and 'minimum' in row and 'Sales need' not in row, row)
            page.select_option('#alcoholBody select',value='fixed'); page.wait_for_timeout(500)
            names=page.locator('.alcohol-row').all_inner_texts()
            ok('📌 Minimum on hand filter lists just those', len(names)==1 and 'Bud Light' in names[0], names)
            # sales pick up: 10 packs/week x 2 weeks = 20 > minimum 12 -> flagged, one tap raises it to 5 cases
            sql(f"update alcohol_products set weekly_sales_packs=10 where id='{a}'"); page.evaluate("loadAlcohol(true)"); page.wait_for_timeout(1500)
            page.select_option('#alcoholBody select',value='raise'); page.wait_for_timeout(500)
            row=page.locator(".alcohol-row:has-text('Bud Light')").inner_text()
            ok('flagged when sales need more than the minimum', 'Sales need about 5 cases' in row and page.locator('.alcohol-row').count()==1, row)
            ok('order still fills only to the minimum until raised', plan(a)==[3,True,12], plan(a))
            page.click(".alcohol-row:has-text('Bud Light') .alc-raise button"); page.wait_for_timeout(1800)
            ok('Raise sets the minimum to what sales need', sql(f"select target_packs::int from alcohol_products where id='{a}'")=='20' and plan(a)[:2]==[5,True], plan(a))
            sql(f"update alcohol_products set weekly_sales_packs=2 where id='{a}'"); page.evaluate("loadAlcohol(true)"); page.wait_for_timeout(1200)
            # order list: set Coors to 10 packs from the order screen
            page.evaluate("alcExportOrder(0)"); page.wait_for_selector('#modal >> text=Suggested order')
            page.click("#modal tr:has-text('Coors Light') button[title='Set a minimum to keep on hand']"); page.wait_for_selector('#afQty')
            page.fill('#afQty','10'); page.select_option('#afUnit','packs'); page.click('#modal >> text=Save'); page.wait_for_selector('#modal >> text=Suggested order')
            t=page.locator("#modal tr:has-text('Coors Light')").inner_text()
            ok('set from the order list: 10 packs - 2 = 8 -> 2 cases, line updated', '📌 10 packs' in t and page.locator("#modal tr:has-text('Coors Light') input").input_value()=='2', (t, page.locator("#modal tr:has-text('Coors Light') input").input_value(), sql(f"select target_packs from alcohol_products where id='{b_}'")))
            page.click("#modal tr:has-text('Coors Light') button[title='Set a minimum to keep on hand']"); page.wait_for_selector('#afQty'); page.fill('#afQty',''); page.click('#modal >> text=Save'); page.wait_for_timeout(1200)
            ok('cleared: back to weeks of sales', sql(f"select coalesce(target_packs::text,'none') from alcohol_products where id='{b_}'")=='none' and plan(b_)[:2]==[1,False])
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
            ctx.close()
            sql("alter table alcohol_products drop constraint alcohol_products_target_packs_check; alter table alcohol_products drop column target_packs")
            ctx,page=new_page(b,54399,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1200)
            page.evaluate(f"alcProductModal('{a}')"); page.wait_for_timeout(400)
            ok('before the database change: no fixed option, plans still work', page.locator('#apFixed').count()==0 and plan(a)[:2]==[1,False], plan(a))
            page.click('#modal >> text=Save'); page.wait_for_timeout(1200)
            ok('before the database change: product still saves', 'saved' in page.inner_text('#toast').lower(), page.inner_text('#toast'))
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
