"""Canadian Tire Retailer Charge Summary import + Excel export."""
import os, shutil
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    os.makedirs('/tmp/ctfiles',exist_ok=True)
    shutil.copy('/home/claude/roy/share.pdf','/tmp/ctfiles/SHARE1000000052.pdf'); shutil.copy('/home/claude/roy/share.pdf','/tmp/ctfiles/copy_of_same.pdf')
    other=[f for f in os.listdir('/home/claude/inputs') if f.lower().endswith('.pdf')][0]; shutil.copy('/home/claude/inputs/'+other,'/tmp/ctfiles/not_a_statement.pdf')
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54369); errs=[]
        try:
            ctx,page=new_page(b,54369,errs); login(page,'kc@test'); page.evaluate("go('invoices')"); page.wait_for_timeout(2500)
            ok('staff do not see the royalties card', page.query_selector('#ctCard')==None and 'royalties' not in page.inner_text('#content').lower()); ctx.close()
            ctx,page=new_page(b,54369,errs); login(page,'owner@test'); page.select_option('#storeSelect','ALL'); page.evaluate("go('invoices')"); page.wait_for_selector('#ctFiles',timeout=15000)
            page.set_input_files('#ctFiles',['/tmp/ctfiles/SHARE1000000052.pdf','/tmp/ctfiles/copy_of_same.pdf','/tmp/ctfiles/not_a_statement.pdf'])
            page.click('#ctUploadBtn'); page.wait_for_function("()=>/imported/.test(document.getElementById('ctStatus')?.innerText||'')",timeout=30000); msg=page.inner_text('#ctStatus'); print('  ',msg.replace('\n',' | '))
            ok('batch: 1 imported, 1 duplicate skipped, 1 rejected', '1 imported' in msg and '1 already imported' in msg and '1 could not be read' in msg and 'not a Canadian Tire' in msg)
            r=sql(f"select s.name||'|'||summary_no||'|'||week_no||'|'||period_end||'|'||allowances||'|'||allowances_hst||'|'||adjustments||'|'||adjustments_hst||'|'||royalties||'|'||royalties_hst||'|'||jsonb_array_length(lines) from ct_charge_summaries c join stores s on s.id=c.store_id")
            ok('values match the statement, routed to Kincardine', r=='Kincardine|512|48|2026-11-22|3992.79|519.06|-503.59|-65.47|3414.30|443.86|32', r)
            t=page.inner_text('#ctCard'); ok('listed with net credit', '$1,222.75' in t and 'Kincardine week 48' in t, t[:300])
            page.click('#ctCard >> text=Details'); page.wait_for_selector('#modal >> text=JOHN PLAYER REBATE'); ok('details show the line items', 'Car Wash Commission' in page.inner_text('#modal')); page.evaluate('closeModal()')
            with page.expect_download() as dl: page.click('#ctCard >> text=Royalties & commission (Excel)')
            dl.value.save_as('/tmp/ct.xlsx')
            import openpyxl; wb=openpyxl.load_workbook('/tmp/ct.xlsx'); ws=wb['2026']
            hdr=[ws.cell(2,c).value for c in range(14,24)]; row=[ws.cell(50,c).value for c in range(14,24)]; print('  ',hdr,row)
            ok('sheet layout matches yours (1083 left, 1053 right, same headings)', ws['A1'].value==1083 and ws['N1'].value==1053 and hdr==['Week','Date','Allowances','HST','Adjustments','HST','Royalties','HST','Total Debit/Credit','Gross HST'])
            ok('week 48 Kincardine row filled', row[0]==48 and row[2]==3992.79 and row[3]==519.06 and row[4]==-503.59 and row[5]==-65.47 and row[6]==3414.3 and row[7]==443.86 and row[8]=='=P50+Q50-R50-S50-T50-U50' and row[9]=='=Q50-U50-S50', str(row))
            ok('line items sheet', wb['Line items'].max_row==33)
            # a statement that arrived by email (filed in the inbox by the email function) is imported when the card opens
            import urllib.request, hashlib
            data=open('/home/claude/roy/share.pdf','rb').read(); pe_pdf=data  # same file: should be detected as already imported
            urllib.request.urlopen(urllib.request.Request('http://localhost:54369/__putfile?key=storeops-invoices/ct-inbox/e1.pdf',data=data,method='POST'))
            sql("insert into storage.objects(bucket_id,name) values('storeops-invoices','ct-inbox/e1.pdf')")
            sql(f"insert into ct_statement_inbox(file_path,file_name,sender,sha256) values('ct-inbox/e1.pdf','SHARE1000000052.pdf','CTC','{hashlib.sha256(data).hexdigest()}')")
            page.evaluate("ctRenderCard()"); page.wait_for_function("()=>/From email/.test(document.getElementById('ctStatus')?.innerText||'')",timeout=20000)
            ok('emailed duplicate statement recognised as already imported', '1 already imported' in page.inner_text('#ctStatus') and sql("select count(*) from ct_statement_inbox where imported_at is not null")=='1', page.inner_text('#ctStatus'))
            sql("delete from ct_charge_summaries"); sql("update ct_statement_inbox set imported_at=null")
            page.evaluate("window._ctMsg='';ctRenderCard()"); page.wait_for_function("()=>/From email/.test(document.getElementById('ctStatus')?.innerText||'')",timeout=20000)
            ok('emailed statement imported automatically when the card opens', '1 imported' in page.inner_text('#ctStatus') and sql("select week_no||'/'||file_path from ct_charge_summaries")=='48/ct-inbox/e1.pdf', page.inner_text('#ctStatus'))
            page.once('dialog',lambda d:d.accept()); page.click('#ctCard >> text=Delete'); page.wait_for_timeout(1500); ok('delete works', sql("select count(*) from ct_charge_summaries")=='0')
            ok('no browser errors', not [e for e in errs if 'shift_transfers' not in e and 'follow' not in e and 'WebSocket' not in e and 'net::' not in e and 'status of 4' not in e and 'standardFont' not in e], str(errs)[:400])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
