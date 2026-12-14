"""Owner edits the schedule by hand (v44zh): add a shift, edit any shift (past too), overlap check, payroll-sent warning,
remove past shifts; staff see none of it."""
import os, json, datetime
exec(open('run_e2e.py').read().split('\ndef main():')[0])
KIM='00000000-0000-0000-0000-00000000000c'
def main():
    today=datetime.date.fromisoformat(sql("select (now() at time zone 'America/Toronto')::date"))
    past=(today-datetime.timedelta(days=3)).isoformat(); fut=(today+datetime.timedelta(days=3)).isoformat()
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{KC}','{KIM}','{past}','5:45am-2pm','05:45','14:00'),('{KC}','{KIM}','{fut}','6am-2pm','06:00','14:00')")
    sid=lambda d:sql(f"select id from schedules where employee_id='{KIM}' and work_date='{d}' order by start_time limit 1")
    shifts=lambda d:sql(f"select coalesce(string_agg(to_char(start_time,'HH24:MI')||'-'||to_char(end_time,'HH24:MI'),', ' order by start_time),'') from schedules where employee_id='{KIM}' and work_date='{d}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54393); errs=[]
        try:
            ctx,page=new_page(b,54393,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            def open_month(d):
                page.evaluate(f"()=>{{selectedStoreId='{KC}';scheduleMonth='{d[:7]}';go('schedule')}}"); page.wait_for_selector(f".schedule-detail[data-sid='{sid(d)}'] [data-se]",timeout=10000)
            open_month(past)
            row=f".schedule-detail[data-sid='{sid(past)}']"
            ok('past shift has Edit and Remove for the owner', page.locator(f"{row} [data-se]").count()==1 and page.locator(f"{row} [data-se-rm]").count()==1)
            ok('+ Add shift button', page.is_visible('[data-se-add]'))
            page.click(f"{row} [data-se]"); page.wait_for_selector('#seStart')
            page.fill('#seStart','10:30'); page.fill('#seEnd','19:00'); page.click('#seSave'); page.wait_for_timeout(1500)
            ok('past shift edited (the Catherine fix, done in the app)', shifts(past)=='10:30-19:00', shifts(past))
            open_month(fut)
            page.click('[data-se-add]'); page.wait_for_selector('#seEmp'); page.select_option('#seStore',KC); page.select_option('#seEmp',KIM)
            page.fill('#seDate',fut); page.fill('#seStart','10:00'); page.fill('#seEnd','18:00'); page.click('#seSave'); page.wait_for_timeout(800)
            ok('overlap with their own shift is refused', 'already works 6am–2pm' in page.inner_text('#seErr') and shifts(fut)=='06:00-14:00', page.inner_text('#seErr'))
            page.fill('#seStart','15:00'); page.fill('#seEnd','14:00'); page.click('#seSave'); page.wait_for_timeout(400)
            ok('end before start refused', 'after the start' in page.inner_text('#seErr'))
            page.fill('#seStart','16:00'); page.fill('#seEnd','21:00'); page.click('#seSave'); page.wait_for_timeout(1500)
            ok('shift added', shifts(fut)=='06:00-14:00, 16:00-21:00', shifts(fut))
            ok('added shift gets a name (category or its times)', sql(f"select coalesce(shift_name,'') from schedules where employee_id='{KIM}' and work_date='{fut}' and start_time='16:00'")!='')
            # payroll already sent for the past day
            sql(f"insert into payroll_periods(period_start,submitted_at) values('{(datetime.date.fromisoformat(past)-datetime.timedelta(days=1)).isoformat()}',now())")
            open_month(past); row=f".schedule-detail[data-sid='{sid(past)}']"
            msgs=[]
            page.once('dialog',lambda d:(msgs.append(d.message),d.dismiss()))
            page.click(f"{row} [data-se]"); page.wait_for_selector('#seStart'); page.fill('#seEnd','18:00'); page.click('#seSave'); page.wait_for_timeout(1200)
            ok('payroll-sent day: warns before saving, nothing changed when declined', msgs and 'already sent' in msgs[0] and shifts(past)=='10:30-19:00', msgs)
            page.once('dialog',lambda d:d.accept()); page.click('#seSave'); page.wait_for_timeout(1500)
            ok('saved when confirmed', shifts(past)=='10:30-18:00', shifts(past))
            open_month(past); row=f".schedule-detail[data-sid='{sid(past)}']"
            seen=[]
            page.on('dialog',lambda d:(seen.append(d.message),d.accept()))
            page.click(f"{row} [data-se-rm]"); page.wait_for_timeout(1500)
            ok('remove past shift: payroll warning then confirm, then removed', any('already sent' in m for m in seen) and shifts(past)=='', seen)
            ctx.close()
            ctx,page=new_page(b,54393,errs); login(page,'kc@test'); page.wait_for_timeout(1200)
            page.evaluate(f"()=>{{scheduleMonth='{fut[:7]}';go('schedule')}}"); page.wait_for_timeout(1500)
            ok('staff see no Add / Edit', page.locator('[data-se-add],[data-se]').count()==0)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
