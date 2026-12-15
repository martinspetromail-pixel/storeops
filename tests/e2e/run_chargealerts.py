"""v63: extra charges on Core-Mark invoices (tote, delivery, admin, late fees…) show on the owner's dashboard until he taps Seen,
colour the invoice red on the Invoices page and keep it out of "Approve all". The usual $5 fuel surcharge and credits are fine."""
import os, json
exec(open('run_e2e.py').read().split('\ndef main():')[0])
OWN=sql("select id from profiles where role='owner' limit 1")
def add(name,data,store=KC,status='review'):
    sql(f"insert into storage.objects(bucket_id,name) values('storeops-invoices','x/{name}') on conflict do nothing")
    return sql(f"insert into invoice_submissions(store_id,uploaded_by,file_name,mime_type,storage_path,status,extracted_data) values('{store}','{OWN}','{name}','application/pdf','x/{name}','{status}','{json.dumps(data)}'::jsonb) returning id").split('\n')[0]
def inv(sup,num,charges,**k):
    d={'supplier':sup,'invoice_number':num,'invoice_date':'2026-12-14','subtotal':100,'hst':13,'total':113,'tax_registration':'123456789RT0001','items':[],'charges':charges}
    d.update(k);return d
FUEL={'description':'FUEL SURCHARGE','kind':'fuel_surcharge','amount':5.0}
def main():
    tote=add('BLOP25A1.pdf tote',inv('Core-Mark International','T100',[FUEL,{'description':'TOTE CHARGE','kind':'tote','amount':20.0}]),PE)
    add('BLOP25A1.pdf fuel',inv('Core-Mark','T101',[FUEL]))
    add('BLOP25A1.pdf credit',inv('Core-Mark','T102',[FUEL,{'description':'TOTE CREDIT','kind':'tote','amount':-20.0}]))
    add('pepsi.pdf',inv('Pepsi','P1',[{'description':'DELIVERY','kind':'delivery','amount':15.0}]))
    adm=add('BLOP25A1.pdf admin',inv('Core-Mark','T103',[{'description':'ADMIN FEE','kind':'admin_fee','amount':7.5}]),KC,'approved')
    add('BLOP25A1.pdf bigfuel',inv('Core-Mark','T104',[{'description':'FUEL SURCHARGE','kind':'fuel_surcharge','amount':9.0}]))
    add('BLOP25A1.pdf old',inv('Core-Mark','T105',[]))  # read before v63: no charges listed
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54395); errs=[]
        try:
            ctx,page=new_page(b,54395,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate("selectedStoreId='ALL';go('dashboard')")
            page.wait_for_selector('#dashChargeAlerts',timeout=8000)
            card=page.inner_text('#dashChargeAlerts')
            ok('dashboard message for the tote charge', 'tote charge' in card and '$20.00' in card and 'Port Elgin' in card and 'T100' in card, card[:400])
            ok('approved invoice with an admin fee also shown', 'admin fee' in card and '$7.50' in card and 'already approved' in card, card[:400])
            ok('fuel surcharge over $5 shown', 'T104' in card and '$9.00' in card, card[:400])
            ok('normal $5 fuel surcharge, credits, old invoices and other suppliers not shown', not any(x in card for x in ['T101','T102','T105','P1']), card[:400])
            ok('3 invoices in the message', page.locator('[data-charge-alert]').count()==3)
            page.locator(f'[data-charge-alert="{adm}"] button:has-text("Seen")').click(); page.wait_for_timeout(800)
            ok('Seen removes it', page.locator(f'[data-charge-alert="{adm}"]').count()==0)
            ok('Seen is saved', sql(f"select charges_seen_at is not null from invoice_submissions where id='{adm}'")=='t')
            page.evaluate("go('invoices')"); page.wait_for_selector('text=Saved invoices'); page.evaluate("go('dashboard')"); page.wait_for_selector('#dashChargeAlerts',timeout=8000); page.wait_for_timeout(500)
            ok('stays gone after coming back', page.locator('[data-charge-alert]').count()==2)
            page.evaluate("go('invoices')"); page.wait_for_selector('text=Saved invoices'); page.wait_for_timeout(1000)
            cls=lambda n:page.locator(f"tr:has-text('{n}')").first.get_attribute('class') or ''
            why=lambda n:page.locator(f"tr:has-text('{n}') .inv-why").first.inner_text() if page.locator(f"tr:has-text('{n}') .inv-why").count() else ''
            ok('invoices page: tote invoice red, says why', 'inv-red' in cls('BLOP25A1.pdf tote') and 'tote charge' in why('BLOP25A1.pdf tote'), why('BLOP25A1.pdf tote'))
            ok('invoices page: $5 fuel and credit not coloured', 'inv-flag' not in cls('BLOP25A1.pdf fuel') and 'inv-flag' not in cls('BLOP25A1.pdf credit'))
            clean=page.evaluate("invoiceCleanList().map(x=>x.extracted_data.invoice_number).sort().join(',')")
            ok('Approve all leaves the extra-charge invoices', 'T100' not in clean and 'T104' not in clean and 'T101' in clean, clean)
            page.evaluate("go('dashboard')"); page.wait_for_selector('#dashChargeAlerts',timeout=8000)
            page.locator(f'[data-charge-alert="{tote}"] button:has-text("Open invoice")').click()
            page.wait_for_selector('text=Review & approve invoice',timeout=8000)
            ok('Open invoice shows the review with a warning', 'Extra Core-Mark charge' in page.inner_text('#modal') and 'tote charge' in page.inner_text('#modal'))
            page.evaluate("closeModal()")
            page.evaluate("selectedStoreId=KC_ID=(stores.find(s=>/kinc/i.test(s.name))||{}).id;go('dashboard')"); page.wait_for_timeout(1500)
            ok('store filter: Kincardine view hides the Port Elgin tote charge', 'T100' not in (page.inner_text('#dashChargeAlerts') if page.locator('#dashChargeAlerts').count() else ''))
            ctx.close()
            ctx2,p2=new_page(b,54395,errs); login(p2,'kc@test'); p2.wait_for_timeout(2000)
            ok('staff see no message', p2.locator('#dashChargeAlerts').count()==0)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
