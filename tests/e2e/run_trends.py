"""💹 Trends page (v63, trends.js + migration v44zx): stock at cost per day (beer & wine from the stock history, saved by
storeops_trend_snapshot / backfill; tobacco saved from the Tobacco Stock figure), till sales and profit from the stored Sales Mix
reports spread over their days, invoices by supplier, wages estimate from shifts × pay rate, cash over/short from Daily
Paperwork; Daily / Weekly / Monthly, per store and both stores; owner only."""
import json, urllib.request
exec(open('run_e2e.py').read().split('\ndef main():')[0])
TODAY="(now() at time zone 'America/Toronto')::date"
def at(days): return f"(({TODAY} - {days}) + time '12:00') at time zone 'America/Toronto'"
def main():
    owner=sql("select id from profiles where email='owner@test'"); pat=sql("select id from profiles where email='pe@test'")
    today=sql(f"select {TODAY}"); d=lambda n: sql(f"select ({TODAY} - {n})::text")
    # Beer & wine: 10 packs counted 10 days ago, 6 delivered 5 days ago, 4 sold 2 days ago, $20 a pack. A product with no cost.
    p=sql(f"insert into alcohol_products(store_id,name,unit_cost,supplier) values('{PE}','Trend Lager 6x355',20,'beer_store') returning id").split('\n')[0]
    q=sql(f"insert into alcohol_products(store_id,name,supplier) values('{PE}','Trend NoCost 6x355','beer_store') returning id").split('\n')[0]
    for pid,typ,n,days in [(p,'opening',10,10),(p,'receipt',6,5),(p,'sale',-4,2),(q,'opening',3,10)]:
        sql(f"insert into alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by,created_at) values('{PE}','{pid}','{typ}',{n},'{owner}',{at(days)})")
    n=sql("select storeops_trend_backfill()")
    snap=lambda days: sql(f"select alcohol_value||'|'||alcohol_no_cost from trend_snapshots where store_id='{PE}' and day={TODAY}-{days}")
    ok('backfill saves beer & wine at cost for each day since the first stock history', int(n)>=11 and snap(11)=='' and snap(10)=='200.00|1' and snap(6)=='200.00|1' and snap(5)=='320.00|1' and snap(2)=='240.00|1' and snap(0)=='240.00|1', [n,snap(10),snap(5),snap(2),snap(0)])
    ok('a store with no stock history gets no row', sql(f"select count(*) from trend_snapshots where store_id='{KC}'")=='0')
    sql("select storeops_trend_backfill()")
    ok('running the backfill again changes nothing', sql(f"select count(*) from trend_snapshots where store_id='{PE}'")==str(11))
    # Sales report (Port Elgin year, Jan 1 – Dec 4 2026) — same fixture as Tobacco Stock.
    sha='b97c580b14e7d85aa421f681011a20442cf0eb8a0f1b5e398ba3d6b6266b1ed4'; path=f"{PE}/sales_mix/test-pe-year.pdf"
    sql(f"insert into alcohol_imports(store_id,kind,file_sha256,file_name,file_path,period_start,period_end,line_count,affects_stock,created_by) values('{PE}','sales_mix','{sha}','pe.pdf','{path}','2026-01-01','2026-12-04',100,false,'{owner}')")
    sql(f"insert into storage.objects(bucket_id,name) values('storeops-alcohol','{path}')")
    # Tobacco: a submitted count with Belmont King (2 cartons), typed carton cost.
    belm=sql(f"select id from smoke_products where store_id='{PE}' and name='Belmont King' and size=25 limit 1")
    sql(f"update smoke_products set carton_cost=150 where id='{belm}'")
    sql(f"""insert into smoke_weekly(store_id,count_date,status,counts) values('{PE}',{TODAY}-1,'submitted','{json.dumps([{'pid':belm,'name':'Belmont King','size':25,'per_carton':8,'cartons':2,'packs':0}])}')""")
    # Invoices, paperwork, shifts.
    for sup,sub,tot,days,st in [('Pepsi',100,113,3,PE),('Core-Mark',500,565,3,PE),('Core-Mark',250,282.5,3,KC),('Coca-Cola',40,45.2,60,PE)]:
        sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,subtotal,total) values('{st}','{sup}','T{days}{sub}',{TODAY}-{days},'{owner}',{sub},{tot})")
    for days,cash,status in [(1,-3.25,'submitted'),(2,1.5,'reviewed'),(3,100,'draft')]:
        sql(f"insert into daily_paperwork(store_id,business_date,status,cash_over_short) values('{PE}',{TODAY}-{days},'{status}',{cash})")
    sql(f"insert into payroll_employees(employee_no,full_name,profile_id,hourly_rate,vac_pct) values('T1','Pat PE','{pat}',20,4)")
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{PE}','{pat}',{TODAY}-1,'9-5','09:00','17:00'),('{PE}','{pat}',{TODAY}+2,'9-5','09:00','17:00')")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54398); errs=[]
        try:
            urllib.request.urlopen(urllib.request.Request(f"http://localhost:54398/__putfile?key=storeops-alcohol/{path}",data=open('/tmp/pe_in/pe.pdf','rb').read(),method='POST'))
            ctx,page=new_page(b,54398,errs); login(page,'pe@test'); page.wait_for_timeout(1200)
            ok('staff do not get Trends in the menu', 'trends' not in nav_ids(page))
            r=page.evaluate(f"(async()=>{{const a=await client.from('trend_snapshots').select('*');const b=await client.rpc('storeops_trend_snapshot',{{p_day:dateISO()}});const c=await client.rpc('storeops_trend_set_tobacco',{{p_store:'{PE}',p_day:dateISO(),p_value:1,p_count_date:null}});return [(a.data||[]).length,!!b.error,!!c.error]}})()")
            ok("staff can't read or save trend figures", r==[0,True,True], r)
            page.evaluate("go('trends')"); page.wait_for_timeout(400)
            ok('staff opening the page go back to the dashboard', page.evaluate("page")=='dashboard'); ctx.close()

            ctx,page=new_page(b,54398,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            ok('owner has Trends in the menu, after Dashboard', page.evaluate("ownerNav.findIndex(n=>n[0]==='trends')==ownerNav.findIndex(n=>n[0]==='dashboard')+1"))
            page.evaluate("localStorage.removeItem('storeops_trd_by');TRD.by='week';TRD.storeId='BOTH';go('trends')")
            page.wait_for_function(f"TRD.data['{PE}']&&TRD.data['{KC}']&&!TRD.busy['{PE}']",timeout=180000); page.wait_for_timeout(800)
            t=page.inner_text('#trdBody')
            ok('seven charts and five summary boxes', page.locator('#trdBody .trd-chart svg').count()==7 and all(k in t for k in ['Stock at cost now','In-store sales, last 30 days','Profit kept, last 30 days','Invoices, last 30 days','Wages, last 30 days']), t[:400])
            # tobacco saved for today with the Tobacco Stock figure
            page.wait_for_function(f"(TRD.shared.snaps||[]).some(r=>r.store_id==='{PE}'&&r.day===dateISO()&&r.tobacco_value!=null)",timeout=20000)
            tv=page.evaluate(f"Math.round(tstCompute('{PE}').value*100)/100"); row=sql(f"select tobacco_value||'|'||tobacco_count_date||'|'||alcohol_value from trend_snapshots where store_id='{PE}' and day={TODAY}")
            ok('today\'s tobacco stock value saved (Tobacco Stock figure, from the latest count)', tv>0 and row==f"{tv:.2f}|{d(1)}|240.00", [tv,row])
            ok('Kincardine has no submitted count: no tobacco figure saved', sql(f"select count(*) from trend_snapshots where store_id='{KC}' and tobacco_value is not null")=='0')
            # report figures match Alcohol Profit / Tobacco Profit for the same report
            rep=page.evaluate(f"(()=>{{const r=TRD.data['{PE}'].reports[0];const s=APR.chosen['{PE}'],t=TPR.chosen['{PE}'];APR.chosen['{PE}']=[r.id];TPR.chosen['{PE}']=[r.id];const a=aprCompute('{PE}'),c=tprCompute('{PE}');APR.chosen['{PE}']=s;TPR.chosen['{PE}']=t;return {{r,a:[a.net,a.gross-a.royalty],c:[c.net,c.gross-c.royalty],n:TRD.data['{PE}'].reports.length}}}})()")
            R=rep['r']
            ok('one report, 338 days; sales split into beer & wine, tobacco, lottery, fuel, everything else', rep['n']==1 and R['days']==338 and R['alcNet']>0 and R['tobNet']>0 and R['otherNet']>0 and abs(R['alcNet']+R['tobNet']+R['fuel']+R['lotto']+R['otherNet']-R['total'])<0.01, R)
            ok('fuel = regular + premium + diesel + mid-grade departments; lottery = On-Line + Scratch', abs(R['fuel']-(6549646+696978+636458+159982))<5 and abs(R['lotto']-(206636+80858))<3, [R['fuel'],R['lotto']])
            ok('beer & wine and tobacco sales and profit are the same as Alcohol Profit and Tobacco Profit', abs(R['alcNet']-rep['a'][0])<0.01 and abs(R['alcKeep']-rep['a'][1])<0.01 and abs(R['tobNet']-rep['c'][0])<0.01 and abs(R['tobKeep']-rep['c'][1])<0.01, rep)
            # monthly: November = 30 days of the report
            page.click('#content .trd-filters button:has-text("Monthly")'); page.wait_for_timeout(500)
            m=page.evaluate(f"(()=>{{const bs=trdBuckets('month',dateISO()),i=bs.findIndex(b=>b.key==='2026-11'),s=trdSales(bs,['{PE}']),dc=bs.findIndex(b=>b.key==='2026-12');return {{i,alc:s.alc[i],oth:s.other[i],cov:s.cover[i],dec:s.cover[dc],by:TRD.by,ls:localStorage.getItem('storeops_trd_by')}}}})()")
            ok('Monthly: November = 30/338 of the report; December covered 4 days; choice remembered', m['i']>=0 and abs(m['alc']-R['alcNet']*30/338)<0.01 and abs(m['oth']-R['otherNet']*30/338)<0.01 and round(m['cov'])==30 and round(m['dec'])==4 and m['ls']=='month', m)
            page.wait_for_timeout(300)
            ok('a period that lost money shows below zero on the profit chart (test beer & wine loses money)', R['alcKeep']<0 and page.locator('#trdProfit path[fill="#257de0"]').count()>0 and page.locator('#trdProfit path[fill="#f47230"]').count()>0)
            # daily: stock line and invoices
            page.click('#content .trd-filters button:has-text("Daily")'); page.wait_for_timeout(500)
            page.click(f'#content .tabs button:has-text("Port Elgin")'); page.wait_for_timeout(600)
            s=page.evaluate(f"(()=>{{const bs=trdBuckets('day',dateISO()),st=trdStock(bs,['{PE}'],dateISO()),k=n=>bs.length-1-n;return {{a10:st.alc[k(10)],a11:st.alc[k(11)],a5:st.alc[k(5)],a0:st.alc[k(0)],t0:st.tob[k(0)],t1:st.tob[k(1)]}}}})()")
            ok('Daily stock line: beer & wine by day, nothing before the first stock history; tobacco from today', s['a11'] is None and s['a10']==200 and s['a5']==320 and s['a0']==240 and s['t0']==tv and s['t1'] is None, s)
            inv=page.evaluate(f"(()=>{{const bs=trdBuckets('day',dateISO()),i=bs.length-4;return trdInvoices(bs,['{PE}']).map(s=>[s.name,s.vals[i]])}})()")
            ok('Invoices by supplier, before tax, Port Elgin only (biggest first)', inv==[['Core-Mark',500],['Pepsi',100]], inv)
            cash=page.evaluate(f"(()=>{{const bs=trdBuckets('day',dateISO()),n=bs.length;const c=trdCash(bs,['{PE}']);return [c.vals[n-2],c.vals[n-3],c.vals[n-4]]}})()")
            ok('Cash over/short from submitted and reviewed paperwork (drafts left out)', cash==[-3.25,1.5,None], cash)
            wg=page.evaluate(f"(()=>{{const bs=trdBuckets('day',dateISO()),n=bs.length;const w=trdWages(bs,['{PE}']);return [Math.round(w.cost[n-2]*100)/100,w.hours[n-2],w.noRate,Math.round(w.cost.reduce((a,v)=>a+v,0)*100)/100]}})()")
            ok('Wages: 8 h × $20 + 4% vacation = $166.40; future shifts not counted', wg==[166.4,8,0,166.4], wg)
            wb=page.evaluate("(()=>{const bs=trdBuckets('day',dateISO());return trdWages(bs,trdStoreList().map(s=>s.id)).noRate})()")
            ok('shifts with no pay rate are counted as missing, not as $0', wb==1, wb)
            # Weekly, both stores: invoices add up
            page.click('#content .trd-filters button:has-text("Weekly")'); page.click('#content .tabs button:has-text("Both stores")'); page.wait_for_timeout(600)
            wk=page.evaluate(f"(()=>{{const bs=trdBuckets('week',dateISO()),k=trdMonday('{d(3)}'),i=bs.findIndex(b=>b.key===k);return trdInvoices(bs,trdSids()).reduce((a,s)=>a+s.vals[i],0)}})()")
            ok('Weekly, both stores: invoices of both stores added up', wk==850, wk)
            # tooltip and table
            box=page.locator('#trdStock svg').bounding_box(); page.mouse.move(box['x']+box['width']-20,box['y']+80); page.wait_for_timeout(200)
            tip=page.inner_text('#trdStock .trd-tip')
            ok('hovering the stock chart shows the week and both lines', 'Week of' in tip and 'Beer & wine' in tip and 'Tobacco' in tip, tip)
            page.click('#trdBody .trd-card:has-text("In-store sales") summary'); tab=page.inner_text('#trdBody .trd-card:has-text("In-store sales") table')
            ok('"Show the numbers" table under each chart', 'days covered' in tab.lower() and 'everything else' in tab.lower() and 'lottery' in tab.lower(), tab[:200])
            ok('cash chart explains blue over, red short', 'Blue = over, red = short' in page.inner_text('#trdBody'))
            # phone width: charts fit
            page.set_viewport_size({'width':390,'height':844}); page.wait_for_timeout(500)
            wide=page.evaluate("[...document.querySelectorAll('#trdBody .trd-chart svg')].every(s=>s.getBoundingClientRect().right<=window.innerWidth+1)")
            ok('charts fit a phone screen', wide)
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
