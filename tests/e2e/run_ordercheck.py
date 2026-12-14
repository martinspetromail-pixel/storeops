"""v44v: order vs delivery check — orders saved on CSV download, deliveries compared on receipt, credits to chase."""
import json
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
OWNER,PAT,KIM='00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c'
def main():
    mk=lambda name,code,ppc,cost: sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,supplier_packs_per_case,retail_units_per_pack,unit_cost) values('{KC}','{name}','beer_store','{code}',{ppc},1,{cost}) returning id").splitlines()[0]
    A=mk('Bud 6pk','101',2,30); B=mk('Coors 24pk','102',4,20); C=mk('Molson 12pk','103',2,25); D=mk('Corona 12pk','104',2,28)
    as_user=lambda uid,q: subprocess.run(PSQL[:-1]+['-c',f"set role authenticated; set request.jwt.claim.sub='{uid}'; {q}"],capture_output=True,text=True)
    port=54391
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); page.on('dialog',lambda d:d.accept()); login(page,'owner@test'); page.wait_for_timeout(2500); page.select_option('#storeSelect',KC); page.wait_for_timeout(1500)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1200)
            ok('owner sees the Order check button', page.is_visible('text=🔎 Order check'))
            mkord="(c)=>{const pl={stock:0,weekly:1,weeks:1};window.alcOrd={sup:'beer_store',days:0,basis:{label:''},groups:{beer_store:[['%s',3],['%s',2],['%s',1]].map(([id,n])=>({p:alcProd(id),pl,cases:n*c,suggested:n}))}};alcDownloadOrder('beer_store')}"%(A,B,D)
            with page.expect_download(): page.evaluate(mkord,1)
            page.wait_for_timeout(1500)
            with page.expect_download(): page.evaluate(mkord,1)
            page.wait_for_timeout(1500)
            ok('downloading the order CSV saves it (same day = one open order)', sql(f"select count(*)||':'||max(total_cases)||':'||max(est_cost) from alcohol_orders where store_id='{KC}' and status='open'")=='1:6:396.00', sql("select count(*)||':'||max(total_cases)||':'||max(est_cost) from alcohol_orders"))
            ctx.close()
            # staff receives the delivery: A billed 3 cases (6) but only 2 cases arrived; B fine; C not ordered and not billed; D ordered but not shipped
            ctx,page=new_page(b,port,errs); page.on('dialog',lambda d:d.accept()); login(page,'kc@test'); page.wait_for_timeout(2500)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1200)
            ok('staff do not see Order check', not page.is_visible('text=🔎 Order check'))
            page.evaluate(f"""()=>{{alcDeliveryStart();const d=window.alcDel;d.lines=[{{product_id:'{A}',cases:2,loose:0,doc:6,fromDoc:true}},{{product_id:'{B}',cases:2,loose:0,doc:8,fromDoc:true}},{{product_id:'{C}',cases:1,loose:0}}];
              d.unmatched=[{{label:'EMPTIES RETURN × 10',qty:10}}];d.skipped=[];d.pages=[{{file:{{name:'bol.pdf'}}}}];d.paths=['{KC}/delivery/abc.pdf'];d.sha='a'.repeat(64);$('adRef').value='BOL-77';alcDelDraw()}}""")
            page.click('#adGo'); page.wait_for_timeout(3000); t=page.inner_text('#toast')
            ok('staff receive works and is told items differ', 'BOL-77 received' in t and '3 items differ from the order' in t, t)
            chk=json.loads(sql("select row_to_json(c) from alcohol_delivery_checks c"))
            ok('check linked to the order, 3 differences, order marked received', chk['issues']==3 and chk['order_id'] and sql(f"select status from alcohol_orders where id='{chk['order_id']}'")=='received', {k:chk[k] for k in ['issues','order_id']})
            ok('owner is notified', sql(f"select count(*) from notifications where employee_id='{OWNER}' and notification_type='order_check' and body like '%BOL-77: 3 items differ from the order%'")=='1')
            r=page.evaluate("(async()=>{const a=await client.from('alcohol_delivery_checks').select('id');const b=await client.from('alcohol_orders').select('id');return [(a.data||[]).length,(b.data||[]).length]})()")
            ok('staff cannot read checks or orders', r==[0,0], r)
            r=as_user(KIM,f"select storeops_alcohol_record_check('{chk['import_id']}','[]')"); ok('a delivery cannot be checked twice', 'already checked' in r.stderr, r.stderr[:100])
            r=as_user(KIM,f"select storeops_alcohol_check_link('{chk['id']}',null)"); ok('staff cannot relink', 'Owner or team lead only' in r.stderr, r.stderr[:100])
            ctx.close()
            # owner reviews
            ctx,page=new_page(b,port,errs); page.on('dialog',lambda d:d.accept()); login(page,'owner@test'); page.wait_for_timeout(2500); page.select_option('#storeSelect',KC); page.wait_for_timeout(1500)
            page.evaluate("go('alcohol')"); page.wait_for_selector('text=Scan & count'); page.wait_for_timeout(1200)
            page.click('text=🔎 Order check'); page.wait_for_selector('text=Credits to chase'); page.wait_for_timeout(500); t=page.inner_text('#modal')
            ok('credits to chase: Bud 1 case, $60', '1 item billed but not received' in t and '$60.00' in t and 'Bud 6pk' in t, t[:500])
            ok('delivery listed with 3 differences', 'BOL-77' in t and '3 differ' in t)
            page.click('#modal >> text=View'); page.wait_for_selector('text=Compared with order'); t=page.inner_text('#modal'); page.screenshot(path='/tmp/ordercheck.png',full_page=True)
            ok('detail explains each difference', all(x in t for x in ['Billed but not received: 1 cs · credit $60.00','Short-shipped 1 cs (not billed; reorder)','Received 1 cs that was not ordered or billed','EMPTIES RETURN']), t[:900])
            ok('matching line has no warning', 'Coors 24pk' in t and t.count('⚠')==3, t.count('⚠'))
            page.click('#modal >> text=Credit received'); page.wait_for_timeout(1500)
            ok('credit marked received', json.loads(sql("select credits from alcohol_delivery_checks"))=={A:'credited'} and '✅ Credited' in page.inner_text('#modal'))
            page.click('#modal >> text=All deliveries'); page.wait_for_selector('text=Credits to chase'); page.wait_for_timeout(500)
            ok('credits list now empty', 'Nothing outstanding' in page.inner_text('#modal'))
            page.click('#modal >> text=View'); page.wait_for_selector('#ocOrder'); page.select_option('#ocOrder',''); page.wait_for_timeout(2000)
            ok('unlinking the order compares the document only (2 differences) and reopens the order', sql("select issues from alcohol_delivery_checks")=='2' and sql(f"select status from alcohol_orders where id='{chk['order_id']}'")=='open', sql("select issues from alcohol_delivery_checks"))
            page.select_option('#ocOrder',chk['order_id']); page.wait_for_timeout(2000)
            ok('relinking restores 3 differences', sql("select issues from alcohol_delivery_checks")=='3' and sql(f"select status from alcohol_orders where id='{chk['order_id']}'")=='received')
            page.click('#modal >> text=Mark checked'); page.wait_for_timeout(1200); ok('mark checked', sql("select resolved from alcohol_delivery_checks")=='t')
            page.evaluate("go('summary')"); page.wait_for_selector('#sumBody .card .section-title',timeout=30000); page.wait_for_timeout(4000); t=page.text_content('#sumBody')
            ok('weekly summary shows delivery checks', 'Delivery checks' in t and 'Kincardine' in t and 'checked last week' in t, t[t.find('Delivery checks'):][:200])
            ctx.close()
            # team lead with / without the invoices permission
            sql(f"update profiles set team_lead=true,lead_perms='{{payroll}}' where id='{KIM}'")
            r=as_user(KIM,"select count(*) from alcohol_delivery_checks"); ok('lead without invoices permission sees no checks', r.stdout.strip()=='0', r.stdout+r.stderr)
            sql(f"update profiles set lead_perms='{{payroll,invoices}}' where id='{KIM}'")
            r=as_user(KIM,"select count(*) from alcohol_delivery_checks"); ok('lead with invoices permission sees checks', r.stdout.strip()=='1', r.stdout+r.stderr)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:400])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
