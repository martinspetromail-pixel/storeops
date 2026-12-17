"""My Tab name search (v44zu): barcode not in the price list → staff search by name (price list + tobacco) and pick; link pending until the owner confirms or marks wrong; short UPC-E barcodes expanded."""
import json
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    # a small price list in Red Bull's real till spelling, plus a Doritos
    sql("""insert into tab_items(barcode,name,pb_cost,supplier,pb_supplier,vendor_code,from_pricebook) values
      ('180854000101','RedB Ener 250ml REDB',2.2125,'Red Bull','Red Bull','RB3527',true),
      ('180854000309','RedB Enr SF 250ml REDB',2.2125,'Red Bull','Red Bull','RB3844',true),
      ('180854000507','RedB Ener 355ml REDB',2.9542,'Red Bull','Red Bull','RB31058',true),
      ('060410013581','Dori Bold BBQ 65g FRIL',1.05,'Frito Lay Canada','Frito Lay Canada','40080',true)""")
    CAN='180854000774'
    PE=sql("select id from stores where name='Port Elgin'")
    sql("update smoke_products set carton_cost=120,catalog_cost=null where name='Player''s Smooth KS 8x25'")
    PSM=sql(f"select id from smoke_products where name='Player''s Smooth KS 8x25' and store_id='{PE}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); port=54386; srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); login(page,'pe@test'); page.wait_for_timeout(2500)
            page.evaluate("go('tab')"); page.wait_for_selector('text=Scan an item')
            page.evaluate(f"tabGot('{CAN}')"); page.wait_for_selector('#tabFind')
            ok('unknown barcode opens the name search', "isn't in the price list" in page.inner_text('#modal'))
            page.fill('#tabFind','red bull 250'); page.wait_for_selector('.tab-hit'); hits=page.inner_text('#tabHits')
            ok('"red bull 250" finds the 250 ml cans before the 355', 'RedB Ener 250ml' in hits and 'RedB Enr SF 250ml' in hits and ('355ml' not in hits or hits.index('355ml')>hits.rindex('250ml')), hits)
            ok('results show the price each', '$2.21 each' in hits, hits)
            page.click('.tab-hit:has-text("RedB Ener 250ml")'); page.fill('#tabQty','2'); page.click('#tabAddBtn'); page.wait_for_timeout(1500)
            r=sql(f"select item_name||'|'||qty||'|'||unit_cost||'|'||barcode||'|'||cost_source from staff_tab_entries where barcode='{CAN}'")
            ok('picked item goes on the tab at its cost, under the scanned barcode', r.startswith(f'RedB Ener 250ml REDB|2.00|2.2125|{CAN}|pricebook cost') and 'picked by name' in r, r)
            ok('tab shows the right total', '$4.43' in page.inner_text('#tabTotal'), page.inner_text('#tabTotal'))
            ok('a pending link is saved', sql(f"select scanned||'|'||item_barcode||'|'||status from tab_barcode_links")==f'{CAN}|180854000101|pending')
            # v73: Core-Mark short names — everyday names find them (rarer words count more, abbreviations, joined words, brand tags)
            sql("""insert into tab_items(barcode,name,pb_cost,from_pricebook) values
              ('061200225938','Bar Hazel 90G FS MDLZ',1.9,true),('061200015560','Dairy Milk FW 90g MDLZ',1.9,true),('061200225914','DairyMilk 90G FS MDLZ',1.9,true),
              ('061200018639','DairyMilk Crun 90g MDLZ',1.9,true),('061200014129','DairyMilk CrpyR 90g MDLZ',1.9,true),('061200020205','DairyMilk Biscf 90g MDLZ',1.9,true),
              ('061200000001','DM Frwrks 90G MDLZ',1.9,true),('061200000002','Bar Almd 90G KS MDLZ',1.9,true),('061200000003','Caramilk 50G RS MDLZ',1.2,true),
              ('055000000001','KitKat 45G RS NEST',1.1,true),('055000000002','Prim A Travel Kit',3,true),('034000000001','Reese PB Cup 46g RS HERS',1.2,true)""")
            page.evaluate("tabGot('444444444444')"); page.wait_for_selector('#tabFind')
            def finds(q):
                page.fill('#tabFind',''); page.fill('#tabFind',q); page.wait_for_timeout(900); page.wait_for_selector('.tab-hit')
                return [x.strip() for x in page.eval_on_selector_all('.tab-hit b','els=>els.map(e=>e.textContent)')]
            h=finds('dairy milk hazelnut 90g'); ok('"dairy milk hazelnut 90g" puts Bar Hazel 90G first', h[0]=='Bar Hazel 90G FS MDLZ', h)
            h=finds('dairy milk fireworks'); ok('abbreviations and DM: "dairy milk fireworks" finds "DM Frwrks"', h[0]=='DM Frwrks 90G MDLZ', h)
            h=finds('almond 90'); ok('"almond" finds "Almd"', 'Bar Almd 90G KS MDLZ' in h[:2], h)
            h=finds('kit kat'); ok('"kit kat" finds KitKat first', h[0]=='KitKat 45G RS NEST', h)
            h=finds('cadbury caramilk'); ok('brand name matches the supplier tag ("cadbury" = MDLZ)', h[0]=='Caramilk 50G RS MDLZ', h)
            h=finds('reeses peanut butter cup'); ok('"reeses peanut butter cup" finds "Reese PB Cup"', h[0]=='Reese PB Cup 46g RS HERS', h)
            h=finds('red bull 250'); ok('red bull search still finds 250 ml cans first, not the 355', h[0].startswith('RedB') and '250ml' in h[0] and '355ml' not in ' '.join(h[:2]), h)
            page.click('#modal >> text=Cancel')
            page.evaluate(f"tabGot('{CAN}')"); page.wait_for_selector('#modal >> text=$2.21 each')
            ok('next scan of that can finds it straight away', 'RedB Ener 250ml' in page.inner_text('#modal'))
            page.click('#modal >> text=Cancel')
            page.evaluate("tabGot('99999999999')"); page.wait_for_selector('#tabFind'); page.fill('#tabFind','zzzz'); page.wait_for_selector('#tabHits >> text=Nothing found')
            page.evaluate("$('tabOther').open=true"); page.fill('#tabName','Mystery bar'); page.click('#tabAddBtn'); page.wait_for_timeout(1200)
            ok('"Not in the list?" still works (owner sets the price)', sql("select coalesce(unit_cost::text,'none') from staff_tab_entries where item_name='Mystery bar'")=='none')
            r=page.evaluate("""(async()=>{const a=await client.from('tab_barcode_links').select('*');const b=await client.from('tab_barcode_links').update({status:'confirmed'}).neq('id','00000000-0000-0000-0000-000000000000').select();
               const c=await client.rpc('storeops_tab_link_decide',{p_id:'00000000-0000-0000-0000-000000000000',p_ok:true});const d=await client.rpc('storeops_tab_add_linked',{p_scanned:'12345678901',p_item:'nope',p_qty:1});
               return {read:(a.data||[]).length,upd:(b.data||[]).length,dec:!!c.error,bad:!!d.error}})()""")
            ok("staff can't see or approve links, or pick a made-up item", r=={'read':0,'upd':0,'dec':True,'bad':True}, r)
            # --- tobacco + short UPC-E barcode (Player's "0 593713 5") ---
            page.evaluate("tabGot('05937135')"); page.wait_for_selector('#tabFind')
            ok('short UPC-E barcode is expanded to the full 12 digits', 'Barcode 059300000715' in page.inner_text('#modal'), page.inner_text('#modal')[:120])
            page.fill('#tabFind',"players smooth 25"); page.wait_for_selector('.tab-hit'); hits=page.inner_text('#tabHits')
            ok('tobacco shows up in the search as pack and carton with prices', "Player's Smooth KS 8x25 — pack" in hits and '— carton' in hits and '$15.00 each' in hits and '$120.00 each' in hits, hits)
            page.click('.tab-hit:has-text("Player\'s Smooth KS 8x25 — pack")'); page.click('#tabAddBtn'); page.wait_for_timeout(1500)
            ok('tobacco pack goes on the tab at carton cost ÷ 8', sql("select item_name||'|'||unit_cost from staff_tab_entries where barcode='059300000715'")=="Player's Smooth KS 8x25|15.0000")
            ok('tobacco link saved under the full barcode', sql("select item_barcode||'|'||item_name from tab_barcode_links where scanned='059300000715'")==f"tob:{PSM}:p|Player's Smooth KS 8x25")
            ctx.close()
            # --- owner ---
            ctx,page=new_page(b,port,errs); login(page,'owner@test'); page.wait_for_timeout(2500)
            page.evaluate("payTabItemsModal()"); page.wait_for_selector('text=Barcodes staff matched by name'); t=page.inner_text('#modal')
            ok('owner sees the staff match with who and the price', CAN in t and 'RedB Ener 250ml' in t and 'Pat' in t and '$2.21' in t, t[:400])
            ok('owner is told a tobacco match also joins the count list', 'also adds it to the count list' in t, t[:600])
            page.click(f'#modal .task:has-text("{CAN}") >> text=✓ Right'); page.wait_for_timeout(1500)
            ok('owner confirms the match', sql(f"select status from tab_barcode_links where scanned='{CAN}'")=='confirmed')
            page.evaluate("payTabItemsModal()"); page.wait_for_selector('text=059300000715')
            page.click('#modal .task:has-text("059300000715") >> text=✓ Right'); page.wait_for_timeout(1500)
            ok('confirmed tobacco match adds the barcode to the tobacco list', '059300000715' in sql("select string_agg(array_to_string(pack_upcs,','),'|') from smoke_products where name='Player''s Smooth KS 8x25'"))
            ok('…and the pack now prices from the tobacco list', sql("select source from storeops_tab_price('059300000715')")=='tobacco cost')
            ok('typing the short code also finds it (server side)', sql("select name from storeops_tab_price('05937135')")=="Player's Smooth KS 8x25")
            ok('confirmed match prices the scan', json.loads(sql(f"set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b'; select row_to_json(p) from storeops_tab_price('0{CAN}') p"))['unit_cost']==2.2125)
            # a wrong match from another staff member
            sql(f"insert into tab_barcode_links(scanned,scanned_key,item_barcode,status,suggested_by) select '777777777777','777777777777','060410013581','pending',id from profiles where email='kc@test'")
            sql("insert into staff_tab_entries(employee_id,store_id,barcode,item_name,qty,unit_cost,cost_source) select id,store_id,'777777777777','Dori Bold BBQ 65g FRIL',1,1.05,'pricebook cost · picked by name' from profiles where email='kc@test'")
            page.evaluate("payTabItemsModal()"); page.wait_for_selector('text=777777777777')
            page.click('#modal .task:has-text("777777777777") >> text=✗ Wrong'); page.wait_for_timeout(1500)
            ok('wrong match: link off and the tab line waits for a price', sql("select status from tab_barcode_links where scanned='777777777777'")=='wrong' and sql("select coalesce(unit_cost::text,'none') from staff_tab_entries where barcode='777777777777'")=='none')
            ok('a wrong match no longer prices the barcode', sql("select count(*) from storeops_tab_price('777777777777')")=='0')
            ok('the unpriced line shows under "Scanned but not in the pricebook"', 'Scanned but not in the pricebook' in page.inner_text('#modal') and 'Dori Bold BBQ' in page.inner_text('#modal'))
            # owner picking by name confirms at once
            page.evaluate("closeModal();go('tab')"); page.wait_for_selector('text=Scan an item')
            page.evaluate("tabGot('555555555555')"); page.wait_for_selector('#tabFind'); page.fill('#tabFind','doritos bbq'); page.wait_for_selector('.tab-hit')
            page.click('.tab-hit:has-text("Dori Bold BBQ")'); page.click('#tabAddBtn'); page.wait_for_timeout(1500)
            ok("owner's own pick is confirmed straight away", sql("select status from tab_barcode_links where scanned='555555555555'")=='confirmed')
            ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
