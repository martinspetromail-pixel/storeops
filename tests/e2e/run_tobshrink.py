"""Tobacco shrinkage (v70, tobacco-shrink.js on the Tobacco Stock page): each submitted weekly count against the one before,
per product: last count + invoices dated from the last count day to the day before this count − sales (daily reports, else the
weekly rate) = should have; missing = should have − counted. Running total over the counts since the last reset; reset marks the
newest count (smoke_weekly.results.shrink_reset)."""
import json, urllib.request
exec(open('run_e2e.py').read().split('\ndef main():')[0])
def main():
    owner=sql("select id from profiles where email='owner@test'")
    sha='b97c580b14e7d85aa421f681011a20442cf0eb8a0f1b5e398ba3d6b6266b1ed4'; path=f"{PE}/sales_mix/test-pe-year.pdf"
    sql(f"insert into alcohol_imports(store_id,kind,file_sha256,file_name,file_path,period_start,period_end,line_count,affects_stock,created_by) values('{PE}','sales_mix','{sha}','pe.pdf','{path}','2026-01-01','2026-12-04',100,false,'{owner}')")
    sql(f"insert into storage.objects(bucket_id,name) values('storeops-alcohol','{path}')")
    def inv(date,cases,num):
        i=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{PE}','Core-Mark','{num}','{date}','{owner}',300) returning id").split('\n')[0]
        sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,quantity_cases,case_cost) values('{i}',1,'942284','BELMONT BLUE KS ON KING 25',{cases},152.43)")
    inv('2026-12-08',5,'S1'); inv('2026-12-09',2,'S2')     # the second is dated the count day: it belongs to the next week
    P=lambda n,s=None: sql(f"select id from smoke_products where store_id='{PE}' and name='{n}'"+(f" and size={s}" if s else "")+" limit 1")
    belm,belr,ldk=P('Belmont King',25),P('Belmont Regular',20),P('LD Smooth King',25)
    sql(f"update smoke_products set sku='99887766' where id='{belm}'")
    def count(date,b_ct,b_pk):
        c=[{'pid':belm,'name':'Belmont King','size':25,'per_carton':8,'cartons':b_ct,'packs':b_pk},{'pid':belr,'name':'Belmont Regular','size':20,'per_carton':10,'cartons':40,'packs':0},{'pid':ldk,'name':'LD Smooth King','size':25,'per_carton':8,'cartons':0,'packs':3}]
        sql(f"""insert into smoke_weekly(store_id,count_date,status,counts) values('{PE}','{date}','submitted','{json.dumps(c)}')""")
    count('2026-12-02',5,0); count('2026-12-09',4,4)
    sql(f"""insert into smoke_weekly(store_id,count_date,status,counts) values('{PE}','2026-12-11','draft','[]')""")   # drafts don't count
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54398); errs=[]
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://localhost:54398/__putfile?key=storeops-alcohol/{path}",data=open('/tmp/pe_in/pe.pdf','rb').read(),method='POST'))
            ctx,page=new_page(b,54398,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            page.on('dialog',lambda d:d.accept())
            page.evaluate("go('tobaccostock')"); page.wait_for_timeout(500)
            page.locator('#content .tabs button:has-text("Port Elgin")').first.click(); page.wait_for_selector('#tshLast',timeout=120000); page.wait_for_timeout(500)
            bw=page.evaluate(f"tstCompute('{PE}').rows.find(r=>r.p.id==='{belm}').weekly")
            g=f"(k=>{{const z=tshCompute('{PE}'),f=id=>{{const r=z[k].short.concat(z[k].over).find(r=>r.p.id===id)||(z.last.lines.find(l=>l.p.id===id)&&{{miss:0}});return r&&{{miss:r.miss,value:r.value??null,sku:r.sku??null,inn:r.inn,sold:r.sold,exp:r.exp,counted:r.counted}}}};return {{b:f('{belm}'),br:f('{belr}'),ld:f('{ldk}'),periods:z.periods.length,est:z.last?.estDays,n:z.last?.lines.length}}}})"
            r=page.evaluate(f"{g}('last')")
            ok('only products counted at both counts are checked', r['n']==3, r)
            ok('invoice dated the count day is left for next week (5 ctn in, not 7)', r['b']['inn']==40, r['b'])
            ok('no daily reports: all 7 days at the weekly rate', r['est']==7 and abs(r['b']['sold']-bw)<1e-9, [r,bw])
            ok('Belmont King missing = 40 + 40 − a week of sales − 36 counted', abs(r['b']['miss']-(80-bw-36))<1e-9, [r['b'],bw])
            ok('missing at cost = packs × $152.43 ÷ 8', abs(r['b']['value']-r['b']['miss']*152.43/8)<1e-9, r['b'])
            ok('SKU shown for the product', r['b']['sku']=='99887766')
            t=page.inner_text('#tshCard')
            ok('card lists Belmont King with its SKU and missing packs', 'Belmont King 25s' in page.inner_text('#tshLast') and 'SKU 99887766' in t and str(round(80-bw-36)) in page.inner_text('#tshLast tr:has-text("Belmont King")'), t[:600])
            ok('warns that days with no report are guessed', 'had no daily sales report' in t)
            ok('running total after two counts = the last count', abs(page.evaluate(f"{g}('run')")['b']['miss']-r['b']['miss'])<1e-9 and 'Running total since' in t)
            # A sales report for the week replaces the guess: 30 Belmont King and nothing else sold.
            name=page.evaluate(f"(()=>{{const st=TPR.stores['{PE}'];for(const id in st.parsed)for(const it of st.parsed[id]){{const {{clean,carton}}=tprClean(it.name);const p=swMatch(clean,null,swSizeFrom(clean),st.products);if(p&&p.id==='{belm}'&&!carton)return it.name}}return null}})()")
            ok('a till name for Belmont King found in the year report', bool(name), name)
            page.evaluate(f"(()=>{{const st=TPR.stores['{PE}'];st.imports.push({{id:'fake-wk',period_start:'2026-12-02',period_end:'2026-12-08'}});st.parsed['fake-wk']=[{{name:{json.dumps(name)},units:30}}];tstPageDraw()}})()")
            r=page.evaluate(f"{g}('last')")
            ok('with the daily reports: real sales, no guessing (80 − 30 − 36 = 14 missing)', r['est']==0 and round(r['b']['miss'],6)==14, r)
            ok('a product that sold nothing and counted the same is not missing', r['ld']['miss']==0 and r['br']['miss']==0, r)
            ok('no warning once the reports are in', 'had no daily sales report' not in page.inner_text('#tshCard'))
            # A third count adds to the running total.
            count('2026-12-12',3,0)
            page.evaluate(f"delete TSH.counts['{PE}'];tstPageDraw()"); page.wait_for_function(f"TSH.counts['{PE}']&&document.querySelector('#tshRun')",timeout=60000)
            last=page.evaluate(f"{g}('last')"); run=page.evaluate(f"{g}('run')")
            ok('third count: 36 + 16 (the count-day invoice) − 3 days of sales − 24', last['periods']==2 and abs(last['b']['miss']-(52-3*bw/7-24))<1e-9, [last,bw])
            ok('running total adds the counts (14 + last)', abs(run['b']['miss']-(14+52-3*bw/7-24))<1e-9, run)
            ok('running total table shows it', str(round(14+52-3*bw/7-24)) in page.inner_text('#tshRun tr:has-text("Belmont King")'), page.inner_text('#tshRun'))
            # Reset
            page.click('#tshCard button:has-text("Reset running total")'); page.wait_for_timeout(1200)
            res=json.loads(sql(f"select results from smoke_weekly where store_id='{PE}' and count_date='2026-12-12'"))
            ok('reset is saved on the newest count', bool(res.get('shrink_reset')), res)
            z=page.evaluate(f"(()=>{{const z=tshCompute('{PE}');return {{p:z.periods.length,s:z.run.shortPacks,last:!!z.last}}}})()")
            ok('after reset the running total is 0 and waits for the next count', z['p']==0 and z['s']==0 and 'Starts adding up from the next tobacco count' in page.inner_text('#tshCard'), z)
            count('2026-12-14',3,0)
            page.evaluate(f"delete TSH.counts['{PE}'];tstPageDraw()"); page.wait_for_function(f"TSH.counts['{PE}']&&document.querySelector('#tshRun,#tshCard .pw-check')",timeout=60000)
            z=page.evaluate(f"(()=>{{const z=tshCompute('{PE}');return {{p:z.periods.length,from:z.start.count_date,reset:z.reset}}}})()")
            ok('next count after a reset starts a new total from the reset count', z=={'p':1,'from':'2026-12-12','reset':True}, z)
            ok('reset still there after the page reloads its counts', 'after your reset' in page.inner_text('#tshCard'))
            # The weekly-count balance screen keeps the reset when it saves its own results.
            page.evaluate(f"(async()=>{{SW.rec={{id:(await client.from('smoke_weekly').select('id,results').eq('store_id','{PE}').eq('count_date','2026-12-12').single()).data.id,results:{json.dumps(res)}}};await swStoreResults({{off:0,net:0}})}})()"); page.wait_for_timeout(800)
            ok('weekly count balance keeps the shrinkage reset', bool(json.loads(sql(f"select results from smoke_weekly where store_id='{PE}' and count_date='2026-12-12'")).get('shrink_reset')))
            ctx.close()
            ctx,page=new_page(b,54398,errs); login(page,'pe@test'); page.wait_for_timeout(1500)
            r=page.evaluate(f"(async()=>{{const {{data}}=await client.from('smoke_weekly').select('id').eq('store_id','{PE}').eq('count_date','2026-12-14').single();const u=await client.from('smoke_weekly').update({{results:{{shrink_reset:'x'}}}}).eq('id',data.id).select();return (u.data||[]).length}})()")
            ok("staff can't reset the shrinkage (submitted counts are locked)", r==0, r)
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
