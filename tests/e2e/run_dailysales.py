"""v64: the daily Sales Mix reports from the work PC feed tobacco and alcohol.
- Tobacco Stock: days since the count with a report use the real packs sold; only missing days are estimated.
- Tobacco/Alcohol Profit: with 7+ daily reports, the last 28 days of them are used for sales a week.
- Migration v44zy: a late (older) day never takes stock off a product counted on or after that day; up to 120 reports a day."""
exec(open('run_e2e.py').read().split('\ndef main():')[0])
import hashlib, datetime, uuid
PORT = 54441
from zoneinfo import ZoneInfo
today = datetime.datetime.now(ZoneInfo('America/Toronto')).date()  # the app's dateISO() is Toronto time
D = lambda n: (today - datetime.timedelta(days=n)).isoformat()


def main():
    owner = sql("select id from profiles where email='owner@test'")
    belm = sql(f"select id from smoke_products where store_id='{PE}' and name='Belmont King' and size=25 limit 1")
    counts = [{'pid': belm, 'name': 'Belmont King', 'size': 25, 'per_carton': 8, 'cartons': 2, 'packs': 0}]
    sql(f"""insert into smoke_weekly(store_id,count_date,status,counts) values('{PE}','{D(3)}','submitted','{json.dumps(counts)}')""")
    dev = sql("insert into salesmix_devices(name,token_hash) values('Office PC','" + '0' * 64 + "') returning id").split('\n')[0]
    shas = {}
    for n in range(1, 31):
        sha = hashlib.sha256(f'pe-{n}'.encode()).hexdigest(); shas[n] = sha
        sql(f"insert into sales_reports(store_id,business_unit,business_date,sha256,size_bytes,file_path,file_name,device_id,status) values('{PE}','1083','{D(n)}','{sha}',1000,'{PE}/{D(n)}/{sha}.pdf','r.pdf','{dev}','imported')")
    # Alcohol: a product counted 10 days ago and recounted 3 days ago.
    pid = str(uuid.uuid4())
    sql(f"insert into alcohol_products(id,store_id,name,unit_cost,supplier,retail_units_per_pack,supplier_packs_per_case,category,active) values('{pid}','{KC}','Test Lager 6pk',10,'beer_store',6,4,'Beer',true)")
    sql(f"insert into alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by,created_at) values('{KC}','{pid}','opening',20,'{owner}',now()-interval '10 days')")
    sql(f"insert into alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by,created_at) values('{KC}','{pid}','adjustment',-5,'{owner}',now()-interval '3 days')")
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); srv = server('/home/claude/build/app', PORT); errs = []
        try:
            ctx, page = new_page(b, PORT, errs); login(page, 'owner@test'); page.wait_for_timeout(1500)
            name = page.evaluate("""pid=>{const st=[{id:pid,name:'Belmont King',size:25,per_carton:8,active:true,aliases:[]}];
              for(const n of ['Belmont King Size 25 ITL, Each','Belmont KS 25, Each','Belmont King 25','BELMONT KING SIZE 25']){const {clean}=tprClean(n);const p=swMatch(clean,null,swSizeFrom(clean),st);if(p)return n}return null}""", belm)
            ok('a till name for Belmont King 25 matches the product', bool(name), name)
            # The reports' tobacco lines (already read, as the page keeps them on the phone): 2 packs a day, 5 yesterday.
            items = lambda u: json.dumps([{'key': 'belm', 'name': name, 'department': 'CIG SNGL', 'units': u, 'net': 15 * u, 'red': 0}])
            page.evaluate("x=>{for(const [k,v] of x)localStorage.setItem(k,v)}", [[f'storeops_tpr2_{shas[n]}', items(5 if n == 1 else 2)] for n in shas])

            page.evaluate("go('tobaccostock')"); page.wait_for_timeout(500)
            page.evaluate(f"tstPick&&tstPick('{PE}')") if page.evaluate("typeof tstPick==='function'") else None
            page.wait_for_function(f"TPR.stores['{PE}']?.ready", timeout=60000); page.wait_for_timeout(800)
            x = page.evaluate(f"(()=>{{const x=tstCompute('{PE}');const r=x.rows.find(r=>r.p.id==='{belm}');return {{days:x.days,real:x.realDays,now:r.now,del:r.delivered,weekly:r.weekly}}}})()")
            ok('tobacco: all 3 days since the count come from the daily reports', x['days'] == 3 and x['real'] == 3, x)
            ok('tobacco: on hand = count − real packs sold (2+2+5)', abs(x['now'] - (16 + x['del'] - 9)) < 1e-6, x)
            ok('tobacco: sells a week from the last 28 daily reports', abs(x['weekly'] - (27 * 2 + 5) * 7 / 28) < 1e-6, x)
            ok('tobacco: chosen reports are the 28 daily ones', page.evaluate(f"TPR.chosen['{PE}'].length") == 28)
            body = page.inner_text('#content')
            ok('tobacco page says sales since come from the daily reports', 'from the daily sales reports' in body, body[:400])

            # A missing day since the count: that day is estimated at the weekly rate.
            sql(f"update sales_reports set status='ignored' where business_date='{D(2)}' and store_id='{PE}'")
            page.evaluate(f"delete TPR.stores['{PE}'];delete TPR.chosen['{PE}']"); page.evaluate("go('home')"); page.wait_for_timeout(300)
            page.evaluate("go('tobaccostock')"); page.wait_for_function(f"TPR.stores['{PE}']?.ready", timeout=60000); page.wait_for_timeout(800)
            y = page.evaluate(f"(()=>{{const x=tstCompute('{PE}');const r=x.rows.find(r=>r.p.id==='{belm}');return {{real:x.realDays,now:r.now,del:r.delivered,weekly:r.weekly}}}})()")
            ok('tobacco: a missing day is estimated, the others are real', y['real'] == 2 and abs(y['now'] - (16 + y['del'] - 7 - y['weekly'] / 7)) < 1e-6, y)
            ok('tobacco page says how many days are real', '2 of 3 days from the daily sales reports' in page.inner_text('#content'))

            page.evaluate("go('tobaccoprofit')"); page.wait_for_timeout(500); page.evaluate(f"tprPick('{PE}')"); page.wait_for_timeout(1500)
            ok('tobacco profit lists the daily reports as one range', '27 reports' in page.inner_text('#content') or '28 reports' in page.inner_text('#content'), page.inner_text('#content')[:300])

            # Alcohol: an older day sent late doesn't take stock off a product recounted after it; a newer day does.
            ap = lambda day, sha: page.evaluate("async a=>{const {data,error}=await client.rpc('storeops_alcohol_apply_import',a);return error?error.message:data}",
                {'p_store': KC, 'p_kind': 'sales_mix', 'p_sha': sha, 'p_file_name': 'r.pdf', 'p_file_path': 'x', 'p_doc_ref': None,
                 'p_period_start': day, 'p_period_end': day, 'p_lines': [{'product_id': pid, 'packs': 2, 'alias_key': ''}], 'p_skipped': [], 'p_affects_stock': True})
            old = ap(D(5), 'a' * 64)
            ok('alcohol: a day before the recount is kept as sales but not taken off stock', isinstance(old, dict) and old['applied'] == 0 and 'after' in old['not_applied'][0]['reason'], old)
            new = ap(D(1), 'b' * 64)
            ok('alcohol: a day after the recount is taken off stock', isinstance(new, dict) and new['applied'] == 1, new)
            ok('alcohol: stock = recount − newer day only', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{pid}'") == '13.000', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{pid}'"))
            ok('alcohol: both days kept for sales a week', sql(f"select count(*) from alcohol_sales_lines where product_id='{pid}'") == '2')

            # Filling in missing days: one work PC can send up to 120 new reports a day.
            th = '1' * 64; dv = sql(f"insert into salesmix_devices(name,token_hash) values('Backfill PC','{th}') returning id").split('\n')[0]
            sql(f"insert into sales_reports(store_id,business_unit,business_date,sha256,size_bytes,file_path,file_name,device_id) select '{KC}','1053',date '2025-01-01'+g,lpad(to_hex(g),64,'c'),1,'p','f','{dv}' from generate_series(1,100) g")
            c1 = json.loads(sql(f"select storeops_salesmix_claim('{th}','1053','sales_mix','2025-06-01','{'d' * 64}',1)"))['status']
            sql(f"insert into sales_reports(store_id,business_unit,business_date,sha256,size_bytes,file_path,file_name,device_id) select '{KC}','1053',date '2025-05-01'+g,lpad(to_hex(g),64,'e'),1,'p','f','{dv}' from generate_series(1,20) g")
            c2 = json.loads(sql(f"select storeops_salesmix_claim('{th}','1053','sales_mix','2025-06-02','{'f' * 64}',1)"))['status']
            ok('backfill: 100 reports in a day are fine, 120 is the cap', c1 == 'new' and c2 == 'rate_limited', (c1, c2))
            bad = [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e and 'net::ERR' not in e]
            ok('no browser errors', not bad, bad)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
