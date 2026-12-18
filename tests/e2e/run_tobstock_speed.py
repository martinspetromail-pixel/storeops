"""📦 Tobacco Stock speed (v77): with a month of daily sales reports and a lot of Core-Mark / Imperial invoice lines the
page must not freeze. Product matching (till names and invoice lines against the tobacco list) is worked out once per
name in each calculation, product names are read once, and the page redraws at most once a frame while reports load."""
import json, urllib.request, time
exec(open('run_e2e.py').read().split('\ndef main():')[0])
TODAY="(now() at time zone 'America/Toronto')::date"
N=28
def main():
    owner=sql("select id from profiles where email='owner@test'")
    sha='b97c580b14e7d85aa421f681011a20442cf0eb8a0f1b5e398ba3d6b6266b1ed4'
    for i in range(N):
        sql(f"insert into alcohol_imports(store_id,kind,file_sha256,file_name,file_path,period_start,period_end,line_count,affects_stock,created_by) values('{PE}','sales_mix','{sha[:-4]}{i:04d}','pe{i}.pdf','{PE}/sales_mix/sp{i}.pdf',{TODAY}-{i+1},{TODAY}-{i+1},100,false,'{owner}')")
        sql(f"insert into storage.objects(bucket_id,name) values('storeops-alcohol','{PE}/sales_mix/sp{i}.pdf')")
    # 200 invoice lines: tobacco and the usual candy / snacks that match nothing.
    words=['BELMONT BLUE KS ON KING 25','PALL MALL SMOOTH KS','DU MAURIER SIGNATURE KS 25','LD SMOOTH KS 20','NEXT FULL KS 25','CANADIAN CLASSIC ORIG KS',
           'MARS BAR 52G','SKITTLES ORIGINAL 61G','DORITOS NACHO 40G','RED BULL 250ML','OH HENRY 58G','TWIX 50G','LIGHTER BIC MINI','ZIG ZAG WHITE PAPERS']
    for k in range(10):
        inv=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{PE}','Core-Mark','SP{k}',{TODAY}-{k*3},'{owner}',1000) returning id").split('\n')[0]
        vals=','.join(f"('{inv}',{j+1},'{900000+k*20+j}','{words[(k+j)%len(words)]} V{k}{j}',1,{50+j})" for j in range(20))
        sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,quantity_cases,case_cost) values {vals}")
    counts=[]
    for p in sql(f"select id||'|'||name||'|'||coalesce(size,0) from smoke_products where store_id='{PE}' and active").split('\n'):
        i,n,s=p.split('|'); counts.append({'pid':i,'name':n,'size':int(s) or None,'cartons':2,'packs':3})
    sql(f"""insert into smoke_weekly(store_id,count_date,status,counts) values('{PE}',{TODAY}-10,'submitted','{json.dumps(counts).replace("'","''")}')""")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54396); errs=[]
        try:
            pdf=open('/tmp/pe_in/pe.pdf','rb').read()
            for i in range(N): urllib.request.urlopen(urllib.request.Request(f"http://localhost:54396/__putfile?key=storeops-alcohol/{PE}/sales_mix/sp{i}.pdf",data=pdf,method='POST'))
            ctx,page=new_page(b,54396,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate("window.__long=0;new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long=Math.max(window.__long,e.duration)}).observe({type:'longtask'})")
            def openPage():
                t0=time.time(); page.evaluate(f"TST.storeId='{PE}';go('tobaccostock')")
                page.wait_for_function(f"TPR.stores['{PE}']?.ready&&!TPR.busy['{PE}']&&Object.keys(TPR.stores['{PE}'].parsed).length>={N}&&document.querySelector('#tstBody table')",timeout=590000,polling=500); page.wait_for_timeout(500); return time.time()-t0
            first=openPage(); long1=page.evaluate("window.__long")
            x=page.evaluate(f"(()=>{{const t=performance.now();const x=tstCompute('{PE}');return {{ms:performance.now()-t,real:x.realDays,rows:x.rows.length,val:Math.round(x.value),del:x.delivered,w:Math.round(x.rows.reduce((a,r)=>a+r.weekly,0))}}}})()")
            print('first open %.1fs, longest freeze %dms, one calculation %dms'%(first,long1,x['ms']), x)
            ok('the days since the count come from the daily reports', x['real']==10, x)
            ok('one Tobacco Stock calculation takes under half a second', x['ms']<500, x['ms'])
            page.reload(); page.wait_for_function("typeof profile!=='undefined'&&profile?.role==='owner'",timeout=30000); page.wait_for_timeout(1200)
            page.evaluate("window.__long=0;new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long=Math.max(window.__long,e.duration)}).observe({type:'longtask'})")
            second=openPage(); long2=page.evaluate("window.__long")
            print('second open %.1fs, longest freeze %dms'%(second,long2))
            ok('opening again takes under 5 seconds', second<5, second)
            ok('the screen never freezes for more than 1 second', long2<1000, long2)
            y=page.evaluate(f"(()=>{{const x=tstCompute('{PE}');return {{real:x.realDays,rows:x.rows.length,val:Math.round(x.value),del:x.delivered,w:Math.round(x.rows.reduce((a,r)=>a+r.weekly,0))}}}})()")
            ok('same figures the second time', {k:x[k] for k in y}==y, [x,y])
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
            ctx.close()
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
