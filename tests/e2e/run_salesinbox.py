"""v63 📥 Sales reports: daily Sales Mix PDFs sent by the work PC (salesmix-upload function, migration v44zx).
Reports arrive through the real edge function code (tests/salesmix/harness.ts, needs deno: DENO=/path/to/deno),
then the owner imports them through the normal Alcohol sales import."""
exec(open('run_e2e.py').read().split('def main():')[0])
import hashlib, uuid
HPORT, FPORT = 8766, 54431
H = f'http://127.0.0.1:{HPORT}'
DENO = os.environ.get('DENO', 'deno')
HARNESS = os.path.join(os.path.dirname(os.path.abspath('run_e2e.py')), '..', 'salesmix', 'harness.ts')
EX = os.environ.get('SALESMIX_EXAMPLES', '/home/user/storeops/collector/examples')


def post(path, body=b'{}', headers=None):
    req = urllib.request.Request(H + path, data=body, method='POST', headers=headers or {})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())


def upload(key, bu, day, data, name):
    b = '----t' + uuid.uuid4().hex
    f = {'report_type': 'sales_mix', 'business_unit': bu, 'business_date': day, 'sha256': hashlib.sha256(data).hexdigest()}
    body = b''.join(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in f.items())
    body += f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/pdf\r\n\r\n'.encode() + data + f'\r\n--{b}--\r\n'.encode()
    return post('/functions/v1/salesmix-upload', body, {'Content-Type': 'multipart/form-data; boundary=' + b, 'X-StoreOps-Device': key})


def seed_report(store, bu, day, path_in, dev):
    data = open(path_in, 'rb').read(); sha = hashlib.sha256(data).hexdigest(); path = f'{store}/{day}/{sha}.pdf'
    urllib.request.urlopen(urllib.request.Request(f'http://localhost:{FPORT}/__putfile?key=storeops-salesmix/{path}', data=data, method='POST'))
    sql(f"insert into storage.objects(bucket_id,name) values('storeops-salesmix','{path}')")
    return sql(f"insert into sales_reports(store_id,business_unit,business_date,sha256,size_bytes,file_path,file_name,device_id) values('{store}','{bu}','{day}','{sha}',{len(data)},'{path}','report.pdf','{dev}') returning id").split('\n')[0]


def main():
    al = json.load(open('/tmp/kc_alias.json')); names = {}
    for a in al:
        if a['name'] not in names:
            pid = str(uuid.uuid4()); names[a['name']] = pid
            sql(f"""insert into alcohol_products(id,store_id,name,unit_cost,supplier,retail_units_per_pack,supplier_packs_per_case,category,active)
             values('{pid}','{KC}',$${a['name']}$$,{a['unit_cost'] if a['unit_cost'] is not None else 'null'},'{a['supplier']}',{a['retail_units_per_pack'] or 1},{a['supplier_packs_per_case'] or 1},$${a['category'] or 'Beer'}$$,true)""")
        sql(f"insert into alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit) values('{KC}','{names[a['name']]}','pos',$${a['alias_key']}$$,{a['packs_per_unit']}) on conflict do nothing")
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); srv = server('/home/claude/build/app', FPORT); errs = []
        hp = subprocess.Popen([DENO, 'run', '-A', HARNESS, str(HPORT)], env={**os.environ, 'FAKE_URL': f'http://localhost:{FPORT}', 'NO_COLOR': '1'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(90):
                try: urllib.request.urlopen(H + '/__files'); break
                except Exception: time.sleep(1)
            key = post('/__device', b'{"name":"Office PC"}')[1]['token']; dev = sql("select id from salesmix_devices where name='Office PC'")
            kin, pe = open(f'{EX}/Kincardine_SalesMix_2026-12-14.pdf', 'rb').read(), open(f'{EX}/PortElgin_SalesMix_2026-12-14.pdf', 'rb').read()
            r1, r2 = upload(key, '1053', '2026-12-14', kin, 'Kincardine_SalesMix_2026-12-14.pdf'), upload(key, '1083', '2026-12-14', pe, 'PortElgin_SalesMix_2026-12-14.pdf')
            ok('the work PC sends both stores (stored once each)', r1[0] == 201 and r2[0] == 201 and upload(key, '1053', '2026-12-14', kin, 'k.pdf')[0] == 200, (r1, r2))
            happy = seed_report(KC, '1053', '2026-12-10', '/home/claude/inputs/doc.pdf', dev)
            wrong = seed_report(PE, '1083', '2026-12-11', '/tmp/pe_in/pe.pdf', dev)

            ctx, page = new_page(b, FPORT, errs)
            page.on('dialog', lambda d: d.accept('Office PC 2') if d.type == 'prompt' else d.accept())
            login(page, 'owner@test'); page.wait_for_selector('#smxDash', timeout=15000)
            ok('owner home: reports waiting', '4 daily sales reports waiting to import' in page.inner_text('#smxDash'), page.inner_text('#smxDash'))
            ok('menu has Sales reports', 'salesreports' in nav_ids(page))
            page.evaluate("go('salesreports')"); page.wait_for_selector('tr[data-smx]')
            t = page.inner_text('#smxBody')
            ok('page lists the 4 waiting, oldest first', page.eval_on_selector_all('tr[data-smx]', 'e=>e.map(x=>x.dataset.smx)')[:2] == [happy, wrong] and len(page.query_selector_all('tr[data-smx]')) == 4, t[:300])
            ok('30-day grid shows received days', t.count('📥') >= 4 and 'Office PC' in t and '1053 = Kincardine' in t and '1083 = Port Elgin' in t)

            # happy path: the real Kincardine report (pretend it covers Dec 10 only) through the normal import review
            page.evaluate("()=>{const o=AP().parseSalesMix;window._psmReal=o;const ap=AP();ap.parseSalesMix=(l)=>{const r=o(l);if(r.businessUnit==='1053'){r.periodStart=r.periodEnd=r.reportedEnd='2026-12-10';r.printed='2026-12-11';r.warnings=[]}return r};window.AP=()=>ap}")
            page.click(f'tr[data-smx="{happy}"] >> text=Import'); page.wait_for_selector('#alcSP0', timeout=60000)
            out = page.inner_text('#modal')
            ok('import opens with the received file for Kincardine', 'sent by Office PC' in out and '2026-12-10 to 2026-12-10' in out and 'remembered from before' in out, out[:400])
            ok('daily report subtracts from stock by default', page.is_checked('input[value=stock]'))
            page.click('#alcSGo'); page.wait_for_selector('text=Sales imported', timeout=20000); page.wait_for_selector('#smxNext', timeout=10000)
            ok('after apply: offers the next report', 'Next report (3 waiting)' in page.inner_text('#smxNext'), page.inner_text('#smxNext'))
            st = sql(f"select r.status||'|'||(r.import_id is not null)||'|'||i.period_start||'|'||i.affects_stock from sales_reports r join alcohol_imports i on i.id=r.import_id where r.id='{happy}'")
            ok('report marked imported and linked to the stock import', st == 'imported|true|2026-12-10|true', st)
            ok('sales lines saved and sent to Ordering', int(sql(f"select count(*) from alcohol_sales_lines l join sales_reports r on r.import_id=l.import_id where r.id='{happy}'")) > 0 and sql(f"select count(*) from grocery_sales_imports where store_id='{KC}'") == '1')
            page.click('text=Done'); page.evaluate("()=>{AP().parseSalesMix=window._psmReal}")

            # wrong report: Port Elgin file that covers Jan–Dec, sent as Dec 11 → refused before anything changes
            page.evaluate("go('salesreports')"); page.wait_for_selector(f'tr[data-smx="{wrong}"]')
            page.click(f'tr[data-smx="{wrong}"] >> text=Import'); page.wait_for_function("()=>/Not imported/.test(document.getElementById('alcSOut')?.innerText||'')", timeout=60000)
            ok('a report that reads another date is not imported', 'sent as Port Elgin (1083) for 2026-12-11' in page.inner_text('#alcSOut'), page.inner_text('#alcSOut')[:300])
            page.wait_for_timeout(500)
            ok('…and is flagged on the report', 'Not imported' in sql(f"select check_error from sales_reports where id='{wrong}'") and sql(f"select count(*) from alcohol_imports where store_id='{PE}'") == '0')
            page.evaluate("closeModal();go('salesreports')"); page.wait_for_selector('text=Needs a look')
            ok('…shown under Needs a look, not waiting', "didn't match" in page.inner_text('#smxBody') and not page.query_selector(f'tr[data-smx="{wrong}"]'))

            # the synthetic test file: right store and day, no alcohol lines → nothing to apply
            kid = sql("select id from sales_reports where business_unit='1053' and business_date='2026-12-14'")
            page.click(f'tr[data-smx="{kid}"] >> text=Import'); page.wait_for_function("()=>/No beer, wine or liquor/.test(document.getElementById('alcSOut')?.innerText||'')", timeout=60000)
            ok('synthetic file passes the store/date check (no alcohol lines in it)', 'Not imported' not in page.inner_text('#alcSOut'))
            page.evaluate("closeModal()")

            # a second, different copy for the same day goes to review; keep the first
            s3 = upload(key, '1053', '2026-12-14', kin + b'\n%rerun\n', 'Kincardine_SalesMix_2026-12-14.pdf')
            ok('a different copy for the same day is held for review', s3[0] == 409 and s3[1]['status'] == 'review', s3)
            page.evaluate("go('salesreports')"); page.wait_for_selector('text=a second, different copy arrived')
            page.click('text=Keep first'); page.wait_for_function("()=>!/second, different copy/.test(document.getElementById('smxBody').innerText)", timeout=10000)
            ok('keep first: the second copy is set aside', sql(f"select status from sales_reports where id='{s3[1]['report_id']}'") == 'ignored' and sql(f"select status from sales_reports where id='{kid}'") == 'stored')

            # sender keys
            page.click('text=+ New sender key'); page.wait_for_selector('#smxKey')
            newkey = page.input_value('#smxKey')
            ok('new sender key is shown once (only its hash is stored)', newkey.startswith('smx_') and len(newkey) == 68 and sql(f"select count(*) from salesmix_devices where name='Office PC 2' and token_hash=encode(sha256('{newkey}'::bytea),'hex')") == '1')
            ok('the new key works', post('/functions/v1/salesmix-upload?action=ping', b'{}', {'X-StoreOps-Device': newkey})[0] == 200)
            page.click('#modal >> text=Done'); page.wait_for_timeout(800)
            nid = sql("select id from salesmix_devices where name='Office PC 2'")
            page.click(f"button[onclick=\"smxRevoke('{nid}')\"]"); page.wait_for_timeout(1000)
            ok('turn off: the key stops working', post('/functions/v1/salesmix-upload?action=ping', b'{}', {'X-StoreOps-Device': newkey})[0] == 401)

            # dashboard "sales report due → Import" uses a waiting report
            page.evaluate("go('dashboard')"); page.wait_for_timeout(800)
            page.evaluate(f"dashSalesImport('{PE}')"); page.wait_for_selector('#smxFrom', timeout=20000)
            ok('dashboard Import opens the waiting Port Elgin report', 'Port Elgin' in page.inner_text('#smxFrom'), page.inner_text('#smxFrom'))
            page.evaluate("closeModal()")
            ctx.close()

            # staff: no menu item, no rows, no files
            ctx, page = new_page(b, FPORT, errs); login(page, 'kc@test')
            ok('staff: no Sales reports page', 'salesreports' not in nav_ids(page))
            n = page.evaluate("async()=>{const a=await client.from('sales_reports').select('id');const d=await client.from('salesmix_devices').select('id');const f=await client.storage.from('storeops-salesmix').download(" + json.dumps(sql(f"select file_path from sales_reports where id='{kid}'")) + ");return [(a.data||[]).length,(d.data||[]).length,!!f.data]}")
            ok('staff: can\'t read reports, senders or files', n == [0, 0, False], n)
            ctx.close()
            bad = [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e and 'net::ERR' not in e]
            ok('no browser errors', not bad, bad)
        finally:
            b.close(); srv.terminate(); hp.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
