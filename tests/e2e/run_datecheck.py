"""v44x: invoice date day/month swap safeguards in the app (Approve all skips; review form warns); lines without units kept."""
exec(open('/home/claude/tests/e2e/run_e2e.py').read().split('def main():')[0])
def main():
    port=54397
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            ctx,page=new_page(b,port,errs); login(page,'owner@test'); page.wait_for_timeout(2500)
            base="{supplier:'Imperial Tobacco Canada Limited',invoice_number:'2023406080',invoice_date:'%s',subtotal:100,hst:13,gst:0,other_tax:0,total:113,items:[{product_code:'123',description:'PALL MALL KS 25',units_per_case:null,quantity_cases:2,case_cost:150},{product_code:'124',description:'JPS 20',units_per_case:10,quantity_cases:1,case_cost:null},{description:'',quantity_cases:1}]}"
            r=page.evaluate("invoiceAutoApproval({created_at:'2026-12-04T15:00:00Z',review_flags:[],extracted_data:%s})"%(base%'2026-04-12'))
            ok('Approve all leaves a date 236 days old for review', 'check day/month' in (r.get('reason') or ''), r)
            r=page.evaluate("invoiceAutoApproval({created_at:'2026-12-04T15:00:00Z',review_flags:['date_check'],extracted_data:%s})"%(base%'2026-12-04'))
            ok('Approve all respects the scanner date flag', 'date needs checking' in (r.get('reason') or ''), r)
            r=page.evaluate("invoiceAutoApproval({created_at:'2026-12-04T15:00:00Z',review_flags:[],extracted_data:%s})"%(base%'2026-12-04'))
            ok('normal invoice approves; lines without units or cost kept, blank line dropped', r.get('items') and len(r['items'])==2 and r['items'][0]['units_per_case'] is None and r['items'][1]['case_cost'] is None, r)
            page.evaluate("""()=>{invoiceSubmissions.push({id:'x1',created_at:'2026-12-04T15:00:00Z'});invoiceDraft={submission_id:'x1'};modal('<input id="inv-invoice_date" type="date" value="2026-04-12"><div id="invDateHint"></div>');invDateHint()}""")
            t=page.inner_text('#invDateHint'); ok('review form warns and shows the swapped date', '236 days before' in t and '2026-12-04' in t, t)
            page.fill('#inv-invoice_date','2026-12-04'); page.evaluate('invDateHint()'); ok('warning clears once fixed', page.inner_text('#invDateHint')=='')
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
