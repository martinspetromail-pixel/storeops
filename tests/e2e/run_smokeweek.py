"""Weekly cigarette count (v44zm): Kincardine counts cigarettes weekly by brand. Staff photograph the count sheets and the
POS weekly item sales; the owner sees last count + Core-Mark/Imperial deliveries - POS sales = expected, per product."""
import os, json, datetime
exec(open('run_e2e.py').read().split('\ndef main():')[0])
def main():
    today=datetime.date.fromisoformat(sql("select (now() at time zone 'America/Toronto')::date"))
    last=(today-datetime.timedelta(days=7)).isoformat(); mon=(today-datetime.timedelta(days=1)).isoformat(); fri=(today-datetime.timedelta(days=4)).isoformat()
    owner=sql("select id from profiles where email='owner@test'")
    ok('Core-Mark brands from the smoke count sheet are the starting list for Kincardine', sql(f"select count(*) from smoke_products where store_id='{KC}' and supplier='coremark' and active")=='60' and sql(f"select count(*) from smoke_products where store_id='{PE}' and supplier='coremark' and active")=='60')
    # Last week's count: Belmont King 25s 26 packs, du Maurier Signature 40 packs.
    prev=[{'name':'Belmont King','sku':None,'size':25,'cartons':3,'packs':2},{'name':'du Maurier Signature KS 8x25','sku':'10234808','size':25,'cartons':5,'packs':0}]
    sql(f"insert into smoke_weekly(store_id,count_date,week_col,status,counts) values('{KC}','{last}',1,'submitted','{json.dumps(prev)}')")
    # Deliveries: Core-Mark Monday 2 cartons Belmont (16 packs); Imperial Friday 1 carton du Maurier by SKU (8 packs) + a non-cigarette line.
    cm=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{KC}','Core-Mark International','CM1','{mon}','{owner}',300) returning id").split('\n')[0]
    sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases) values('{cm}',1,'55501','BELMONT KS 25',8,2),('{cm}',2,'77','OH HENRY BAR',24,1)")
    im=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{KC}','Imperial Tobacco Canada','IT9','{fri}','{owner}',150) returning id").split('\n')[0]
    sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases) values('{im}',1,'10234808','DM SIGNATURE KS 8X25',8,1)")
    # Older invoice (before last count) must not count.
    old=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{KC}','Core-Mark International','CM0','{(today-datetime.timedelta(days=9)).isoformat()}','{owner}',1) returning id").split('\n')[0]
    sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases) values('{old}',1,'55501','BELMONT KS 25',8,5)")
    json.dump({'smoke_count':[
        {'items':[{'name':'Belmont King','sku':None,'size':25,'cartons':2,'packs':4}],'unclear':['Belmont packs smudged']},
        {'items':[{'name':'du Maurier Signature KS 8x25','sku':'10234808','size':None,'cartons':3,'packs':0},{'name':'Next King','sku':None,'size':20,'cartons':0,'packs':5}],'unclear':[]}],
     'smoke_sales':[
        {'screen':'shifts','shifts':[{'number':str(11100+i),'date':(today-datetime.timedelta(days=7-i//2)).isoformat()} for i in range(14)]+[{'number':'21001','date':(today-datetime.timedelta(days=9)).isoformat()}],'lines':[],'last_code':None,'totals':[],'unclear':[]},
        {'screen':'items','shifts':[],'lines':[{'code':'9001976','name':'Belm 25KS','qty':20,'department':'cig_single'}],'last_code':'9001976','totals':[],'unclear':[]},
        {'screen':'items','shifts':[],'lines':[{'code':'9001976','name':'Belm 25KS','qty':20,'department':None},{'code':'9009999','name':'MYSTERY SMOKES','qty':2,'department':None}],'last_code':'9009999','totals':[{'department':None,'qty':22}],'unclear':[]},
        {'screen':'items','shifts':[],'lines':[{'code':'9010928','name':'DuMa Sig 25KS','qty':3,'department':'cig_carton'}],'last_code':'9010928','totals':[{'department':'cig_carton','qty':3}],'unclear':[]}]},open('/tmp/sw_fake.json','w'))
    photo='/home/claude/tests/e2e/invoice-photo.jpg'
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54391); errs=[]
        try:
            ctx,page=new_page(b,54391,errs); login(page,'pe@test'); page.wait_for_timeout(2000)
            page.click('[data-pw-tile]'); page.wait_for_selector('#pwList'); page.wait_for_timeout(1500)
            ok('Port Elgin staff get the weekly tobacco count too (no POS sales step there)', page.locator('#swCard').count()==1 and 'once a week' in page.inner_text('#swCard'))
            ctx.close()
            ctx,page=new_page(b,54391,errs); login(page,'kc@test'); page.wait_for_timeout(2000)
            page.click('[data-pw-tile]'); page.wait_for_selector('#swCard')
            t=page.inner_text('#swCard'); ok('Kincardine staff see the weekly count card with last week', 'Weekly tobacco count' in t and 'Wednesday' in t and 'Submitted' in t, t)
            if today.weekday()==2:   # Wednesday: the submitted daily paperwork points to the weekly count
                sql(f"insert into daily_paperwork(store_id,business_date,status,data) values('{KC}','{today}','submitted','{{}}')")
                page.evaluate(f"pwView('{KC}','{today}')"); page.wait_for_selector('#swNext',timeout=10000)
                ok('Wednesday: submitted paperwork points to the weekly count', 'weekly tobacco count' in page.inner_text('#swNext'))
                page.click('#swNext button'); page.wait_for_selector('.sw-modes'); page.click('button:has-text("Photos of the sheets")'); page.wait_for_selector('#swWeek')
            else:
                page.click('#swCard button:has-text("today\'s count")'); page.wait_for_selector('.sw-modes'); page.click('button:has-text("Photos of the sheets")'); page.wait_for_selector('#swWeek')
            ok('week column suggested from last week', page.input_value('#swWeek')=='2')
            ok('submit waits for photos', page.locator('#swSubmit').is_disabled() and 'count sheet photos' in page.inner_text('.pw-nav'))
            page.set_input_files('input[onchange*="\'count\'"]',[photo,photo])
            page.wait_for_function("document.querySelectorAll('.sw-t tbody tr').length>=3",timeout=30000); page.wait_for_timeout(500)
            t=page.inner_text('#content')+' '.join(page.eval_on_selector_all('.sw-name','els=>els.map(e=>e.value)'))
            ok('both pages read and merged (one read per photo)', 'Belmont King' in t and 'du Maurier Signature' in t and 'Next King' in t and '3 products' in t, t[:600])
            ok('pack size worked out from "8x25"', json.loads(sql(f"select counts from smoke_weekly where store_id='{KC}' and count_date='{today}'"))[1]['size']==25)
            ok('the week column is sent to the reader', json.load(open('/tmp/paperwork_read_last.json')).get('week')==2)
            ok('unclear notes shown', 'Belmont packs smudged' in t)
            ok('total packs: 20 + 24 + 5', '49' in page.inner_text('.sw-t tfoot'))
            ok('weekly count is inventory + ordering only: no till sales pictures step', page.locator('.sw-guide').count()==0 and 'Included shifts' not in page.inner_text('#content') and page.locator('input[onchange*="\'sales\'"]').count()==0)
            ok('Submit is open once every product is counted, with nothing else asked', not page.locator('#swSubmit').is_disabled() and page.inner_text('#swMissingTxt').strip()=='', page.inner_text('.pw-nav'))
            # Staff fixes a number before submitting
            page.locator('.sw-t').first.locator('tbody tr').nth(2).locator('input.sw-n').nth(1).fill('6'); page.keyboard.press('Tab'); page.wait_for_timeout(1200)
            ok('edited count saved', json.loads(sql(f"select counts from smoke_weekly where store_id='{KC}' and count_date='{today}'"))[2]['packs']==6)
            page.click('#swSubmit'); page.wait_for_timeout(1500)
            ok('submitted with who did it', sql(f"select status||'/'||submitted_name from smoke_weekly where store_id='{KC}' and count_date='{today}'").startswith('submitted/'))
            ok('staff see no balance', page.locator('#swBalance').count()==0)
            ctx.close()
            ctx,page=new_page(b,54391,errs); login(page,'owner@test'); page.wait_for_timeout(2500)
            page.evaluate("go('paperwork')"); page.wait_for_selector('#swCard'); page.wait_for_timeout(800)
            ok('Kincardine listed as every Wednesday morning', 'every Wednesday morning' in page.inner_text('#swCard'))
            page.click(f'#swCard .pw-day:has-text("{datetime.date.fromisoformat(today.isoformat()).strftime("%b")}") >> nth=0'); page.wait_for_selector('.sw-t',timeout=15000); page.wait_for_timeout(800)
            ok('owner opens the submitted count; no till-sales balance on the weekly count', page.locator('#swBalance').count()==0 and 'Submitted by' in page.inner_text('#content'))
            ok('read count matched to the Imperial form product, no duplicate added', sql(f"select count(*) from smoke_products where store_id='{KC}' and name='du Maurier Signature KS 8x25'")=='1')
            # Kincardine daily paperwork: no daily cigarette count, sales kept for the weekly count; $25 tickets.
            r=page.evaluate(f"()=>{{PW.rec={{store_id:'{KC}',photos:{{cigs:['x.jpg']}}}};const c=pwChecks({{sheet:{{lotto:{{}}}}}},null,'{KC}').filter(c=>c.label.includes('🚬'));PW.rec=null;return c}}")
            ok('Kincardine: the daily cigarette photo is kept on file, not read or checked', len(r)==1 and r[0]['status']=='ok' and 'kept on file' in r[0]['detail'], r)
            r=page.evaluate(f"()=>pwChecks({{sheet:{{lotto:{{}}}}}},null,'{KC}').filter(c=>c.label.includes('🚬'))")
            ok('Kincardine still asks for the daily cigarette photo', r[0]['status']=='missing', r)
            r=page.evaluate(f"()=>pwChecks({{cigs:{{single_qty:12}},sheet:{{smokes:{{shift1:100,added:0,shift2:80}},lotto:{{}}}}}},null,'{PE}').map(c=>c.label)")
            ok('Port Elgin keeps the daily cigarette count check', any('Cigarette' in l and 'sales' not in l for l in r) or any(l.startswith('🚬') and l!='🚬 Cigarette sales' for l in r), r)
            ok('$25 is a ticket price', page.evaluate("PW_PRICES.includes(25)"))
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and '400' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
