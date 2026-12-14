"""Alcohol order: with only a few days of stock-affecting sales reports, weekly sales come from the long history report
plus the later short ones, so items with 0 on hand that didn't sell in those few days are still ordered."""
exec(open('run_e2e.py').read().split('\ndef main():')[0])
def main():
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54394); errs=[]
        try:
            ctx,page=new_page(b,54394,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            r=page.evaluate("""()=>{const save={...ALC};
             ALC.imports=[{id:'h',kind:'sales_mix',affects_stock:false,period_start:'2026-01-01',period_end:'2026-12-04'},{id:'s',kind:'sales_mix',affects_stock:true,period_start:'2026-12-05',period_end:'2026-12-07'}];
             ALC.salesLines=[{import_id:'h',product_id:'rev',packs:53},{import_id:'s',product_id:'cc',packs:6}];
             ALC.events=[{product_id:'rev',event_type:'opening',quantity_packs:0}];
             const b=alcSalesBasis(),p=alcPlan({id:'rev',supplier_packs_per_case:24,target_weeks:2,weekly_sales_packs:0},b);
             Object.assign(ALC,save);return {days:b.days,n:b.imports.length,weekly:p.weekly,cases:p.cases}}""")
            ok('history report + later stock report used together (338 + 3 days)', r['n']==2 and r['days']==341, r)
            ok('Rev with 0 on hand and ~1 a week gets ordered', r['weekly']>1 and r['cases']==1, r)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
