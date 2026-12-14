"""StoreOps v44 browser tests: v43-vs-v44 regression + alcohol workflow (owner and employee)."""
import json, os, subprocess, sys, time, csv, io, urllib.request
from playwright.sync_api import sync_playwright

TOOLS = '/home/claude/tools/node_modules'
SUPA_JS = open(f'{TOOLS}/@supabase/supabase-js/dist/umd/supabase.js').read()
XLSX_JS = open(f'{TOOLS}/xlsx/dist/xlsx.full.min.js').read()
PSQL = ['psql', '-h', '/tmp/pg', '-p', '5499', '-U', 'postgres', '-d', 'e2e', '-qAt', '-c']
PE, KC = 'da554270-3212-4283-be5a-ea7b8ef0c577', 'c1cfa576-5087-4a37-ac64-45384cba9a6a'
results = []
def ok(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''), flush=True)
def sql(q): return subprocess.run(PSQL + [q], capture_output=True, text=True, check=True).stdout.strip()

def server(app_dir, port):
    p = subprocess.Popen(['node', '/home/claude/tests/e2e/fake-supabase.js'], env={**os.environ, 'APP_DIR': app_dir, 'PORT': str(port)}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    p.stdout.readline(); return p

def new_page(browser, port, errors):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True, permissions=['camera'])
    ctx.route(lambda u: not u.startswith(f'http://localhost:{port}') and not u.startswith('data:') and not u.startswith('blob:'), lambda r: r.abort())
    ctx.route('**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2*', lambda r: r.fulfill(body=SUPA_JS, content_type='text/javascript'))
    ctx.route('**/unpkg.com/@supabase/supabase-js@2*', lambda r: r.fulfill(body=SUPA_JS, content_type='text/javascript'))
    ctx.route('**/cdn.jsdelivr.net/npm/xlsx@0.18.5/**', lambda r: r.fulfill(body=XLSX_JS, content_type='text/javascript'))
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    page.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' else None)
    page.goto(f'http://localhost:{port}/')
    return ctx, page

def login(page, email):
    page.fill('#email', email); page.fill('#password', 'test'); page.click('#loginBtn')
    page.wait_for_selector('#sideNav .nav', timeout=15000)

def nav_ids(page): return page.eval_on_selector_all('#sideNav .nav', 'els=>els.map(e=>e.getAttribute("onclick").match(/go\\(\'(\\w+)\'/)[1])')

def tour(page, ids):
    out = {}
    for i in ids:
        page.evaluate(f"go('{i}')"); page.wait_for_timeout(700)
        out[i] = page.inner_text('#content')[:80].replace('\n', ' ')
    return out

def regression(browser, app_dir, port, label):
    srv = server(app_dir, port); res = {}
    try:
        for email in ['owner@test', 'kc@test']:
            errs = []; ctx, page = new_page(browser, port, errs); login(page, email)
            ids = nav_ids(page); text = tour(page, ids)
            res[email] = {'nav': ids, 'errors': sorted(set(e for e in errs if 'net::ERR_FAILED' not in e and 'Failed to load resource' not in e and 'WebSocket' not in e and 'realtime' not in e.lower())), 'text': text}
            ctx.close()
    finally: srv.terminate()
    return res

def wait_toast(page, timeout=8000):
    page.wait_for_function("()=>!document.getElementById('toast').classList.contains('hidden')", timeout=timeout)
    return page.inner_text('#toast')

def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=/home/claude/tests/e2e/upc.y4m', '--no-sandbox'])
        # ---------- 1. Regression: v43 vs v44 ----------
        r43 = regression(browser, '/home/claude/deploy', 54331, 'v43')
        r44 = regression(browser, '/home/claude/build/app', 54332, 'v44')
        for who in r43:
            n43, n44 = r43[who]['nav'], r44[who]['nav']
            removed = ['calendar'] if who != 'owner@test' else []  # store calendar hidden from staff (v44s, owner's request)
            if who != 'owner@test': removed += ['tasks', 'history', 'requests']  # v44x: hidden from staff; Time Off is a button on My Schedule
            ok(f'regression[{who}]: all v43 menu items still present', all(n in n44 for n in n43 if n not in removed), f'v43={n43} v44 extra={[n for n in n44 if n not in n43]}')
            new_errs = [e for e in r44[who]['errors'] if e not in r43[who]['errors']]
            ok(f'regression[{who}]: no new browser errors across {len(n44)} pages', not new_errs, '; '.join(new_errs)[:500])
            blanked = ['performance'] if who != 'owner@test' else []
            changed = blanked + ['calendar', 'hours', 'schedule']  # v44x: staff schedule gained the My shifts / Everyone switch  # calendar redesigned in v44k; 'Hours & Payroll' renamed 'Hours' in v44s (Payroll has its own page)
            same = [p for p in n43 if p not in changed and p in n44 and r43[who]['text'][p][:40] == r44[who]['text'][p][:40]]
            ok(f'regression[{who}]: existing pages render the same', len(same) == len([p for p in n43 if p not in changed and p in n44]), f'{len(same)}/{len([p for p in n43 if p not in changed and p in n44])} identical headers')
            if blanked:
                ok('staff My Progress opens as a blank page', all(r44[who]['text'][p].strip() in ('My Progress',) for p in blanked), str({p: r44[who]['text'][p] for p in blanked}))
        json.dump({'v43': r43, 'v44': r44}, open('/home/claude/tests/e2e/regression.json', 'w'), indent=1)

        # ---------- 2. Alcohol workflow on v44 ----------
        port = 54333; srv = server('/home/claude/build/app', port)
        try:
            errs = []; ctx, page = new_page(browser, port, errs); login(page, 'owner@test')
            page.select_option('#storeSelect', KC); page.wait_for_timeout(500)
            page.evaluate("go('training')"); page.wait_for_selector('text=+ Add article'); page.click('text=+ Add article')
            page.fill('#aTitle', 'Phone Card Machine'); page.fill('#aCat', 'General'); page.fill('#aSummary', 'old summary'); page.fill('#aAnswer', 'Step 1'); page.click('#modal >> text=Save'); page.wait_for_selector('#trainingResults >> text=Phone Card Machine')
            page.click('#trainingResults >> text=Edit'); ok('edit form is pre-filled', page.input_value('#aTitle') == 'Phone Card Machine' and page.input_value('#aAnswer') == 'Step 1')
            page.fill('#aTitle', 'Phone Card Machine – how to'); page.fill('#aSummary', 'new summary'); page.click('#modal >> text=Save'); page.wait_for_selector('#trainingResults >> text=new summary')
            ok('training article edited', sql("select title||'|'||summary from training_articles") == 'Phone Card Machine – how to|new summary')
            page.once('dialog', lambda d: d.accept()); page.click('#trainingResults >> text=Delete'); page.wait_for_selector('text=No matching training articles')
            ok('training article deleted (hidden, sign-offs kept)', sql("select count(*)||'/'||bool_or(active)::text from training_articles") == '1/false')
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Import price list')
            ok('owner sees alcohol menu and tools', page.is_visible('text=Import Bulloch sales PDF') and page.is_visible('text=Order CSV'))
            # price list
            page.click('text=Import price list'); page.set_input_files('#alcPLFile', '/home/claude/inputs/pricing.xlsx'); page.uncheck('#alcPLAll'); page.click('#alcPLGo')
            page.wait_for_function("()=>/new/.test(document.getElementById('alcPLOut').innerText)", timeout=20000)
            prev = page.inner_text('#alcPLOut'); ok('price list preview', '608 new' in prev, prev[:120])
            page.click('#alcPLGo'); page.wait_for_function("()=>/Done/.test(document.getElementById('alcPLOut').innerText)", timeout=60000)
            done = page.inner_text('#alcPLOut'); n = int(sql(f"select count(*) from alcohol_products where store_id='{KC}'"))
            ok('price list imported into Kincardine only', n == 608 and sql(f"select count(*) from alcohol_products where store_id='{PE}'") == '0', f'{done[:80]} · KC={n}')
            ok('price list pairs singles with 12/6-packs', '41 singles set to sell out of' in done, done[:200])
            ok('Budweiser single sells out of the Budweiser 12-pack', sql(f"select par.name from alcohol_products c join alcohol_products par on par.id=c.parent_product_id where c.store_id='{KC}' and c.name='Budweiser 473 ml Can'") == 'Budweiser 12X473 ml Can')
            ok('case sizes and suppliers stored', sql(f"select supplier||'/'||supplier_packs_per_case||'/'||target_weeks from alcohol_products where store_id='{KC}' and supplier_code='311787'") == 'beer_store/4/2.00')
            page.click('text=Close')
            # re-import is a no-op
            page.click('text=Import price list'); page.set_input_files('#alcPLFile', '/home/claude/inputs/pricing.xlsx'); page.uncheck('#alcPLAll'); page.click('#alcPLGo')
            page.wait_for_function("()=>/new/.test(document.getElementById('alcPLOut').innerText)", timeout=20000)
            ok('re-importing the same price list changes nothing', '0 new' in page.inner_text('#alcPLOut') and '0 to update' in page.inner_text('#alcPLOut'), page.inner_text('#alcPLOut')[:80])
            page.click('text=Close')
            # camera scan -> count (owner, Budweiser 6X473 via fake camera showing its UPC)
            page.click('text=Scan & count'); page.wait_for_selector('#acCases', timeout=20000)
            title = page.inner_text('#modal'); ok('camera scan of a real UPC barcode opens the right product', 'Budweiser 6X473' in title, title[:80])
            page.fill('#acCases', '70'); page.fill('#acLoose', '0'); page.click('#acSave')
            page.wait_for_selector('#alcVideo', timeout=10000)  # scan-next loop reopens camera
            ok('count saved (70 cases x 4 = 280 packs) and scanner reopens for next item', sql(f"select sum(quantity_packs) from alcohol_stock_events e join alcohol_products p on p.id=e.product_id where p.supplier_code='311787' and p.store_id='{KC}'") == '280.000')
            page.click("#modal >> text=Close")
            # manual UPC (EAN-13 form with leading 0 of a 12-digit UPC) for Coors Light 6X473
            coors_upc = sql(f"select upc from alcohol_products where store_id='{KC}' and name='Coors Light 6X473 ml Can'")
            page.evaluate("alcStartScan('count')"); page.fill('#alcManual', '0' + coors_upc); page.click('#modal >> text=Find'); page.wait_for_selector('#acCases')
            ok('typed UPC with an extra leading zero still finds product', 'Coors Light 6X473' in page.inner_text('#modal'))
            page.fill('#acCases', '3'); page.fill('#acLoose', '2'); page.click('#acSave'); page.wait_for_selector('#alcVideo'); page.click("#modal >> text=Close")
            # scanning a single's UPC counts its 12-pack, with loose singles
            page.evaluate("alcStartScan('count')"); page.fill('#alcManual', '062067335358'); page.click('#modal >> text=Find'); page.wait_for_selector('#acSingles')
            mt = page.inner_text('#modal')
            ok('scanning the Budweiser single opens the Budweiser 12-pack count', 'Budweiser 12X473' in mt and 'You scanned' in mt, mt[:120])
            page.fill('#acCases', '0'); page.fill('#acLoose', '2'); page.fill('#acSingles', '5'); page.click('#acSave'); page.wait_for_selector('#alcVideo'); page.click("#modal >> text=Close")
            b12 = sql(f"select id from alcohol_products where store_id='{KC}' and name='Budweiser 12X473 ml Can'")
            ok('2 packs + 5 loose singles saved as 2.417 packs', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{b12}'") == '2.417')
            ok('nothing recorded against the single itself', sql(f"select count(*) from alcohol_stock_events e join alcohol_products p on p.id=e.product_id where p.name='Budweiser 473 ml Can'") == '0')
            # backdate opening counts so the Jan-Oct report counts as "after" the count (simulates a count taken before the period)
            sql("update alcohol_stock_events set created_at='2025-12-31 18:00-05'")
            # sales import
            page.evaluate('loadAlcohol(true)'); page.wait_for_timeout(500)
            page.click('text=Import Bulloch sales PDF'); page.set_input_files('#alcSFile', '/home/claude/inputs/doc.pdf'); page.click('#alcSGo')
            page.wait_for_selector('#alcSP0', timeout=60000)
            out = page.inner_text('#alcSOut')
            ok('Bulloch PDF parsed in the browser', '2026-01-01 to 2026-10-04' in out and '194 alcohol items' in out and '15873 units' in out, out[:160])
            ok('long report defaults to history-only', page.is_checked('input[value=history]'))
            names = page.eval_on_selector_all('#alcSOut tbody tr td:first-child', 'els=>els.map(e=>e.firstChild.textContent.trim())')
            bud_i = names.index('Bud 6x473ml Can LABA'); coors_i = names.index('Coors LT 6x473ml MOLS')
            bud_id = sql(f"select id from alcohol_products where store_id='{KC}' and supplier_code='311787'"); coors_id = sql(f"select id from alcohol_products where store_id='{KC}' and name='Coors Light 6X473 ml Can'")
            opts = page.eval_on_selector(f'#alcSP{bud_i}', 'e=>[...e.options].map(o=>o.textContent)')
            ok('Budweiser 6X473 offered as a suggestion for "Bud 6x473ml Can"', 'Budweiser 6X473 ml Can' in opts, str(opts[:4]))
            bs_i = names.index('Bud 473ml Cn LABA')
            bsingle = sql(f"select id from alcohol_products where store_id='{KC}' and name='Budweiser 473 ml Can'")
            opts = page.eval_on_selector(f'#alcSP{bs_i}', 'e=>[...e.options].map(o=>o.value+"|"+o.textContent)')
            ok('Budweiser 12-pack offered for the single at 1/12', any(o.startswith(b12+'|') and '1/12' in o for o in opts), str([o.split('|')[1] for o in opts][:5]))
            ok('"Bud 473ml" is matched to Budweiser (12-pack at 1/12), not Bud Light', page.eval_on_selector(f'#alcSP{bs_i}', 'e=>e.value') == b12, page.eval_on_selector(f'#alcSP{bs_i}', 'e=>e.selectedOptions[0].textContent'))
            page.select_option(f'#alcSP{bs_i}', b12)
            ok('choosing it fills 1/12', abs(float(page.input_value(f'#alcSU{bs_i}')) - 1/12) < 1e-4, page.input_value(f'#alcSU{bs_i}'))
            ml_i = names.index('Molson Cdn 473ml MOLS') if 'Molson Cdn 473ml MOLS' in names else None
            auto = page.eval_on_selector_all('#alcSOut tbody tr', 'rows=>rows.filter(r=>/single sold from pack/.test(r.innerText)).map(r=>r.firstElementChild.firstChild.textContent.trim()+" => "+r.querySelector("select").selectedOptions[0].textContent)')
            print('   auto-matched singles:', auto[:12])
            # keep the test deterministic: skip every row except the ones this test checks
            page.evaluate(f"document.querySelectorAll('#alcSOut select').forEach((s,i)=>{{if(![{bud_i},{coors_i},{bs_i}].includes(i))s.value=''}})")
            page.select_option(f'#alcSP{bud_i}', bud_id); page.select_option(f'#alcSP{coors_i}', coors_id)
            page.check('input[value=stock]')
            page.once('dialog', lambda d: d.accept()); page.click('#alcSGo')
            page.wait_for_selector('#modal h2:text-is("Sales imported")', timeout=30000)
            bud_stock = sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{bud_id}'")
            coors_stock = sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{coors_id}'")
            ok('sales subtracted from stock (Bud 280 - 271 net sold = 9)', bud_stock == '9.000', bud_stock)
            ok('Coors 14 - 309 sold = -295 (negative is flagged, not hidden)', coors_stock == '-295.000', coors_stock)
            ok('source PDF stored privately for the store', sql(f"select count(*) from storage.objects where bucket_id='storeops-alcohol' and name like '{KC}/sales_mix/%'") == '1')
            ok('POS names remembered for next time (single -> 12-pack at 1/12)', sql(f"select round(packs_per_unit,4)||'/'||p.name from alcohol_product_aliases a join alcohol_products p on p.id=a.product_id where a.store_id='{KC}' and alias_key='BUD473MLCNLABA'") == '0.0833/Budweiser 12X473 ml Can')
            # 499 singles sold - 2 refunded = 497 singles = 41.417 twelve-packs off 2.417 in stock
            ok('497 singles sold came off the 12-pack stock (2.417 - 41.417 = -39)', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{b12}'") == '-39.000', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{b12}'"))
            page.click('text=Done')
            # duplicate file
            page.click('text=Import Bulloch sales PDF'); page.set_input_files('#alcSFile', '/home/claude/inputs/doc.pdf'); page.click('#alcSGo')
            page.wait_for_function("()=>/already imported/.test(document.getElementById('alcSOut').innerText)", timeout=30000)
            ok('same Bulloch PDF rejected as duplicate', True, page.inner_text('#alcSOut')[:100])
            page.click('#modal >> text=Cancel')
            # wrong store guard
            page.select_option('#storeSelect', PE); page.wait_for_timeout(300); page.evaluate("go('alcohol')"); page.wait_for_selector('text=Import Bulloch sales PDF')
            page.click('text=Import Bulloch sales PDF'); page.set_input_files('#alcSFile', '/home/claude/inputs/doc.pdf'); page.click('#alcSGo')
            page.wait_for_function("()=>/Switch store/.test(document.getElementById('alcSOut').innerText)", timeout=30000)
            ok('Kincardine report blocked while Port Elgin selected', True, page.inner_text('#alcSOut')[:120])
            page.click('#modal >> text=Cancel')
            # order
            page.select_option('#storeSelect', KC); page.wait_for_timeout(300); page.evaluate("go('alcohol')"); page.wait_for_selector('text=Order CSV')
            page.wait_for_timeout(800)
            page.click('text=Order CSV'); page.wait_for_selector('text=Suggested order')
            mtxt = page.inner_text('#modal')
            ok('order summary groups by supplier', 'Beer Store' in mtxt, mtxt[:200])
            with page.expect_download() as dl: page.click('#modal >> text=Download CSV')
            rows = list(csv.DictReader(io.StringIO(open(dl.value.path(), encoding='utf-8-sig').read())))
            bud = next((r for r in rows if r['LCBO # / Code'] == '311787'), None)
            # weekly = 271*7/277 = 6.848 ; target 2wk = 13.697 ; need 4.697 ; /4 per case -> 2 cases
            ok('Budweiser 6X473: 2 cases suggested (2-week target, 4 packs/case)', bud and bud['Order Cases'] == '2' and bud['Ordered For (weeks)'] == '2', json.dumps(bud)[:300])
            coors = next((r for r in rows if r['Product'] == 'Coors Light 6X473 ml Can'), None)
            ok('Coors Light: ceil((15.64-(-295))/4) = 78 cases', coors and coors['Order Cases'] == '78', json.dumps(coors)[:200])
            b12row = next((r for r in rows if r['Product'] == 'Budweiser 12X473 ml Can'), None)
            ppc12 = int(sql(f"select supplier_packs_per_case from alcohol_products where id='{b12}'"))
            import math
            exp12 = math.ceil(round(41.417*7/277*2 + 39, 2) / ppc12)
            ok(f'singles reordered as Budweiser 12-packs ({exp12} cases)', b12row and b12row['Order Cases'] == str(exp12) and b12row['Singles Per Pack'] == '12', json.dumps(b12row)[:200])
            ok('single cans never appear on the order', not any(r['Product'] == 'Budweiser 473 ml Can' for r in rows))
            ok('CSV only lists counted products', len(rows) == 3, f'{len(rows)} rows')
            page.click('#modal >> text=Close')
            # per-product target weeks
            page.evaluate(f"alcProductModal('{bud_id}')"); page.fill('#apWeeks', '4'); page.click('#modal >> text=Save'); wait_toast(page)
            page.wait_for_timeout(800); page.click('text=Order CSV')
            with page.expect_download() as dl: page.click('#modal >> text=Download CSV')
            rows = list(csv.DictReader(io.StringIO(open(dl.value.path(), encoding='utf-8-sig').read())))
            bud = next(r for r in rows if r['LCBO # / Code'] == '311787')
            ok('target changed to 4 weeks for Budweiser only -> ceil((27.39-9)/4)=5 cases', bud['Order Cases'] == '5' and bud['Ordered For (weeks)'] == '4', bud['Order Cases'])
            page.click('#modal >> text=Close')
            # order for a chosen number of days (overrides every product's target)
            page.click('text=Order CSV'); page.wait_for_selector('#alcOrdDays')
            page.click('#modal button:text-is("7")'); page.wait_for_timeout(400)
            ok('7-day option explained on screen', '7 days' in page.inner_text('#modal'))
            with page.expect_download() as dl: page.click('#modal >> text=Download CSV')
            rows7 = list(csv.DictReader(io.StringIO(open(dl.value.path(), encoding='utf-8-sig').read())))
            b7 = next((r for r in rows7 if r['LCBO # / Code'] == '311787'), None); c7 = next((r for r in rows7 if r['Product'] == 'Coors Light 6X473 ml Can'), None)
            # Budweiser: 6.848/wk x 1 wk - 9 in stock < 0 -> nothing; Coors: ceil((7.82+295)/4)=76
            ok('7 days: Budweiser not needed, Coors 76 cases, CSV says 1 week', (b7 is None or b7['Order Cases'] == '0') and c7 and c7['Order Cases'] == '76' and c7['Ordered For (weeks)'] == '1', json.dumps(c7)[:200])
            page.fill('#alcOrdDays', '21'); page.click('#modal >> text=Apply'); page.wait_for_timeout(400)
            ok('custom days accepted (21)', '21 days' in page.inner_text('#modal'))
            page.click('#modal >> text=Close'); page.click('text=Order CSV'); page.wait_for_selector('#alcOrdDays')
            ok('days choice remembered next time', page.input_value('#alcOrdDays') == '21')
            page.click("#modal >> text=Each product's target"); page.wait_for_timeout(400)
            ok('back to each product\'s own target', page.input_value('#alcOrdDays') == '' and 'its own target weeks' in page.inner_text('#modal'))
            page.click('#modal >> text=Close')
            ok('follow-ups load without errors now', not any('follow_up_reviews' in e for e in errs), str([e for e in errs if 'follow_up' in e])[:200])
            PRE = ('shift_transfers','status of 400','status of 404','WebSocket')
            # Beer Store 48-case minimum with top-up
            page.click('text=Order CSV'); page.wait_for_selector('text=Suggested order')
            ok('large order already meets minimum', 'meets the 48-case minimum' in page.inner_text('#modal'))
            n_in = len(page.query_selector_all('#modal tbody input'))
            for k in range(n_in):
                inp = page.query_selector_all('#modal tbody input')[k]; inp.fill('1'); inp.dispatch_event('change'); page.wait_for_timeout(150)
            mt = page.inner_text('#modal')
            ok('Beer Store order shows shortfall against the 48-case minimum', 'short of the Beer Store minimum' in mt, mt[mt.find('of 48'):][:80] if 'of 48' in mt else mt[:200])
            page.click('#modal >> text=Top up to 48')
            mt = page.inner_text('#modal')
            ok('top-up brings Beer Store order to 48 cases', 'meets the 48-case minimum' in mt and '48 cases' in mt)
            with page.expect_download() as dl: page.click('#modal >> text=Download CSV')
            rows = list(csv.DictReader(io.StringIO(open(dl.value.path(), encoding='utf-8-sig').read())))
            ok('downloaded Beer Store order is 48 toward the minimum (12-pack cases count ½)', sum(int(r['Order Cases'])*(0.5 if '12X' in r['Product'] else 1) for r in rows if r['Order Cases']) == 48, str([(r['Product'], r['Order Cases'], r['Suggested Cases']) for r in rows]))
            # manual edit of a line
            first_input = page.query_selector('#modal tbody input'); first_input.fill('7'); first_input.dispatch_event('change'); page.wait_for_timeout(200)
            ok('order lines are editable', '7' in page.input_value('#modal tbody input'))
            page.click('#modal >> text=Close')
            fees = page.evaluate("[10,14,15,19,20,28,30,49,50,200].map(alcLcboFee)")
            ok('LCBO fee tiers: <15 flat $100, then per case', fees == [100, 100, 67.5, 85.5, 76, 86.8, 69, 112.7, 105, 280], str(fees))
            ok('screen shows the start date for the next sales report', 'next sales report starts 2026-10-05' in page.inner_text('#alcoholBody'))
            owner_errs = [e for e in errs if not any(x in e for x in PRE) and 'net::' not in e and 'Failed to load resource' not in e and 'WebSocket' not in e]
            ctx.close()

            # ---------- employee (Kincardine) ----------
            errs = []; ctx, page = new_page(browser, port, errs); login(page, 'kc@test')
            ok('employee menu has Alcohol Count', 'alcohol' in nav_ids(page))
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Receive delivery')
            ok('employee cannot see price list, sales import or ordering', not page.is_visible('text=Import price list') and not page.is_visible('text=Order CSV') and not page.is_visible('text=Import Bulloch'))
            ok('employee sees only own store catalogue (567 stocked + 41 singles from packs)', 'of 567 products counted' in page.inner_text('#alcoholBody') and '41 singles are sold out of packs' in page.inner_text('#alcoholBody'), page.inner_text('#alcoholBody')[:120])
            # employee cannot recount
            page.evaluate(f"alcCountModal('{bud_id}')"); ok('employee blocked from changing an existing count', 'Only the owner' in page.inner_text('#modal')); page.click('#modal >> text=Close')
            # opening count on a new product by search
            heineken = sql(f"select id from alcohol_products where store_id='{KC}' and supplier_code='302810'")
            page.evaluate(f"alcCountModal('{heineken}')"); page.fill('#acCases', '1'); page.fill('#acLoose', '3'); page.click('#acSave'); wait_toast(page)
            ok('employee opening count saved (1x4+3=7)', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{heineken}'") == '7.000')
            # scanned again in the same session: enter only the new ones, app adds them
            page.wait_for_timeout(600); page.evaluate(f"alcCountModal('{heineken}')"); page.wait_for_selector('#acSave')
            m = page.inner_text('#modal'); ok('second scan opens Add to count showing what is already counted', 'Add to count' in m and 'Already counted' in m and 'Correct total' not in m, m[:200])
            ok('add boxes start empty', page.input_value('#acCases') == '' and page.input_value('#acLoose') == '')
            page.fill('#acLoose', '2'); ok('shows the running total', 'new total 9' in page.inner_text('#acTotal'), page.inner_text('#acTotal'))
            page.press('#acLoose', 'Enter'); page.wait_for_selector('#modalBack.hidden', state='attached', timeout=10000)
            ok('employee added 2 packs to the count (7+2=9)', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{heineken}'") == '9.000')
            # delivery with photo, add by name, duplicate number
            page.click('text=Receive delivery'); page.select_option('#adKind', 'lcbo'); page.fill('#adRef', 'LCBO-778812')
            page.set_input_files('#adFile', '/home/claude/tests/e2e/upc.png'); page.wait_for_function("()=>/read it automatically/.test(document.getElementById('adMsg').innerText)", timeout=20000)
            page.once('dialog', lambda d: d.accept('Heineken Lager 6X500')); page.click('text=+ Add by name'); page.wait_for_selector('#adC0')
            page.fill('#adC0', '2'); page.fill('#adL0', '0')
            page.once('dialog', lambda d: d.accept()); page.click('#adGo'); page.wait_for_function("()=>/Delivery LCBO-778812 received/.test(document.getElementById('toast').innerText)"); t = page.inner_text('#toast')
            ok('employee received LCBO delivery (2 cases x 4 = 8 packs)', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{heineken}'") == '17.000', t)
            page.wait_for_timeout(600); page.evaluate(f"alcCountModal('{heineken}')"); ok('after a delivery the count is closed to staff', 'Only the owner' in page.inner_text('#modal')); page.click('#modal >> text=Close')
            r = subprocess.run(PSQL[:-1] + ['-c', f"set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c'; select storeops_alcohol_add_to_count('{heineken}',1)"], capture_output=True, text=True)
            ok('database also refuses staff adds after a delivery', 'count is finished' in r.stderr, r.stderr[:150])
            page.click('text=Receive delivery'); page.select_option('#adKind', 'lcbo'); page.fill('#adRef', 'lcbo-778812 '); page.press('#adRef', 'Tab')
            page.wait_for_function("()=>/already received/.test(document.getElementById('adMsg').innerText)")
            ok('re-entering the same delivery number warns immediately', True)
            page.set_input_files('#adFile', '/home/claude/tests/e2e/upc.png')
            page.wait_for_function("()=>/exact document/.test(document.getElementById('adMsg').innerText)")
            ok('re-attaching the same document is caught by file fingerprint', 'exact document' in page.inner_text('#adMsg'), page.inner_text('#adMsg')[:100])
            page.once('dialog', lambda d: d.accept('Heineken Lager 6X500')); page.click('text=+ Add by name'); page.wait_for_selector('#adC0'); page.fill('#adC0', '2')
            page.once('dialog', lambda d: d.accept()); page.click('#adGo'); page.wait_for_function("()=>/Already imported/.test(document.getElementById('adMsg').innerText)")
            ok('server rejects the duplicate delivery; stock unchanged', sql(f"select sum(quantity_packs) from alcohol_stock_events where product_id='{heineken}'") == '17.000', page.inner_text('#adMsg')[:120])
            page.click('#modal >> text=Cancel')
            # bill of lading photo read automatically (simulated reader returns the real Port Elgin BOL lines)
            page.click('text=Receive delivery'); page.set_input_files('#adFile', '/home/claude/tests/e2e/invoice-photo.jpg')
            page.wait_for_function("()=>/matched/.test(document.getElementById('adMsg').innerText)", timeout=30000)
            m = page.inner_text('#adMsg')
            ok('bill of lading read: all 14 matched (PBR 5.9 12TC found by description)', '14 matched' in m and 'need a product' not in m, m[:200])
            ok('warns the document is addressed to Port Elgin', 'addressed to Port Elgin' in m)
            ok('warns about missing page 2', '1 of 2' in m)
            ok('delivery number and supplier filled in', page.input_value('#adRef') == '92188522' and page.input_value('#adKind') == 'beer_store')
            rows = page.eval_on_selector_all('#adLines tbody tr', 'rs=>rs.map(r=>[r.cells[0].innerText.split("\\n")[0], r.querySelectorAll("input")[0].value, r.querySelectorAll("input")[1].value])')
            d = {r[0]: r[1:] for r in rows}
            ok('Coors Light 6-pack: 20 packs = 5 cases of 4', d.get('Coors Light 6X473 ml Can') == ['5', '0'], str(d.get('Coors Light 6X473 ml Can')))
            ok('Molson Cold Shots: 3 packs = 1 case of 3', d.get('Molson Cold Shots 8X222 ml Can') == ['1', '0'], str(d.get('Molson Cold Shots 8X222 ml Can')))
            page.once('dialog', lambda dd: dd.accept()); page.click('#adGo'); page.wait_for_function("()=>/Delivery 92188522 received/.test(document.getElementById('toast').innerText)", timeout=20000)
            ok('14 products received on delivery 92188522', sql(f"select count(*) from alcohol_stock_events where source_ref='92188522' and store_id='{KC}'") == '14')
            ok('nothing skipped (PBR 5.9 12TC received)', sql("select coalesce(skipped::text,'[]') from alcohol_imports where doc_ref='92188522'") in ('[]',''))
            page.click('text=Receive delivery'); page.set_input_files('#adFile', '/home/claude/tests/e2e/invoice-photo.jpg')
            page.wait_for_function("()=>/exact document/.test(document.getElementById('adMsg').innerText)", timeout=20000)
            ok('same bill of lading photo rejected the second time', True)
            page.click('#modal >> text=Cancel')
            # scan inside delivery flow
            page.click('text=Receive delivery'); page.fill('#adRef', 'BS-2026-12-02'); page.click('text=📷 Scan item'); page.wait_for_selector('#adC0', timeout=20000)
            ok('barcode scan inside delivery adds the product line', 'Budweiser 6X473' in page.inner_text('#adLines'))
            page.click('#modal >> text=Cancel')
            emp_errs = [e for e in errs if not any(x in e for x in PRE) and 'net::' not in e and 'Failed to load resource' not in e and 'WebSocket' not in e]
            ctx.close()
            # Port Elgin employee isolation
            errs = []; ctx, page = new_page(browser, port, errs); login(page, 'pe@test'); page.evaluate("go('alcohol')"); page.wait_for_selector('#alcoholBody')
            page.wait_for_timeout(1200)
            ok('Port Elgin employee sees none of Kincardine stock', 'No products have been set up for this store' in page.inner_text('#alcoholBody'))
            ctx.close()
            ok('no JS errors during alcohol workflow', not owner_errs and not emp_errs, '; '.join(owner_errs + emp_errs)[:400])
        finally:
            srv.terminate()
        browser.close()
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} passed')
    sys.exit(1 if failed else 0)

main()
