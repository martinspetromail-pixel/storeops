"""Pay rates are blurred on Payroll until the owner taps Show pay rates (v44zh); leaving the page hides them again."""
import os
exec(open('run_e2e.py').read().split('\ndef main():')[0])
def main():
    sql("insert into payroll_employees(employee_no,profile_id,full_name,hourly_rate) select '9001',id,full_name,17.60 from profiles where email='kc@test' on conflict do nothing")
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{KC}',p.id,(now() at time zone 'America/Toronto')::date-g,'s','06:00','14:00' from profiles p, generate_series(1,16) g where p.email='kc@test'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54395); errs=[]
        try:
            ctx,page=new_page(b,54395,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate("go('payroll')"); page.wait_for_selector('#payRateToggle',timeout=15000); page.wait_for_timeout(1500)
            n=page.locator('.pay-sens').count()
            blur=lambda:page.evaluate("()=>[...document.querySelectorAll('.pay-sens')].map(e=>getComputedStyle(e).filter)")
            ok('pay rates are on the page but blurred', n>0 and all('blur' in f for f in blur()), (n,blur()[:2]))
            page.click('#payRateToggle'); page.wait_for_timeout(300)
            ok('Show pay rates reveals them', all(f=='none' for f in blur()) and 'Hide' in page.inner_text('#payRateToggle'))
            page.evaluate("go('schedule')"); page.wait_for_timeout(800); page.evaluate("go('payroll')"); page.wait_for_selector('#payRateToggle'); page.wait_for_timeout(1500)
            ok('leaving Payroll hides them again', all('blur' in f for f in blur()) and 'Show' in page.inner_text('#payRateToggle'))
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
