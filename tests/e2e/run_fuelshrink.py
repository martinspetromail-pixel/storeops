"""Fuel Shrink Log (v69): staff photo → Claude reads the day rows → staff check and save → totals, YTD and % of sales
→ the work computer prints each new upload once. Store privacy, re-uploads, Excel."""
import os, json, zipfile, re, datetime
import openpyxl
exec(open('run_e2e.py').read().split('\ndef main():')[0])
W45=[('2026-11-02',0,20849,-139,0,1610,-9,0,2054,-17),('2026-11-03',49052,25953,-299,8024,2385,10,0,1718,-13),
     ('2026-11-04',0,23762,-155,0,1981,-8,0,1823,-11),('2026-11-05',46168,27161,-68,4003,1952,-15,5490,1955,16),
     ('2026-11-06',0,26764,-124,0,1815,-6,0,3176,-18),('2026-11-07',53587,20745,-11,0,1836,-8,4031,1788,7),
     ('2026-11-08',0,19894,-151,0,1306,-5,0,1419,-4),('2026-11-09',None,23944,-468,None,2083,-80,None,2387,15)]
COLS=['rul_delivery','rul_sales','rul_shrink','pul_delivery','pul_sales','pul_shrink','dsl_delivery','dsl_sales','dsl_shrink']
def fake(days,unclear=(),station='1053'):
    json.dump({'station':station,'days':[dict(date=d[0],**dict(zip(COLS,d[1:]))) for d in days],'unclear':list(unclear)},open('/tmp/fs_fake.json','w'))
def fake_workbook(path):
    # a filled-in copy of the template with made-up numbers for weeks 1 and 2 (not real store data)
    t=zipfile.ZipFile('/home/claude/build/app/templates/fuel-shrink-template.xlsx'); out=zipfile.ZipFile(path,'w',zipfile.ZIP_DEFLATED)
    def put(x,ref,v): return re.sub(rf'<c r="{ref}"([^>]*?)(?:/>|>.*?</c>)',lambda m:f'<c r="{ref}"{m.group(1)}><v>{v}</v></c>',x,count=1)
    for n in t.namelist():
        d=t.read(n)
        if n=='xl/worksheets/sheet1.xml':
            x=put(d.decode(),'J1',2077)
            for i in range(14):
                r=5+i if i<7 else 14+i-7
                for col,v in zip('DEFHIJLMN',[0,10000+i,-10-i,0,1000,-1,0,2000,i%3-1]): x=put(x,f'{col}{r}',v)
            d=x.encode()
        out.writestr(t.getinfo(n),d)
    out.close()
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
            ok('sheet shows the workbook tab (Weeks 45-48)', page.input_value('#fsStart')=='2026-11-02' and 'Weeks 45-48, 2026 · Station #1053' in page.inner_text('#fsSheetTitle'))
            t=page.inner_text('#fsSheet')
            rs=sum(d[2] for d in W45[:7]); rk=sum(d[3] for d in W45[:7])
            ok('week 45 totals and % of sales', f"{rs:,}" in t and f"{rk:,}".replace('-','') in t and f"{rk/rs*100:.2f}" in t, t[:900])
            ok('week 46 shows Monday only', '23,944' in t and '-1.95' in t, t[900:1800])
            ok('four weeks on the sheet', all(w in t for w in ['45','46','47','48']) and '30-Nov-26' not in t)
            # re-upload with Monday corrected → one changed day
            fake([('2026-11-09',0,23944,-468,0,2083,-80,0,2387,15),('2026-11-10',0,24000,-50,0,2000,-5,0,2100,3)])
            page.set_input_files('#fsUploadCard input[type=file]',photo); page.wait_for_selector('#fsReview',timeout=30000)
            ok('a day already saved with other numbers is marked', page.locator('#fsReview tr.chg').count()==1)
            page.click('#fsSave'); page.wait_for_timeout(2000)
            ok('second upload saved, 1 changed', sql("select day_count||'|'||changed_count from fuel_shrink_uploads order by created_at desc limit 1")=='2|1')
            # a week that runs into the next tab (Sunday Nov 29 = week 48, Monday Nov 30 = week 49)
            fake([('2026-11-29',0,20000,-20,0,1500,-2,0,1800,1),('2026-11-30',0,21000,-30,0,1600,-3,0,1900,2)])
            page.set_input_files('#fsUploadCard input[type=file]',photo); page.wait_for_selector('#fsReview',timeout=30000); page.click('#fsSave'); page.wait_for_timeout(2000)
            ok('the newest tab is shown after saving', 'Weeks 49-52, 2026' in page.inner_text('#fsSheetTitle'))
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
            page.check(f'[data-fs-auto="{PEs}"]'); page.wait_for_function("(window._fsPrints||[]).length==4",timeout=30000); page.wait_for_timeout(1000)
            p=page.evaluate("window._fsPrints[0]")
            ok('new uploads print by themselves', sql("select count(*) from fuel_shrink_uploads where printed_at is null")=='0' and 'Gasoline Shrinkage Control Log - Station #</td>' in p and '>1053</td>' in p and '- Weeks 45-48</title>' in p and f'>{rs}</td>' in p, p[:300])
            ok('printout looks like the workbook: dates, 2-decimal %, #DIV/0! on empty weeks, slashed boxes, footer', '>2-Nov-26</td>' in p and f'>{rk/rs*100:.2f}</td>' in p and '>#DIV/0!</td>' in p
               and p.count('class="dg"')==12 and p.count('class="gy"')==8 and 'CANADIAN TIRE PETROLEUM' in p and '>Week #</td>' in p and '>YTD Total</td>' in p)
            pr=page.evaluate("window._fsPrints")
            ok('an upload across two tabs prints both sheets', 'Weeks 45-48' in pr[2] and '>20000</td>' in pr[2] and 'Weeks 49-52' in pr[3] and '>21000</td>' in pr[3])
            ok('printed by whom is kept', sql("select count(*) from fuel_shrink_uploads where printed_by is not null")=='3')
            page.evaluate("window._fsLastPrint=null"); page.evaluate("fsPoll()"); page.wait_for_timeout(2500)
            ok('nothing prints twice', page.evaluate("window._fsLastPrint")==None)
            page.evaluate("go('fuelshrink')"); page.wait_for_selector('#fsUploads button:text-is("Print again")')
            page.evaluate("window._fsPrints=[]")
            page.locator('#fsUploads button:text-is("Print again")').first.click(); page.wait_for_timeout(800)
            page.evaluate("fsPoll()"); page.wait_for_function("window._fsLastPrint",timeout=20000)
            page.wait_for_function("window._fsPrints.length==2",timeout=20000)
            ok('Print again prints it once more', '>20000</td>' in page.evaluate("window._fsPrints[0]") and '>21000</td>' in page.evaluate("window._fsPrints[1]"))
            ok('the setting stays on this computer only', page.evaluate("localStorage.getItem('storeops_fs_autoprint')")==json.dumps([PEs]).replace(' ',''))
            page.fill('#fsStart','2026-11-04'); page.dispatch_event('#fsStart','change'); page.wait_for_timeout(1000)
            ok('any date picks its Monday', page.input_value('#fsStart')=='2026-11-02')
            with page.expect_download() as dl: page.click('button:text-is("⬇ Excel")')
            xp='/tmp/fs_download.xlsx'; dl.value.save_as(xp); wb=openpyxl.load_workbook(xp)
            w45=wb['Weeks 45-48']; w49=wb['Weeks 49-52']; w1=wb['Weeks 1-4']
            ok('Excel is your yearly workbook, filled in', dl.value.suggested_filename=='Gasoline Shrinkage Control Log - Port Elgin - 2026.xlsx' and w1['J1'].value==1053 and w1['C5'].value==datetime.datetime(2025,12,29)
               and w45['E5'].value==20849 and w45['D10'].value==53567 and w45['F11'].value==-151 and w45['D14'].value==0 and w45['E15'].value==24000 and w45['N32'].value is None
               and w45['E12'].value=='=SUM(E5:E11)' and w45['E38'].value==20000 and w49['E5'].value==21000 and w1['E5'].value is None, dl.value.suggested_filename)
            z=zipfile.ZipFile(xp); ok('Excel recalculates when opened', b'fullCalcOnLoad="1"' in z.read('xl/workbook.xml'))
            # owner brings in past weeks for Kincardine from a filled-in workbook
            KTOT=sum(10000+i for i in range(14))-10001+1  # Dec 30 was already saved as 1 litre and is kept
            KCs=sql("select id from stores where name='Kincardine'"); fake_workbook('/tmp/fs_import.xlsx')
            sql(f"insert into fuel_shrink_days(store_id,log_date,rul_sales) values('{KCs}','2025-12-30',1)")
            page.select_option('#fsStore',KCs); page.wait_for_selector('#fsImpFile',state='attached'); page.set_input_files('#fsImpFile','/tmp/fs_import.xlsx'); page.wait_for_selector('#fsImpGo')
            t=page.inner_text('#fsImportCard')
            ok('import finds the filled-in days', 'Found 14 days (29-Dec-25 to 11-Jan-26), station #2077' in t and '13 are new' in t and '1 already saved will be kept' in t, t)
            page.click('#fsImpGo'); page.wait_for_selector('#fsUploads .task'); page.wait_for_timeout(800)
            ok('past weeks saved, the day already there kept', sql(f"select count(*)||'|'||sum(rul_sales)::int from fuel_shrink_days where store_id='{KCs}'")==f"14|{KTOT}")
            ok('an import is not printed', sql(f"select source||'|'||(printed_at is not null)||'|'||station from fuel_shrink_uploads where store_id='{KCs}'")=='excel|true|2077' and 'Imported from Excel' in page.inner_text('#fsUploads'))
            page.fill('#fsStart','2026-01-07'); page.dispatch_event('#fsStart','change'); page.wait_for_timeout(1000)
            t=page.inner_text('#fsSheet')
            ok('YTD starts at week 1 (Dec 29)', 'Weeks 1-4, 2026' in page.inner_text('#fsSheetTitle') and f"{KTOT:,}" in t, t[:600])
            ctx.close()
            bad=[e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])]
            ok('no browser errors', not bad, str(bad)[:600])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
