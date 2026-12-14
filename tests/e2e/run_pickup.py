"""LCBO Grocery & Convenience pickup slip (Dec 13 Port Elgin): lines match by description when the LCBO item # isn't known,
PICKUP QTY is what's received, lines with 0 picked up are listed but add nothing, short pickups warn; name matches are
remembered (LCBO # → product) when confirmed; Choose product is a search list."""
import json
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
def main():
    mk=lambda name,code,ppc: sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,supplier_packs_per_case,retail_units_per_pack,unit_cost) values('{PE}','{name}','beer_store','{code}',{ppc},1,20) returning id").splitlines()[0]
    P={n:mk(n,c,k) for n,c,k in [('Michelob Ultra 6X473 ml Can','496968',4),('Michelob Ultra 12X473 ml Can','36306',1),('Labatt Blue 12X473 ml Can','228486',1),('Labatt Blue 6X473 ml Can','15258',4),('Labatt Blue Light 12X473 ml Can','228490',1),
        ('Busch Light 6X473 ml Can','15253',4),('Busch Light 12X473 ml Can','41586',1),('Busch Light Apple 12X473 ml Can','41590',1),('Labatt Maximum Ice 473 ml Can','691683',24),('Busch Bullet 4X222 ml Can','40771',6)]}
    L=[['1030038','MICHELOB ULTRA 473ML 6TC CAN',8,8],['1030042','MICHELOB ULTRA 473ML 12TC CAN',6,6],['1033038','BLUE 473ML 6TC CAN',0,4],['1033042','BLUE 473ML 12TC CAN',1,1],['1039004','MAXIMUM ICE 473ML 473C CAN',0,24],
       ['1046038','BUSCH LIGHT 473ML 6TC CAN',12,16],['1046042','BUSCH LIGHT, 473ML 12TC CAN',5,5],['3788486','BUSCH BULLET 222ML 4IC CAN 15CV/LAY',6,6],['9999001','STELLA ARTOIS 330ML 6TB BTL',4,4]]
    doc={'supplier':'lcbo','delivery_number':'P-55120','lines':[{'lcbo_item':c,'description':d,'qty_delivered':q,'order_qty':o} for c,d,q,o in L],'warnings':[]}
    port=54395
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); page.on('dialog',lambda d:d.accept()); login(page,'owner@test'); page.wait_for_timeout(2500); page.select_option('#storeSelect',PE); page.wait_for_timeout(1500)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Receive delivery'); page.wait_for_timeout(1500)
            page.click('text=Receive delivery'); page.wait_for_selector('#adFile')
            page.set_input_files('#adFile','/home/claude/tests/e2e/upc.png'); page.wait_for_function("()=>/read it automatically/.test(document.getElementById('adMsg').innerText)",timeout=20000)
            page.evaluate(f"alcDelApplyDoc({json.dumps(doc)})"); page.wait_for_timeout(500); m=page.inner_text('#modal')
            ok('reads the slip: 6 matched by description, 1 needs a product, 2 not picked up', '6 matched' in m and '1 need a product' in m and '2 not picked up' in m, m[:500])
            ok('lines with 0 picked up are listed and add nothing', 'Ordered but not picked up' in m and 'BLUE 473ML 6TC CAN — ordered 4, none picked up' in m and 'MAXIMUM ICE' in m and page.evaluate("window.alcDel.lines.some(l=>l.product_id==='"+P['Labatt Blue 6X473 ml Can']+"')")==False)
            g=page.evaluate("window.alcDel.lines.map(l=>[alcProd(l.product_id).name,Number(l.cases),Number(l.loose),(l.warn||[]).join(';'),l.manualCode,l.code])")
            gd={x[0]:x for x in g}
            ok('Michelob 6TC: 8 packs = 2 cases of 4', gd['Michelob Ultra 6X473 ml Can'][1:3]==[2,0], g)
            ok('"BLUE 12TC" is Labatt Blue, not Blue Light', 'Labatt Blue 12X473 ml Can' in gd and 'Labatt Blue Light 12X473 ml Can' not in gd)
            ok('"BUSCH LIGHT 12TC" is Busch Light, not Busch Light Apple', gd['Busch Light 12X473 ml Can'][1]==5 and 'Busch Light Apple 12X473 ml Can' not in gd)
            ok('short pickup warns: Busch Light 6TC ordered 16, picked up 12 = 3 cases', gd['Busch Light 6X473 ml Can'][1:4]==[3,0,'ordered 16, picked up 12'], gd['Busch Light 6X473 ml Can'])
            ok('Busch Bullet 4IC: 6 packs = 1 case', gd['Busch Bullet 4X222 ml Can'][1]==1)
            ok('name matches will be remembered by LCBO item #', gd['Michelob Ultra 12X473 ml Can'][4] is True and gd['Michelob Ultra 12X473 ml Can'][5]=='1030042')
            ok('delivery number filled in', page.input_value('#adRef')=='P-55120')
            # choose product for the unmatched Stella: a search list, not a prompt
            sp=mk('Stella Artois 6X330 ml Bottle','14555',4)
            page.evaluate("ALC.products.push({id:'"+sp+"',name:'Stella Artois 6X330 ml Bottle',supplier:'beer_store',supplier_code:'14555',supplier_packs_per_case:4,retail_units_per_pack:1,active:true})")
            page.click('#modal >> text=Choose product'); page.wait_for_selector('#admQ')
            ok('Choose product opens a search box pre-filled from the description', page.input_value('#admQ')=='stella artois' and 'Stella Artois 6X330' in page.inner_text('#admHits'), [page.input_value('#admQ'),page.inner_text('#admHits')[:200]])
            page.click('#admHits button:has-text("Stella Artois")'); page.wait_for_timeout(400)
            ok('picked: back on the delivery with the line added', page.evaluate("window.alcDel.unmatched.length")==0 and page.evaluate("window.alcDel.lines.some(l=>l.product_id==='"+sp+"')"))
            page.click('#adGo'); page.wait_for_timeout(2500)
            st=lambda n: sql(f"select coalesce(sum(quantity_packs),0)::int from alcohol_stock_events where product_id='{P[n]}' and event_type='receipt'")
            ok('stock received in packs (Michelob 6TC +8, Busch Light 6TC +12, Labatt Blue 6TC +0)', st('Michelob Ultra 6X473 ml Can')=='8' and st('Busch Light 6X473 ml Can')=='12' and st('Labatt Blue 6X473 ml Can')=='0', [st('Michelob Ultra 6X473 ml Can'),st('Busch Light 6X473 ml Can')])
            al=sql(f"select string_agg(alias_key,',' order by alias_key) from alcohol_product_aliases where store_id='{PE}'")
            ok('LCBO item numbers remembered for next time', all(k in (al or '') for k in ['1030038','1030042','1046038','3788486','9999001']), al)
            # next slip: same item numbers now match by code
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Receive delivery'); page.wait_for_timeout(1500); page.click('text=Receive delivery'); page.wait_for_selector('#adFile')
            page.evaluate(f"alcDelApplyDoc({json.dumps({'supplier':'lcbo','delivery_number':'P-55121','lines':[{'lcbo_item':'1030042','description':'MICH ULT 12TC','qty_delivered':3,'order_qty':3}],'warnings':[]})})"); page.wait_for_timeout(400)
            ok('next time the remembered LCBO # matches even if the description differs', page.evaluate("window.alcDel.lines.map(l=>alcProd(l.product_id).name)")==['Michelob Ultra 12X473 ml Can'])
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e and 'status of 502' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
