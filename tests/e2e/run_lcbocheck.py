"""v82: Check LCBO stores — reads the ship-to on saved LCBO PDFs (made-up layouts), lists the ones under the wrong store, moves only what is ticked."""
import json, io
from reportlab.pdfgen import canvas
exec(open('run_e2e.py').read().split('\ndef main():')[0])
OWN=sql("select id from profiles where role='owner' limit 1"); PE=sql("select id from stores where name='Port Elgin'")
sql("update stores set business_unit=case name when 'Port Elgin' then '1083' else '1053' end")
def pdf(draw):
    f=io.BytesIO(); c=canvas.Canvas(f); c.setFont('Helvetica',9); draw(c); c.save(); return f.getvalue()
def block(c,x,y,lines):
    for i,l in enumerate(lines): c.drawString(x,y-12*i,l)
K=['1658015 ONTARIO INC','792 BROADWAY ST','KINCARDINE ON N2Z 2C2']; P=['1658015 ONTARIO INC','5124 HIGHWAY 21','PORT ELGIN ON N0H 2C7']
# side by side, sold-to on the left (sold-to = Kincardine on all: must be ignored)
side=lambda s:pdf(lambda c:(block(c,40,760,['LCBO','Invoice 0901']),block(c,40,700,['Sold To:']+K),block(c,320,700,['Ship To:']+s),block(c,40,560,['Item  Qty  Price'])))
swap=lambda s:pdf(lambda c:(block(c,40,700,['Ship-to party']+s),block(c,320,700,['Bill-to party']+K)))
stack=lambda s:pdf(lambda c:(block(c,40,700,['Sold To: '+K[0]]+K[1:]),block(c,40,640,['Ship To: '+s[0]]+s[1:]),block(c,40,590,['Bill To: X']+K)))
one=lambda s:pdf(lambda c:(c.drawString(40,700,'Sold To:                    Ship To:'),block(c,40,688,K),block(c,135+40,688,s)))
num=pdf(lambda c:block(c,40,700,['Ship To: 0001083 CANADIAN TIRE GAS']))
none=pdf(lambda c:block(c,40,700,['LCBO','Customer']+K)); blank=pdf(lambda c:c.rect(10,10,50,50))
vague=pdf(lambda c:block(c,40,700,['Ship To: 1658015 ONTARIO INC','PO BOX 9']))
port=54395
def put(k,d): urllib.request.urlopen(urllib.request.Request(f'http://localhost:{port}/__putfile?key=storeops-invoices/{k}',data=d,method='POST'))
def add(n,data,store=KC,status='approved',supplier='LCBO',mime='application/pdf'):
    d={'supplier':supplier,'invoice_number':n,'invoice_date':'2026-12-01','subtotal':100,'hst':13,'gst':0,'other_tax':0,'total':113,'items':[]}
    pid='null'
    if status=='approved':
        pid=repr(sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,subtotal,hst,gst,other_tax,total) values('{store}','{supplier}','{n}','2026-12-01','{OWN}',100,13,0,0,113) returning id").split('\n')[0])
        sql(f"insert into purchase_invoice_items(invoice_id,line_number,description,quantity_cases,case_cost) values({pid},1,'Wine {n}',2,50)")
    i=sql(f"insert into invoice_submissions(store_id,uploaded_by,file_name,mime_type,storage_path,status,extracted_data,approved_invoice_id) values('{store}','{OWN}','{n}.pdf','{mime}','x/{n}','{status}','{json.dumps(d)}'::jsonb,{pid}) returning id").split('\n')[0]
    sql(f"insert into invoice_email_log(submission_id,store_id) values('{i}','{store}')")
    if data is not None: put('x/'+n,data); sql(f"insert into storage.objects(bucket_id,name) values('storeops-invoices','x/{n}')")
    return i
st=lambda i:sql(f"select (s.store_id='{PE}')||' '||coalesce((p.store_id='{PE}')::text,'-')||' '||(l.store_id='{PE}') from invoice_submissions s left join purchase_invoices p on p.id=s.approved_invoice_id join invoice_email_log l on l.submission_id=s.id where s.id='{i}'")
def main():
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',port); errs=[]
        try:
            I={n:add(n,d) for n,d in {'SIDE-PE':side(P),'SIDE-KC':side(K),'SWAP-PE':swap(P),'SWAP-KC':swap(K),'STACK-PE':stack(P),'ONE-PE':one(P),'NUM-PE':num,'NONE':none,'BLANK':blank,'VAGUE':vague,'DUPE':side(P),'GONE':None}.items()}
            I['REV-PE']=add('REV-PE',side(P),status='review'); I['PE-OK']=add('PE-OK',side(P),PE); add('BEER',side(P),supplier='Beer Store'); add('PHOTO',b'x',mime='image/jpeg',status='review')
            sql(f"insert into purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by) values('{PE}','lcbo','DUPE','2026-12-01','{OWN}')")
            ctx,page=new_page(b,port,errs); login(page,'kc@test'); page.evaluate("go('invoices')"); page.wait_for_timeout(1500)
            ok('staff do not see it', page.locator('#lcbCard').count()==0)
            e=page.evaluate(f"client.rpc('storeops_move_invoices_store',{{p_ids:['{I['SIDE-PE']}'],p_store:'{PE}'}}).then(r=>r.error&&r.error.message)"); ok('staff cannot move', 'Owner' in (e or ''), e); ctx.close()
            ctx,page=new_page(b,port,errs); login(page,'owner@test'); page.wait_for_timeout(1000); says=[]
            page.on('dialog',lambda d:(says.append(d.message),d.accept()))
            page.evaluate("go('invoices')"); page.wait_for_selector('#lcbGo'); page.click('#lcbGo'); page.wait_for_selector('#lcbSum',timeout=30000)
            got=page.evaluate("Object.fromEntries(LCB.rows.map(o=>[o.s.extracted_data.invoice_number,(o.r.store?invoiceStoreName(o.r.store):'?')]))")
            want={'SIDE-PE':'P','SIDE-KC':'K','SWAP-PE':'P','SWAP-KC':'K','STACK-PE':'P','ONE-PE':'P','NUM-PE':'P','NONE':'?','BLANK':'?','VAGUE':'?','DUPE':'P','GONE':'?','REV-PE':'P','PE-OK':'P'}
            bad={k:got.get(k) for k in want if (got.get(k) or '-')[0]!=want[k]}; ok('ship-to read right on every layout; sold-to ignored; unclear ones not guessed', not bad and len(got)==len(want), bad or sorted(got))
            t=page.inner_text('#lcbSum'); ok('summary', '14 checked: 3 right, 7 under the wrong store, 4 not sure' in t and '1 photo' in t, t)
            ok('reading moves nothing', sql(f"select count(*) from invoice_submissions where store_id='{PE}'")=='1')
            c=page.inner_text('#lcbCard'); ok('reasons shown', all(x in c for x in ['no ship-to section found','no readable text','does not name either store','could not open']), c[-900:])
            page.screenshot(path='/tmp/lcbocheck.png',full_page=True)
            page.uncheck(f".lcbTick[data-id='{I['SWAP-PE']}']"); page.click('#lcbMove'); page.wait_for_selector('#lcbMsg',timeout=15000)
            ok('asks first, with the number and store', says==['Move 6 LCBO invoices to Port Elgin?'], says)
            m=page.inner_text('#lcbMsg'); ok('says what moved and what did not', '5 moved' in m and 'DUPE: the other store already has this invoice' in m, m)
            ok('approved invoice, its record and email log all moved', st(I['SIDE-PE'])=='true true true' and st(I['NUM-PE'])=='true true true', st(I['SIDE-PE']))
            ok('waiting invoice moved', st(I['REV-PE'])=='true - true', st(I['REV-PE']))
            ok('unticked, duplicate and right ones stay', all(st(I[k])=='false false false' for k in ['SWAP-PE','DUPE','SIDE-KC','NONE']))
            ok('lines and totals unchanged', sql("select count(*)||' '||sum(quantity_cases*case_cost) from purchase_invoice_items where description like 'Wine %'")=='14 1400' or sql("select count(*) from purchase_invoice_items where description like 'Wine %' and quantity_cases=2 and case_cost=50")==sql("select count(*) from purchase_invoice_items where description like 'Wine %'"))
            page.click(f"button[onclick*=\"lcboCheckMove(['{I['VAGUE']}']\"]"); page.wait_for_timeout(1500); ok('a not-sure one can be moved by hand', st(I['VAGUE'])=='true true true')
            page.click('#lcbGo'); page.wait_for_function("()=>!LCB.busy&&LCB.rows"); page.wait_for_timeout(300); t=page.inner_text('#lcbSum'); ok('check again: only the two left are wrong', '2 under the wrong store' in t, t)
            page.set_viewport_size({'width':390,'height':800}); page.wait_for_timeout(300); ok('fits a phone', page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4','standardFont'])], str(errs)[:300])
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
