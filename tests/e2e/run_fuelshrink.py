"""Fuel Shrink Log (v69): staff photo → Claude reads the day rows → staff check and save → totals, YTD and % of sales
→ the work computer prints each new upload once. Store privacy, re-uploads, Excel."""
import os, json, zipfile
exec(open('run_e2e.py').read().split('\ndef main():')[0])
W45=[('2026-11-02',0,20849,-139,0,1610,-9,0,2054,-17),('2026-11-03',49052,25953,-299,8024,2385,10,0,1718,-13),
     ('2026-11-04',0,23762,-155,0,1981,-8,0,1823,-11),('2026-11-05',46168,27161,-68,4003,1952,-15,5490,1955,16),
     ('2026-11-06',0,26764,-124,0,1815,-6,0,3176,-18),('2026-11-07',53587,20745,-11,0,1836,-8,4031,1788,7),
     ('2026-11-08',0,19894,-151,0,1306,-5,0,1419,-4),('2026-11-09',None,23944,-468,None,2083,-80,None,2387,15)]
COLS=['rul_delivery','rul_sales','rul_shrink','pul_delivery','pul_sales','pul_shrink','dsl_delivery','dsl_sales','dsl_shrink']
def fake(days,unclear=(),station='1053'):
    json.dump({'station':station,'days':[dict(date=d[0],**dict(zip(COLS,d[1:]))) for d in days],'unclear':list(unclear)},open('/tmp/fs_fake.json','w'))
def main():
    PEs=sql("select id from stores where name='Port Elgin'")
    photo='/home/claude/tests/e2e/invoice-photo.jpg'
    fake(W45,['Nov 7 RUL deliveries 53587 or 53567'])
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54393); errs=[]
        try:
            ctx,page=new_page(b,54393,errs); login(page,'pe@test'); page.wait_for_timeout(2500)
            ok('ISO week numbers match the sheet (45, 46)', page.evaluate("[fsWeekNo('2026-11-02'),fsWeekNo('2026-11-08'),fsWeekNo('2026-11-09'),fsWeekNo('2026-11-16'),fsWeekNo('2027-01-01'),fsWeekNo('2026-01-01')]")==[45,45,46,47,53,1])
            ok('staff menu has Fuel Shrink Log', 'Fuel Shrink Log' in page.inner_text('#sideNav'))
            page.evaluate("go('fuelshrink')"); page.wait_for_selector('#fsUploadCard input[type=file]',state='attached')
            ok('staff page has no store picker', not page.is_visible('#fsStore'))
            page.set_input_files('#fsUploadCard input[type=file]',photo); page.wait_for_selector('#fsReview',timeout=30000)
            ok('every filled day is read into the table', page.locator('#fsReview tbody tr').count()==8)
            ok('unsure digits are flagged', '53587 or 53567' in page.inner_text('#fsUploadCard'))
            ok('station number read', page.input_value('#fsStation')=='1053')
            ok('photo stored in the store folder', sql(f"select count(*) from storage.objects where bucket_id='storeops-paperwork' and name like '{PEs}/shrink/%'")=='1')
            ok('blank cells stay blank', page.input_value('#fsReview tbody tr:nth-child(8) input[data-c=rul_delivery]')=='')
            # staff fix one number before saving
            page.fill('#fsReview tbody tr:nth-child(6) input[data-c=rul_delivery]','53567'); page.dispatch_event('#fsReview tbody tr:nth-child(6) input[data-c=rul_delivery]','change')
            page.click('#fsSave'); page.wait_for_selector('#fsUploads .task',timeout=15000); page.wait_for_timeout(800)
            ok('8 days saved', sql(f"select count(*) from fuel_shrink_days where store_id='{PEs}'")=='8')
            ok('the fix was saved', sql(f"select rul_delivery from fuel_shrink_days where store_id='{PEs}' and log_date='2026-11-07'")=='53567.0')
            ok('upload waits for the work computer', sql(f"select day_count||'|'||first_date||'|'||last_date||'|'||(printed_at is null)||'|'||uploaded_name||'|'||station from fuel_shrink_uploads")=='8|2026-11-02|2026-11-09|true|Pat PE|1053')
            ok('sheet starts on the Monday of the upload', page.input_value('#fsStart')=='2026-11-02')
            t=page.inner_text('#fsSheet')
            rs=sum(d[2] for d in W45[:7]); rk=sum(d[3] for d in W45[:7])
            ok('week 45 totals and % of sales', f"{rs:,}" in t and f"{rk:,}".replace('-','') in t and f"{rk/rs*100:.2f}%" in t, t[:900])
            ok('week 46 shows Monday only', '23,944' in t and '-1.95%' in t, t[900:1800])
            ok('four weeks on the sheet', all(w in t for w in ['45','46','47','48']) and '30-Nov-26' not in t)
            # re-upload with Monday corrected → one changed day
            fake([('2026-11-09',0,23944,-468,0,2083,-80,0,2387,15),('2026-11-10',0,24000,-50,0,2000,-5,0,2100,3)])
            page.set_input_files('#fsUploadCard input[type=file]',photo); page.wait_for_selector('#fsReview',timeout=30000)
            ok('a day already saved with other numbers is marked', page.locator('#fsReview tr.chg').count()==1)
            page.click('#fsSave'); page.wait_for_timeout(2000)
            ok('second upload saved, 1 changed', sql("select day_count||'|'||changed_count from fuel_shrink_uploads order by created_at desc limit 1")=='2|1')
            ok('future dates refused', page.evaluate("fsCheckDraft({days:[{date:'2099-01-01',rul_sales:1}]})").startswith('01-Jan-99'))
            ctx.close()
            # other store's staff
            ctx,page=new_page(b,54393,errs); login(page,'kc@test'); page.wait_for_timeout(2000)
            seen=page.evaluate("async()=>{const a=await client.from('fuel_shrink_days').select('log_date');const b=await client.from('fuel_shrink_uploads').select('id');return (a.data||[]).length+(b.data||[]).length}")
            ok('Kincardine staff cannot see Port Elgin numbers', seen==0)
            w=page.evaluate(f"async()=>{{const r=await client.from('fuel_shrink_days').insert({{store_id:'{PEs}',log_date:'2026-11-11',rul_sales:1}});return !!r.error}}")
            ok('and cannot write them', w)
            ctx.close()
            # the work computer (owner signed in), printing Port Elgin
            ctx,page=new_page(b,54393,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            page.evaluate("go('fuelshrink')"); page.wait_for_selector('#fsStore')
            page.select_option('#fsStore',PEs); page.wait_for_selector(f'[data-fs-auto="{PEs}"]')
            page.on('response',lambda r: r.status==400 and print('400:',r.url))
            page.check(f'[data-fs-auto="{PEs}"]'); page.wait_for_function("(window._fsPrints||[]).length==2",timeout=20000); page.wait_for_timeout(1000)
            p=page.evaluate("window._fsPrints[0]")
            ok('new uploads print by themselves', sql("select count(*) from fuel_shrink_uploads where printed_at is null")=='0' and 'Station # <u>1053</u>' in p and 'Port Elgin' in p and f"{rs:,}" in p, p[:300])
            ok('printed by whom is kept', sql("select count(*) from fuel_shrink_uploads where printed_by is not null")=='2')
            page.evaluate("window._fsLastPrint=null"); page.evaluate("fsPoll()"); page.wait_for_timeout(2500)
            ok('nothing prints twice', page.evaluate("window._fsLastPrint")==None)
            page.evaluate("go('fuelshrink')"); page.wait_for_selector('#fsUploads button:text-is("Print again")')
            page.locator('#fsUploads button:text-is("Print again")').first.click(); page.wait_for_timeout(800)
            page.evaluate("fsPoll()"); page.wait_for_function("window._fsLastPrint",timeout=20000)
            ok('Print again prints it once more', '24,000' in page.evaluate("window._fsLastPrint"))
            ok('the setting stays on this computer only', page.evaluate("localStorage.getItem('storeops_fs_autoprint')")==json.dumps([PEs]).replace(' ',''))
            page.fill('#fsStart','2026-11-04'); page.dispatch_event('#fsStart','change'); page.wait_for_timeout(1000)
            ok('any date picks its Monday', page.input_value('#fsStart')=='2026-11-02')
            with page.expect_download() as dl: page.click('button:text-is("⬇ Excel")')
            z=zipfile.ZipFile(dl.value.path()); xml=''.join(z.read(n).decode() for n in z.namelist() if n.startswith('xl/'))
            ok('Excel has the station, days and totals', 'Gasoline Shrinkage Control Log' in xml and '1053' in xml and f'<v>{rs}</v>' in xml and 'YTD Total' in xml, dl.value.suggested_filename)
            ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
