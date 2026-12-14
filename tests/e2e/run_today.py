"""Dashboard Today card, weekly sales reminder, Skip, and alternate-supplier order routing."""
import os, datetime, json
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    t=datetime.date.today(); dow=(t.isoweekday()%7); tdow=((t+datetime.timedelta(days=1)).isoweekday()%7); past=t-datetime.timedelta(days=3)
    owner=sql("select id from profiles where role='owner' limit 1")
    sql(f"insert into calendar_events(store_id,title,event_type,supplier,recurring,repeat_weeks,recurring_days,starts_on,assignment_rule,staff_task,description) values('{KC}','LCBO order','order','LCBO',true,1,'{{{dow}}}','{t-datetime.timedelta(days=30)}','next',false,'Deadline 9:00 am tomorrow')")
    sql(f"insert into calendar_events(store_id,title,event_type,supplier,recurring,repeat_weeks,recurring_days,starts_on,assignment_rule) values('{PE}','Beer Store delivery','delivery','Beer Store',true,1,'{{{tdow}}}','{t-datetime.timedelta(days=30)}','next')")
    sql(f"insert into calendar_events(store_id,title,event_type,supplier,event_date,assignment_rule,staff_task) values('{KC}','Beer Store order','order','Beer Store','{past}','next',false)")
    # Kincardine counted 10 days ago, no weekly sales import yet -> report reminder; products incl. "other" supplier
    pb=sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,category,supplier_packs_per_case,weekly_sales_packs,use_manual_sales,target_weeks) values('{KC}','Craft Lager 6X473 ml Can','other','9001','Beer',4,8,true,2) returning id").splitlines()[0]
    pr=sql(f"insert into alcohol_products(store_id,name,supplier,supplier_code,category,supplier_packs_per_case,weekly_sales_packs,use_manual_sales,target_weeks) values('{KC}','Craft Cooler 4X355 ml Can','other','9002','RTD',6,6,true,2) returning id").splitlines()[0]
    for p in (pb,pr): sql(f"insert into alcohol_stock_events(store_id,product_id,event_type,quantity_packs,created_by,created_at) values('{KC}','{p}','opening',1,'{owner}',now()-interval '10 days')")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54373); errs=[]
        try:
            ctx,page=new_page(b,54373,errs); login(page,'owner@test'); page.select_option('#storeSelect','ALL'); page.wait_for_timeout(1500)
            page.evaluate("go('dashboard')"); page.wait_for_selector('#dashTodayCard .card',timeout=20000); txt=page.inner_text('#dashTodayCard'); print('   ',txt.replace('\n',' | ')[:500])
            ok('Today card shows today\'s order, tomorrow\'s delivery and the missed order', 'LCBO order' in txt and 'Beer Store delivery' in txt and 'Tomorrow' in txt and 'Not done' in txt)
            ok('Bulloch report reminder with the exact start date', 'Bulloch sales report due — Kincardine' in txt and 'Run the Sales Mix from' in txt)
            page.locator('#dashTodayCard .task:has-text("Beer Store order") >> text=Skip').click(); page.wait_for_timeout(1500)
            ok('missed order can be skipped', sql("select note from calendar_event_done")=='Skipped' and 'Beer Store order' not in page.inner_text('#dashTodayCard'))
            page.once('dialog',lambda d:d.accept('PO 77')); page.locator('#dashTodayCard .task:has-text("LCBO order") >> text=✓ Sent').click(); page.wait_for_timeout(1500)
            ok('today\'s order ticked as sent from the dashboard', sql("select count(*) from calendar_event_done where note='PO 77'")=='1' and 'Done' in page.inner_text('#dashTodayCard'))
            # Build order: un-tick, then use the button
            sql("delete from calendar_event_done where note='PO 77'"); page.evaluate("fillDashToday()"); page.wait_for_timeout(1500)
            page.locator('#dashTodayCard .task:has-text("LCBO order") >> text=Build order').click(); page.wait_for_selector('text=Suggested order',timeout=20000)
            m=page.inner_text('#modal'); ok('Build order opens Kincardine\'s LCBO order', 'Kincardine' in m and 'Craft Cooler' in m and 'Craft Lager' not in m, m[:200])
            ok('alternate-supplier RTD is on the LCBO order, marked', 'alternate supplier' in m)
            page.click('#modal button:text-is("Beer Store")'); page.wait_for_timeout(400); m=page.inner_text('#modal')
            ok('alternate-supplier beer is on the Beer Store order', 'Craft Lager' in m and 'Craft Cooler' not in m)
            page.evaluate("closeModal()"); ctx.close()
            ctx,page=new_page(b,54373,errs); login(page,'kc@test'); page.evaluate("go('dashboard')"); page.wait_for_timeout(4000)
            ok('staff do not get the Today card', not page.query_selector('#dashTodayCard'))
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
