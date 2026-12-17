"""v67: Receive delivery works without typing the delivery number (blank = the document's fingerprint; the same document
still can't be received twice). A lapsed login says "signed out" and shows the sign-in screen instead of failing with a
row-level security error; the Sign out button only signs out this device."""
import json
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
def main():
    pid=sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,supplier_packs_per_case,retail_units_per_pack,unit_cost) values('{PE}','Coors Light 24X355 ml Can','beer_store','77001',1,1,40) returning id").splitlines()[0]
    doc={'supplier':'beer_store','delivery_number':None,'lines':[{'item_code':'77001','description':'COORS LIGHT 355ML 24C CAN','qty_delivered':3}],'warnings':[]}
    port=54397
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); page.on('dialog',lambda d:d.accept()); login(page,'owner@test'); page.wait_for_timeout(2500); page.select_option('#storeSelect',PE); page.wait_for_timeout(1500)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Receive delivery'); page.wait_for_timeout(1500)
            page.click('text=Receive delivery'); page.wait_for_selector('#adFile')
            ok('number is marked optional', '(optional)' in page.inner_text('#modal') and page.get_attribute('#adRef','placeholder')=='Read from the document')
            page.set_input_files('#adFile','/home/claude/tests/e2e/upc.png'); page.wait_for_function("()=>/read it automatically|Read \\d+ lines/.test(document.getElementById('adMsg').innerText)",timeout=20000)
            ok('photo uploads (no security error)', 'row-level' not in page.inner_text('#adMsg'), page.inner_text('#adMsg'))
            page.evaluate(f"alcDelApplyDoc({json.dumps(doc)})"); page.wait_for_timeout(500)
            ok('line read from the document', page.evaluate("window.alcDel.lines.length")==1, page.inner_text('#adMsg'))
            ok('number left blank', page.input_value('#adRef')=='')
            page.click('#adGo'); page.wait_for_timeout(2500)
            sha=page.evaluate("window.alcDel.sha")
            ref=sql(f"select doc_ref from alcohol_imports where store_id='{PE}' and kind='beer_store' order by created_at desc limit 1")
            ok('received without a number: saved as the document fingerprint', ref=='DOC-'+sha[:8].upper(), [ref,sha])
            ok('stock received', sql(f"select coalesce(sum(quantity_packs),0)::int from alcohol_stock_events where product_id='{pid}' and event_type='receipt'")=='3')
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Receive delivery'); page.wait_for_timeout(1500); page.click('text=Receive delivery'); page.wait_for_selector('#adFile')
            page.set_input_files('#adFile','/home/claude/tests/e2e/upc.png'); page.wait_for_timeout(1500)
            ok('same document again is blocked', 'already received' in page.inner_text('#adMsg'), page.inner_text('#adMsg'))
            # a refused upload while signed out explains itself
            page.evaluate("""()=>{window._gs=client.auth.getSession.bind(client.auth);client.auth.getSession=async()=>({data:{session:null}});
              window._sf=client.storage.from.bind(client.storage);client.storage.from=()=>({upload:async()=>({error:{message:'new row violates row-level security policy'}})})}""")
            m=page.evaluate("alcUploadDoc('delivery','f'.repeat(64),new File(['x'],'a.jpg')).then(()=>'ok',e=>e.message)")
            ok('upload refused while signed out says to sign back in', 'signed out' in m and 'row-level' not in m, m)
            page.evaluate("()=>{client.auth.getSession=window._gs;client.storage.from=window._sf}")
            # login lapses (renewal refused) -> sign-in screen with a message
            page.evaluate("closeModal()"); page.evaluate("client.auth.signOut({scope:'local'})"); page.wait_for_selector('#loginError:not(.hidden)',timeout=10000)
            ok('lapsed login shows the sign-in screen with a message', 'signed out on this device' in page.inner_text('#loginError') and not page.is_visible('#app'), page.inner_text('#loginError'))
            # normal Sign out: no message
            login(page,'owner@test'); page.wait_for_timeout(2500); page.evaluate("signOut()"); page.wait_for_selector('#loginForm',timeout=10000); page.wait_for_timeout(1500)
            ok('Sign out button shows no "signed out" warning', not page.is_visible('#loginError'))
            src=open('/home/claude/build/app/index.html').read()
            ok('Sign out only signs out this device', "client.auth.signOut({scope:'local'})" in src)
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e and 'status of 502' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
