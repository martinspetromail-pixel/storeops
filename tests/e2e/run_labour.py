"""Labour vs Target (v63): scheduled hours + estimated wage cost per Fri–Thu week against a weekly target per store,
bar chart over time, over/under totals, pay-period view, final schedule replaces the live one, target history, CSV."""
import os, datetime
from zoneinfo import ZoneInfo
exec(open('run_e2e.py').read().split('\ndef main():')[0])

today = datetime.datetime.now(ZoneInfo('America/Toronto')).date()
cur = today - datetime.timedelta(days=(today.weekday() - 4) % 7)          # the Friday on or before today
last = cur - datetime.timedelta(days=7); prev = cur - datetime.timedelta(days=14)
D = lambda d: d.isoformat()
def fmt(d): return d.strftime('%b ') + str(d.day)                         # payFmtShort, e.g. "Dec 4"

def setup():
    sql("delete from schedules; delete from payroll_hours; delete from payroll_final_weeks; delete from payroll_employees; delete from payroll_settings where key like 'labour%'")
    sql("insert into payroll_employees(employee_no,profile_id,full_name,hourly_rate,vac_pct) select '9001',id,full_name,20,4 from profiles where email='kc@test'")
    # last week: Kim works 5 × 8 h at Kincardine and 1 × 8 h at Port Elgin (48 h → 4 h overtime); Pat (no rate) 10 h at Port Elgin
    for i in range(5): sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{KC}',id,'{D(last+datetime.timedelta(days=i))}','s','06:00','14:00' from profiles where email='kc@test'")
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{PE}',id,'{D(last+datetime.timedelta(days=5))}','s','06:00','14:00' from profiles where email='kc@test'")
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{PE}',id,'{D(last+datetime.timedelta(days=1))}','s','12:00','22:00' from profiles where email='pe@test'")
    # the week before: live schedule says 50 h at Kincardine, but a final schedule was uploaded with 30 h → 30 h counts
    for i in range(5): sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{KC}',id,'{D(prev+datetime.timedelta(days=i))}','s','06:00','16:00' from profiles where email='kc@test'")
    sql(f"insert into payroll_final_weeks(store_id,week_start,file_name) values ('{KC}','{D(prev)}','final.xlsx')")
    for i in range(3): sql(f"insert into payroll_hours(store_id,week_start,employee_id,work_date,start_time,end_time) select '{KC}','{D(prev)}',id,'{D(prev+datetime.timedelta(days=i))}','06:00','16:00' from profiles where email='kc@test'")
    # next week, scheduled ahead: 16 h at Kincardine
    for i in range(2): sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{KC}',id,'{D(cur+datetime.timedelta(days=7+i))}','s','06:00','14:00' from profiles where email='kc@test'")
    # the owner is never counted
    sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{KC}',id,'{D(last)}','s','06:00','18:00' from profiles where email='owner@test'")

def row(page, d):
    return page.evaluate(f"()=>{{const r=[...document.querySelectorAll('#labTable tbody tr')].find(t=>t.cells[0].innerText.startsWith('{fmt(d)} –'));return r?[...r.cells].map(c=>c.innerText.trim()):null}}")

def main():
    setup()
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox']); srv = server('/home/claude/build/app', 54396); errs = []
        try:
            ctx, page = new_page(b, 54396, errs); login(page, 'owner@test'); page.wait_for_timeout(1200)
            ids = nav_ids(page)
            ok('owner menu has Labour vs Target right after Payroll', 'labour' in ids and ids.index('labour') == ids.index('payroll') + 1, ids)
            page.evaluate("go('payroll')"); page.wait_for_selector('#labLink', timeout=15000)
            ok('Payroll page links to it', 'Labour vs Target' in page.inner_text('#labLink'))
            page.click('#labLink a'); page.wait_for_selector('#labTable', timeout=15000)
            page.click("#labBody button:has-text('Kincardine')"); page.wait_for_timeout(300)
            ok('no target yet → notice offers to set one', 'Set a weekly target' in page.inner_text('#labBody'))
            r = row(page, last)
            ok('last week: 40 h at Kincardine (owner not counted)', r and r[1] == '40', r)
            ok('cost = 40 h × $20 + 4% vacation + share of 4 h overtime = $867', r and r[4].startswith('$867'), r)
            r = row(page, prev)
            ok('final schedule week uses the uploaded 30 h, not the live 50 h', r and r[1] == '30', r)

            # set targets in the pop-up
            page.click("button:has-text('Set targets')"); page.wait_for_selector('#labFrom')
            page.select_option('#labFrom', D(prev))
            page.fill(f'#labH_{KC}', '35'); page.fill(f'#labD_{KC}', '800'); page.fill(f'#labH_{PE}', '20')
            page.click('#labSave'); page.wait_for_selector('#labTable'); page.wait_for_timeout(500)
            saved = sql("select value from payroll_settings where key='labour_targets'")
            ok('targets saved in payroll_settings', f'"store_id":"{KC}","from":"{D(prev)}","hours":35,"dollars":800' in saved and '"hours":20,"dollars":null' in saved, saved)
            r = row(page, last)
            ok('last week: target 35 h → ▲ 5 h over', r and r[2] == '35' and '5 h over' in r[3], r)
            ok('last week: target $800 → ▲ $67 over', r and r[5] == '$800' and '$67 over' in r[6], r)
            r = row(page, prev)
            ok('week before: 30 h vs 35 → ▼ 5 h under', r and '5 h under' in r[3], r)
            ok('chart: over-target part drawn red, target line dashed', page.locator('#labSvg .lab-over').count() >= 1 and page.locator('#labSvg .lab-target').count() >= 1)
            ok('chart: next week shown as scheduled ahead', page.locator('#labSvg .lab-bar.ahead').count() >= 1 and 'Scheduled ahead' in page.inner_text('#labChart'))
            txt = page.inner_text('#labBody')
            ok('tiles: last finished weeks total over/under', 'Last 4 finished weeks, total' in txt and 'on target' in txt, txt[:400])  # +5 and −5
            # hover tooltip on last week's bar
            n = page.locator('#labSvg .lab-hit').count()
            page.locator('#labSvg .lab-hit').nth(n - 4).hover(); page.wait_for_timeout(200)
            tip = page.inner_text('#labTip')
            ok('hover shows the week, hours, target and over/under', fmt(last) in tip and '40 h' in tip and 'target 35 h' in tip and 'over' in tip, tip)

            page.click("#labBody button:has-text('$ Cost')"); page.wait_for_timeout(300)
            ok('$ view: chart switches to cost', 'Estimated cost' in page.inner_text('#labChart'))
            page.click("#labBody button:has-text('Hours')"); page.wait_for_timeout(200)

            page.click("#labBody button:has-text('Both stores')"); page.wait_for_timeout(300)
            r = row(page, last)
            ok('both stores: 58 h vs 55 h target → 3 h over', r and r[1] == '58' and r[2] == '55' and '3 h over' in r[3], r)
            ok('both stores: no $ target shown when Port Elgin has none', r and r[5] == '—', r)
            ok('hours with no pay rate are flagged', 'have no pay rate' in page.inner_text('#labBody') and '10 h no rate' in r[4], r)

            page.click("#labBody button:has-text('Kincardine')"); page.click("#labBody button:has-text('By pay period')"); page.wait_for_timeout(300)
            pp = page.evaluate("()=>{LAB.group='week';const w=labRows();LAB.group='period';const p=labRows();return {w:w.map(x=>[x.ws,x.hours]),p:p.map(x=>[x.ws,x.we,x.hours,x.tHours])}}")
            per = [p for p in pp['p'] if p[0] <= D(last) <= p[1]][0]
            wsum = sum(h for ws, h in pp['w'] if per[0] <= ws <= per[1])
            ok('pay period view adds its two weeks and both targets (35 + 35)', per[3] == 70 and abs(per[2] - wsum) < 1e-6, (per, wsum))
            page.click("#labBody button:has-text('By week')"); page.wait_for_timeout(200)

            # new target from this week does not change last week
            page.click("button:has-text('Set targets')"); page.wait_for_selector('#labFrom')
            page.fill(f'#labH_{KC}', '30'); page.click('#labSave'); page.wait_for_selector('#labTable'); page.wait_for_timeout(500)
            r = row(page, last); rn = row(page, cur + datetime.timedelta(days=7))
            ok('a new target applies from its week on; last week keeps 35', r and r[2] == '35' and rn and rn[2] == '30', (r, rn))

            with page.expect_download() as dl: page.click("#labBody button:has-text('Download CSV')")
            csvtxt = open(dl.value.path()).read()
            ok('CSV download has weeks with over/under', f'"{D(last)}","{D(last+datetime.timedelta(days=6))}","done",40,35,5,866.67,800,66.67,0' in csvtxt, csvtxt[:300])

            page.set_viewport_size({'width': 390, 'height': 800}); page.wait_for_timeout(700)
            ow = page.evaluate("()=>{const c=document.getElementById('labChart');return [c.scrollWidth,c.clientWidth,document.getElementById('labSvg').getBoundingClientRect().width]}")
            ok('phone: chart fits the screen', ow[0] <= ow[1] + 1 and ow[2] <= 390, ow)
            fs = page.evaluate("()=>document.querySelector('#labSvg .lab-ax').getBoundingClientRect().height")
            ok('phone: chart is redrawn at phone width so labels stay readable', fs >= 10, fs)
            page.locator('#labChart').screenshot(path='/tmp/claude-0/s/853054187956/scratchpad/labour_phone_chart.png')
            page.screenshot(path='/tmp/claude-0/s/853054187956/scratchpad/labour_phone.png', full_page=True)
            page.set_viewport_size({'width': 1280, 'height': 900}); page.wait_for_timeout(300)
            page.screenshot(path='/tmp/claude-0/s/853054187956/scratchpad/labour_desktop.png', full_page=True)
            ctx.close()

            # staff can't open it
            ctx, page = new_page(b, 54396, errs); login(page, 'kc@test'); page.wait_for_timeout(800)
            page.evaluate("go('labour')"); page.wait_for_timeout(800)
            ok('staff: not in menu and the page sends them away', 'labour' not in nav_ids(page) and 'Labour vs Target' not in page.inner_text('#content'))
            ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket', 'net::', 'status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
