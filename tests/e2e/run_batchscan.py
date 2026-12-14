"""Batch Scan Invoices: hands-free capture from a simulated overhead camera."""
import os, json, time
exec(open('run_e2e.py').read().split('def main():')[0])
def launch(pw,video):
    return pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',f'--use-file-for-fake-video-capture={video}','--autoplay-policy=no-user-gesture-required'])
def start(page,mode):
    page.evaluate("go('invoices')"); page.wait_for_selector('text=Start batch scan',timeout=15000)
    page.click('text=Start batch scan'); page.wait_for_selector('#bsVideo')
    if mode!='standard': page.click(f'.bs-modes button[data-m="{mode}"]')
    page.wait_for_function("()=>/Ready|Place|Hold|Captured|Slide|Focus/.test(document.getElementById('bsMsg')?.innerText||'')",timeout=15000)
def sess(page): return page.evaluate("JSON.parse(JSON.stringify(BS.session))")
def main():
    errs=[]
    if os.path.exists('/tmp/fake_no_key'): os.remove('/tmp/fake_no_key')
    with sync_playwright() as pw:
        # ---------- Standard: A, B, C (swapped in without removal), A again
        b=launch(pw,'/home/claude/tests/cam/standard.y4m'); srv=server('/home/claude/build/app',54370)
        try:
            ctx,page=new_page(b,54370,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':860})
            t0=time.time(); start(page,'standard')
            seen=set(); 
            while time.time()-t0<23.5:
                seen.add(page.inner_text('#bsMsg')); page.wait_for_timeout(300)
            s=sess(page); inv=[i for i in s['invoices'] if i['finished']]
            print('   messages:',sorted(seen)[:12]); print('   captured',len(inv),[ (i['pages'][0]['w'],i['pages'][0]['h'],i['pages'][0]['quality']) for i in inv])
            ok('hands-free: 4 placements captured once each (A, B, C swapped in, A again)', len(inv)==4, str(len(inv)))
            ok('green "hold still" and "remove it" guidance shown', any('remove it' in m for m in seen) and any('Hold still' in m or 'capturing' in m for m in seen))
            ok('cropped to the paper (portrait, about 3:4)', all(0.62<i['pages'][0]['w']/i['pages'][0]['h']<0.9 for i in inv), str([(i['pages'][0]['w'],i['pages'][0]['h']) for i in inv]))
            ok('sharpness measured for each capture', all(i['pages'][0]['quality'].get('sharp',0)>=10 for i in inv))
            page.screenshot(path='/tmp/bs_standard.png')
            # finish & upload -> summary
            page.click('text=Finish & upload'); page.wait_for_selector('#modal >> text=Batch scan summary',timeout=10000)
            page.wait_for_function("()=>/4\\s*read by AI/i.test(document.getElementById('modal').innerText.replace(/\\n/g,' '))",timeout=60000)
            rows=json.loads(sql(f"select json_agg(json_build_object('st',status,'pages',page_paths,'orig',original_paths,'sha',image_sha256,'dh',image_dhash,'batch',batch_id,'mode',capture->>'mode')) from invoice_submissions where batch_id='{s['id']}'"))
            files=json.loads(sql("select json_agg(name) from storage.objects where bucket_id='storeops-invoices'"))
            ok('4 invoices uploaded in this batch and read', len(rows)==4 and all(r['st']=='review' for r in rows), str([r['st'] for r in rows]))
            ok('processed page + original kept for each', all(len(r['pages'])==1 and len(r['orig'])==1 and r['pages'][0] in files and r['orig'][0] in files for r in rows))
            ok('image fingerprints saved for duplicate checks', all(r['sha'] and len(r['dh'])==16 for r in rows))
            ok('phone copies cleared once the server confirmed', page.evaluate("BS.session.invoices.every(i=>i.blobsGone)") and page.evaluate("new Promise(r=>{const q=indexedDB.open('storeops-batchscan');q.onsuccess=()=>{const t=q.result.transaction('blobs').objectStore('blobs').count();t.onsuccess=()=>r(t.result)}})")==0)
            m=page.inner_text('#modal'); ok('summary shows counts, totals and HST', 'scanned' in m and '$113.00' in m and '$13.00' in m, m[:300])
            page.click('#modal >> text=Ready to approve'); page.wait_for_timeout(600); ok('filter works', 'Ready to approve (4)' in page.inner_text('#modal'))
            page.locator('#modal >> text=Images').first.click(); page.wait_for_selector('#modal >> text=Original camera photos'); ok('images view shows processed + originals', page.locator('#modal img').count()>=1)
            page.click('#modal >> text=Back'); page.wait_for_selector('#modal >> text=Batch scan summary')
            page.once('dialog',lambda d:d.accept()); page.click('#modal >> text=Approve 4 ready'); page.wait_for_timeout(4000); print('   APPROVE', page.inner_text('#toast'), page.evaluate("JSON.stringify(window._bsLeft)"))
            n=sql(f"select count(*) from invoice_submissions where batch_id='{s['id']}' and status='approved'")
            ok('approving ready invoices feeds the HST records (duplicate invoice numbers refused)', int(n)>=1 and sql("select count(*) from purchase_invoices")==n, n)
            ctx.close()
        finally: srv.terminate(); b.close()
        # ---------- Long invoice: 3 overlapping sections -> one invoice
        b=launch(pw,'/home/claude/tests/cam/long.y4m'); srv=server('/home/claude/build/app',54371)
        try:
            ctx,page=new_page(b,54371,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':860})
            t0=time.time(); start(page,'long'); ovs=set()
            while time.time()-t0<15.5:
                ovs.add(page.inner_text('#bsOvText')); page.wait_for_timeout(250)
            s=sess(page); cur=[i for i in s['invoices'] if not i['finished']]
            secs=cur[0]['pages'] if cur else []
            print('   long sections',len(secs),[p.get('shift') for p in secs]); print('   overlap msgs',sorted(ovs)[:8])
            ok('long invoice: 3 sections captured into one invoice', len(cur)==1 and len(secs)==3, str(len(secs)))
            ok('overlap measured ~28% between sections', all(p['shift'] and 0.18<=p['shift']['overlap']<=0.4 for p in secs[1:]), str([p.get('shift') for p in secs]))
            ok('overlap guidance shown', any('Overlap' in o for o in ovs))
            page.screenshot(path='/tmp/bs_long.png')
            page.click('text=Finish invoice'); page.wait_for_timeout(2500)
            s=sess(page); inv=s['invoices'][0]
            ok('sections joined into one viewing image', inv.get('stitched')==True, str(inv.get('stitched')))
            page.click('text=Finish & upload'); page.wait_for_function("()=>/1\\s*read by AI/i.test(document.getElementById('modal')?.innerText.replace(/\\n/g,' ')||'')",timeout=60000)
            r=json.loads(sql(f"select json_build_object('pages',page_paths,'st',stitched_path,'mode',capture->>'mode','fn',file_name) from invoice_submissions where batch_id='{s['id']}'"))
            ok('uploaded as ONE invoice with 3 ordered sections + joined copy', len(r['pages'])==3 and r['pages'][1].endswith('_p2.jpg') and r['st'] and r['mode']=='long' and '3 sections' in r['fn'], str(r))
            ctx.close()
        finally: srv.terminate(); b.close()
        # ---------- Multi-page + page review + upload failure + recovery after closing the app
        b=launch(pw,'/home/claude/tests/cam/standard.y4m'); srv=server('/home/claude/build/app',54372)
        try:
            sql("insert into invoice_upload_permissions(employee_id) select id from profiles where email='kc@test' on conflict do nothing")
            ctx,page=new_page(b,54372,errs); login(page,'kc@test'); page.set_viewport_size({'width':412,'height':860})
            ok('staff can only pick their own store', page.evaluate("[...document.querySelectorAll('#invoiceStore option')].length")<=1 if page.query_selector('#invoiceStore') else True)
            page.route('**/storage/v1/object/storeops-invoices/**', lambda r: r.fulfill(status=500, body='{"message":"network down"}') if r.request.method=='POST' else r.continue_())
            t0=time.time(); start(page,'multi')
            while time.time()-t0<16: page.wait_for_timeout(400)
            s=sess(page); cur=[i for i in s['invoices'] if not i['finished']]
            ok('multi-page: pages collect in one invoice', len(cur)==1 and len(cur[0]['pages'])>=3, str(len(cur[0]['pages']) if cur else 0))
            page.click('#bsThumb'); page.wait_for_selector('#bsSheet'); n0=len(cur[0]['pages'])
            page.locator('#bsSheet button:has-text("▶")').first.click(); page.wait_for_timeout(300)
            s2=sess(page); ok('reorder pages', s2['invoices'][-1]['pages'][0]['key']==cur[0]['pages'][1]['key'])
            page.locator('#bsSheet button:has-text("✕")').last.click(); page.wait_for_timeout(300); ok('delete a page', len(sess(page)['invoices'][-1]['pages'])==n0-1)
            page.click('#bsSheet >> text=Close'); page.click('text=Finish invoice'); page.wait_for_timeout(2500)
            s=sess(page); inv=[i for i in s['invoices'] if i['finished']][0]
            ok('upload failure kept on the phone and retried', inv['state']=='upload_failed' and inv.get('tries',0)>=1, inv['state'])
            # wait until the camera has started the next invoice (an open one to resume), then the app "crashes" (reload) while the upload is failing
            page.wait_for_function("()=>BS.session.invoices.some(i=>!i.finished&&i.pages.length)",timeout=30000)
            page.reload()
            page.wait_for_selector('#content'); page.evaluate("go('invoices')"); page.wait_for_selector('text=Unfinished scan',timeout=15000)
            ok('after reopening, the unfinished scan is offered', 'not uploaded yet' in page.inner_text('#bsCardSlot'))
            page.unroute('**/storage/v1/object/storeops-invoices/**')
            page.click('#bsCardSlot >> text=Resume'); page.wait_for_timeout(1500)
            ok('resume reopens the camera to continue the open invoice', page.query_selector('#bsWrap') is not None)
            page.click('text=Finish & upload'); page.wait_for_selector('#modal >> text=Batch scan summary',timeout=15000)
            page.wait_for_function("()=>BS.session.invoices.filter(i=>i.finished).every(i=>['processed'].includes(i.state))",timeout=60000)
            fin=page.evaluate("BS.session.invoices.filter(i=>i.finished).length")
            r=json.loads(sql(f"select json_build_object('n',count(*),'pages',json_agg(array_length(s.page_paths,1) order by s.created_at),'by',max(u.email)) from invoice_submissions s join profiles u on u.id=s.uploaded_by where batch_id='{s['id']}'"))
            ok('recovered: each invoice uploaded exactly once (retries did not duplicate)', r['n']==fin and r['pages'][0]==n0-1 and r['by']=='kc@test', f"{r} finished={fin}")
            ok('staff see no approve or review buttons', page.evaluate("[...document.querySelectorAll('#modal button')].filter(b=>/^Approve \\d|^Review$/.test(b.innerText.trim())).length")==0, page.evaluate("[...document.querySelectorAll('#modal button')].map(b=>b.innerText.trim()).join('|')"))
            ctx.close()
        finally: srv.terminate(); b.close()
    bad=[e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4','status of 5','standardFont'])]
    ok('no browser errors', not bad, str(bad)[:500])
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
