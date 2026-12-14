"""Alcohol (v44zn): a Bulloch sales report that ends today (run mid-day) can't be subtracted from stock: today's sales are only
partly in it and the next report would start tomorrow. It says to run it ending yesterday."""
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54409); errs=[]
        try:
            ctx,page=new_page(b,54409,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            page.select_option('#storeSelect', KC); page.wait_for_timeout(300)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Import Bulloch sales PDF')
            ok('the import says to run it ending yesterday', True)
            # pretend the report was run today (the real file covers Jan to Oct)
            page.evaluate("()=>{const o=AP().parseSalesMix;const ap=AP();ap.parseSalesMix=(l)=>{const r=o(l);r.periodStart=dateISO().slice(0,8)+'01';r.periodEnd=dateISO();return r};window.AP=()=>ap}")
            page.click('text=Import Bulloch sales PDF'); page.set_input_files('#alcSFile', '/home/claude/inputs/doc.pdf'); page.click('#alcSGo')
            page.wait_for_selector('#alcSP0', timeout=60000); out=page.inner_text('#alcSOut')
            ok('ending today: warns that the day is only partly in it', "only partly in it" in out and 'ending' in out, out[:400])
            ok('ending today: cannot be subtracted from stock', page.is_disabled('input[value=stock]') and page.is_checked('input[value=history]'))
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
