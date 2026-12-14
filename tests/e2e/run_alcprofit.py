"""Alcohol Profit page (v44zo, owner only): reads the stored Bulloch Sales Mix PDF, costs it with the price-list costs,
takes off the royalty (30-packs exempt) and shows per month; plus running-out, best earners, slow stock, no-cost sales.
Uses the real Kincardine Jan-Oct 2026 report and Kincardine's real POS matches and costs."""
import json, urllib.request, uuid
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    al=json.load(open('/tmp/kc_alias.json')); owner=sql("select id from profiles where email='owner@test'")
    names={}
    for a in al:
        pass
    pen={}
    for a in al:
        if a['name'] not in pen:
            pid=str(uuid.uuid4()); pen[a['name']]=pid
            sql(f"""insert into alcohol_products(id,store_id,name,unit_cost,supplier,retail_units_per_pack,supplier_packs_per_case,category,active)
             values('{pid}','{PE}',$${a['name']}$$,{a['unit_cost'] if a['unit_cost'] is not None else 'null'},'{a['supplier']}',{a['retail_units_per_pack'] or 1},{a['supplier_packs_per_case'] or 1},$${a['category'] or 'Beer'}$$,true)""")
        sql(f"insert into alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit) values('{PE}','{pen[a['name']]}','pos',$${a['alias_key']}$$,{a['packs_per_unit']})")
    pepath=f"{PE}/sales_mix/test-pe.pdf"
    sql(f"insert into alcohol_imports(store_id,kind,file_sha256,file_name,file_path,period_start,period_end,line_count,affects_stock,created_by) values('{PE}','sales_mix','617a2161175e9c0f6008362a079b8d6a92352d9a5515ca3a3714c78ba4a2b3b5','doc.pdf','{pepath}','2026-01-01','2026-10-04',194,false,'{owner}')")
    sql(f"insert into storage.objects(bucket_id,name) values('storeops-alcohol','{pepath}')")
    for a in al:
        if a['name'] not in names:
            pid=str(uuid.uuid4()); names[a['name']]=pid
            sql(f"""insert into alcohol_products(id,store_id,name,unit_cost,supplier,retail_units_per_pack,supplier_packs_per_case,category,active)
             values('{pid}','{KC}',$${a['name']}$$,{a['unit_cost'] if a['unit_cost'] is not None else 'null'},'{a['supplier']}',{a['retail_units_per_pack'] or 1},{a['supplier_packs_per_case'] or 1},$${a['category'] or 'Beer'}$$,true)""")
        sql(f"insert into alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit) values('{KC}','{names[a['name']]}','pos',$${a['alias_key']}$$,{a['packs_per_unit']})")
    path=f"{KC}/sales_mix/test-kc-jan-oct.pdf"
    urllib.request.urlopen(urllib.request.Request(f"http://localhost:54410/__putfile?key=storeops-alcohol/{path}",data=open('/home/claude/inputs/doc.pdf','rb').read(),method='POST')) if False else None
    imp=sql(f"insert into alcohol_imports(store_id,kind,file_sha256,file_name,file_path,period_start,period_end,line_count,affects_stock,created_by) values('{KC}','sales_mix','617a2161175e9c0f6008362a079b8d6a92352d9a5515ca3a3714c78ba4a2b3b5','doc.pdf','{path}','2026-01-01','2026-10-04',194,false,'{owner}') returning id").splitlines()[0]
    sql(f"insert into storage.objects(bucket_id,name) values('storeops-alcohol','{path}')")
    busch=names['Busch Lager 6X473 ml Can']; slowp=names[[n for n in names if 'Corona' in n][0]]
    sql(f"insert into alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by) values('{KC}','{busch}','opening',3,'{owner}'),('{KC}','{slowp}','opening',80,'{owner}')")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54410); errs=[]
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://localhost:54410/__putfile?key=storeops-alcohol/{path}",data=open('/home/claude/inputs/doc.pdf','rb').read(),method='POST'))
            urllib.request.urlopen(urllib.request.Request(f"http://localhost:54410/__putfile?key=storeops-alcohol/{pepath}",data=open('/home/claude/inputs/doc.pdf','rb').read(),method='POST'))
            ctx,page=new_page(b,54410,errs); login(page,'kc@test'); page.wait_for_timeout(1500)
            ok('staff do not get the page', page.locator('text=Alcohol Profit').count()==0)
            page.evaluate("go('alcoholprofit')"); page.wait_for_timeout(800)
            ok('staff sent away from the page', 'Alcohol Profit' not in page.inner_text('#content'))
            ctx.close()
            ctx,page=new_page(b,54410,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            ok('owner has it in the menu', page.locator('text=Alcohol Profit').count()>=1)
            page.evaluate("go('alcoholprofit')"); page.wait_for_selector('.apr-hl',timeout=90000); page.wait_for_timeout(500)
            t=page.inner_text('#aprBody')
            print('CARDS',t[:500].replace('\n',' | '))
            ok('sales a month $14,138 (128,656 over 277 days)', '$14,138' in t, t[:300])
            ok('royalty with 30-packs exempt ≈ $804 a month', '$804' in t or '$805' in t or '$803' in t, t[:400])
            ok('you keep ≈ $1,994 a month', any(f'${x:,}' in t for x in range(1990,1999)), t[:400])
            ok('by supplier and by category', 'By supplier' in t and 'Beer Store' in t and 'LCBO' in t and 'By category' in t)
            ok('about to run out: Busch Lager 6-pack (3 on hand, ~13 a week)', 'Busch Lager 6X473 ml Can' in page.inner_text('.card:has-text("About to run out")'))
            ok('best earners listed', 'Best earners' in t and page.locator('.card:has-text("Best earners") tbody tr').count()==15)
            ok('30-packs card shows the royalty saved', '30-packs (no royalty)' in t and 'Royalty saved' in t)
            ok('slow stock lists the overstocked Corona', 'Corona' in page.inner_text('.card:has-text("Cash tied up")'))
            ok('sales with no cost listed', 'Sales with no cost (11)' in t, t[-1500:])
            page.locator('.card:has-text("Best earners") button:has-text("Show all")').click(); page.wait_for_timeout(300)
            ok('best earners "Show all" opens the full list', page.locator('.card:has-text("Best earners") tbody tr').count()>15)
            page.locator('.card:has-text("By category") tr.apr-click').first.click(); page.wait_for_timeout(300)
            ok('tapping a category lists its products', page.locator('.card:has-text("By category") table.apr-sub tbody tr').count()>3)
            page.locator('button:has-text("Both stores")').click(); page.wait_for_selector('.apr-hl',timeout=90000); page.wait_for_timeout(800)
            tb=page.inner_text('#aprBody')
            ok('both stores tab adds the two stores (2 × $14,138)', '$28,27' in tb and 'Both stores added together' in tb, tb[:400])
            ok('both: products merged across stores, not listed twice', page.locator('.card:has-text("Best earners") tbody tr:has-text("Busch Lager 6X473 ml Can")').count()<=1 and 'both' in page.inner_text('.card:has-text("Best earners")'))
            ok('both: slow stock shows which store', 'Kincardine' in page.inner_text('.card:has-text("Cash tied up")'))
            page.locator('.card:has-text("By supplier") tr.apr-click').first.click(); page.wait_for_timeout(300)
            ok('both: tapping a supplier lists its products', page.locator('.card:has-text("By supplier") table.apr-sub tbody tr').count()>3)
            page.locator('button:has-text("Kincardine")').first.click(); page.wait_for_timeout(800)
            page.fill('#aprRate','5'); page.dispatch_event('#aprRate','change'); page.wait_for_timeout(500)
            t2=page.inner_text('#aprBody'); ok('changing the royalty rate recalculates', '$804' not in t2 and ('$670' in t2 or '$669' in t2 or '$671' in t2), t2[:400])
            ro=page.evaluate("aprRunOut({counted:true,asOf:'2026-12-05',weekly:7,stock:10})")
            ok('run-out date: 10 packs at 7 a week from Dec 5 → Dec 15', ro=='2026-12-15', ro)
            ok('no run-out date without a stock-affecting report', page.evaluate("aprRunOut({counted:true,asOf:null,weekly:7,stock:10})") is None)
            ok('Lasts column shows run-out heading', 'lasts / runs out' in page.inner_text('#aprBody').lower())
            ok('cached after the first read', page.evaluate("!!localStorage.getItem('storeops_apr_617a2161175e9c0f6008362a079b8d6a92352d9a5515ca3a3714c78ba4a2b3b5')"))
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
