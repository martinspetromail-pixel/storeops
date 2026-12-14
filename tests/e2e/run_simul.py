"""Two people counting the same item at the same time."""
import os
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    rev=sql(f"insert into alcohol_products(store_id,name,upc,supplier_packs_per_case) values('{KC}','Rev Pet 473 ml Bottle','620213250124',24) returning id").splitlines()[0]
    tot=lambda: sql(f"select coalesce(sum(quantity_packs),0) from alcohol_stock_events where product_id='{rev}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54365); errs=[]
        try:
            pages=[]
            for _ in range(2):
                ctx,pg=new_page(b,54365,errs); login(pg,'kc@test'); pg.set_viewport_size({'width':412,'height':900})
                pg.evaluate("go('alcohol')"); pg.wait_for_selector('text=Scan & count'); pg.wait_for_timeout(1000); pages.append(pg)
            A,B=pages
            # both open the opening-count screen before either saves
            A.evaluate(f"alcCountModal('{rev}')"); A.wait_for_selector('#acSave'); B.evaluate(f"alcCountModal('{rev}')"); B.wait_for_selector('#acSave')
            ok('both see Opening count', 'Opening count' in A.inner_text('#modal') and 'Opening count' in B.inner_text('#modal'))
            A.fill('#acLoose','20'); A.click('#acSave'); A.wait_for_timeout(1300)
            B.fill('#acLoose','12'); B.click('#acSave'); B.wait_for_function("()=>/already counted/.test(document.getElementById('toast').innerText)",timeout=10000)
            ok('second person\'s count is added, not replacing the first (20 + 12)', tot()=='32.000', tot())
            ok('second person is told it was added', 'total now 32 singles' in B.inner_text('#toast'), B.inner_text('#toast'))
            # opening the item after someone counted it shows Add to count with the latest total, even on a page loaded earlier
            B.evaluate("closeModal()"); A.evaluate("closeModal()")
            A.evaluate(f"alcCountModal('{rev}')"); A.wait_for_selector('#acSave'); m=A.inner_text('#modal')
            ok('a page loaded earlier still shows the latest count', 'Add to count' in m and '32 singles' in m, m[:200])
            # stale fix: A opens Fix count (32), B adds 4, A tries to save a fix -> refused
            A.click('#modal >> text=Fix count'); A.wait_for_timeout(200)
            B.evaluate(f"alcCountModal('{rev}')"); B.wait_for_selector('#acSave'); B.fill('#acLoose','4'); B.click('#acSave'); B.wait_for_timeout(1300)
            ok('B added 4 (36)', tot()=='36.000', tot())
            A.fill('#acCases','1'); A.fill('#acLoose','0'); A.click('#acSave'); A.wait_for_function("()=>/Someone else changed/.test(document.getElementById('toast').innerText)",timeout=10000)
            ok('a fix based on an old number is refused, so B\'s 4 are not lost', tot()=='36.000', tot())
            A.evaluate("closeModal()"); A.evaluate(f"alcCountModal('{rev}')"); A.wait_for_selector('#acSave'); A.click('#modal >> text=Fix count'); A.wait_for_timeout(200)
            ok('reopening shows the latest count to fix', A.input_value('#acLoose')=='36' or (A.input_value('#acCases')=='0' and A.input_value('#acLoose')=='36'), A.input_value('#acLoose'))
            A.fill('#acLoose','30'); A.click('#acSave'); A.wait_for_timeout(1300)
            ok('fix after reopening works (30)', tot()=='30.000', tot())
            ok('no browser errors', not [e for e in errs if 'shift_transfers' not in e and 'follow' not in e and 'WebSocket' not in e and 'net::' not in e and 'status of 4' not in e], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
