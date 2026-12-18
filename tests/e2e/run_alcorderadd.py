"""Alcohol order → + Add product: search as you type, see matches (this supplier only), tap one to add a case."""
import json
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
def main():
    mk=lambda name,sup,code,ppc: sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,supplier_packs_per_case,retail_units_per_pack,unit_cost) values('{KC}','{name}','{sup}','{code}',{ppc},1,20) returning id").splitlines()[0]
    A=mk('Coors Light 24x355 ml Can','beer_store','201',1); B=mk('Coors Light 12x355 ml Can','beer_store','202',2); C=mk('Coors Banquet 6x355 ml Can','beer_store','203',4)
    D=mk('Bud Light 24x355 ml Can','beer_store','204',1); T=mk('Busch Lager 12X473 ml Can','beer_store','205',1); E=mk('Coors Light Lime 6x355 ml Can','lcbo','99901',4)
    port=54393
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); login(page,'owner@test'); page.wait_for_timeout(2500); page.select_option('#storeSelect',KC); page.wait_for_timeout(1500)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1500)
            page.evaluate(f"(()=>{{const pl={{stock:0,weekly:1,weeks:1}};window.alcOrd={{sup:'beer_store',days:14,basis:{{label:''}},groups:{{beer_store:[{{p:alcProd('{D}'),pl,cases:2,suggested:2}}]}}}};alcOrderDraw()}})()")
            page.wait_for_selector('#modal >> text=+ Add product'); page.click('#modal >> text=+ Add product'); page.wait_for_selector('#aoaQ')
            ok('add opens a search box, not a pop-up prompt', page.is_visible('#aoaQ') and 'Type at least 2 letters' in page.inner_text('#aoaHits'))
            page.fill('#aoaQ','coors light'); page.wait_for_timeout(600); t=page.inner_text('#aoaHits')
            ok('shows every match to choose from', 'Coors Light 24x355' in t and 'Coors Light 12x355' in t and 'Banquet' not in t, t)
            ok('only this supplier (LCBO Coors Light Lime not listed)', 'Lime' not in t)
            ok('nothing added just by searching', page.evaluate("window.alcOrd.groups.beer_store.length")==1)
            page.click('#aoaHits button:has-text("Coors Light 12x355")'); page.wait_for_timeout(400)
            ok('tapping one adds 1 case of that product', page.evaluate(f"window.alcOrd.groups.beer_store.find(l=>l.p.id==='{B}').cases")==1)
            ok('the list stays open and shows it is on the order', 'on this order: 1 case' in page.inner_text('#aoaHits button:has-text("Coors Light 12x355")'))
            page.click('#aoaHits button:has-text("Coors Light 12x355")'); page.wait_for_timeout(300)
            ok('tap again: 2 cases', page.evaluate(f"window.alcOrd.groups.beer_store.find(l=>l.p.id==='{B}').cases")==2)
            page.fill('#aoaQ','bud'); page.wait_for_timeout(600)
            ok('a product already on the order shows its cases', 'on this order: 2 cases' in page.inner_text('#aoaHits'))
            page.fill('#aoaQ','203'); page.wait_for_timeout(600)
            ok('search by supplier code', 'Coors Banquet' in page.inner_text('#aoaHits'))
            page.fill('#aoaQ','zzzz'); page.wait_for_timeout(600)
            ok('no match says so', 'No The Beer Store product matches' in page.inner_text('#aoaHits') or 'No ' in page.inner_text('#aoaHits'), page.inner_text('#aoaHits'))
            page.click('#modal >> text=Back to the order'); page.wait_for_timeout(400); m=page.inner_text('#modal')
            ok('back to the order with the added line', 'Coors Light 12x355' in m and '+ Add product' in m, m[:300])
            # ---- generate: review CSV + Beer Store upload file ----
            page.evaluate(f"(()=>{{const pl={{stock:0,weekly:1,weeks:1}};const g=window.alcOrd.groups.beer_store;g.push({{p:{{...alcProd('{B}'),id:'dup1',name:'Coors Light 12x355 ml Can (single cans)'}},pl,cases:3,suggested:0}},{{p:{{...alcProd('{D}'),id:'nc1',name:'No Code Lager 6x473 ml Can',supplier_code:null}},pl,cases:1,suggested:0}});alcOrderDraw()}})()")
            page.wait_for_selector('#modal >> text=Download CSV + upload file')
            with page.expect_download() as d1: page.click('#modal >> text=Download CSV + upload file')
            with page.expect_download(timeout=10000) as d2: pass
            f1,f2=d1.value,d2.value
            ok('review CSV still downloads as before', f1.suggested_filename.startswith('alcohol_order_') and 'Order Cases' in open(f1.path(),encoding='utf-8-sig').read())
            raw=open(f2.path(),'rb').read()
            ok('upload file is exactly the Beer Store template format', raw==b'sku,qty\n204,2\n202,5', raw)
            ok('upload file name', f2.suggested_filename.startswith('beer_store_upload_Kincardine_') and f2.suggested_filename.endswith('.csv'), f2.suggested_filename)
            page.wait_for_timeout(500); t=page.inner_text('body')
            ok('tells you about the merged code and the line with no code', 'code 202 was on two lines' in t and 'No Code Lager' in t, t[-400:])
            with page.expect_download() as d3: page.click('#modal >> text=Upload file only')
            ok('upload file only button gives the same file', open(d3.value.path(),'rb').read()==raw)
            # ---- 48-case minimum: 12-pack cases count as half ----
            page.evaluate(f"(()=>{{const g=window.alcOrd.groups.beer_store;g.length=0;g.push({{p:alcProd('{D}'),pl:{{stock:0,weekly:5,weeks:1}},cases:10,suggested:10}},{{p:alcProd('{T}'),pl:{{stock:0,weekly:5,weeks:1}},cases:7,suggested:7}});alcOrderDraw()}})()")
            page.wait_for_selector('#modal >> text=of 48 cases'); m=page.inner_text('#modal')
            ok('10 × 24-pack + 7 × 12-pack = 13½ toward 48', '13½ of 48 cases' in m and '12-packs count as ½' in m and '34½ short' in m, m[:600])
            ok('12-pack line marked', 'counts ½ to the minimum' in page.inner_text("#modal tr:has-text('Busch Lager 12X473')") and 'counts ½' not in page.inner_text("#modal tr:has-text('Bud Light 24x355')"))
            ok('total line shows real cases and the minimum count', '17 cases (13½ toward the minimum)' in m, m[-400:])
            page.click('#modal >> text=Top up to 48'); page.wait_for_timeout(400)
            eqv=page.evaluate("alcBsTotal(window.alcOrd.groups.beer_store)")
            ok('top up reaches 48 case equivalents (not 48 boxes)', 48<=eqv<48.6, eqv)
            ok('then shows the minimum is met', 'meets the 48-case minimum' in page.inner_text('#modal'))
            # ---- LCBO: review CSV + LCBO upload file (same sku,qty template, sku = LCBO #) ----
            page.evaluate(f"(()=>{{const pl={{stock:0,weekly:1,weeks:1}};window.alcOrd={{sup:'lcbo',days:14,basis:{{label:''}},groups:{{lcbo:[{{p:alcProd('{E}'),pl,cases:3,suggested:3}},{{p:{{...alcProd('{E}'),id:'l2',name:'Wine Two 750 ml'}},pl,cases:2,suggested:0}},{{p:{{...alcProd('{E}'),id:'l3',name:'Red Wine 750 ml',supplier_code:'12345'}},pl,cases:4,suggested:0}},{{p:{{...alcProd('{E}'),id:'l4',name:'No Number Wine',supplier_code:''}},pl,cases:1,suggested:0}}]}}}};alcOrderDraw()}})()")
            page.wait_for_selector('#modal >> text=Download CSV + upload file')
            ok('LCBO also has the upload-file-only button', page.is_visible('#modal >> text=Upload file only'))
            with page.expect_download() as d1: page.click('#modal >> text=Download CSV + upload file')
            with page.expect_download(timeout=10000) as d2: pass
            f1,f2=d1.value,d2.value
            ok('LCBO review CSV still downloads with the delivery charge', f1.suggested_filename.startswith('alcohol_order_') and 'LCBO delivery charge' in open(f1.path(),encoding='utf-8-sig').read())
            raw=open(f2.path(),'rb').read()
            ok('LCBO upload file is exactly the LCBO template format', raw==b'sku,qty\n99901,5\n12345,4', raw)
            ok('LCBO upload file name', f2.suggested_filename.startswith('lcbo_upload_Kincardine_') and f2.suggested_filename.endswith('.csv'), f2.suggested_filename)
            page.wait_for_timeout(500); t=page.inner_text('body')
            ok('LCBO: tells you about the merged number and the line with no LCBO #', 'code 99901 was on two lines' in t and 'no LCBO #' in t and 'No Number Wine' in t, t[-400:])
            with page.expect_download() as d3: page.click('#modal >> text=Upload file only')
            ok('LCBO upload file only button gives the same file', open(d3.value.path(),'rb').read()==raw)
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
