"""Owner moves a shift with no accepting needed (v63, Martin 17 Dec 2026): the schedule page's Transfer button and the
✏️ Edit "Who" change move the shift and its pending tasks right away, cancel any waiting coworker offer, record the move
and tell store chat. Staff can't use it; staff-to-staff offers still need the coworker to accept (run_shiftsafety.py)."""
import os, json, datetime, uuid, subprocess
exec(open('run_e2e.py').read().split('def main():')[0])
KIM='00000000-0000-0000-0000-00000000000c'
def main():
    subprocess.run(['psql','-h','/tmp/pg','-p','5499','-U','postgres','-d','e2e','-q','-v','ON_ERROR_STOP=1','-f','/home/claude/tests/e2e/prod_shift_offer_fns.sql'],check=True,capture_output=True)
    cas=str(uuid.uuid4()); sql(f"insert into profiles(id,email,full_name,role,store_id,active) values('{cas}','cow2@test','Casey Coworker','employee','{KC}',true)")
    if sql(f"select count(*) from chat_channels where store_id='{KC}'")=='0': sql(f"insert into chat_channels(store_id,name) values('{KC}','Kincardine')")
    today=datetime.date.fromisoformat(sql("select (now() at time zone 'America/Toronto')::date"))
    d1=(today+datetime.timedelta(days=2)).isoformat(); d2=(today+datetime.timedelta(days=4)).isoformat(); past=(today-datetime.timedelta(days=2)).isoformat()
    def shift(day,name,a='09:00',z='17:00'): return sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{KC}','{KIM}','{day}','{name}','{a}','{z}') returning id").splitlines()[0]
    s1=shift(d1,'Morning'); s2=shift(d2,'Morning'); s3=shift(past,'Morning')
    def task(name,sid): return sql(f"insert into tasks(store_id,name,shift_name,target_schedule_id) values('{KC}','{name}','Morning','{sid}') returning id").splitlines()[0]
    t1=task('Fill coolers',s1); t2=task('Count lotto',s1); t3=task('Mop floor',s2)
    sql(f"insert into task_assignments(task_id,employee_id,work_date,status) values('{t1}','{KIM}','{d1}','pending'),('{t2}','{KIM}','{d1}','completed'),('{t3}','{KIM}','{d2}','pending')")
    # Kim already offered shift 1 to Pat-free coworker Casey; the owner's move should cancel it
    off=sql(f"insert into shift_offers(schedule_id,store_id,from_employee_id,to_employee_id) values('{s1}','{KC}','{KIM}','{cas}') returning id").splitlines()[0]
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54411); errs=[]
        try:
            # staff can't move shifts with it
            ctx,page=new_page(b,54411,errs); login(page,'kc@test'); page.wait_for_timeout(1200)
            e=page.evaluate(f"async()=>{{const r=await client.rpc('owner_move_shift',{{p_schedule_id:'{s1}',p_to_employee_id:'{cas}',p_note:null}});return r.error?.message||null}}")
            ok("staff can't move a shift without the coworker accepting", e and 'Only the owner' in e and sql(f"select employee_id from schedules where id='{s1}'")==KIM, str(e)); ctx.close()
            # owner: Transfer button moves it right away
            ctx,page=new_page(b,54411,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate(f"()=>{{selectedStoreId='{KC}';scheduleMonth='{d1[:7]}';go('schedule')}}"); page.wait_for_selector(f".schedule-detail[data-sid='{s1}']",timeout=10000)
            page.click(f".schedule-detail[data-sid='{s1}'] button:has-text('Transfer')"); page.wait_for_selector('#transferTo')
            ok('owner transfer says nobody needs to accept', 'Nobody needs to accept' in page.inner_text('#modal') and page.is_visible('#ownerMoveBtn'))
            page.select_option('#transferTo',cas); page.click('#ownerMoveBtn'); page.wait_for_timeout(1800)
            ok('owner Transfer moves the shift right away', sql(f"select employee_id from schedules where id='{s1}'")==cas)
            ok('no offer waiting for approval', sql(f"select count(*) from shift_offers where schedule_id='{s1}' and status='pending'")=='0' and sql(f"select status from shift_offers where id='{off}'")=='cancelled')
            ok('pending task moves with it; completed one stays with who did it', sql(f"select employee_id from task_assignments where task_id='{t1}'")==cas and sql(f"select employee_id from task_assignments where task_id='{t2}'")==KIM)
            ok('move is recorded', sql(f"select count(*) from shift_transfers where schedule_id='{s1}' and from_employee_id='{KIM}' and to_employee_id='{cas}'")=='1')
            ok('store chat is told', sql(f"select count(*) from chat_messages where message like 'Schedule change: Casey Coworker now has the Morning shift on {d1}%instead of Kim KC.'")=='1')
            # owner: ✏️ Edit with a new person moves tasks too
            page.evaluate(f"()=>{{selectedStoreId='{KC}';scheduleMonth='{d2[:7]}';go('schedule')}}"); page.wait_for_selector(f".schedule-detail[data-sid='{s2}'] [data-se]",timeout=10000)
            page.click(f".schedule-detail[data-sid='{s2}'] [data-se]"); page.wait_for_selector('#seEmp'); page.select_option('#seEmp',cas); page.fill('#seEnd','16:00'); page.click('#seSave'); page.wait_for_timeout(1800)
            ok('Edit: new person and new time saved', sql(f"select employee_id||' '||end_time from schedules where id='{s2}'")==f'{cas} 16:00:00')
            ok('Edit: pending task moves to the new person', sql(f"select employee_id from task_assignments where task_id='{t3}'")==cas)
            # past shift fix stays quiet in chat
            n=sql("select count(*) from chat_messages where message like 'Schedule change:%'")
            page.evaluate(f"()=>{{selectedStoreId='{KC}';scheduleMonth='{past[:7]}';go('schedule')}}"); page.wait_for_selector(f".schedule-detail[data-sid='{s3}'] [data-se]",timeout=10000)
            page.on('dialog',lambda d:d.accept())
            page.click(f".schedule-detail[data-sid='{s3}'] [data-se]"); page.wait_for_selector('#seEmp'); page.select_option('#seEmp',cas); page.click('#seSave'); page.wait_for_timeout(1800)
            ok('past shift re-assigned without a chat message', sql(f"select employee_id from schedules where id='{s3}'")==cas and sql("select count(*) from chat_messages where message like 'Schedule change:%'")==n)
            ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['follow','WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
