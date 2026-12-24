"""v83: products that are new on a delivery are added to the store's alcohol list and received, by staff or the owner."""
import json
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
KIM='00000000-0000-0000-0000-00000000000c'
def main():
    mk=lambda st,name,code,ppc,u,x='true',upc='null': sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,supplier_packs_per_case,retail_units_per_pack,unit_cost,active,upc) values('{st}','{name}','beer_store','{code}',{ppc},{u},20,{x},{upc}) returning id").splitlines()[0]
    single=mk(KC,'Cowbell Hazy Days Ipa 473 ml Can','15116',24,1); mk(KC,'Creemore Lager 6X473 ml Can','541243',4,6)
    old=mk(KC,'Old Milwaukee 12X473 ml Can','77123',1,12,'false'); mk(PE,'Creemore Lager 12X473 ml Can','46001',1,12,'true',"'627005064129'")
    L=[('015116','COWBELL HAZY DAYS IPA, 473ML 473C CAN',24,'C01',1),('026060','COWBELL HAZY DAYS IPA, 473ML 6TC CAN',4,'C06',1),('046001','CREEMORE LAGER, 473ML 12TC CAN',1,'C12',1),('077123','OLD MILWAUKEE 473ML 12TC CAN',3,'C12',3),('','EMPTIES RETURN',10,None,None)]
    doc={'supplier':'beer_store','delivery_number':'BOL-81','lines':[{'lcbo_item':c,'description':d,'qty_delivered':q,'unit_code':u,'cases_shipped':n} for c,d,q,u,n in L],'warnings':[]}
    port=54381
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]; said=[]
        try:
            ctx,page=new_page(b,port,errs); page.on('dialog',lambda d:(said.append(d.message),d.accept())); login(page,'kc@test'); page.wait_for_timeout(2500)
            page.set_viewport_size({'width':390,'height':844})
            def opened(d):
                page.evaluate("closeModal();go('alcohol')"); page.wait_for_selector('text=Receive delivery'); page.wait_for_timeout(1500); page.click('text=Receive delivery'); page.wait_for_selector('#adFile')
                page.evaluate(f"alcDelApplyDoc({json.dumps(d)})"); page.wait_for_timeout(300)
            opened(doc); m=page.inner_text('#modal')
            ok('1 matched, 3 new, 1 needs a product', all(x in m for x in ['1 matched','3 new','1 need a product']), m[:500])
            ok('names, packs and case sizes filled in', [page.input_value('#adnN0'),page.input_value('#adnQ0'),page.input_value('#adnC0'),page.input_value('#adnU0')]==['Cowbell Hazy Days IPA 6X473 ml Can','4','4','6'] and [page.input_value('#adnN1'),page.input_value('#adnC1'),page.input_value('#adnU1')]==['Creemore Lager 12X473 ml Can','1','12'], page.input_value('#adnN0'))
            ok('empties are not offered as a new product', 'Not matched: EMPTIES RETURN' in m and page.query_selector('#adnN3') is None)
            ok('new-product cards fit the phone', page.evaluate("[...document.querySelectorAll('#adLines .card')].every(c=>c.scrollWidth<=c.clientWidth+1&&c.getBoundingClientRect().right<=innerWidth)"))
            page.locator('#adnN0').scroll_into_view_if_needed(); page.screenshot(path='/tmp/delnew.png')
            page.fill('#adnQ0',''); page.evaluate("()=>{Object.assign(window.alcDel,{pages:[{file:{name:'bol.pdf'}}],paths:['x/delivery/abc.pdf'],sha:'b'.repeat(64)})}")
            page.click('#adGo'); page.wait_for_timeout(300); ok('a blank quantity is asked for', 'packs received' in page.inner_text('#toast').lower() and sql("select count(*) from alcohol_imports")=='0')
            page.fill('#adnQ0','4')
            # first try fails after the products are saved: nothing is added twice on the retry
            page.evaluate("()=>{const o=client.rpc.bind(client);let n=0;client.rpc=(f,a)=>f==='storeops_alcohol_apply_import'&&!n++?Promise.resolve({data:null,error:{message:'network'}}):o(f,a)}")
            page.click('#adGo'); page.wait_for_timeout(2000); ok('failed save shows the error', 'network' in page.inner_text('#adMsg'))
            page.click('#adGo'); page.wait_for_timeout(2500)
            ok('confirm lists the new products', any('New products to add' in x and 'Creemore Lager 12X473' in x for x in said), said)
            st=lambda n: sql(f"select p.supplier_code||':'||p.active||':'||count(distinct p.id)||':'||sum(e.quantity_packs)::int||':'||count(*) filter (where event_type='opening') from alcohol_products p join alcohol_stock_events e on e.product_id=p.id where p.store_id='{KC}' and p.name='{n}' group by p.supplier_code,p.active")
            ok('Hazy Days 6-pack added with 4 in stock', st('Cowbell Hazy Days IPA 6X473 ml Can')=='26060:true:1:4:1', st('Cowbell Hazy Days IPA 6X473 ml Can'))
            ok('Creemore 12-pack added with 1 in stock', st('Creemore Lager 12X473 ml Can')=='46001:true:1:1:1', st('Creemore Lager 12X473 ml Can'))
            ok("other store's UPC and cost carried over", sql(f"select upc||':'||unit_cost::int from alcohol_products where store_id='{KC}' and supplier_code='46001'")=='627005064129:20')
            ok('inactive product switched back on, not duplicated', sql(f"select count(*)||':'||bool_and(active) from alcohol_products where store_id='{KC}' and supplier_code='77123'")=='1:true' and sql(f"select sum(quantity_packs)::int from alcohol_stock_events where product_id='{old}'")=='3')
            ok('single can untouched by the 6-pack', sql(f"select sum(quantity_packs)::int from alcohol_stock_events where product_id='{single}'")=='24')
            ok('counts as counted stock in the app', page.evaluate("(()=>{const p=ALC.products.find(x=>x.supplier_code==='26060');return JSON.stringify(alcStock(p.id))})()")=='{"stock":4,"counted":true}')
            opened({**doc,'delivery_number':'BOL-82'}); ok('next delivery matches them', '4 matched' in page.inner_text('#modal') and ' new' not in page.inner_text('#adMsg'), page.inner_text('#adMsg'))
            # pickup slip: its item number is remembered, not saved as the supplier code; a near match is pointed out
            opened({'supplier':'lcbo','delivery_number':'P-9','lines':[{'lcbo_item':'1099','description':'CREEMORE SPRINGS LAGER 473ML 6TC CAN','qty_delivered':4,'order_qty':4}],'warnings':[]})
            ok('similar product is pointed out', 'Similar to one you have: Creemore Lager 6X473' in page.inner_text('#adLines'), page.inner_text('#adLines'))
            page.click("text=It's this one"); page.wait_for_timeout(300); ok('picking it matches the line', page.evaluate("window.alcDel.unmatched.length+':'+window.alcDel.lines.length")=='0:1')
            call=lambda store,name,alias: subprocess.run(PSQL[:-1]+['-c',f"set role authenticated; set request.jwt.claim.sub='{KIM}'; select storeops_alcohol_delivery_product('{store}','lcbo','{name}','5550001',{alias},6,4)"],capture_output=True,text=True)
            call(KC,'Test Brew 6X473 ml Can','true'); ok('pickup slip number saved as a remembered match', sql("select coalesce(p.supplier_code,'-')||':'||a.alias_key from alcohol_products p join alcohol_product_aliases a on a.product_id=p.id where p.name='Test Brew 6X473 ml Can'")=='-:5550001')
            r=call(PE,'Nope 6X473 ml Can','false'); ok('staff cannot add to the other store', 'Not allowed' in r.stderr, r.stderr[:200])
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e and 'status of 502' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
