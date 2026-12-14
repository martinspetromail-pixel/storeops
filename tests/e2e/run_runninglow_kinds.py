"""Running Low takes supplies, products and customer requests (v44zi)."""
import os
exec(open('run_e2e.py').read().split('\ndef main():')[0])
def main():
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54397); errs=[]
        try:
            ctx,page=new_page(b,54397,errs); login(page,'kc@test'); page.wait_for_timeout(1200)
            page.evaluate("go('supplies')"); page.wait_for_selector('.sup-kind button',timeout=10000)
            ok('three kinds offered', page.locator('.sup-kind button').count()==3 and 'Customer request' in page.inner_text('.sup-kind'))
            page.click(".sup-kind button[data-k='request']")
            ok('customer request asks what the customer wanted, hides low/out', 'customer ask' in page.inner_text('#supItemLabel') and not page.is_visible('#supUrg'))
            page.fill('#supItem','Oat milk'); page.fill('#supNote','asked twice this week'); page.click('button:text-is("Report it")'); page.wait_for_timeout(1200)
            page.click(".sup-kind button[data-k='product']"); page.fill('#supItem','Red Bull 473ml'); page.click('#supOut'); page.click('button:text-is("Report it")'); page.wait_for_timeout(1200)
            page.click(".sup-kind button[data-k='supply']"); page.fill('#supItem','Large bags'); page.click('button:text-is("Report it")'); page.wait_for_timeout(1200)
            got=sql("select string_agg(item||':'||kind||':'||urgency,', ' order by item) from supply_reports")
            ok('saved with their kinds', got=='Large bags:supply:low, Oat milk:request:low, Red Bull 473ml:product:out', got)
            ok('owner told about the customer request', sql("select count(*) from notifications where title='Customer request: Oat milk'")!='0')
            ctx.close()
            ctx,page=new_page(b,54397,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate("go('supplies')"); page.wait_for_selector('.sup-row'); page.wait_for_timeout(500)
            t=page.inner_text('#supOpen')
            ok('owner list labels each kind', 'Customer request' in t and 'Product' in t and 'Oat milk' in t, t[:300])
            ok('title covers requests', 'requests' in page.inner_text('h1'))
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
            ctx.close()
            # before the database change: page still works, no kinds offered
            sql("alter table supply_reports drop constraint supply_reports_kind_check; alter table supply_reports drop column kind")
            old=open('/home/claude/build/database/storeops_v44z_supply_reports.sql').read()
            fn=old[old.index('create or replace function public.storeops_supply_notify()'):old.index('do $$ begin\n if not exists(select 1 from pg_trigger where tgname=\'supply_reports_notify\')')]
            open('/tmp/oldfn.sql','w').write(fn); import subprocess; subprocess.run(['psql','-h','/tmp/pg','-p','5499','-U','postgres','-d','e2e','-qf','/tmp/oldfn.sql'],check=True)
            ctx,page=new_page(b,54397,errs); login(page,'kc@test'); page.wait_for_timeout(1200)
            page.evaluate("go('supplies')"); page.wait_for_selector('#supItem'); page.wait_for_timeout(800)
            ok('before the database change: no kind buttons', page.locator('.sup-kind').count()==0)
            page.fill('#supItem','Cups'); page.click('button:text-is("Report it")'); page.wait_for_timeout(1200)
            ok('before the database change: reporting still works', sql("select count(*) from supply_reports where item='Cups'")=='1')
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
