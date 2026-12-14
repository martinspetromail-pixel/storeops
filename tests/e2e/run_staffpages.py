"""Staff pages tidy-up (v44x): menu without My Tasks / Shift History / Time Off, Time off button on My Schedule,
'Everyone at my store' schedule calendar, and My Hours 'This month' covering the whole month."""
import os, json, datetime, uuid
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    KCs=sql("select id from stores where name='Kincardine'"); PEs=sql("select id from stores where name='Port Elgin'")
    kim=sql("select id from profiles where email='kc@test'"); pat=sql("select id from profiles where email='pe@test'")
    cow=str(uuid.uuid4()); sql(f"insert into profiles(id,email,full_name,role,store_id,active) values('{cow}','cow@test','Casey Coworker','employee','{KCs}',true)")
    t=datetime.date.today(); first=t.replace(day=1); nxt=(first+datetime.timedelta(days=32)).replace(day=1); last=nxt-datetime.timedelta(days=1)
    later=last if last>t else t   # a shift later this month (or today on the last day)
    for emp,store,day,name in [(kim,KCs,t,'Morning'),(kim,KCs,later,'Evening'),(cow,KCs,t,'Afternoon'),(pat,PEs,t,'Morning')]:
        sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{store}','{emp}','{day}','{name}','09:00','17:00') on conflict do nothing")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54401); errs=[]
        try:
            ctx,page=new_page(b,54401,errs); login(page,'kc@test'); page.wait_for_timeout(1500)
            nav=page.inner_text('#sideNav')
            ok('staff menu has no My Tasks, Shift History or Time Off', 'My Tasks' not in nav and 'Shift History' not in nav and 'Time Off' not in nav and 'My Schedule' in nav and 'My Hours' in nav)
            page.evaluate("go('dashboard')"); page.wait_for_timeout(800); home=page.inner_text('#content')
            ok('home has no task tile, checklist or task counts', all(x not in home for x in ['My Tasks','Shift Checklist',"Today's progress",'Your shift checklist','Tasks today','Overall completion']) and page.locator("#content [onclick=\"go('tasks')\"]").count()==0 and 'Your Shift Today' in home and 'Hours this month' in home, home[:400])
            page.evaluate("go('tasks')"); page.wait_for_timeout(800)
            ok('opening tasks or history goes to My Schedule', page.evaluate('page')=='schedule'); page.evaluate("go('history')"); page.wait_for_timeout(600); ok('history redirected too', page.evaluate('page')=='schedule')
            # hours: whole month
            page.evaluate("window._hoursStart=null;window._hoursEnd=null;window._hoursPreset='month';go('hours')"); page.wait_for_selector('#hoursEnd',timeout=10000)
            ok('My Hours "This month" runs to the last day of the month', page.input_value('#hoursEnd')==last.isoformat() and page.input_value('#hoursStart')==first.isoformat(), page.input_value('#hoursEnd'))
            shifts=2 if later!=t else 1
            ok('shifts later this month are counted', f'{shifts}\n' in page.inner_text('.hours-summary') or page.inner_text('.hours-summary').count(str(shifts))>0, page.inner_text('.hours-summary')[:120])
            page.select_option('#hoursPreset','week'); page.wait_for_timeout(1200)
            ws=t-datetime.timedelta(days=t.weekday())
            ok('"This week" runs Monday to Sunday', page.input_value('#hoursStart')==ws.isoformat() and page.input_value('#hoursEnd')==(ws+datetime.timedelta(days=6)).isoformat())
            # schedule
            page.evaluate("try{localStorage.removeItem('storeops_sched_everyone')}catch(e){};window._schedEveryone=false;scheduleMonth=dateISO().slice(0,7);go('schedule')"); page.wait_for_selector('.schedule-grid',timeout=10000)
            body=page.inner_text('#scheduleMonthBody')
            ok('My shifts shows only my own shifts', 'Casey Coworker' not in body and 'Pat PE' not in body and 'Morning' in body)
            ok('Time off button on My Schedule', page.is_visible("button:has-text('Time off')"))
            page.click('.sched-who button:has-text("Everyone")'); page.wait_for_timeout(1500); body=page.inner_text('#scheduleMonthBody')
            ok('Everyone shows the whole Kincardine schedule with names', 'Casey Coworker' in body and 'Kim KC' in body and 'Pat PE' not in body and 'Everyone at Kincardine' in page.inner_text('.sched-who'))
            ok('my own shifts are highlighted', page.locator('.schedule-chip.schedule-mine').count()>=1 and page.locator('.schedule-chip.schedule-mine:has-text("Casey")').count()==0)
            ok("only my own upcoming shifts can be transferred", page.locator('.schedule-detail:has-text("Casey Coworker") button:has-text("Transfer")').count()==0 and page.locator('.schedule-detail:has-text("Kim KC") button:has-text("Transfer")').count()>=1)
            page.reload(); page.wait_for_selector('#sideNav .nav',timeout=15000); page.evaluate("go('schedule')"); page.wait_for_selector('.schedule-grid',timeout=10000)
            ok('Everyone choice is remembered', 'Casey Coworker' in page.inner_text('#scheduleMonthBody'))
            page.click("button:has-text('Time off')"); page.wait_for_selector("text=My Time Off",timeout=8000)
            ok('Time off page opens with request and back buttons', page.is_visible("button:has-text('Request time off')") and page.is_visible("button:has-text('My Schedule')"))
            page.click("#content button:has-text('My Schedule')"); page.wait_for_timeout(800); ok('back to My Schedule', page.evaluate('page')=='schedule')
            ctx.close()
            ctx,page=new_page(b,54401,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            ok('owner menu still has Time Off and Tasks', 'Time Off' in page.inner_text('#sideNav') and 'Tasks' in page.inner_text('#sideNav'))
            page.evaluate("window._hoursStart=null;window._hoursEnd=null;window._hoursPreset='month';go('hours')"); page.wait_for_selector('#hoursEnd',timeout=10000)
            ok('owner Hours "This month" is the whole month too', page.input_value('#hoursEnd')==last.isoformat())
            page.evaluate("go('schedule')"); page.wait_for_selector('.schedule-grid',timeout=10000)
            ok('owner schedule has no My shifts / Everyone switch', page.locator('.sched-who').count()==0)
            ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
