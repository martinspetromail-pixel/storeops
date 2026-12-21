"""Schedule re-upload (v44zh): the new file replaces each listed person's week, with a preview. Changed times replace the old shift
(the Catherine Dec 4 bug), day-off cells remove shifts, people not in the file are untouched, locked days and staff time fixes are left alone."""
import os, json, datetime, subprocess
exec(open('run_e2e.py').read().split('\ndef main():')[0])
KIM='00000000-0000-0000-0000-00000000000c'; CAT='00000000-0000-0000-0000-0000000000ca'
def make_wb(path, friday, rows):
    serial=(datetime.date.fromisoformat(friday)-datetime.date(1899,12,30)).days
    js=f"""const X=require('/home/claude/tools/node_modules/xlsx');const aoa=[[],[],[null,'Weekly Work Schedule'],[],[],[null,'Week Start:',{serial},null,null,null,null,'Week Ending',{serial+6}],[],[null,null,null,'Hours'],
 [null,' Employee',null,'Friday','Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday'],[null,' ']].concat({json.dumps([[None,n,None,*d] for n,d in rows])});
 const wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(aoa),'Weekly Work Schedule');X.writeFile(wb,'{path}')"""
    subprocess.run(['node','-e',js],check=True)
def main():
    today=datetime.date.fromisoformat(sql("select (now() at time zone 'America/Toronto')::date"))
    fri=today+datetime.timedelta(days=(4-today.weekday())%7+7)   # a Friday 1-2 weeks ahead
    D=lambda i:(fri+datetime.timedelta(days=i)).isoformat()
    sql(f"insert into profiles(id,full_name,role,store_id,email) values('{CAT}','Catherine','employee','{KC}','cat@test')")
    shifts=lambda who:sql(f"select coalesce(string_agg(work_date||' '||to_char(start_time,'HH24:MI')||'-'||to_char(end_time,'HH24:MI'),', ' order by work_date,start_time),'') from schedules where employee_id='{who}' and work_date between '{D(0)}' and '{D(6)}'")
    make_wb('/tmp/s1.xlsx',D(0),[('Kim KC',['5:45am-2pm','6am-2pm','x','5:45am-2pm','5:45am-2pm','5:45am-2pm','']),('Catherine',['5:45am-2pm','x','x','x','x','x','x'])])
    # 2nd file: Kim's Fri changed, Sat day off, Sun added, Mon/Tue/Wed changed (Mon locked, Tue staff-fixed, Wed has a task); Catherine changed Fri
    make_wb('/tmp/s2.xlsx',D(0),[('Kim KC',['10:30am-7pm','x','7am-3pm','6am-2pm','6am-2pm','6am-2pm','']),('Catherine',['10:30am-7pm','x','x','x','x','x','x'])])
    make_wb('/tmp/s4.xlsx',D(0),[('Kim KC',['10:30am-7pm','x','7am-3pm','7am-3pm','5:45am-2pm','6am-2pm','']),('Catherine',['10:30am-7pm','x','x','x','x','x','x'])])
    make_wb('/tmp/s3.xlsx',D(0),[('Catherine',['10:30am-7pm','x','x','x','x','x','5:45am-2pm'])])
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54391); errs=[]
        try:
            ctx,page=new_page(b,54391,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            def upload(path):
                page.evaluate(f"()=>{{selectedStoreId='{KC}';go('schedule')}}"); page.wait_for_selector('#scheduleFile')
                page.set_input_files('#scheduleFile',path); page.click('button[onclick="importSchedule()"]'); page.wait_for_selector('#modal h2:has-text("check the changes")')
                return page.inner_text('#modal')
            def save():
                page.once('dialog',lambda d:(res.__setitem__('msg',d.message),d.accept())); page.click('#schApply'); page.wait_for_timeout(2500)
            res={}
            m=upload('/tmp/s1.xlsx')
            ok('first upload previews the new shifts', m.count('➕')==6 and 'Catherine' in m, m)
            save(); ok("first upload saved", shifts(KIM)==f"{D(0)} 05:45-14:00, {D(1)} 06:00-14:00, {D(3)} 05:45-14:00, {D(4)} 05:45-14:00, {D(5)} 05:45-14:00" and shifts(CAT)==f"{D(0)} 05:45-14:00", shifts(KIM))
            # staff time fix on Tuesday, a task on Wednesday's shift
            tue=sql(f"select id from schedules where employee_id='{KIM}' and work_date='{D(4)}'"); wed=sql(f"select id from schedules where employee_id='{KIM}' and work_date='{D(5)}'")
            sql(f"insert into schedule_changes(batch_id,store_id,schedule_id,employee_id,work_date,field,old_value,new_value,reason,changed_by) values(gen_random_uuid(),'{KC}','{tue}','{KIM}','{D(4)}','end_time','14:00','14:20','late','{KIM}')")
            sql(f"insert into tasks(store_id,name,shift_name,target_schedule_id) values('{KC}','Count cooler','All','{wed}')")
            m=upload('/tmp/s2.xlsx')
            ok('preview shows the changed time as a change (old → new)', f'Catherine · {page.evaluate("d=>schDay(d)",D(0))}: 5:45am–2pm → 10:30am–7pm' in m, m)
            ok('preview shows the day off as a removal', 'remove 6am–2pm (day off in the file)' in m)
            ok('preview shows the new Sunday shift', 'add 7am–3pm' in m)
            ok('Monday change listed', '5:45am–2pm → 6am–2pm' in m, m)
            ok('staff-fixed Tuesday left as is', 'staff fixed the times' in m)
            ok('nothing saved before confirming', shifts(CAT)==f"{D(0)} 05:45-14:00")
            save()
            ok('Catherine has ONE shift on the changed day (the new one)', shifts(CAT)==f"{D(0)} 10:30-19:00", shifts(CAT))
            ok("Kim's week replaced, locked + fixed days kept", shifts(KIM)==f"{D(0)} 10:30-19:00, {D(2)} 07:00-15:00, {D(3)} 06:00-14:00, {D(4)} 05:45-14:00, {D(5)} 06:00-14:00", shifts(KIM))
            ok('task on the changed shift moved to the new shift', sql("select s.work_date||' '||to_char(s.start_time,'HH24:MI') from tasks t join schedules s on s.id=t.target_schedule_id where t.name='Count cooler'")==f"{D(5)} 06:00")
            ok('summary counts', 'added' in res.get('msg','') and 'removed' in res.get('msg',''), res)
            m=upload('/tmp/s2.xlsx')
            ok('same file again: nothing to change (only locked days listed)', 'Nothing to change' in m or ('➕' not in m and '✏️' not in m and '➖' not in m), m)
            page.click('#modal button:text-is("Cancel")')
            # pay period sent from Monday on: a changed Monday is left alone and listed
            sql(f"insert into payroll_periods(period_start,submitted_at) values('{D(3)}',now())")
            m=upload('/tmp/s4.xlsx')
            ok('locked Monday left as is and listed', 'payroll for that day was already sent' in m and not page.is_visible('#schApply'), m)
            page.click('#modal button:text-is("Cancel")'); sql("delete from payroll_periods")
            m=upload('/tmp/s3.xlsx'); save()
            ok('a file with only Catherine leaves Kim untouched', shifts(KIM)==f"{D(0)} 10:30-19:00, {D(2)} 07:00-15:00, {D(3)} 06:00-14:00, {D(4)} 05:45-14:00, {D(5)} 06:00-14:00" and shifts(CAT)==f"{D(0)} 10:30-19:00, {D(6)} 05:45-14:00")
            ok('no overlapping shifts anywhere', sql("select count(*) from schedules a join schedules b on a.employee_id=b.employee_id and a.work_date=b.work_date and a.id<b.id and a.start_time<b.end_time and b.start_time<a.end_time")=='0')
            # Wrong year typed (Excel fills in the current year): read as the Friday it was meant to be, and say so
            wrong=next(d for d in [fri+datetime.timedelta(days=7*k) for k in range(0,12)] if not (d.month==2 and d.day==29))
            typed=wrong.replace(year=wrong.year-1)
            make_wb('/tmp/s5.xlsx',typed.isoformat(),[('Catherine',['x','x','x','x','x','6am-2pm','x'])])
            before=sql("select count(*) from schedules where work_date<'%s'"%(today-datetime.timedelta(days=200)))
            m=upload('/tmp/s5.xlsx')
            ok('wrong year: the preview says which date was used', 'The file says the week starts' in m and str(typed.year) in m and page.is_visible('[data-sch-year]'), m)
            save()
            ok('wrong year: the shift lands in the right year', sql(f"select count(*) from schedules where employee_id='{CAT}' and work_date='{(wrong+datetime.timedelta(days=5)).isoformat()}' and start_time='06:00'")=='1')
            ok('wrong year: nothing saved a year back', sql("select count(*) from schedules where work_date<'%s'"%(today-datetime.timedelta(days=200)))==before)
            ok('the calendar opens on the right month', page.evaluate('()=>scheduleMonth')==wrong.isoformat()[:7])
            # the payroll final schedule reads the date the same way
            serial=(typed-datetime.date(1899,12,30)).days
            ok('helper: Friday kept as is', page.evaluate("s=>{const w=schWeekStart(s);return !w.fixed&&!w.bad}",(fri-datetime.date(1899,12,30)).days))
            ok('helper: wrong year fixed', page.evaluate("s=>toISODate(schWeekStart(s).week)",serial)==wrong.isoformat())
            # not a Friday in any nearby year: stop, save nothing
            make_wb('/tmp/s6.xlsx',D(2),[('Catherine',['6am-2pm','x','x','x','x','x','x'])]); n=sql('select count(*) from schedules'); box=[]
            page.evaluate(f"()=>{{selectedStoreId='{KC}';go('schedule')}}"); page.wait_for_selector('#scheduleFile'); page.set_input_files('#scheduleFile','/tmp/s6.xlsx')
            page.once('dialog',lambda d:(box.append(d.message),d.accept())); page.click('button[onclick="importSchedule()"]'); page.wait_for_timeout(1000)
            ok('not a Friday: upload stops with a plain message', box and 'weeks start on a Friday' in box[0] and sql('select count(*) from schedules')==n, box)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
