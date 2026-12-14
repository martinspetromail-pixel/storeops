"""Batch scan (v44zo): "Remove duplicates" deletes flagged copies but always keeps one copy of each invoice."""
import uuid
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    owner=sql("select id from profiles where email='owner@test'"); batch=str(uuid.uuid4())
    def sub(name,flags='{}',dup=None,status='review',mins=0,b=batch):
        i=str(uuid.uuid4()); sql(f"""insert into invoice_submissions(id,store_id,uploaded_by,file_name,mime_type,storage_path,status,review_flags,duplicate_of,batch_id,extracted_data,created_at)
          values('{i}','{KC}','{owner}','{name}','image/jpeg','{KC}/{i}.jpg','{status}','{flags}',{f"'{dup}'" if dup else 'null'},{f"'{b}'" if b else 'null'},'{{"supplier":"Pepsi","total":10}}',now()-interval '{60-mins} minutes')""")
        sql(f"insert into storage.objects(bucket_id,name) values('storeops-invoices','{KC}/{i}.jpg')"); return i
    A=sub('Scan #1'); B=sub('Scan #2','{duplicate}',A,mins=1)
    C=sub('Scan #3','{duplicate}',None,mins=2); D=sub('Scan #4','{duplicate}',C,mins=3); sql(f"update invoice_submissions set duplicate_of='{D}' where id='{C}'")
    E=sub('Scan #5','{duplicate}',None,mins=4)   # matches an approved invoice: no duplicate_of
    R=sub('Old rejected','{}',None,status='rejected',mins=-30,b=None); F=sub('Scan #6','{duplicate}',R,mins=5)
    # C flags D and D flags C: C was set with duplicate_of D above; E keeps null
    sql(f"update invoice_submissions set duplicate_of=null where id='{E}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54411); errs=[]
        try:
            ctx,page=new_page(b,54411,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            page.evaluate("go('invoices')"); page.wait_for_timeout(1500)
            page.evaluate(f"showBatchSummary('{batch}')"); page.wait_for_selector('text=Batch scan summary')
            ok('button shows the number flagged', page.locator('button:has-text("Remove 5 duplicates")').count()==1)
            msgs=[]
            page.on('dialog',lambda d:(msgs.append(d.message),d.accept()))
            page.click('button:has-text("Remove 5 duplicates")'); page.wait_for_timeout(2500)
            left=set(sql(f"select file_name from invoice_submissions where batch_id='{batch}' order by file_name").splitlines())
            ok('copy of a kept scan removed (#2)', 'Scan #2' not in left)
            ok('copy of an approved invoice removed (#5)', 'Scan #5' not in left)
            ok('two scans flagging each other: newer removed, older kept', 'Scan #3' in left and 'Scan #4' not in left, left)
            ok('copy of a rejected scan kept (only copy)', 'Scan #6' in left)
            ok('original never touched', 'Scan #1' in left)
            ok('confirm says what is kept', msgs and 'Delete 3 duplicate scans' in msgs[0] and '2 flagged scans are kept' in msgs[0], msgs)
            ok('photos deleted with them', sql(f"select count(*) from storage.objects where bucket_id='storeops-invoices' and name in ('{KC}/{B}.jpg','{KC}/{D}.jpg','{KC}/{E}.jpg')")=='0')
            ok('summary refreshed', page.locator('button:has-text("Remove 2 duplicates")').count()==1)
            page.click('button:has-text("Remove 2 duplicates")'); page.wait_for_timeout(1500)
            ok('nothing more is removed when only single copies are left', set(sql(f"select file_name from invoice_submissions where batch_id='{batch}'").splitlines())=={'Scan #1','Scan #3','Scan #6'})
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
