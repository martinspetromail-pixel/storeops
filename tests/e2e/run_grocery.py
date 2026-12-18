"""v44w: suggested grocery orders — weekly sales, refill in supplier pack sizes with carry, invoices teach the supplier, shadow mode."""
import json, math
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
OWNER,PAT,KIM='00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c'
G='/home/claude/tests/grocery/'
def main():
    subprocess.run(['psql','-h','/tmp/pg','-p','5499','-U','postgres','-d','e2e','-qAt','-f',G+'pricebook.sql'],check=True,capture_output=True)
    as_user=lambda uid,q: subprocess.run(PSQL[:-1]+['-c',f"set role authenticated; set request.jwt.claim.sub='{uid}'; {q}"],capture_output=True,text=True)
    w1=open(G+'week1.json').read(); w2=open(G+'week2.json').read()
    port=54395
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); page.on('dialog',lambda d:d.accept()); login(page,'owner@test'); page.wait_for_timeout(2500)
            ok('owner sees Ordering in the menu', 'orders' in nav_ids(page))
            page.select_option('#storeSelect',KC); page.wait_for_timeout(1500)
            page.evaluate("go('orders')"); page.wait_for_selector('text=Import weekly sales report',timeout=20000); page.wait_for_timeout(1500)
            ok('page explains no sales yet', 'No sales saved yet' in page.text_content('#groBody'))
            r=page.evaluate(f"groSaveSales('{KC}','{'1'*64}','w1.pdf',{w1},true)")
            ok('week 1 sales saved', r['lines']>700 and sql("select period_start||':'||period_end from grocery_sales_imports")=='2026-11-20:2026-11-26', r)
            r=page.evaluate(f"groSaveSales('{KC}','{'2'*64}','w1b.pdf',{w1},true).then(()=>'saved',e=>e.message)")
            ok('overlapping report refused', 'overlap' in r, r)
            r=page.evaluate(f"groSaveSales('{PE}','{'3'*64}','w1.pdf',{w1},true).then(()=>'saved',e=>e.message)")
            ok('Kincardine report refused for Port Elgin', 'for Kincardine' in r, r)
            page.evaluate("renderOrders()"); page.wait_for_selector('#groStart',timeout=20000); page.wait_for_timeout(500)
            t=page.text_content('#groBody'); ok('Core-Mark tab first, asks for the starting point', 'Core-Mark' in t and 'when you last placed a Core-Mark order' in t, t[:300])
            page.fill('#groStart','2026-11-19'); page.click('#groSup button:text-is("Start")'); page.wait_for_selector('#groSup h3:has-text("suggested order")',timeout=20000); page.wait_for_timeout(800)
            v=page.evaluate("GRO.view.list.map(r=>({bc:r.it.barcode,name:r.it.name,sold:r.sold,mult:r.inf.mult,sug:r.suggested,code:r.inf.code,how:r.inf.how}))")
            ok('suggestion built from Core-Mark items that sold', len(v)>50 and all(x['how']=='pricebook' for x in v), len(v))
            ok('suggested = whole packs of what sold (floor)', all(x['sug']==math.floor(x['sold']/x['mult']+1e-9) for x in v), [x for x in v if x['sug']!=math.floor(x['sold']/x['mult']+1e-9)][:3])
            big=[x for x in v if x['sug']>0]; small=[x for x in v if x['sug']==0 and x['sold']>0]
            ok('some items order, slow ones wait for a full pack', big and small, (len(big),len(small)))
            ok('order lines carry the Core-Mark item #', all(x['code'] for x in big))
            with page.expect_download() as d: page.click('text=⬇ Order list (CSV)')
            csv=open(d.value.path(),encoding='utf-8-sig').read().splitlines()
            ok('order list: item #, quantity, description, UPC', csv[0].startswith('"Item Number","Quantity","Description","UPC"') and len(csv)==len(big)+1, csv[:2])
            tob=page.evaluate("GRO.view.list.filter(r=>GRO_OTHER_RE.test(r.it.department||'')).length")
            ok('Core-Mark list leaves off tobacco (ordered on Tobacco Stock) and says so', tob==0 and page.evaluate("GRO.view.other")>0 and 'tobacco and alcohol item' in page.text_content('#groSup'), (tob,page.evaluate("GRO.view.other")))
            with page.expect_download() as d: page.click('text=⬇ Core-Mark import file')
            ok('import file is named .xls like the tobacco one', d.value.suggested_filename.startswith('CoreMark_Import_Store_Items_Kincardine') and d.value.suggested_filename.endswith('.xls'), d.value.suggested_filename)
            raw=open(d.value.path(),'rb').read(); imp=raw.decode('utf-8-sig').split('\r\n')
            exp=page.evaluate("Object.values(GRO.view.list.filter(r=>r.order>0).reduce((m,r)=>{const k=r.inf.code;m[k]=(m[k]||0)+r.order;return m},{})).length")
            ok('Customer First import: BOM, SKU,UPC,UOM,Quantity,Shelf Tags, CRLF, one line per Core-Mark #', raw.startswith(b'\xef\xbb\xbf') and imp[0]=='SKU,UPC,UOM,Quantity,Shelf Tags' and imp[-1]=='' and len(imp)-2==exp, imp[:3])
            r1=imp[1].split(','); x1=page.evaluate("(()=>{const r=GRO.view.list.filter(r=>r.order>0).sort((a,b)=>a.it.name.localeCompare(b.it.name))[0];return {code:r.inf.code,q:GRO.view.list.filter(x=>x.order>0&&x.inf.code===r.inf.code).reduce((a,x)=>a+x.order,0)}})()")
            ok('import line = Core-Mark item #, blank UPC, CS, packs', r1==[x1['code'],'','CS',str(x1['q']),''], (r1,x1))
            page.fill('#groUom','EA'); page.dispatch_event('#groUom','change'); page.wait_for_timeout(300)
            page.evaluate("GRO.view.list.find(r=>r.order>0).inf.code=''")
            l=page.evaluate("groCmLines()"); nocode=[x for x in l if not x['sku']]
            ok('UOM setting is used; an item with no Core-Mark # goes by its UPC', all(x['uom']=='EA' for x in l) and len(nocode)==1 and len(nocode[0]['upc'])>=8, nocode)
            page.evaluate("groSetUom('CS');groDrawSup()"); page.wait_for_selector('#groSup h3:has-text("suggested order")',timeout=20000); page.wait_for_timeout(800)
            # change one quantity and mark ordered
            i0=page.evaluate("GRO.view.list.findIndex(r=>r.suggested>0)"); x0=page.evaluate(f"(()=>{{const r=GRO.view.list[{i0}];return {{bc:r.it.barcode,need:r.need,mult:r.inf.mult,sug:r.suggested}}}})()")
            page.evaluate(f"groSetQty({i0},{x0['sug']+2})"); page.click('text=✓ I placed this order'); page.wait_for_timeout(2500)
            o=json.loads(sql("select row_to_json(o) from grocery_orders o where kind='placed'"))
            ln=[l for l in o['lines'] if l['barcode']==x0['bc']][0]
            ok('placed order saved; ordering 2 extra packs carries a negative balance', o['sales_through']=='2026-11-26' and ln['ordered']==x0['sug']+2 and abs(ln['carry']-(x0['need']-(x0['sug']+2)*x0['mult']))<1e-6, ln)
            # week 2
            page.evaluate(f"groSaveSales('{KC}','{'4'*64}','w2.pdf',{w2},true)"); page.evaluate("renderOrders()"); page.wait_for_selector('#groSup h3:has-text("suggested order")',timeout=20000); page.wait_for_timeout(800)
            v2={x['bc']:x for x in page.evaluate("GRO.view.list.map(r=>({bc:r.it.barcode,sold:r.sold,carry:r.carry,mult:r.inf.mult,sug:r.suggested}))")}
            y=v2.get(x0['bc'])
            ok('week 2 starts after week 1 and includes the carried balance', page.evaluate("GRO.view.thru")=='2026-12-03' and y and abs(y['carry']-ln['carry'])<1e-6 and y['sug']==max(0,math.floor((y['sold']+y['carry'])/y['mult']+1e-9)), y)
            # Core-Mark invoice arrives (shadow mode): two items, one ordered differently
            items=[k for k,vv in v2.items() if vv['sug']>0][:2]
            codes=[json.loads(sql(f"select row_to_json(t) from (select vendor_code,pb_pack from tab_items where barcode='{bc}') t")) for bc in items]
            sql(f"insert into purchase_invoices(id,store_id,supplier,invoice_number,invoice_date,created_by,subtotal,total) values ('22222222-2222-2222-2222-222222222222','{KC}','Core-Mark','CM9',current_date,'{OWNER}',10,10)")
            sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases,case_cost) values ('22222222-2222-2222-2222-222222222222',1,'{codes[0]['vendor_code']}','ITEM ONE',{int(codes[0]['pb_pack'])},{v2[items[0]]['sug']},10),('22222222-2222-2222-2222-222222222222',2,'{codes[1]['vendor_code']}','ITEM TWO',{int(codes[1]['pb_pack'])},{v2[items[1]]['sug']+3},10),('22222222-2222-2222-2222-222222222222',3,'ZZ999','MYSTERY ITEM',1,1,2)")
            page.evaluate("renderOrders()"); page.wait_for_selector('text=Compare with what you actually ordered',timeout=20000)
            page.click('text=Compare with what you actually ordered'); page.wait_for_selector('text=suggestion vs invoice'); t=page.inner_text('#modal')
            ok('comparison shows items matched and the unlinked line', 'MYSTERY ITEM' in t and 'items matched the suggestion exactly' in t, t[:400])
            page.click('text=Use invoice as my order'); page.wait_for_timeout(2500)
            o=json.loads(sql("select row_to_json(o) from grocery_orders o where source='invoice'"))
            l2={l['barcode']:l for l in o['lines']}
            ok('invoice recorded as the order: ordered = invoiced packs', o['invoice_id']=='22222222-2222-2222-2222-222222222222' and l2[items[0]]['ordered']==v2[items[0]]['sug'] and l2[items[1]]['ordered']==v2[items[1]]['sug']+3, {k:l2[k]['ordered'] for k in items})
            ok('items invoiced from Core-Mark now say where they were last bought', page.evaluate(f"groInfo(GRO.byBc.get('{items[0]}')).how").startswith('last bought'))
            # Walmart receipt: Lay's bought at Walmart -> learn it
            lay=sql("select barcode from tab_items where pos_key='LAYCLASSIC235GFRIL'")
            sql(f"insert into purchase_invoices(id,store_id,supplier,invoice_number,invoice_date,created_by,subtotal,total) values ('33333333-3333-3333-3333-333333333333','{KC}','Walmart Canada','W1',current_date,'{OWNER}',10,10)")
            sql("insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases,case_cost) values ('33333333-3333-3333-3333-333333333333',1,null,'Lay''s Classic Potato Chips 235 g',1,6,3.47)")
            page.evaluate("GRO.sup='walm';renderOrders()"); page.wait_for_selector('text=Link them',timeout=20000)
            page.click('text=Link them'); page.wait_for_selector('#groL0'); page.click('#groL0 >> text=Find matches'); page.wait_for_timeout(1500)
            sug=page.inner_text('#groLs0'); ok('match suggestions for the Walmart line include the right item (same size)', 'LayClassic235g' in sug or 'Lay Classic' in sug, sug[:300])
            page.evaluate(f"groLink(0,'{lay}')"); page.wait_for_timeout(1200)
            ok('link saved', sql("select barcode from grocery_item_links where supkey='walm'")==lay)
            ok('Lay\'s Classic now ordered from Walmart', page.evaluate(f"groInfo(GRO.byBc.get('{lay}')).sk")=='walm')
            page.click('#modal >> text=Done'); page.wait_for_selector('#groStart',timeout=20000)
            page.fill('#groStart','2026-11-26'); page.click('#groSup button:text-is("Start")'); page.wait_for_selector('#groSup h3:has-text("suggested order")',timeout=20000); page.wait_for_timeout(800)
            w=page.evaluate("GRO.view.list.map(r=>({n:r.it.name,mult:r.inf.mult,sug:r.suggested,sold:r.sold}))")
            ok('Walmart list has Lay\'s Classic in single units', any(x['n'].startswith('LayClassic') or 'Lay' in x['n'] and x['mult']==1 for x in w), w[:3])
            # item settings: move a Core-Mark item to Walmart
            cm=items[1]; page.evaluate(f"groItemModal('{cm}')"); page.select_option('#groIf','Walmart'); page.fill('#groIm','2'); page.click('#modal >> text=Save'); page.wait_for_timeout(1500)
            ok('item setting saved (order from Walmart, pack 2)', sql(f"select order_from||':'||order_mult from tab_items where barcode='{cm}'")=='Walmart:2' and page.evaluate(f"groInfo(GRO.byBc.get('{cm}')).sk")=='walm')
            page.screenshot(path='/tmp/grocery.png',full_page=True)
            page.evaluate("GRO.sup='core';groDrawSup()"); page.wait_for_selector('#groSup h3:has-text("suggested order")'); page.wait_for_timeout(500); page.screenshot(path='/tmp/grocery_core.png',full_page=True)
            ctx.close()
            # permissions
            r=as_user(KIM,"select (select count(*) from grocery_orders)||':'||(select count(*) from grocery_sales)"); ok('staff see no orders or sales', r.stdout.strip()=='0:0', r.stdout+r.stderr)
            r=as_user(KIM,f"select storeops_grocery_item_set('{cm}',null,null,false)"); ok('staff cannot change item settings', 'Owner or team lead' in r.stderr, r.stderr[:80])
            sql(f"update profiles set team_lead=true,lead_perms='{{payroll,orders}}' where id='{KIM}'")
            r=as_user(KIM,"select (select count(*)>0 from grocery_orders)::text||':'||(select count(*)>0 from tab_items)::text"); ok('lead with Ordering permission sees orders and items', r.stdout.strip()=='true:true', r.stdout+r.stderr)
            ctx,page=new_page(b,port,errs); login(page,'kc@test'); page.wait_for_timeout(2500)
            ok('lead with Ordering sees it in the menu', 'orders' in nav_ids(page)); ctx.close()
            sql(f"update profiles set lead_perms='{{payroll}}' where id='{KIM}'")
            r=as_user(KIM,"select count(*) from grocery_orders"); ok('lead without it sees nothing', r.stdout.strip()=='0', r.stdout)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:400])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
