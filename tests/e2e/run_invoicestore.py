"""v81: emailed invoices whose store is in doubt are flagged, skipped by Approve all, and can be moved to the other store; Next Smooth Green matches."""
import json
exec(open('run_e2e.py').read().split('\ndef main():')[0])
OWN=sql("select id from profiles where role='owner' limit 1")
PE=sql("select id from stores where name='Port Elgin'")
def add(name,flags,notes,status='review'):
    d={'supplier':'Core-Mark','invoice_number':name,'invoice_date':sql('select current_date'),'subtotal':100,'hst':13,'gst':0,'other_tax':0,'total':113,'items':[],'review_notes':notes}
    return sql(f"insert into invoice_submissions(store_id,uploaded_by,file_name,mime_type,storage_path,status,extracted_data,review_flags) values('{KC}','{OWN}','{name}','image/jpeg','x/{name}','{status}','{json.dumps(d)}'::jsonb,array[{','.join(repr(f) for f in flags)}]::text[]) returning id").split('\n')[0]
def main():
    a=add('unsure.pdf',['store_check','date_check'],['Store: neither says','Date note']); add('both.pdf',['both_stores'],['Store: same']); clean=add('fine.pdf',[],[]); done=add('done.pdf',[],[],'approved')
    sql("insert into storage.objects(bucket_id,name) values('storeops-invoices','x/fine.pdf')")
    sql(f"insert into invoice_email_log(submission_id,store_id) values('{a}','{KC}')")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54394); errs=[]
        try:
            ctx,page=new_page(b,54394,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.on('dialog',lambda d:d.accept())
            page.evaluate("go('invoices')"); page.wait_for_selector('text=Saved invoices'); page.wait_for_timeout(1000)
            row=lambda n:page.locator(f"tr:has-text('{n}')").first
            ok('store not known: amber, says why',  'inv-amber' in (row('unsure.pdf').get_attribute('class') or '') and 'store not known' in row('unsure.pdf').inner_text(), row('unsure.pdf').inner_text())
            ok('already at the other store: amber, says why', 'already under the other store' in row('both.pdf').inner_text())
            ok('normal invoice: no colour, no Move button', 'inv-flag' not in (row('fine.pdf').get_attribute('class') or '') and 'Move to' not in row('fine.pdf').inner_text())
            names=page.evaluate("invoiceCleanList().map(x=>x.file_name)"); ok('Approve all skips the doubtful ones', 'fine.pdf' in names and 'unsure.pdf' not in names and 'both.pdf' not in names, names)
            row('unsure.pdf').locator('text=Move to Port Elgin').click(); page.wait_for_timeout(1500)
            r=sql(f"select store_id||' '||array_to_string(review_flags,',')||' '||(extracted_data->>'review_notes') from invoice_submissions where id='{a}'")
            ok('moved to Port Elgin; store flag and note cleared, date flag kept', r.startswith(PE) and 'date_check' in r and 'store_check' not in r and 'Store:' not in r and 'Date note' in r, r)
            ok('email record follows', sql(f"select store_id from invoice_email_log where submission_id='{a}'")==PE)
            urllib.request.urlopen(urllib.request.Request('http://localhost:54394/__putfile?key=storeops-invoices/x/fine.pdf',data=b'x',method='POST'))
            page.evaluate(f"reviewSavedInvoice('{clean}')"); page.wait_for_timeout(1200)
            ok('Move is also in the review form', page.locator(".modal >> text=Move to Port Elgin").count()==1)
            e=page.evaluate(f"client.rpc('storeops_move_invoice_store',{{p_id:'{done}',p_store:'{PE}'}}).then(r=>r.error&&r.error.message)"); ok('approved invoices are refused', 'not approved' in (e or ''), e)
            m=page.evaluate("""()=>{const L=[['Next Smooth',25],['Next King',25],['Next King',20],['Next Xtra King',25]].map(([name,size])=>({name,size,aliases:[],active:true}));const f=(t,s)=>swMatch(t,'',s,L)?.name;return [f('NEXT SMOOTH GREEN KS ON KING 25',25),f('NEXT KS ORIGINAL ON KING 25',25),f('NEXT XTRA RED KS ON KING 25',25)]}""")
            ok('Next Smooth Green matches Next Smooth; Next King and Xtra unchanged', m==['Next Smooth','Next King','Next Xtra King'], m)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
