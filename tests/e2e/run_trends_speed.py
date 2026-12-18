"""💹 Trends speed (v76): with many stored Sales Mix reports the page must not freeze. Each report PDF is downloaded and read
once (not once for Alcohol Profit, once for Tobacco Profit and once for the till total), several at a time, and the costs and
product matches are worked out once per store instead of once per report. The screen updates between reports."""
import json, urllib.request, time
exec(open('run_e2e.py').read().split('\ndef main():')[0])
TODAY="(now() at time zone 'America/Toronto')::date"
N=60
def main():
    owner=sql("select id from profiles where email='owner@test'")
    sha='b97c580b14e7d85aa421f681011a20442cf0eb8a0f1b5e398ba3d6b6266b1ed4'; path=f"{PE}/sales_mix/test-pe-year.pdf"
    # N one-day reports for Port Elgin, each its own file (so each is read from storage), same PDF content.
    for i in range(N):
        sql(f"insert into alcohol_imports(store_id,kind,file_sha256,file_name,file_path,period_start,period_end,line_count,affects_stock,created_by) values('{PE}','sales_mix','{sha[:-4]}{i:04d}','pe{i}.pdf','{PE}/sales_mix/speed{i}.pdf',{TODAY}-{i+1},{TODAY}-{i+1},100,false,'{owner}')")
        sql(f"insert into storage.objects(bucket_id,name) values('storeops-alcohol','{PE}/sales_mix/speed{i}.pdf')")
    belm=sql(f"select id from smoke_products where store_id='{PE}' and name='Belmont King' and size=25 limit 1")
    sql(f"update smoke_products set carton_cost=150 where id='{belm}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54398); errs=[]
        try:
            pdf=open('/tmp/pe_in/pe.pdf','rb').read()
            for i in range(N): urllib.request.urlopen(urllib.request.Request(f"http://localhost:54398/__putfile?key=storeops-alcohol/{PE}/sales_mix/speed{i}.pdf",data=pdf,method='POST'))
            ctx,page=new_page(b,54398,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            # Count downloads of the report files and the longest time the screen is stuck.
            page.evaluate("""window.__dl=0;const _f=window.fetch;window.fetch=function(u,...a){if(String(u&&u.url||u).includes('/storage/v1/object/storeops-alcohol/'))window.__dl++;return _f.call(this,u,...a)};
              window.__long=0;try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long=Math.max(window.__long,e.duration)}).observe({type:'longtask',buffered:false})}catch(e){}""")
            def openTrends():
                t0=time.time(); page.evaluate("TRD.by='week';TRD.storeId='BOTH';go('trends')")
                page.wait_for_function(f"TRD.data['{PE}']&&TRD.data['{KC}']&&!TRD.busy['{PE}']",timeout=300000); return time.time()-t0
            first=openTrends(); dl=page.evaluate("window.__dl"); long1=page.evaluate("window.__long")
            n=page.evaluate(f"TRD.data['{PE}'].reports.length")
            ok(f'all {N} reports are on the Trends page', n==N, n)
            ok('each report file is downloaded once (not three times)', dl<=N, dl)
            # Figures still match Alcohol Profit / Tobacco Profit for one report.
            rep=page.evaluate(f"(()=>{{const r=TRD.data['{PE}'].reports[5];const s=APR.chosen['{PE}'],t=TPR.chosen['{PE}'];APR.chosen['{PE}']=[r.id];TPR.chosen['{PE}']=[r.id];const a=aprCompute('{PE}'),c=tprCompute('{PE}');APR.chosen['{PE}']=s;TPR.chosen['{PE}']=t;return {{r,a:[a.net,a.gross-a.royalty],c:[c.net,c.gross-c.royalty,c.uNet]}}}})()")
            R=rep['r']
            ok('figures are the same as Alcohol Profit and Tobacco Profit', R['alcNet']>0 and R['tobNet']>0 and abs(R['alcNet']-rep['a'][0])<0.01 and abs(R['alcKeep']-rep['a'][1])<0.01 and abs(R['tobNet']-rep['c'][0])<0.01 and abs(R['tobKeep']-rep['c'][1])<0.01, rep)
            # Open again (reports already read on this phone): quick, and the screen never stuck for long.
            page.evaluate("go('dashboard');TRD.data={};TRD.busy={};window.__long=0"); page.wait_for_timeout(300)
            second=openTrends(); long2=page.evaluate("window.__long"); page.wait_for_timeout(600)
            print('first open %.1fs (longest freeze %dms), second open %.1fs (longest freeze %dms), downloads %d'%(first,long1,second,long2,dl))
            ok('opening again takes under 4 seconds', second<4, second)
            ok('the screen never freezes for more than 1 second while working out the figures', long2<1000, long2)
            ok('page shows the charts (no invoices or paperwork in this test, so 5 of 7)', page.locator('#trdBody .trd-chart svg').count()==5)
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
            ctx.close()
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
