"""Invoices waiting for review are coloured (v44zh): red when amounts are missing or don't add up, amber when no HST amount was found (the HST registration number doesn't matter)."""
import os, json
exec(open('run_e2e.py').read().split('\ndef main():')[0])
OWN=sql("select id from profiles where role='owner' limit 1")
def add(name,data):
    sql(f"insert into invoice_submissions(store_id,uploaded_by,file_name,mime_type,storage_path,status,extracted_data) values('{KC}','{OWN}','{name}','image/jpeg','x/{name}','review','{json.dumps(data)}'::jsonb)")
def main():
    add('ok.jpg',{'supplier':'Core-Mark','subtotal':100,'hst':13,'total':113,'tax_registration':'123456789RT0001'})
    add('nohst.jpg',{'supplier':'Pepsi','subtotal':100,'hst':None,'total':100,'tax_registration':'123456789RT0001'})
    add('noreg.jpg',{'supplier':'Frito','subtotal':100,'hst':13,'total':113,'tax_registration':''})
    add('bad.jpg',{'supplier':'Bulloch','subtotal':100,'hst':13,'total':120,'tax_registration':'987654321RT0001'})
    add('missing.jpg',{'supplier':'Coke','subtotal':None,'hst':None,'total':50,'tax_registration':''})
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54394); errs=[]
        try:
            ctx,page=new_page(b,54394,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate("go('invoices')"); page.wait_for_selector('text=Saved invoices'); page.wait_for_timeout(1000)
            cls=lambda n:page.locator(f"tr:has-text('{n}')").first.get_attribute('class') or ''
            why=lambda n:page.locator(f"tr:has-text('{n}') .inv-why").first.inner_text() if page.locator(f"tr:has-text('{n}') .inv-why").count() else ''
            ok('invoice that adds up with an HST number: not coloured', 'inv-flag' not in cls('ok.jpg'))
            ok('no HST amount found: amber', 'inv-amber' in cls('nohst.jpg') and 'no HST amount' in why('nohst.jpg'), why('nohst.jpg'))
            ok('HST amount there but no registration number: not coloured', 'inv-flag' not in cls('noreg.jpg'))
            ok("doesn't add up: red, says why", 'inv-red' in cls('bad.jpg') and "doesn't add up" in why('bad.jpg'), why('bad.jpg'))
            ok('amounts missing and no HST amount: red, lists both', 'inv-red' in cls('missing.jpg') and 'total missing' in why('missing.jpg') and 'no HST amount' in why('missing.jpg'), why('missing.jpg'))
            ok('legend shown', page.locator('.inv-legend').count()==1)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
