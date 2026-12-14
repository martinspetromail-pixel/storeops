"""Cost check (v63, cost-check.js + migration v44zx): the owner scans a barcode or searches by name or barcode and sees the
cost each, where it came from, the shelf price and margin, pack / case cost or carton cost, the last invoices, and how many
each store should have (tobacco: last count + deliveries − sales since; alcohol: the Alcohol page stock). Owner only."""
import json
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    owner=sql("select id from profiles where email='owner@test'")
    # price list: Red Bull with an invoice (newest wins), Doritos with only a pricebook cost
    sql("""insert into tab_items(barcode,name,pb_cost,supplier,pb_supplier,vendor_code,from_pricebook,retail_price,pb_pack,pb_case_cost,department) values
      ('180854000101','RedB Ener 250ml REDB',2.2125,'Red Bull','Red Bull','RB3527',true,3.99,24,53.10,'Energy Drinks'),
      ('060410013581','Dori Bold BBQ 65g FRIL',1.05,'Frito Lay Canada','Frito Lay Canada','40080',true,2.49,null,null,'Chips')""")
    for num,date,case in (('RB1','2026-10-01',50.40),('RB2','2026-12-01',55.20)):
        i=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{KC}','Red Bull Canada','{num}','{date}','{owner}',100) returning id").split('\n')[0]
        sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases,case_cost) values('{i}',1,'RB3527','Red Bull 250ml 24pk',24,2,{case})")
    PE=sql("select id from stores where name='Port Elgin'")
    sql("update smoke_products set carton_cost=120,catalog_cost=null,pack_upcs=array['059300075080'] where name='Player''s Smooth KS 8x25'")
    # tobacco stock: Port Elgin counted 3 cartons + 2 packs (26 packs) on Dec 9, 1 carton delivered after; Kincardine no count
    psm=sql(f"select id from smoke_products where name='Player''s Smooth KS 8x25' and store_id='{PE}'")
    sql(f"""insert into smoke_weekly(store_id,count_date,status,counts) values('{PE}','2026-12-09','submitted','{json.dumps([{'pid':psm,'name':"Player's Smooth KS 8x25",'size':25,'per_carton':8,'cartons':3,'packs':2}]).replace("'","''")}')""")
    im=sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,total) values('{PE}','Imperial Tobacco Company Limited','IT1','2026-12-10','{owner}',120) returning id").split('\n')[0]
    sql(f"insert into purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,quantity_cases) values('{im}',1,'59300 507528','Player''s Smooth KS','8x25',1)")
    # alcohol: a 6-pack at Kincardine, counted 10, 3 sold → 7 packs
    ab=sql(f"insert into alcohol_products(store_id,name,upc,supplier,retail_units_per_pack,supplier_packs_per_case,unit_cost) values('{KC}','Coors Light 6x355','056100001234','beer_store',6,4,14.25) returning id").split('\n')[0]
    sql(f"insert into alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by) values('{KC}','{ab}','opening',10,'{owner}'),('{KC}','{ab}','sale',-3,'{owner}')")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); port=54398; srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); login(page,'pe@test'); page.wait_for_timeout(2000)
            ok('staff do not get Cost check in the menu', not page.evaluate("typeof staffNav!=='undefined'&&staffNav.some(n=>n[0]==='costcheck')") and page.locator('nav >> text=Cost check').count()==0)
            r=page.evaluate("(async()=>{const r=await client.rpc('storeops_cost_check',{p_code:'180854000101'});return r.error?r.error.message:'allowed'})()")
            ok('staff are refused by the database', 'Owner only' in r, r); ctx.close()

            ctx,page=new_page(b,port,errs); login(page,'owner@test'); page.wait_for_timeout(2000)
            ok('owner has Cost check in the menu, after Invoices', page.evaluate("ownerNav.findIndex(n=>n[0]==='costcheck')==ownerNav.findIndex(n=>n[0]==='invoices')+1"))
            page.evaluate("go('costcheck')"); page.wait_for_selector('#ccQ')
            # search by name
            page.fill('#ccQ','red bull 250'); page.wait_for_selector('.cc-hit'); hits=page.inner_text('#ccList')
            ok('name search finds Red Bull with its cost', 'RedB Ener 250ml' in hits and '$2.30' in hits, hits)
            page.click('.cc-hit:has-text("RedB Ener 250ml")'); page.wait_for_selector('.cc-cost'); d=page.inner_text('#ccDetail')
            ok('cost each from the newest invoice ($55.20 ÷ 24)', '$2.30' in page.inner_text('.cc-cost') and 'invoice Red Bull Canada 2026-12-01' in d, d)
            ok('shelf price and margin (3.99 − 2.30 = 1.69, 42.4%)', '$3.99' in d and '42.4%' in d and '$1.69 each' in d, d)
            ok('pack and pricebook case cost', '24 per case' in d and '$53.10' in d, d)
            rows=page.locator('.cc-hist tbody tr').all_inner_texts()
            ok('recent invoices, newest first', len(rows)==2 and '$2.30' in rows[0] and '$55.20 / 24' in rows[0] and '$2.10' in rows[1], rows)
            ok('not a stock-tracked item: says so', "Stock isn't tracked for this item" in page.inner_text('#ccStock'), page.inner_text('#ccStock'))
            # barcode typed into the box + Enter
            page.fill('#ccQ','060410013581'); page.press('#ccQ','Enter'); page.wait_for_selector('#ccDetail >> text=Dori Bold BBQ'); d=page.inner_text('#ccDetail')
            ok('typed barcode opens the item: pricebook cost', '$1.05' in d and 'pricebook cost' in d and '57.8%' in d, d)
            # scanned barcode (camera result handed to the page) — tobacco pack UPC
            page.evaluate("ccScanned('059300075080')"); page.wait_for_selector("#ccDetail >> text=Player's Smooth KS 8x25"); d=page.inner_text('#ccDetail')
            ok('scanned tobacco pack: $120 carton ÷ 8 = $15.00 a pack, carton cost shown', '$15.00' in page.inner_text('.cc-cost') and 'tobacco cost' in d and '$120.00 (8 packs)' in d, d)
            page.wait_for_function("document.querySelector('#ccStock')&&!document.querySelector('#ccStock').innerText.includes('working it out')",timeout=60000); st=page.inner_text('#ccStock')
            ok('tobacco: Port Elgin should have 26 counted + 8 delivered = 4 ctn + 2 (34 packs)', 'Port Elgin: 4 ctn + 2' in st and '(34 packs)' in st and '26 + 8 delivered' in st, st)
            ok('tobacco: Kincardine has no weekly count yet', 'Kincardine: no weekly tobacco count yet' in st, st)
            # scanner's type box with a name goes to the search
            page.evaluate("ccScanned('doritos bold')"); page.wait_for_selector('.cc-hit:has-text("Dori Bold BBQ")')
            ok('a name typed in the scanner searches', page.input_value('#ccQ')=='doritos bold')
            # tobacco picked by name (carton)
            page.fill('#ccQ',"players smooth ks"); page.wait_for_selector('.cc-hit:has-text("carton")')
            page.click(".cc-hit:has-text(\"Player's Smooth KS 8x25 — carton\")"); page.wait_for_selector('#ccDetail >> text=(carton)')
            ok('tobacco carton picked by name: $120.00', '$120.00' in page.inner_text('.cc-cost'), page.inner_text('#ccDetail'))
            # alcohol barcode
            page.evaluate("ccScanned('056100001234')"); page.wait_for_selector('#ccDetail >> text=Coors Light 6x355'); st=page.inner_text('#ccStock')
            ok('alcohol: cost from the catalogue and Kincardine should have 7 pk', '$14.25' in page.inner_text('.cc-cost') and 'Kincardine: 7 pk' in st, [page.inner_text('#ccDetail')])
            # unknown barcode
            page.evaluate("ccScanned('999999999999')"); page.wait_for_selector('#ccDetail >> text=Not found')
            ok('unknown barcode says so and offers search', 'Type the name' in page.inner_text('#ccDetail'))
            # the Scan button opens the camera scanner
            page.click('button:text-is("📷 Scan")'); page.wait_for_selector('#alcManual')
            page.fill('#alcManual','180854000101'); page.press('#alcManual','Enter'); page.wait_for_selector('#ccDetail >> text=RedB Ener 250ml')
            ok('Scan → typing the barcode in the scanner opens the item', page.locator('#modalBack.hidden').count()==1 and '$2.30' in page.inner_text('.cc-cost'))
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and '400' not in e and 'getUserMedia' not in e.lower() and 'camera' not in e.lower()], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
