"""Price compare (v68, pricecompare.js + price-math.js + migration v44zz): pick items from what sold (tobacco, alcohol and the
brand-delivered vendors left out), link each item to each store once (Core-Mark proposed by UPC, others by pasted link),
prices from Core-Mark invoices / pricebook and typed flyer prices, cheapest store per unit, trip threshold, savings vs all
Core-Mark, broken links, CSV export, stores setup, staff refused, and the work-PC weekly check (due list, report, blocked)."""
import json, hashlib
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    owner=sql("select id from profiles where email='owner@test'")
    sql("""insert into tab_items(barcode,name,supplier,pb_supplier,vendor_code,from_pricebook,retail_price,pb_pack,pb_case_cost,pb_cost,department) values
      ('062020000132','Excel Pepmnt Btl 60pc WRIG','Core-Mark-ON','Core-Mark-ON','123456',true,6.49,12,21.60,1.80,'Gum'),
      ('056438153061','Reflex WWAF -45 3.78L','Core-Mark-ON','Core-Mark-ON','777777',true,10.99,4,21.04,5.26,'WWAF/LLG -45'),
      ('060410013581','Dori Bold BBQ 65g FRIL','Frito Lay Canada','Frito Lay Canada','40080',true,2.49,null,null,1.05,'Chips'),
      ('070847015208','Mon Zero Ult 473ml COKE','Coca Cola National','Coca Cola National','M1',true,3.79,12,32.88,2.74,'Energy Drinks'),
      ('059300000001','Belm 25KS RBH','Core-Mark-ON','Core-Mark-ON','942284',true,18.99,8,145.93,18.24,'Premium Cigarettes')""")
    imp=sql(f"insert into grocery_sales_imports(store_id,file_sha256,period_start,period_end) values('{KC}','aa',current_date-28,current_date-1) returning id").split('\n')[0]
    for name,u,net in (('Excel Pepmnt Btl 60pc WRIG',12,77.88),('Reflex WWAF -45 3.78L',40,439.6),('Dori Bold BBQ 65g FRIL',20,49.8),('Mon Zero Ult 473ml COKE',100,379),('Belm 25KS RBH',30,569.7)):
        sql(f"insert into grocery_sales(import_id,store_id,pos_key,name,department,units,net) values('{imp}','{KC}',storeops_poskey('{name}'),'{name}','x',{u},{net})")
    inv=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{KC}','Core-Mark','CM9',current_date-3,'{owner}',100) returning id").split('\n')[0]
    sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases,case_cost) values('{inv}',1,'777777','REFLEX WASH -45 3.78L',4,2,20.00)")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); port=54412; srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); login(page,'pe@test'); page.wait_for_timeout(1500)
            ok('staff do not get Price compare', page.locator('nav >> text=Price compare').count()==0)
            r=page.evaluate("(async()=>{const r=await client.rpc('storeops_pc_candidates',{p_from:'2026-01-01'});return r.error?r.error.message:'allowed'})()")
            ok('staff are refused by the database', 'ordering only' in r, r)
            r=page.evaluate("(async()=>{const r=await client.from('buy_sources').update({trip_threshold:0}).eq('key','walmart').select();return r.error?r.error.message:(r.data||[]).length})()")
            ok('staff cannot change stores', r==0 or 'denied' in str(r), r); ctx.close()

            ctx,page=new_page(b,port,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            ok('owner has Price compare in the menu, after Ordering', page.evaluate("ownerNav.findIndex(n=>n[0]==='prices')>ownerNav.findIndex(n=>n[0]==='orders')"))
            page.evaluate("go('prices')"); page.wait_for_selector('text=No items picked yet')
            page.click('button:text-is("Items to compare")'); page.wait_for_selector('text=Add the top 20'); t=page.inner_text('#pcBody')
            ok('candidates leave out Coke/Monster and tobacco', 'Mon Zero' not in t and 'Belm' not in t, t)
            rows=page.locator('#pcBody tbody tr').all_inner_texts()
            ok('ranked by spend: washer fluid ($52.60/wk) before gum and chips', len(rows)==3 and 'Reflex' in rows[0] and 'Excel' in rows[1] and 'Dori' in rows[2], rows)
            page.click('button:text-is("Add the top 20")'); page.wait_for_function("PC.items&&PC.items.length==3")
            ok('3 items added and 2 Core-Mark links proposed by UPC', sql("select count(*) from source_items where status='proposed' and proposed_by='pricebook_upc'")=='2')
            ok('proposed Core-Mark link uses the invoice name and pricebook pack', sql("select name_seen||'|'||units_per_pack from source_items where store_sku='777777'")=='REFLEX WASH -45 3.78L|4')
            page.click('button:text-is("Sheet")'); page.wait_for_selector('#pcRows tr')
            ok('unchecked Core-Mark link is flagged, not used', 'check link' in page.inner_text('#pcRows'))
            # verify the Core-Mark links → prices come from invoice / pricebook
            def cell(name,key): page.click(f"#pcRows tr:has-text('{name}') td.pc-cell >> nth={['coremark','walmart','foodbasics','nofrills'].index(key)}"); page.wait_for_selector('#modal h2')
            cell('Excel','coremark'); page.click('button:text-is("✓ Right product — save")'); page.wait_for_selector('text=✓ Checked by you'); page.click('button:text-is("Close")')
            cell('Reflex','coremark'); page.click('button:text-is("✓ Right product — save")'); page.wait_for_selector('text=✓ Checked by you')
            h=page.inner_text('#modal')
            ok('Core-Mark washer price from the newest invoice: $20.00 ÷ 4 = $5.00', 'invoice' in h and '$20.00' in h and '$5.00' in h, h)
            page.click('button:text-is("Close")')
            t=page.inner_text("#pcRows tr:has-text('Excel')")
            ok('Core-Mark gum from the pricebook: $21.60 / 12 = $1.80 each', '$1.80' in t and '$21.60 / 12' in t and 'pricebook' in t, t)
            # Walmart gum: link needs a URL first
            cell('Excel','walmart'); page.click('button:text-is("✓ Right product — save")'); page.wait_for_timeout(300)
            ok('verifying without a link is refused', 'Paste the product page link' in page.inner_text('#toast'))
            page.fill('#pcmUrl','https://example.com/excel'); page.fill('#pcmName','Excel Peppermint 60 pc bottle'); page.click('button:text-is("✓ Right product — save")'); page.wait_for_timeout(300)
            ok('a link to another website is refused', 'must start with https://www.walmart.ca/' in page.inner_text('#toast'))
            page.fill('#pcmUrl','https://www.walmart.ca/en/ip/excel-peppermint/6000191'); page.click('button:text-is("✓ Right product — save")'); page.wait_for_selector('#pcfReg')
            page.fill('#pcfReg','2.47'); page.select_option('#pcfMethod','manual'); page.click('button:text-is("Save price")'); page.wait_for_selector('#modal td:has-text("$2.47")')
            page.click('button:text-is("Close")')
            t=page.inner_text("#pcRows tr:has-text('Excel')")
            ok('need 3 gum: case of 12 too much, Walmart singles $7.41 alone saves nothing → stays Core-Mark', 'Core-Mark 1 × 12' in t, t)
            ok('cheapest per unit highlighted: Core-Mark $1.80', page.locator("#pcRows tr:has-text('Excel') td.pc-best").inner_text().startswith('$1.80'))
            # Food Basics flyer 2 for $3.00
            cell('Excel','foodbasics'); page.fill('#pcmUrl','https://www.foodbasics.ca/aisles/excel-60'); page.fill('#pcmName','Excel Peppermint 60'); page.click('button:text-is("✓ Right product — save")'); page.wait_for_selector('#pcfReg')
            page.fill('#pcfReg','2.99'); page.fill('#pcfMbq','2'); page.fill('#pcfMbp','3.00'); page.fill('#pcfEnds','2099-12-31'); page.fill('#pcfEv','Food Basics flyer p.3'); page.click('button:text-is("Save price")'); page.wait_for_selector('#modal td:has-text("2 for $3.00")')
            page.click('button:text-is("Close")')
            ok('Food Basics 2 for $3 is cheapest per unit ($1.50)', page.locator("#pcRows tr:has-text('Excel') td.pc-best").inner_text().startswith('$1.50'))
            # No Frills washer fluid $2.40 → saves $26 on 10 a week → worth the trip
            cell('Reflex','nofrills'); page.fill('#pcmUrl','https://www.nofrills.ca/en/reflex-washer/p/1'); page.fill('#pcmName','Reflex -45 3.78 L'); page.click('button:text-is("✓ Right product — save")'); page.wait_for_selector('#pcfReg')
            page.fill('#pcfReg','2.40'); page.select_option('#pcfStock','yes'); page.click('button:text-is("Save price")'); page.wait_for_selector('#modal td:has-text("$2.40")'); page.click('button:text-is("Close")')
            t=page.inner_text("#pcRows tr:has-text('Reflex')")
            ok('washer: No Frills 10 × 1 = $24.00, saves $26.00 vs Core-Mark ($50 for the 10 needed)', 'No Frills 10 × 1' in t and '$24.00' in t and '$26.00' in t, t)
            body=page.inner_text('#pcBody')
            ok('Food Basics dropped: saves under the $25 trip threshold', 'under the $25.00 trip threshold' in body, body[:900])
            ok('gum back on Core-Mark after Food Basics is dropped', 'Core-Mark 1 × 12' in page.inner_text("#pcRows tr:has-text('Excel')"))
            ok('summary: savings vs all Core-Mark $26.00', '$26.00' in page.inner_text('#pcBody .card >> nth=0'))
            ok('No Frills under its $50 minimum is flagged', 'under the $50.00 minimum' in body)
            # wrong product → broken, not used
            cell('Excel','walmart'); page.click('button:text-is("✗ Wrong product")'); page.wait_for_selector('text=✗ Broken'); page.click('button:text-is("Close")')
            ok('broken link shown on the sheet', 'broken link' in page.inner_text("#pcRows tr:has-text('Excel')"))
            # changing a checked link's pack size needs checking again
            sid=sql("select id from source_items where store_sku='123456'")
            sql(f"update source_items set units_per_pack=24 where id='{sid}'")
            ok('changed pack size on a checked link → back to not checked', sql(f"select status from source_items where id='{sid}'")=='proposed')
            sql(f"update source_items set units_per_pack=12,status='verified' where id='{sid}'")
            # filters + CSV
            sql("insert into source_items(source_id,barcode,status) select id,'056438153061','not_carried' from buy_sources where key in ('walmart','foodbasics')")
            page.evaluate("pcReload()"); page.wait_for_timeout(800)
            page.select_option('#pcBody select >> nth=1','attention'); page.wait_for_timeout(300); t=page.inner_text('#pcRows')
            ok('"Needs your check" lists Doritos (no links) and gum (broken), not washer (linked or marked not carried everywhere)', 'Dori' in t and 'Excel' in t and 'Reflex' not in t, t)
            with page.expect_download() as d: page.click('button:text-is("⬇ CSV")')
            csvt=open(d.value.path(),encoding='utf-8-sig').read()
            ok('CSV has per-store columns and the savings', 'No Frills unit cost' in csvt and 'Savings vs Core-Mark' in csvt and 'BROKEN' in csvt, csvt[:400])
            with page.expect_download() as d: page.click('button:text-is("⬇ Excel")')
            ok('Excel export downloads', d.value.suggested_filename.endswith('.xlsx'))
            # stores
            page.click('button:text-is("Stores")'); page.wait_for_selector('#pcsBranch1')
            page.fill('#pcsBranch1','Port Elgin'); page.fill('#pcsThr1','30'); page.select_option('#pcsPick1','2'); page.click('#pcBody .card >> nth=1 >> button:text-is("Save")'); page.wait_for_timeout(600)
            ok('store setup saved', sql("select branch||'|'||trip_threshold||'|'||pickup_weekday from buy_sources where key='walmart'")=='Port Elgin|30.00|2')
            ok('Core-Mark: $1500 minimum incl. cigarettes, delivery, Friday', sql("select order_minimum||'|'||minimum_note||'|'||delivery||'|'||order_weekday from buy_sources where key='coremark'")=='1500.00|Includes cigarettes|delivery|5')
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and '400' not in e], errs)
        finally:
            b.close(); srv.terminate()
    # work-PC weekly check (device functions, as the edge function calls them)
    tok='smx_'+'ab'*32; th=hashlib.sha256(tok.encode()).hexdigest()
    sql(f"insert into salesmix_devices(name,token_hash) values('Work PC','{th}')")
    due=json.loads(sql(f"select storeops_pc_device_due('{th}',50)"))
    urls=sorted(i['url'] for i in due['items'])
    ok('due: only checked links with a page (Food Basics gum, No Frills washer; not broken Walmart)', urls==['https://www.foodbasics.ca/aisles/excel-60','https://www.nofrills.ca/en/reflex-washer/p/1'], due)
    ok('bad key refused', json.loads(sql("select storeops_pc_device_due('00',5)"))['status']=='unauthorized')
    ids={i['source']:i['id'] for i in due['items']}
    res=[{'id':ids['nofrills'],'status':'ok','regular_price':2.29,'in_stock':'yes','evidence':'json-ld price 2.29'},
         {'id':ids['foodbasics'],'status':'changed','evidence':'page now shows Excel Spearmint'}]
    out=json.loads(sql(f"select storeops_pc_device_report('{th}','{due['run_id']}','{json.dumps(res)}'::jsonb,'test run')"))
    ok('report: 1 ok, 1 failed', out.get('ok')==1 and out.get('failed')==1, out)
    ok('new web price stored', sql(f"select regular_price||'|'||method from price_checks where source_item_id='{ids['nofrills']}' order by id desc limit 1")=='2.29|web')
    ok('product changed → link broken, nothing swapped in', sql(f"select status||'|'||broken_reason from source_items where id='{ids['foodbasics']}'")=='broken|page now shows Excel Spearmint')
    ok('checked this week → not due again', json.loads(sql(f"select storeops_pc_device_due('{th}',50)"))['items']==[])
    sql(f"update price_checks set checked_at=now()-interval '8 days' where source_item_id='{ids['nofrills']}' and method='web'")
    due2=json.loads(sql(f"select storeops_pc_device_due('{th}',50)"))
    out=json.loads(sql(f"select storeops_pc_device_report('{th}','{due2['run_id']}','{json.dumps([{'id':ids['nofrills'],'status':'blocked','evidence':'HTTP 403 with a robot check page'}])}'::jsonb)"))
    ok('blocked → store marked blocked and skipped next time', out.get('blocked')==1 and sql("select blocked_note from buy_sources where key='nofrills'")=='HTTP 403 with a robot check page'
       and json.loads(sql(f"select storeops_pc_device_due('{th}',50)"))['items']==[])
    ok('a finished run cannot be reported twice', json.loads(sql(f"select storeops_pc_device_report('{th}','{due2['run_id']}','[]'::jsonb)"))['status']=='invalid')
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
