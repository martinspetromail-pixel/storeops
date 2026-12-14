"""Shift safety (v44zd): staff read their store's schedule but can't change any shift directly; they give away
their own shift through an offer that only the invited coworker can accept. Owner and team leads still edit shifts."""
import os, json, datetime, uuid, subprocess
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    subprocess.run(['psql','-h','/tmp/pg','-p','5499','-U','postgres','-d','e2e','-q','-v','ON_ERROR_STOP=1','-f','/home/claude/tests/e2e/prod_shift_offer_fns.sql'],check=True,capture_output=True)
    KCs=sql("select id from stores where name='Kincardine'"); PEs=sql("select id from stores where name='Port Elgin'")
    kim=sql("select id from profiles where email='kc@test'"); pat=sql("select id from profiles where email='pe@test'")
    cas=str(uuid.uuid4()); sql(f"insert into profiles(id,email,full_name,role,store_id,active) values('{cas}','cow@test','Casey Coworker','employee','{KCs}',true)")
    if sql(f"select count(*) from chat_channels where store_id='{KCs}'")=='0': sql(f"insert into chat_channels(store_id,name) values('{KCs}','Kincardine')")
    t=datetime.date.today(); d1=t+datetime.timedelta(days=2); d2=t+datetime.timedelta(days=3)
    def shift(emp,store,day,name): return sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values('{store}','{emp}','{day}','{name}','09:00','17:00') returning id").splitlines()[0]
    kim1=shift(kim,KCs,d1,'Morning'); kim2=shift(kim,KCs,d2,'Morning'); cas1=shift(cas,KCs,d1,'Evening'); pat1=shift(pat,PEs,d1,'Morning')
    sql(f"update schedules set start_time='17:30',end_time='23:00' where id='{cas1}'")
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54405); errs=[]
        try:
            ctx,page=new_page(b,54405,errs); login(page,'kc@test'); page.wait_for_timeout(1500)
            r=page.evaluate(f"""async()=>{{const o={{}};const q=await client.from('schedules').select('id,employee_id');o.ids=(q.data||[]).map(x=>x.id);
              const u1=await client.from('schedules').update({{employee_id:profile.id}}).eq('id','{cas1}').select();o.takeOther=(u1.data||[]).length;
              const u2=await client.from('schedules').update({{end_time:'20:00'}}).eq('id','{kim1}').select();o.editOwn=(u2.data||[]).length;
              const u3=await client.from('schedules').update({{employee_id:'{cas}'}}).eq('id','{kim1}').select();o.pushOwn=(u3.data||[]).length;
              const d=await client.from('schedules').delete().eq('id','{cas1}').select();o.delOther=(d.data||[]).length;
              const i=await client.from('schedules').insert({{store_id:'{KCs}',employee_id:profile.id,work_date:'{d2}',shift_name:'Extra',start_time:'18:00',end_time:'22:00'}});o.insert=!!i.error;
              const so=await client.from('shift_offers').insert({{schedule_id:'{cas1}',store_id:'{KCs}',from_employee_id:'{cas}',to_employee_id:profile.id}});o.fakeOffer=!!so.error;
              const off=await client.rpc('request_shift_offer',{{p_schedule_id:'{cas1}',p_to_employee_id:profile.id,p_note:null}});o.offerOther=off.error?.message||null;
              return o}}""")
            ok('staff see their own store\'s shifts, not the other store', {kim1,kim2,cas1}<=set(r['ids']) and pat1 not in r['ids'], json.dumps(r['ids']))
            ok("staff can't take, edit, hand off or delete shifts directly", r['takeOther']==0 and r['editOwn']==0 and r['pushOwn']==0 and r['delOther']==0 and r['insert'] and r['fakeOffer'], json.dumps(r))
            ok('database unchanged by those attempts', sql(f"select employee_id from schedules where id='{cas1}'")==cas and sql(f"select employee_id||' '||end_time from schedules where id='{kim1}'")==f'{kim} 17:00:00' and sql(f"select count(*) from schedules where shift_name='Extra'")=='0')
            ok("staff can't offer someone else's shift", r['offerOther'] and 'own shift' in r['offerOther'], str(r['offerOther']))
            r=page.evaluate(f"""async()=>{{const a=await client.rpc('request_shift_offer',{{p_schedule_id:'{kim1}',p_to_employee_id:'{cas}',p_note:'Can you take this?'}});
              const b=await client.rpc('request_shift_offer',{{p_schedule_id:'{kim2}',p_to_employee_id:'{cas}',p_note:null}});
              const self=await client.rpc('respond_shift_offer',{{p_offer_id:a.data,p_accept:true}});
              const upd=await client.from('shift_offers').update({{status:'accepted'}}).eq('id',a.data).select();
              return {{a:a.data,ae:a.error?.message||null,b:b.data,self:self.error?.message||null,upd:(upd.data||[]).length}}}}""")
            ok('staff offer their own shift to a coworker', r['a'] and not r['ae'] and sql(f"select status||' '||to_employee_id from shift_offers where id='{r['a']}'")==f'pending {cas}', json.dumps(r))
            ok("shift doesn't move until the coworker accepts", sql(f"select employee_id from schedules where id='{kim1}'")==kim)
            ok("the giver can't accept their own offer or mark it accepted", r['self'] and 'invited employee' in r['self'] and r['upd']==0 and sql(f"select status from shift_offers where id='{r['a']}'")=='pending', json.dumps(r))
            offerA,offerB=r['a'],r['b']; ctx.close()
            # an outsider can't accept it
            ctx,page=new_page(b,54405,errs); login(page,'pe@test'); page.wait_for_timeout(1200)
            e=page.evaluate(f"async()=>{{const r=await client.rpc('respond_shift_offer',{{p_offer_id:'{offerA}',p_accept:true}});return r.error?.message||null}}")
            ok("someone not invited can't accept it", e and 'invited employee' in e and sql(f"select employee_id from schedules where id='{kim1}'")==kim, str(e)); ctx.close()
            # the invited coworker accepts one and declines the other
            ctx,page=new_page(b,54405,errs); login(page,'cow@test'); page.wait_for_timeout(1200)
            r=page.evaluate(f"""async()=>{{const a=await client.rpc('respond_shift_offer',{{p_offer_id:'{offerA}',p_accept:true}});const d=await client.rpc('respond_shift_offer',{{p_offer_id:'{offerB}',p_accept:false}});
              const h=await client.from('shift_transfers').select('*');return {{a:a.error?.message||null,d:d.error?.message||null,hist:(h.data||[]).length}}}}""")
            ok('the invited coworker accepts: shift moves and is recorded', not r['a'] and sql(f"select employee_id from schedules where id='{kim1}'")==cas and sql(f"select count(*) from shift_transfers where schedule_id='{kim1}' and from_employee_id='{kim}' and to_employee_id='{cas}'")=='1' and r['hist']==1, json.dumps(r))
            ok('declining leaves the shift where it was', not r['d'] and sql(f"select employee_id from schedules where id='{kim2}'")==kim and sql(f"select status from shift_offers where id='{offerB}'")=='declined')
            ctx.close()
            # Pat at the other store can't see the transfer; owner and team lead can still change shifts
            ctx,page=new_page(b,54405,errs); login(page,'pe@test'); page.wait_for_timeout(1000)
            n=page.evaluate("async()=>{const h=await client.from('shift_transfers').select('id');return (h.data||[]).length}")
            ok("people not involved don't see the transfer", n==0); ctx.close()
            ctx,page=new_page(b,54405,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            r=page.evaluate(f"""async()=>{{const u=await client.from('schedules').update({{end_time:'16:00'}}).eq('id','{kim2}').select();const h=await client.from('shift_transfers').select('id');
              const i=await client.from('schedules').insert({{store_id:'{KCs}',employee_id:'{kim}',work_date:'{d2}',shift_name:'Owner added',start_time:'18:00',end_time:'22:00'}}).select();
              const d=await client.from('schedules').delete().eq('shift_name','Owner added').select();return {{u:(u.data||[]).length,h:(h.data||[]).length,i:(i.data||[]).length,d:(d.data||[]).length}}}}""")
            ok('owner still adds, edits and removes shifts and sees transfers', r=={'u':1,'h':1,'i':1,'d':1}, json.dumps(r)); ctx.close()
            sql(f"update profiles set team_lead=true,lead_perms='{{payroll}}' where id='{pat}'")
            ctx,page=new_page(b,54405,errs); login(page,'pe@test'); page.wait_for_timeout(1200)
            r=page.evaluate(f"async()=>{{const u=await client.from('schedules').update({{end_time:'15:00'}}).eq('id','{kim2}').select();return (u.data||[]).length}}")
            ok('team lead still edits shifts', r==1); ctx.close()
            sql(f"update profiles set team_lead=false where id='{pat}'")
            # the app's own Transfer button still works for staff
            ctx,page=new_page(b,54405,errs); login(page,'kc@test'); page.wait_for_timeout(1200)
            page.evaluate(f"scheduleMonth='{d2.isoformat()[:7]}';window._schedEveryone=false;go('schedule')"); page.wait_for_selector('.schedule-detail',timeout=10000)
            page.click(f'.schedule-detail:has-text("{d2.isoformat()}") button:has-text("Transfer")'); page.wait_for_selector('#transferTo'); page.select_option('#transferTo',cas)
            page.click('#modal .modal-actions button.primary'); page.wait_for_timeout(1500)
            ok('Transfer button in the app sends an offer for approval', sql(f"select count(*) from shift_offers where schedule_id='{kim2}' and status='pending' and to_employee_id='{cas}'")=='1' and sql(f"select employee_id from schedules where id='{kim2}'")==kim)
            ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['follow','WebSocket','net::','status of 4'])], str(errs)[:300])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
