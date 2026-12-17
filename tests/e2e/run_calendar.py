"""Store calendar v44k."""
import os, datetime
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    today=datetime.date.today(); mon=today-datetime.timedelta(days=today.weekday())   # this week's Monday
    sql(f"insert into tasks(store_id,name,shift_name,active,source,days_of_week) values('{KC}','Clean coffee station','Morning',true,'manual','{{0,1,2,3,4,5,6}}')")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54367); errs=[]
        try:
            ctx,page=new_page(b,54367,errs); login(page,'owner@test'); page.select_option('#storeSelect','ALL')
            page.evaluate("localStorage.removeItem('storeops_cal')"); page.evaluate("go('calendar')"); page.wait_for_selector('.cal-grid',timeout=15000)
            ok('month grid with both-store legend', page.inner_text('.card').count('Kincardine')>=1 and len(page.query_selector_all('.cal-legend'))==2 and len(page.query_selector_all('.cal-cell'))>=28)
            # add: Beer Store order every 2 weeks on Monday, both stores
            page.click('text=+ Add'); page.wait_for_selector('#evTitle')
            page.click('#modal >> text=Order to send'); page.select_option('#evSup','Beer Store')
            ok('name fills in from type + supplier', page.input_value('#evTitle')=='Beer Store order')
            page.fill('#evDate',str(mon)); page.select_option('#evRepeat','2'); page.wait_for_timeout(200)
            ok('repeat day follows the date (Monday)', page.is_checked('.evDay[value="1"]') and not page.is_checked('.evDay[value="2"]'))
            ok('both stores ticked when viewing both', len(page.query_selector_all('.evStore:checked'))==2)
            ok('orders default to no staff task', page.input_value('#evRule')=='none')
            page.click('#modal >> text=Add to calendar'); page.wait_for_timeout(1500)
            rows=sql("select count(*)||'/'||count(distinct group_id)||'/'||min(repeat_weeks)||'/'||min(event_type) from calendar_events where title='Beer Store order'")
            ok('one event per store, linked together, every 2 weeks', rows=='2/1/2/order', rows)
            # one-off LCBO delivery at Port Elgin tomorrow with staff task
            tm=today+datetime.timedelta(days=1)
            page.click('text=+ Add'); page.wait_for_selector('#evTitle'); page.click('#modal >> text=Delivery'); page.select_option('#evSup','LCBO')
            page.uncheck(f'.evStore[value="{KC}"]'); page.fill('#evDate',str(tm)); page.fill('#evTime','10:30')
            ok('deliveries default to a staff task', page.input_value('#evRule')=='next')
            page.click('#modal >> text=Add to calendar'); page.wait_for_timeout(1500)
            ok('LCBO delivery saved for Port Elgin only', sql("select string_agg(s.name,',') from calendar_events e join stores s on s.id=e.store_id where title='LCBO delivery'")=='Port Elgin')
            # recurrence maths
            occ=page.evaluate(f"""()=>{{const ev=events.find(e=>e.title==='Beer Store order');return [0,7,14,21,28,1].map(n=>calOccurs(ev,calAddDays('{mon}',n)))}}""")
            ok('every-2-weeks Monday: this week yes, next no, then yes', occ==[True,False,True,False,True,False], str(occ))
            # list view
            page.click('text=List'); page.wait_for_selector('.cal-agenda'); ag=page.inner_text('.cal-agenda')
            ok('list view shows the delivery and tasks', 'LCBO delivery' in ag and 'staff task' in ag, ag[:300])
            page.screenshot(path='/tmp/cal_list.png',full_page=True)
            page.click('text=Month'); page.wait_for_selector('.cal-grid'); page.screenshot(path='/tmp/cal_month.png',full_page=True)
            # v63 paydays: every 2nd Thursday from 26 Nov 2026, green box with 💲
            ok('payday maths', page.evaluate("['2026-11-26','2026-12-10','2026-12-24','2027-01-07'].every(PAY.isPayday)&&!PAY.isPayday('2026-12-17')&&!PAY.isPayday('2026-12-11')"))
            page.evaluate("calState.month='2026-12';calDraw()"); pc=page.query_selector_all('.cal-cell.cal-payday')
            ok('Dec 2026 month shows paydays 10 and 24 in green with 💲', [c.query_selector('.cal-num').inner_text() for c in pc]==['10 💲 Payday','24 💲 Payday'], str([c.inner_text() for c in pc]))
            ok('payday box is green', 'rgb(220, 252, 231)' in page.evaluate("getComputedStyle(document.querySelector('.cal-payday')).backgroundColor"))
            page.evaluate("calDayModal('2026-12-24')"); ok('day pop-up says payday', '💲 Payday' in page.inner_text('#modal')); page.evaluate("closeModal()")
            nextpay=page.evaluate("(()=>{let d=dateISO();for(let i=0;i<14;i++){if(PAY.isPayday(d))return d;d=calAddDays(d,1)}})()")
            page.evaluate("calView('agenda')"); page.wait_for_selector('.cal-agenda')
            ok('list view shows the next payday', page.evaluate(f"!!document.querySelector(`.cal-day[onclick*=\"{nextpay}\"] .cal-paybar`)"))
            page.evaluate("calToday();"); page.wait_for_timeout(800); page.evaluate("calView('month')"); page.wait_for_selector('.cal-grid')
            # day modal + mark sent
            page.evaluate(f"calDayModal('{mon}')"); page.wait_for_selector('#modal >> text=Sent'); m=page.inner_text('#modal')
            ok('day shows both stores', 'Kincardine' in m and 'Port Elgin' in m and m.count('Beer Store order')==2)
            page.once('dialog',lambda d:d.accept('PO 4411, 52 cases')); page.locator('#modal >> text=✓ Sent').first.click(); page.wait_for_timeout(1500)
            ok('order marked sent with note', sql("select count(*)||'/'||max(note) from calendar_event_done")=='1/PO 4411, 52 cases')
            ok('shows Done in the day view', 'Done' in page.inner_text('#modal'))
            page.locator('#modal >> text=Undo').first.click(); page.wait_for_timeout(1200); ok('undo removes it', sql("select count(*) from calendar_event_done")=='0')
            # past not done -> overdue (red)
            past=str(today-datetime.timedelta(days=3)); sql(f"insert into calendar_events(store_id,title,event_type,event_date,assignment_rule,staff_task) values('{KC}','Core-Mark order','order','{past}','next',false)")
            page.evaluate("closeModal()"); page.evaluate("refresh()"); page.wait_for_timeout(1500); page.evaluate("calView('agenda')"); page.wait_for_selector('.cal-agenda')
            ok('missed order listed under "Not done yet"', 'Not done yet' in page.inner_text('.cal-agenda') and 'Core-Mark order' in page.inner_text('.cal-agenda'))
            # store filter
            page.select_option('#storeSelect',PE); page.wait_for_timeout(1500); page.evaluate("go('calendar')"); page.wait_for_selector('.cal-agenda'); ag=page.inner_text('.cal-agenda')
            ok('Port Elgin view hides Kincardine items', 'Core-Mark' not in ag and 'Clean coffee' not in ag and 'LCBO delivery' in ag, ag[:200])
            # filters
            page.click('.cal-filter:has-text("Delivery")'); ok('type filter hides deliveries', 'LCBO delivery' not in page.inner_text('.cal-agenda')); page.click('.cal-filter:has-text("Delivery")')
            # edit + delete
            eid=sql("select id from calendar_events where title='LCBO delivery'")
            page.evaluate(f"calEventModal('{eid}')"); page.wait_for_selector('#evTitle'); page.fill('#evTitle','LCBO delivery (truck 2)'); page.click('#modal >> text=Save changes'); page.wait_for_timeout(1300)
            ok('edit saves', sql(f"select title from calendar_events where id='{eid}'")=='LCBO delivery (truck 2)')
            page.once('dialog',lambda d:d.accept()); page.evaluate(f"calDelete('{eid}')"); page.wait_for_timeout(1300)
            ok('delete hides the event', sql(f"select active from calendar_events where id='{eid}'")=='f')
            ctx.close()
            # staff: calendar hidden for now
            ctx,page=new_page(b,54367,errs); login(page,'kc@test'); page.evaluate("go('calendar')"); page.wait_for_timeout(2500)
            ok('staff are sent to Home instead of the calendar', page.evaluate('page')=='dashboard' and not page.is_visible('.cal-grid'))
            ok('staff menu has no Calendar', 'Calendar' not in page.inner_text('nav, #nav, .sidebar, body').split('Home')[0] and not page.query_selector("[onclick*=\"go('calendar')\"]"))
            ok('staff Home has no Today card', not page.query_selector('#dashTodayCard'))
            page.evaluate("scheduleMonth='2026-12';go('schedule')"); page.wait_for_selector('.schedule-grid',timeout=10000)
            pd=[c.query_selector('.schedule-date b').inner_text() for c in page.query_selector_all('.schedule-cell.schedule-payday')]
            ok('staff My Schedule: paydays 10 and 24 Dec in green with 💲', pd==['10 💲 Payday','24 💲 Payday'], str(pd))
            ok('no browser errors', not [e for e in errs if 'shift_transfers' not in e and 'follow' not in e and 'WebSocket' not in e and 'net::' not in e and 'status of 4' not in e], str(errs)[:400])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
