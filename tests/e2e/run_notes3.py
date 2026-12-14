"""Notebooks stage 3 (v44zc): PIN lock, sharing with team leads, supplier/invoice links, dictation, voice notes,
notes on the planner calendar, Claude helpers (stand-in), and privacy."""
import os, json, datetime
exec(open('run_e2e.py').read().split('def main():')[0])
def main():
    owner=sql("select id from profiles where role='owner' limit 1"); pe=sql("select id from profiles where email='pe@test'"); KCs=sql("select id from stores where name='Kincardine'")
    sql(f"update profiles set team_lead=true,lead_perms='{{payroll}}' where id='{pe}'")
    nbS=sql(f"insert into note_notebooks(owner_id,title,area) values('{owner}','Stores','work') returning id").splitlines()[0]
    nbR=sql(f"insert into note_notebooks(owner_id,title,area) values('{owner}','Retirement','personal') returning id").splitlines()[0]
    sS=sql(f"insert into note_sections(owner_id,notebook_id,title) values('{owner}','{nbS}','Kincardine') returning id").splitlines()[0]
    sR=sql(f"insert into note_sections(owner_id,notebook_id,title) values('{owner}','{nbR}','Money') returning id").splitlines()[0]
    p1=sql(f"insert into note_pages(owner_id,section_id,title,body_html,body_text) values('{owner}','{sS}','Core-Mark visit','<p>Rep said cups go up in January. TODO call plumber.</p>','Rep said cups go up in January. TODO call plumber.') returning id").splitlines()[0]
    p2=sql(f"insert into note_pages(owner_id,section_id,title,body_html,body_text) values('{owner}','{sS}','Older Core-Mark note','<p>Delivery days changed.</p>','Delivery days changed.') returning id").splitlines()[0]
    p3=sql(f"insert into note_pages(owner_id,section_id,title,body_html,body_text) values('{owner}','{sR}','Malaysia budget','<p>Penang condo pineapple plan</p>','Penang condo pineapple plan') returning id").splitlines()[0]
    sql(f"insert into note_links(owner_id,page_id,kind,ref,label) values('{owner}','{p2}','supplier','Core-Mark International','Core-Mark International')")
    inv=sql(f"""insert into invoice_submissions(store_id,uploaded_by,file_name,mime_type,storage_path,status,extracted_data) values('{KCs}','{owner}','cm.pdf','application/pdf','x/cm.pdf','approved','{{"supplier":"Core-Mark","invoice_number":"CM-551","invoice_date":"2026-11-28"}}') returning id""").splitlines()[0]
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54397); errs=[]
        try:
            ctx,page=new_page(b,54397,errs); login(page,'owner@test'); page.wait_for_timeout(1200)
            page.evaluate(f"nbState.nb='{nbS}';nbState.sec='{sS}';nbState.page='{p1}';nbSave();go('notes')"); page.wait_for_selector('#nbTitle',timeout=15000)
            # ---------- PIN ----------
            page.evaluate(f"nbEditNotebook('{nbR}')"); page.click('#modal button:text-is("Set a PIN")')
            page.fill('#nbPinNew','1234'); page.fill('#nbPinNew2','1234'); page.click('#modal button:text-is("Save")'); page.wait_for_timeout(1200)
            ok('PIN saved as a salted hash', sql(f"select pin_hash is not null and pin_salt is not null and pin_hash<>'1234' from note_notebooks where id='{nbR}'")=='t')
            page.evaluate(f"nbPickNotebook('{nbR}')"); page.wait_for_timeout(800)
            ok('just-set notebook stays open', not page.is_visible('[data-lock]'))
            page.click('#nbC2 button[title="Lock now"]'); page.wait_for_timeout(600)
            ok('Lock now shows the PIN screen', page.is_visible(f'[data-lock="{nbR}"]') and '🔒' in page.inner_text('#nbC1'))
            page.fill('#nbPinIn','9999'); page.click('[data-lock] button:text-is("Unlock")'); page.wait_for_timeout(500)
            ok('wrong PIN keeps it locked', page.is_visible('[data-lock]'))
            page.fill('#nbSearch','pineapple'); page.wait_for_timeout(700)
            ok('locked notebook left out of search', 'Nothing found' in page.inner_text('#nbC2'))
            page.fill('#nbSearch',''); page.wait_for_timeout(400)
            page.evaluate(f"nbOpenPage('{p3}')"); page.wait_for_timeout(800)
            ok('opening a locked page asks for the PIN', page.is_visible('[data-lock]') and not page.is_visible('#nbBody'))
            page.fill('#nbPinIn','1234'); page.press('#nbPinIn','Enter'); page.wait_for_timeout(1500)
            ok('right PIN opens the page', page.is_visible('#nbBody') and 'pineapple' in page.inner_text('#nbBody'))
            page.evaluate(f"nbEditNotebook('{nbR}')"); page.click('#modal button:text-is("Remove PIN")'); page.fill('#nbPinOld','0000'); page.click('#modal button:text-is("Remove")'); page.wait_for_timeout(600)
            ok('removing needs the current PIN', sql(f"select pin_hash is not null from note_notebooks where id='{nbR}'")=='t')
            page.evaluate("closeModal()"); page.evaluate(f"nbLockNow('{nbR}')"); page.wait_for_timeout(500)
            page.click('[data-lock] a:text-is("Forgot PIN?")'); page.fill('#nbPwd','wrong'); page.click('#modal button:text-is("Remove PIN")'); page.wait_for_timeout(1000)
            wrongpw=sql(f"select pin_hash is not null from note_notebooks where id='{nbR}'")=='t'
            page.fill('#nbPwd','test'); page.click('#modal button:text-is("Remove PIN")'); page.wait_for_timeout(1500)
            ok('Forgot PIN: password removes it, wrong password does not', wrongpw and sql(f"select pin_hash is null from note_notebooks where id='{nbR}'")=='t', str(wrongpw))
            # lock again for the Ask test
            page.evaluate(f"nbEditNotebook('{nbR}')"); page.click('#modal button:text-is("Set a PIN")'); page.fill('#nbPinNew','4321'); page.fill('#nbPinNew2','4321'); page.click('#modal button:text-is("Save")'); page.wait_for_timeout(1000)
            page.evaluate(f"nbLockNow('{nbR}')"); page.wait_for_timeout(400)
            # ---------- Ask (stand-in Claude) ----------
            page.evaluate(f"nbOpenPage('{p1}')"); page.wait_for_selector('#nbBody'); page.click('button[data-ask]'); page.fill('#nbAskQ','what about the pineapple plan'); page.click('#modal button:text-is("Ask")'); page.wait_for_timeout(1500)
            last=json.load(open('/tmp/notes_ai_last.json'))
            ok('Ask skips locked notebooks', nbR in last.get('exclude_notebooks',[]) and "don't say" in page.inner_text('#nbAskA'), json.dumps(last))
            page.fill('#nbAskQ','cups in January'); page.click('#modal button:text-is("Ask")'); page.wait_for_timeout(1500)
            ok('Ask answers with a link to the note', 'Core-Mark visit' in page.inner_text('#nbAskA') and page.is_visible(f'#nbAskA [data-src="{p1}"]'))
            page.click(f'#nbAskA [data-src="{p1}"]'); page.wait_for_selector('#nbTitle',timeout=10000)
            # ---------- Summarize, to-dos ----------
            page.click('#nbBar button:has-text("Claude")'); page.click('.nb-ai-opt:has-text("Summarize")'); page.wait_for_selector('#nbSumList',timeout=10000)
            ok('summary shown', 'Summary of Core-Mark visit' in page.inner_text('#nbSumList'))
            page.click('#modal button:text-is("Add to top of page")'); page.wait_for_timeout(2200)
            ok('summary added to the top of the page', sql(f"select body_html like '<h2>Summary</h2><ul><li>Summary of Core-Mark visit%' from note_pages where id='{p1}'")=='t')
            page.click('#nbBar button:has-text("Claude")'); page.click('.nb-ai-opt:has-text("Find to-dos")'); page.wait_for_selector('.nbAiTd',timeout=10000)
            page.click('#modal button:text-is("Add to My Planner")'); page.wait_for_timeout(1500)
            ok('found to-dos added to the planner', sql("select count(*) from planner_todos where notes='From note: Core-Mark visit' and area='work'")=='2' and sql("select due_date from planner_todos where title='Order 12oz cups'")=='2026-12-10')
            # ---------- photo + handwriting ----------
            page.set_input_files('#nbPhotoIn','/home/claude/tests/e2e/upc.png'); page.wait_for_timeout(2500)
            page.click('#nbBar button:has-text("Claude")'); page.click('.nb-ai-opt:has-text("Read handwriting")'); page.wait_for_selector('.nb-ai-thumbs img')
            page.click('#modal button:text-is("Read it")'); page.wait_for_selector('#nbHwText',timeout=10000)
            ok('handwriting read from the page photo', 'Milk 2 cases' in page.inner_text('#nbHwText') and json.load(open('/tmp/notes_ai_last.json'))['path'].startswith(owner+'/'+p1+'/'))
            page.click('#modal button:text-is("Add to page")'); page.wait_for_timeout(2200)
            ok('read text added to the page', 'Milk 2 cases' in sql(f"select body_text from note_pages where id='{p1}'"))
            # ---------- dictation ----------
            page.evaluate("""()=>{window.webkitSpeechRecognition=class{start(){setTimeout(()=>{this.onresult({resultIndex:0,results:[Object.assign([{transcript:'check the fryer oil'}],{isFinal:true})]});setTimeout(()=>this.onend&&this.onend(),50)},100)}stop(){this.onend&&this.onend()}};window.SpeechRecognition=undefined}""")
            page.evaluate("()=>{const b=document.querySelector('#nbBody');const r=document.createRange();r.selectNodeContents(b);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);b.focus()}")
            page.click('#nbDictBtn'); page.wait_for_timeout(2500)
            ok('dictated words typed into the page and saved', 'check the fryer oil' in sql(f"select body_text from note_pages where id='{p1}'") and '🎙 Dictate' in page.inner_text('#nbBar'))
            page.evaluate("()=>{delete window.webkitSpeechRecognition;window.webkitSpeechRecognition=undefined}"); page.click('#nbDictBtn'); page.wait_for_timeout(300)
            ok('no dictation: points to the keyboard microphone', 'keyboard' in page.inner_text('#toast'))
            # ---------- voice note ----------
            page.evaluate("nbSaveAudio(new Blob([new Uint8Array(3000)],{type:'audio/webm'}))"); page.wait_for_timeout(2000)
            ok('voice note saved to the page files with a player', sql(f"select count(*) from note_attachments where page_id='{p1}' and mime='audio/webm' and name like 'Voice note %'")=='1' and page.query_selector('#nbAtts audio') is not None)
            page.set_input_files('#nbFileIn','/tmp/invoice_a.pdf'); page.wait_for_timeout(2000)
            # ---------- links ----------
            page.click('#nbBar button:has-text("Link")'); page.wait_for_selector('#nbLinkSup'); page.fill('#nbLinkSup','Core-Mark'); page.click('#modal button:text-is("Add") >> nth=0'); page.wait_for_timeout(1000)
            page.select_option('#nbLinkInv',inv); page.click('#modal button:text-is("Add") >> nth=1'); page.wait_for_timeout(1000); page.evaluate("closeModal()")
            ok('supplier and invoice linked', sql(f"select string_agg(kind||':'||label,',' order by kind) from note_links where page_id='{p1}'").startswith('invoice:Core-Mark · #CM-551 · 2026-11-28') and 'supplier:Core-Mark' in sql(f"select string_agg(kind||':'||label,',') from note_links where page_id='{p1}'"))
            ok('link chips on the page', '🚚 Core-Mark' in page.inner_text('#nbChips') and 'CM-551' in page.inner_text('#nbChips'))
            page.click('#nbChips .nb-chip:has-text("🚚")'); page.wait_for_timeout(1200); m=page.inner_text('#modal')
            ok('supplier chip shows its other notes and invoices', 'Older Core-Mark note' in m and 'CM-551' in m, m[:300])
            page.evaluate("closeModal()")
            # ---------- share ----------
            page.click('#nbBar button[title=More]'); page.click('#modal button:has-text("Share with a team lead")'); page.check(f'.nbShareCb[value="{pe}"]'); page.click('#modal button:text-is("Save")'); page.wait_for_timeout(1500)
            ok('page shared with the team lead, who is told', sql(f"select count(*) from note_shares where page_id='{p1}' and shared_with='{pe}'")=='1' and sql(f"select count(*) from notifications where employee_id='{pe}' and notification_type='note_share'")=='1' and 'can read' in page.inner_text('#nbChips'))
            # ---------- calendar ----------
            page.evaluate("go('planner')"); page.wait_for_timeout(1000); page.evaluate("plState.calView='week';plCalToday();plTab('calendar')"); page.wait_for_timeout(500)
            page.click('button.cal-filter:has-text("Notes")'); page.wait_for_timeout(1500)
            ok('notes show on the planner calendar', 'Core-Mark visit' in page.inner_text('#plBody') and 'Malaysia budget' not in page.inner_text('#plBody'))
            today=datetime.date.today().isoformat(); page.click(f'[data-day="{today}"]'); page.click('#modal .pl-todo:has-text("Core-Mark visit")'); page.wait_for_selector('#nbTitle',timeout=10000)
            ok('calendar note opens the page', page.input_value('#nbTitle')=='Core-Mark visit')
            ctx.close()
            # ---------- team lead ----------
            ctx,page=new_page(b,54397,errs); login(page,'pe@test'); page.wait_for_timeout(3000)
            ok('team lead gets a Shared notes menu item', 'Shared notes' in page.inner_text('#sideNav'))
            page.evaluate("go('sharednotes')"); page.wait_for_selector('#nbRo',timeout=15000)
            ok('team lead reads the shared page', 'Core-Mark visit' in page.inner_text('#nbSharedPage') and 'Milk 2 cases' in page.inner_text('#nbRo'))
            page.wait_for_timeout(1500)
            ok('team lead sees its photo and files', page.evaluate("()=>{const i=document.querySelector('#nbRo img');return !!i&&!!i.getAttribute('src')}") and 'invoice_a.pdf' in page.inner_text('#nbRoAtts'))
            r=page.evaluate(f"""async()=>{{const o={{}};const a=await client.from('note_pages').select('id');o.pages=(a.data||[]).map(x=>x.id);
              const u=await client.from('note_pages').update({{title:'hacked'}}).eq('id','{p1}').select();o.upd=(u.data||[]).length;
              const n=await client.from('note_notebooks').select('id');o.nbs=(n.data||[]).length;const l=await client.from('note_links').select('id');o.links=(l.data||[]).length;
              const f=await client.functions.invoke('notes-ai',{{body:{{action:'ask',question:'cups'}}}});o.ai=!!f.error;return o}}""")
            ok('team lead can only read that one page', r['pages']==[p1] and r['upd']==0 and r['nbs']==0 and r['links']==0 and r['ai'] and sql(f"select title from note_pages where id='{p1}'")=='Core-Mark visit', json.dumps(r))
            ctx.close()
            sql(f"update profiles set team_lead=false where id='{pe}'")
            ctx,page=new_page(b,54397,errs); login(page,'pe@test'); page.wait_for_timeout(2500)
            r=page.evaluate("async()=>{const a=await client.from('note_pages').select('id');return (a.data||[]).length}")
            ok('no longer a team lead: shared page is hidden', r==0 and 'Shared notes' not in page.inner_text('#sideNav'))
            ctx.close()
            ctx,page=new_page(b,54397,errs); login(page,'kc@test'); page.wait_for_timeout(2000)
            r=page.evaluate("async()=>{const s=await client.from('note_shares').select('id');const p=await client.from('note_pages').select('id');return [(s.data||[]).length,(p.data||[]).length]}")
            ok('staff see nothing', r==[0,0] and 'Shared notes' not in page.inner_text('#sideNav'))
            ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:400])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
