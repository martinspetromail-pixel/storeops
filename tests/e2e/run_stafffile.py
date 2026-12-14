"""Owner's private staff file (v44zj): notes, sick calls (Staff page and Schedule page), shift swap log; owner only."""
import os, json, datetime
exec(open('run_e2e.py').read().split('\ndef main():')[0])
KIM='00000000-0000-0000-0000-00000000000c'; PAT='00000000-0000-0000-0000-00000000000b'
def main():
    today=datetime.date.fromisoformat(sql("select (now() at time zone 'America/Toronto')::date"))
    fut=(today+datetime.timedelta(days=2)).isoformat(); fut2=(today+datetime.timedelta(days=4)).isoformat()
    bday=(today+datetime.timedelta(days=5)).replace(year=1998).isoformat()
    OTHER='00000000-0000-0000-0000-0000000000ca'
    sql(f"insert into profiles(id,full_name,role,store_id,email) values('{OTHER}','Catherine','employee','{KC}','cat@test')")
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{KC}','{OTHER}','{fut}','s','06:00','14:00'),('{KC}','{KIM}','{fut2}','s','14:00','22:00')")
    s1=sql(f"select id from schedules where work_date='{fut}' and employee_id='{OTHER}'"); s2=sql(f"select id from schedules where work_date='{fut2}' and employee_id='{KIM}'")
    # a coworker (Kim) accepting a give-away: the shift becomes theirs while they're the one signed in
    sql(f"select set_config('request.jwt.claim.sub','{KIM}',false); update schedules set employee_id='{KIM}' where id='{s1}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54398); errs=[]
        try:
            ctx,page=new_page(b,54398,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate("go('employees')"); page.wait_for_selector('[data-sf]',timeout=10000)
            ok('Staff page has a File button per person', page.locator('[data-sf]').count()>=2)
            page.click(f"[data-sf][onclick=\"sfOpen('{KIM}')\"]"); page.wait_for_selector('#sfCoffee')
            page.fill('#sfBday',bday); page.fill('#sfCoffee','medium double-double'); page.fill('#sfHobbies','hockey, fishing'); page.fill('#sfNotes','saving for a car'); page.click('button:text-is("Save notes")'); page.wait_for_timeout(1000)
            ok('notes saved', sql(f"select coffee||'|'||hobbies||'|'||notes||'|'||birthday from staff_notes where employee_id='{KIM}'")==f"medium double-double|hockey, fishing|saving for a car|{bday}")
            page.wait_for_selector('#sfSickDate')
            page.fill('#sfSickDate',(today-datetime.timedelta(days=10)).isoformat()); page.fill('#sfSickUntil',(today-datetime.timedelta(days=9)).isoformat())
            page.select_option('#sfSickReason','Sick child / family'); page.fill('#sfSickNote','kid has the flu'); page.click('button:text-is("+ Log sick call")'); page.wait_for_timeout(1200)
            m=page.inner_text('#modal')
            ok('sick call logged with dates and reason', sql(f"select reason||'|'||note||'|'||(until_date-sick_date) from staff_sick_calls where employee_id='{KIM}'")=='Sick child / family|kid has the flu|1')
            ok('file counts sick calls and days', '1 in the last 12 months (2 days)' in m, m[:600])
            ok('file shows the picked-up shift', 'Picked up from' in m and 'picked up 1' in m, m[-800:])
            page.click('#modal button:text-is("Close")')
            page.evaluate("go('employees')"); page.wait_for_selector('.sf-badges',timeout=8000)
            row=page.locator(f"tr:has([onclick=\"sfOpen('{KIM}')\"])").inner_text()
            ok('Staff list shows sick count and upcoming birthday', '🤒 1' in row and '🎂 in 5 days' in row, row)
            # Schedule page: 🤒 Sick on a shift; owner moving a shift is logged as a move
            page.evaluate(f"()=>{{selectedStoreId='{KC}';scheduleMonth='{fut2[:7]}';go('schedule')}}"); page.wait_for_selector(f".schedule-detail[data-sid='{s2}'] [data-sf-sick]",timeout=10000)
            page.click(f".schedule-detail[data-sid='{s2}'] [data-sf-sick]"); page.wait_for_selector('#sfSickReason'); page.fill('#sfSickNote','called at 5am'); page.click('button:text-is("Log sick call")'); page.wait_for_timeout(1200)
            ok('sick call from the schedule logged for that day', sql(f"select count(*) from staff_sick_calls where employee_id='{KIM}' and sick_date='{fut2}' and note='called at 5am'")=='1')
            page.click(f".schedule-detail[data-sid='{s2}'] [data-se]"); page.wait_for_selector('#seEmp'); page.select_option('#seEmp',OTHER); page.click('#seSave'); page.wait_for_timeout(1500)
            ok('owner moving a shift is logged as a move', sql(f"select kind from staff_shift_moves where schedule_id='{s2}'")=='moved')
            ok('the accepted give-away is logged as a swap', sql(f"select kind||':'||work_date from staff_shift_moves where schedule_id='{s1}'")==f'swap:{fut}')
            ctx.close()
            ctx,page=new_page(b,54398,errs); login(page,'kc@test'); page.wait_for_timeout(1200)
            r=page.evaluate("async()=>{const a=await client.from('staff_notes').select('*');const b=await client.from('staff_sick_calls').select('*');const c=await client.from('staff_shift_moves').select('*');const d=await client.from('staff_sick_calls').insert({employee_id:profile.id,sick_date:'2026-01-01'});return [a.data?.length||0,b.data?.length||0,c.data?.length||0,!!d.error]}")
            ok('staff can read none of it and add nothing', r==[0,0,0,True], r)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
