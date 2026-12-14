"""Staff change their own start/end time when nobody hands over (v44zn): the opener who came in late. Staff can only
shorten their own shift; owner can do either; logged with Undo, chat + owner told."""
import datetime, uuid, re
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    KCs=sql("select id from stores where name='Kincardine'"); PEs=sql("select id from stores where name='Port Elgin'")
    kim=sql("select id from profiles where email='kc@test'"); pat=sql("select id from profiles where email='pe@test'")
    cas=str(uuid.uuid4()); sql(f"insert into profiles(id,email,full_name,role,store_id,active) values('{cas}','cow@test','Casey Coworker','employee','{KCs}',true)")
    for s in (KCs,PEs):
        if sql(f"select count(*) from chat_channels where store_id='{s}'")=='0': sql(f"insert into chat_channels(store_id,name) values('{s}','x')")
    t=sql("select (now() at time zone 'America/Toronto')::date")
    sql(f"delete from schedules where work_date='{t}'")
    def shift(emp,store,a,b): return sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{store}','{emp}','{t}','S','{a}','{b}') returning id").splitlines()[0]
    p0=shift(pat,PEs,'05:45','14:00'); k0=shift(kim,KCs,'06:00','14:00'); c0=shift(cas,KCs,'14:00','22:00')
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54408); errs=[]
        try:
            ctx,page=new_page(b,54408,errs); login(page,'pe@test'); page.wait_for_timeout(1500)
            page.evaluate(f"openHandoverModal('{p0}')"); page.wait_for_selector('#hoOwnTime',timeout=8000)
            ok('opener alone: offered to change their own time (not told to ask the owner)', 'I started late' in page.inner_text('.modal') and 'ask the owner' not in page.inner_text('.modal').split('You can only')[0])
            ok('starts on the scheduled start time', page.input_value('#hoOwnTime')=='05:45')
            page.fill('#hoOwnTime','06:20'); page.fill('#hoOwnNote','car would not start'); page.wait_for_timeout(200)
            ok('preview shows the shorter shift', '6:20' in page.inner_text('#hoOwnPrev') and '-35 min' in page.inner_text('#hoOwnPrev'), page.inner_text('#hoOwnPrev'))
            ok('staff are offered all four (started late/early, left early, stayed late)', page.locator('input[name=hoOwn]').count()==4)
            page.click('#hoOwnSave'); page.wait_for_timeout(1500)
            ok('start time changed', sql(f"select start_time from schedules where id='{p0}'")=='06:20:00')
            ok('logged as one change', sql(f"select count(*)||'/'||max(field)||'/'||max(old_value::text) from schedule_changes where schedule_id='{p0}'")=='1/start_time/05:45:00')
            ok('posted in the store chat', 'started at 6:20 am' in sql(f"select message from chat_messages m join chat_channels c on c.id=m.channel_id where c.store_id='{PEs}' order by m.created_at desc limit 1"))
            ok('owner notified', sql("select count(*) from notifications n join profiles p on p.id=n.employee_id where p.role='owner' and n.title='Shift time changed'")>='1')
            r=page.evaluate(f"""async()=>{{const c=async(s,f,t)=>(await client.rpc('storeops_adjust_own_shift',{{p_shift:s,p_field:f,p_time:t,p_reason:'late',p_note:null}})).error?.message||'OK';
              return {{longer:await c('{p0}','end_time','15:00'),earlierStart:await c('{p0}','start_time','05:30'),notMine:await c('{k0}','start_time','07:00'),same:await c('{p0}','start_time','05:30'),tooLate:await c('{p0}','start_time','14:45')}}}}""")
            ok('staff can make their own shift longer too (stayed late / came early)', r['longer']=='OK' and r['earlierStart']=='OK' and sql(f"select start_time||'-'||end_time from schedules where id='{p0}'")=='05:30:00-15:00:00', r)
            ok('owner notified of each change', sql("select count(*) from notifications n join profiles p on p.id=n.employee_id where p.role='owner' and n.title='Shift time changed'")>='3')
            ok("staff cannot change someone else's shift", 'your own shift' in r['notMine'], r)
            ok('same time and a start that leaves no shift are refused', 'already on the schedule' in r['same'] and "doesn't fit" in r['tooLate'], r)
            ctx.close()
            ctx,page=new_page(b,54408,errs); login(page,'kc@test'); page.wait_for_timeout(1500)
            page.evaluate(f"openHandoverModal('{k0}')"); page.wait_for_selector('#hoTime',timeout=8000)
            ok('with a handover partner the usual handover form shows, with a link to change only your own time', 'Handover with' in page.inner_text('.modal') and page.locator('a:has-text("Change only your start or end time")').count()==1)
            page.click('a:has-text("Change only your start or end time")'); page.wait_for_selector('#hoOwnTime')
            page.check('input[value="end_time|early"]'); page.wait_for_timeout(200)
            ok('"left early" switches to the finish time', page.input_value('#hoOwnTime')=='14:00' and 'Actual finish time' in page.inner_text('.modal'))
            ctx.close()
            ctx,page=new_page(b,54408,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            r=page.evaluate(f"async()=>(await client.rpc('storeops_adjust_own_shift',{{p_shift:'{c0}',p_field:'end_time',p_time:'22:45',p_reason:'other',p_note:null}})).error?.message||'OK'")
            ok('owner can make a shift longer (stayed late)', r=='OK' and sql(f"select end_time from schedules where id='{c0}'")=='22:45:00', r)
            page.evaluate(f"window._schedEveryone=true;selectedStoreId='ALL';scheduleMonth=dateISO().slice(0,7);go('schedule')"); page.wait_for_selector('#hoLog .task',timeout=15000); page.wait_for_timeout(2500)
            t2=page.inner_text('#hoLog')
            ok("owner's log reads as one person's change", ('started at 6:20' in t2 or 'started at 06:20' in t2) and ('(was 5:45' in t2 or '(was 05:45' in t2) and 'Started late' in t2, t2[:400])
            page.on('dialog',lambda d:d.accept())
            page.locator('#hoLog .task').filter(has_text=re.compile(r'started at 0?6:20')).locator('button:has-text("Undo")').first.click(); page.wait_for_timeout(1500)
            ok('undo puts the start time back', sql(f"select count(*) from schedule_changes where schedule_id='{p0}' and undone_at is not null")>='1')
            # payroll highlights staff time changes this pay period
            page.evaluate("PAYUI.period=PAY.periodOf(dateISO());go('payroll')"); page.wait_for_selector('#payTable',timeout=20000); page.wait_for_timeout(800)
            pt=page.inner_text('#content')
            ok('payroll lists the staff time changes', 'Time changes by staff this pay period' in pt and 'Pat PE started' in pt and 'Pat PE finished' in pt and 'Casey Coworker' not in pt.split('Time changes by staff')[1].split('2. Pay')[0] and 'Check them before sending' in pt, pt[:300])
            ok('the person is marked in the pay table, owner changes left out', 'time change' in page.inner_text('#payTable tr:has-text("Pat PE")') and 'time change' not in page.inner_text('#payTable tr:has-text("Casey")'))
            ok('undone changes are not listed', 'started 06:20' not in pt and 'started 6:20' not in pt)
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
