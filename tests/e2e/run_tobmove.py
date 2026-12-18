"""v78 Moving tobacco between stores (Tobacco Stock, smoke_transfers): owner moves cartons/packs from one store to the other;
on hand goes down at the sender and up at the receiver (moves dated on/after each store's last count); shrinkage counts
moves between two counts; moves list with Undo; staff can't see or add moves."""
import json
exec(open('run_e2e.py').read().split('\ndef main():')[0])
def main():
    P=lambda n,s,st: sql(f"select id from smoke_products where store_id='{st}' and name='{n}' and size={s} limit 1")
    pb,kb=P('Belmont King',25,PE),P('Belmont King',25,KC)
    cnt=lambda pid,c,k=0: json.dumps([{'pid':pid,'name':'Belmont King','size':25,'per_carton':8,'cartons':c,'packs':k}])
    sql(f"insert into smoke_weekly(store_id,count_date,status,counts) values('{PE}',current_date-3,'submitted','{cnt(pb,5)}')")
    # Kincardine: two counts, 2 cartons then 3 cartons; a 1-carton move from Port Elgin in between means nothing is missing.
    sql(f"insert into smoke_weekly(store_id,count_date,status,counts) values('{KC}',current_date-6,'submitted','{cnt(kb,2)}')")
    sql(f"insert into smoke_weekly(store_id,count_date,status,counts) values('{KC}',current_date-2,'submitted','{cnt(kb,3)}')")
    owner=sql("select id from profiles where email='owner@test'")
    sql(f"insert into smoke_transfers(from_store,to_store,move_date,from_product,product_name,size,packs,created_by) values('{PE}','{KC}',current_date-4,'{pb}','Belmont King',25,8,'{owner}')")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54398); errs=[]
        try:
            ctx,page=new_page(b,54398,errs); login(page,'pe@test'); page.wait_for_timeout(1500)
            r=page.evaluate("(async()=>{const a=await client.from('smoke_transfers').select('*');const b=await client.from('smoke_transfers').insert({from_store:'"+PE+"',to_store:'"+KC+"',product_name:'x',packs:1}).select();return [(a.data||[]).length,!!b.error]})()")
            ok("staff can't read or add tobacco moves", r==[0,True], r); ctx.close()
            ctx,page=new_page(b,54398,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            page.evaluate("TST.storeId='"+PE+"';go('tobaccostock')"); page.wait_for_selector('#tstBody .card.stat',timeout=120000); page.wait_for_timeout(500)
            now=lambda sid,pid: page.evaluate(f"tstCompute('{sid}').rows.find(r=>r.p.id==='{pid}').now")
            ok('a move dated before the count is already in the count (Port Elgin still 40 packs)', now(PE,pb)==40, now(PE,pb))
            ok('Move to other store button', page.locator('#tstBody button:has-text("Move to other store")').count()==1)
            page.click(f"#tstBody .card:has-text('All products') button[title='Move to the other store'][onclick*='{pb}']"); page.wait_for_selector('#tmvP')
            ok('the row button picks that product', page.eval_on_selector('#tmvP','e=>e.value')==pb and '5 ctn' in page.inner_text('#tmvHint'), page.inner_text('#tmvHint'))
            page.click('#tmvSave'); page.wait_for_timeout(300)
            ok('nothing entered is refused', page.locator('#tmvP').count()==1 and sql("select count(*) from smoke_transfers")=='1')
            page.fill('#tmvC','1'); page.fill('#tmvK','3'); page.fill('#tmvN','ran out'); page.wait_for_timeout(100)
            ok('hint shows what is left', '3 ctn + 5' in page.inner_text('#tmvHint'), page.inner_text('#tmvHint'))
            page.click('#tmvSave'); page.wait_for_timeout(1200)
            row=sql(f"select to_store||'|'||packs::int||'|'||move_date||'|'||coalesce(to_product::text,'')||'|'||note from smoke_transfers where note='ran out'")
            ok('move saved: 1 carton + 3 packs = 11 packs to Kincardine today, matched to its product', row==f"{KC}|11|{sql('select current_date')}|{kb}|ran out", row)
            ok('Port Elgin on hand goes down by 11', now(PE,pb)==29, now(PE,pb))
            t=page.inner_text('#tstBody')
            ok('the moves list shows it', '⇄ Moved between stores' in t and 'Port Elgin → Kincardine' in t and 'ran out' in t, t[-800:])
            ok('summary line says packs moved out', 'packs moved out to the other store' in t)
            page.locator('#content .tabs button:has-text("Kincardine")').first.click(); page.wait_for_selector('#tstBody .card.stat',timeout=120000); page.wait_for_timeout(800)
            ok('Kincardine on hand goes up by 11 (3 ctn counted + 11)', now(KC,kb)==35, now(KC,kb))
            page.wait_for_selector('#tshCard >> text=Last count',timeout=60000)
            z=page.evaluate("(()=>{const z=tshCompute('"+KC+"'),l=z.periods.at(-1).lines.find(l=>l.p.id==='"+kb+"');return {inn:l.inn,miss:l.miss}})()")
            ok('shrinkage counts the move between the two counts (2 ctn + 8 moved = 3 ctn, nothing missing)', z=={'inn':8,'miss':0}, z)
            ok('moves list on the receiving store shows +', '+1 ctn + 3' in page.inner_text('#tstBody .card:has-text("Moved between stores")'), page.inner_text('#tstBody .card:has-text("Moved between stores")'))
            page.once('dialog',lambda d:d.accept())
            page.click("#tstBody .card:has-text('Moved between stores') tr:has-text('ran out') button:has-text('Undo')"); page.wait_for_timeout(1000)
            ok('Undo removes the move', sql("select count(*) from smoke_transfers")=='1' and now(KC,kb)==24, now(KC,kb))
            # Both stores add up the same after a move.
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and 'status of 4' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
