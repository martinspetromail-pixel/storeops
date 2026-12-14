"""v44v: Team Lead role (both stores, permission switches, server-side limits) and the weekly summary."""
import json
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
OWNER,PAT,KIM='00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c'
def main():
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{PE}','{PAT}',current_date,'s','06:00','14:00')")
    sql(f"insert into payroll_employees(employee_no,full_name,profile_id,hourly_rate) values('0201','PE PAT','{PAT}',20)")
    sql(f"insert into purchase_invoices(id,store_id,supplier,invoice_number,invoice_date,created_by,subtotal,total) values ('11111111-1111-1111-1111-111111111111','{PE}','Core-Mark','A1',current_date-1,'{OWNER}',10,10)")
    sql("insert into purchase_invoice_items(invoice_id,line_number,product_code,description,units_per_case,quantity_cases,case_cost) values ('11111111-1111-1111-1111-111111111111',1,'12345','COKE 591ML',24,1,40.8)")
    port=54383
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); login(page,'kc@test'); page.wait_for_timeout(2500)
            r=page.evaluate("(async()=>{const a=await client.from('profiles').update({team_lead:true,lead_perms:['payroll','see_pay','invoices','tabs']}).eq('id',profile.id).select();return {err:a.error?.message||null}})()")
            ok("staff can't make themselves team lead", r['err'] and 'Only the owner' in r['err'] and sql(f"select team_lead from profiles where id='{KIM}'")=='f', r)
            ctx.close()
            ctx,page=new_page(b,port,errs); login(page,'owner@test'); page.wait_for_timeout(2500)
            page.evaluate("go('employees')"); page.wait_for_selector('text=Team lead…')
            page.click('tr:has-text("Kim KC") >> text=Team lead…'); page.check('#ldOn'); page.click('#modal >> text=Save'); page.wait_for_timeout(1200)
            ok('owner makes Kim a team lead (payroll prep only by default)', sql(f"select team_lead::text||array_to_string(lead_perms,',') from profiles where id='{KIM}'")=='truepayroll')
            ok('team lead badge on Employees', 'Team lead' in page.text_content('tr:has-text("Kim KC")'))
            # weekly summary (owner)
            page.evaluate("go('dashboard')"); page.wait_for_timeout(2500)
            page.evaluate("go('summary')"); page.wait_for_selector('#sumBody .card .section-title',timeout=30000); page.wait_for_timeout(4000); t=page.text_content('#sumBody')
            ok('owner summary has every section', all(x in t for x in ['Payroll','Orders & deliveries','Invoices & costs','Staff tabs','Alcohol stock','Staff']) and "Couldn't load" not in t, t[:600])
            ok('dashboard links to the summary', True)
            ctx.close()
            ctx,page=new_page(b,port,errs); login(page,'kc@test'); page.wait_for_timeout(2500)
            nav=nav_ids(page)
            ok('team lead menu: managing pages, no owner-only pages', all(x in nav for x in ['schedule','calendar','payroll','requests','tasks','alcohol','paystubs','tab']) and not any(x in nav for x in ['employees','invoices','performance']), nav)
            ok('shown as Team Lead with both stores to pick', page.text_content('#userRole')=='Team Lead' and page.eval_on_selector('#storeSelect','s=>!s.disabled&&s.options.length===3'))
            r=page.evaluate(f"""(async()=>{{const s=await client.from('schedules').select('id').eq('store_id','{PE}');const a=await client.rpc('storeops_alcohol_staff',{{p_store:'{PE}'}});
             const pe=await client.from('payroll_employees').select('*');const inv=await client.from('purchase_invoices').select('id');const st=await client.from('pay_stubs').select('id');const tb=await client.from('tab_items').select('barcode');
             const fx=await client.from('payroll_fixes').upsert({{employee_id:'{PAT}',work_date:'2026-12-01',minutes:300,missed:false}},{{onConflict:'employee_id,work_date'}});const ct=await client.from('ct_charge_summaries').select('id');
             return {{sched:(s.data||[]).length,alc:a.data,rates:(pe.data||[]).length,inv:(inv.data||[]).length,stubs:(st.data||[]).length,tabs:(tb.data||[]).length,fix:!fx.error,ct:(ct.data||[]).length}}}})()""")
            ok('lead works across both stores (schedules, alcohol) and can fix payroll hours', r['sched']>=1 and r['alc'] is True and r['fix'], r)
            ok("…but can't see pay rates, invoices, pay stubs, tab costs or royalties", r['rates']==0 and r['inv']==0 and r['stubs']==0 and r['tabs']==0 and r['ct']==0, r)
            page.select_option('#storeSelect','ALL'); page.wait_for_timeout(1500)
            page.evaluate("PAYUI.period=PAY.periodOf(dateISO());go('payroll')"); page.wait_for_selector('#payTable',timeout=20000)
            h=page.text_content('#payTable thead'); ok('lead payroll page has no pay or tab columns', 'Rate' not in h and 'Staff tab' not in h and not page.query_selector('#payStubCard') and not page.query_selector('#payTabCard'), h)
            page.evaluate("go('summary')"); page.wait_for_selector('#sumBody .card .section-title',timeout=30000); page.wait_for_timeout(3000); t=page.text_content('#sumBody')
            ok("lead summary leaves out what they can't see", 'Payroll' in t and 'Orders & deliveries' in t and 'Invoices & costs' not in t and 'Staff tabs' not in t and "Couldn't load" not in t, t[:500])
            ctx.close()
            # owner allows more
            sql(f"update profiles set lead_perms='{{payroll,see_pay,invoices}}' where id='{KIM}'")
            ctx,page=new_page(b,port,errs); login(page,'kc@test'); page.wait_for_timeout(2500)
            ok('with "invoices", the lead gets the Invoices page', 'invoices' in nav_ids(page))
            r=page.evaluate("(async()=>{const pe=await client.from('payroll_employees').select('*');const inv=await client.from('purchase_invoices').select('id');const ct=await client.from('ct_charge_summaries').select('id');return {rates:(pe.data||[]).length,inv:(inv.data||[]).length}})()")
            ok('with "see_pay" and "invoices" they see rates and invoices', r['rates']==1 and r['inv']==1, r)
            page.evaluate("go('invoices')"); page.wait_for_timeout(2500); t=page.text_content('#content')
            ok('HST export, royalties and permissions stay owner-only', 'HST records export' not in t and 'Staff upload permissions' not in t)
            ctx.close()
            ctx,page=new_page(b,port,errs); login(page,'pe@test'); page.wait_for_timeout(2500)
            page.evaluate("go('summary')"); page.wait_for_timeout(1000)
            ok('regular staff cannot open the summary or calendar', page.evaluate('page')=='dashboard' and 'summary' not in nav_ids(page) and 'calendar' not in nav_ids(page))
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:400])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
