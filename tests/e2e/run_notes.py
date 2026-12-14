"""Notebooks (v44zb): starter notebooks, pages from templates, editor and autosave, checklists, sanitizing, photos, files,
to-dos, goal links, favourites, search, own templates, move, Work/Personal, print, delete, phone layout, privacy."""
import os, json, datetime
exec(open('run_e2e.py').read().split('def main():')[0])
def caret_in(page, sel, end=True):
    page.evaluate("""([sel,end])=>{const el=document.querySelector(sel);const r=document.createRange();r.selectNodeContents(el);r.collapse(!end?true:false);const s=getSelection();s.removeAllRanges();s.addRange(r);document.querySelector('#nbBody').focus();s.removeAllRanges();s.addRange(r)}""",[sel,end])
def main():
    owner=sql("select id from profiles where role='owner' limit 1")
    gid=sql(f"insert into planner_goals(owner_id,title,horizon) values('{owner}','Hire store manager','short') returning id").splitlines()[0]
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54389); errs=[]
        try:
            ctx,page=new_page(b,54389,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            ok('Notebooks is in the owner menu', 'Notebooks' in page.inner_text('#sideNav'))
            page.evaluate("go('notes')"); page.wait_for_selector('text=No notebooks yet',timeout=15000)
            page.click('button:text-is("Create starter notebooks")'); page.wait_for_selector('.nb-app',timeout=15000)
            ok('starter notebooks and sections created', sql("select string_agg(title||':'||area,',' order by sort,title) from note_notebooks")=='Stores:work,Suppliers:work,Personal:personal' and sql("select count(*) from note_sections")=='8')
            page.click('.nb-item[data-sec] >> text=Kincardine'); page.wait_for_timeout(500)
            page.click('[data-newpage]'); page.wait_for_selector('.nb-tpl'); page.click('.nb-tpl button:has-text("Store walk")'); page.wait_for_selector('#nbBody ul.nb-check',timeout=10000)
            ok('page made from the Store walk template', sql("select title like 'Store walk · %' and body_html like '%nb-check%' from note_pages where not is_template")=='t' and 'Kincardine' in page.inner_text('.nb-meta'))
            pid=sql("select id from note_pages where not is_template limit 1")
            page.fill('#nbTitle','Store walk Kincardine'); caret_in(page,'#nbBody'); page.keyboard.press('Enter'); page.keyboard.type('Lot lights out on the north side zebrafish')
            page.wait_for_timeout(2200)
            ok('typing autosaves title and text', sql(f"select title from note_pages where id='{pid}'")=='Store walk Kincardine' and 'zebrafish' in sql(f"select body_text from note_pages where id='{pid}'") and 'Saved' in page.inner_text('#nbSaved'))
            li=page.locator('#nbBody ul.nb-check li').first; bb=li.bounding_box(); page.mouse.click(bb['x']+8,bb['y']+bb['height']/2); page.wait_for_timeout(2000)
            ok('ticking a checklist item is saved', 'data-checked="true"' in sql(f"select body_html from note_pages where id='{pid}'"))
            caret_in(page,'#nbBody'); page.keyboard.press('Enter'); page.keyboard.type('Ordering notes'); page.click('#nbBar button:text-is("H2")')
            caret_in(page,'#nbBody'); page.keyboard.press('Enter'); page.click('#nbBar button:has-text("Table")'); page.wait_for_timeout(300)
            caret_in(page,'#nbBody'); page.click('#nbBar button:has-text("Checklist")'); page.keyboard.type('Ask Core-Mark about cups'); page.wait_for_timeout(2200)
            h=sql(f"select body_html from note_pages where id='{pid}'")
            ok('headings, tables and new checklists work', '<h2>Ordering notes</h2>' in h and '<table>' in h and h.count('class="nb-check"')>=6 and 'Ask Core-Mark about cups' in h, h[-400:])
            page.evaluate("""()=>{const b=document.querySelector('#nbBody');b.insertAdjacentHTML('beforeend','<p onclick="alert(1)" style="color:red">safe text<script>alert(2)<\/script><iframe src="https://x.example"></iframe><a href="javascript:alert(3)">bad</a></p>');nbDirty()}""")
            page.wait_for_timeout(2200); h=sql(f"select body_html from note_pages where id='{pid}'")
            ok('unsafe HTML is stripped on save', 'safe text' in h and 'onclick' not in h and '<script' not in h and 'iframe' not in h and 'javascript:' not in h and 'style=' not in h)
            # photo + file
            caret_in(page,'#nbBody'); page.set_input_files('#nbPhotoIn','/home/claude/tests/e2e/upc.png'); page.wait_for_timeout(3000)
            h=sql(f"select body_html from note_pages where id='{pid}'"); path=sql(f"select name from storage.objects where bucket_id='storeops-notes' and name like '%{pid}/%' and name not like '%/files/%'")
            ok('photo uploaded to the owner\'s private folder and placed in the page', path.startswith(owner+'/'+pid+'/') and f'data-path="{path}"' in h and ' src=' not in h, path)
            ok('photo shows in the editor', page.evaluate("()=>{const i=document.querySelector('#nbBody img');return !!i&&!!i.getAttribute('src')}"))
            page.set_input_files('#nbFileIn','/tmp/invoice_a.pdf'); page.wait_for_timeout(2500)
            ok('file attached and listed', sql(f"select name from note_attachments where page_id='{pid}'")=='invoice_a.pdf' and 'invoice_a.pdf' in page.inner_text('#nbAtts'))
            # line -> to-do
            page.evaluate("()=>{const li=[...document.querySelectorAll('#nbBody ul.nb-check li')].find(l=>l.textContent.includes('Ask Core-Mark'));li.setAttribute('data-t','1')}"); caret_in(page,'#nbBody li[data-t]'); page.click('#nbBar button:text-is("→ To-do")'); page.wait_for_selector('#pltTitle')
            ok('→ To-do fills the to-do with the line', page.input_value('#pltTitle')=='Ask Core-Mark about cups', repr(page.input_value('#pltTitle'))+' | '+page.evaluate("document.querySelector('#nbBody').innerHTML.slice(-500)"))
            page.click('#modal button:text-is("Save")'); page.wait_for_timeout(1500)
            ok('line saved as a work to-do noting the page', sql("select area||'|'||notes from planner_todos where title='Ask Core-Mark about cups'")=='work|From note: Store walk Kincardine')
            # goal link, then pull to-dos carries the goal
            page.select_option('#nbGoal',gid); page.wait_for_timeout(1000)
            ok('page linked to a goal', sql(f"select goal_id from note_pages where id='{pid}'")==gid)
            page.click('#nbBar button:text-is("☑→ To-dos")'); page.wait_for_selector('.nbPull'); n=len(page.query_selector_all('.nbPull'))
            page.click('#modal button:text-is("Add to-dos")'); page.wait_for_timeout(1500)
            ok('unticked checklist items sent to the planner with the goal', n>=5 and sql(f"select count(*) from planner_todos where goal_id='{gid}' and notes like 'From note:%'")==str(n), str(n))
            page.evaluate("go('planner')"); page.wait_for_timeout(1500); page.evaluate(f"plEditGoal('{gid}')"); page.wait_for_selector('#plgPages',timeout=8000)
            ok('goal pop-up lists its notes', 'Store walk Kincardine' in page.inner_text('#plgPages'))
            page.click('#plgPages a'); page.wait_for_selector('#nbTitle',timeout=10000)
            ok('note link opens the page', page.input_value('#nbTitle')=='Store walk Kincardine')
            # favourite, search
            page.click('#nbBar button[title=Favourite]'); page.wait_for_timeout(1200)
            page.click('[data-special=fav]'); page.wait_for_timeout(500)
            ok('favourite shows under Favourites', sql(f"select favourite from note_pages where id='{pid}'")=='t' and 'Store walk Kincardine' in page.inner_text('#nbC2'))
            page.fill('#nbSearch','zebrafish'); page.wait_for_timeout(800)
            ok('search finds the page by its text', '1 result' in page.inner_text('#nbC2').lower() and 'Stores' in page.inner_text('#nbC2'), page.inner_text('#nbC2')[:300])
            page.fill('#nbSearch','nothing-like-this'); page.wait_for_timeout(600); ok('search with no match', 'Nothing found' in page.inner_text('#nbC2'))
            page.fill('#nbSearch',''); page.wait_for_timeout(500)
            # own template
            page.click('#nbBar button[title=More]'); page.once('dialog',lambda d:d.accept('Weekly walk')); page.click('#modal button:has-text("Save as a template")'); page.wait_for_timeout(1500)
            ok('page saved as a template', sql("select count(*) from note_pages where is_template and title='Weekly walk' and section_id is null")=='1')
            page.evaluate("nbPickNotebook(NB.notebooks.find(n=>n.title==='Stores').id)"); page.wait_for_timeout(800)
            page.click('.nb-item[data-sec] >> text=Port Elgin'); page.wait_for_timeout(500); page.click('[data-newpage]'); page.wait_for_selector('.nb-tpl')
            ok('own template offered for new pages', 'Weekly walk' in page.inner_text('.nb-tpl'))
            page.click('.nb-tpl button:has-text("Weekly walk")'); page.wait_for_timeout(1500)
            ok('page from own template copies the content', sql("select count(*) from note_pages p join note_sections s on s.id=p.section_id where s.title='Port Elgin' and p.body_text like '%zebrafish%'")=='1')
            # move
            page.evaluate(f"nbOpenPage('{pid}')"); page.wait_for_timeout(1200); page.click('#nbBar button[title=More]'); page.click('#modal button:has-text("Move")')
            page.select_option('#nbMoveTo',label='Both stores'); page.click('#modal button:text-is("Move")'); page.wait_for_timeout(1200)
            ok('page moved to another section', sql(f"select s.title from note_pages p join note_sections s on s.id=p.section_id where p.id='{pid}'")=='Both stores')
            # work / personal
            page.click('.pl-areabtn[data-area=personal]'); page.wait_for_timeout(1200); c1=page.inner_text('#nbC1')
            ok('Personal shows only personal notebooks', 'Personal' in c1 and 'Stores' not in c1 and 'Suppliers' not in c1)
            page.click('.pl-areabtn[data-area=work]'); page.wait_for_timeout(1200); c1=page.inner_text('#nbC1')
            ok('Work shows only work notebooks', 'Stores' in c1 and 'Suppliers' in c1 and '🏠' not in c1)
            page.click('.pl-areabtn[data-area=both]'); page.wait_for_timeout(800)
            # print
            page.evaluate(f"nbOpenPage('{pid}')"); page.wait_for_timeout(1200)
            page.evaluate("window.open=()=>({document:{open(){},write(h){window._w=h},close(){}}})"); page.evaluate("nbPrint([NB.page],NB.page.title)"); page.wait_for_timeout(1500)
            pr=page.evaluate("window._nbLastPrint||''")
            ok('print / PDF page has the title, checklist and photo', 'Store walk Kincardine' in pr and 'nb-check' in pr and '<img' in pr and 'window.print' in pr)
            # reload keeps the page
            page.reload(); page.wait_for_selector('#sideNav .nav',timeout=15000); page.evaluate("go('notes')"); page.wait_for_selector('#nbTitle',timeout=15000)
            ok('reopens the last page after reload', page.input_value('#nbTitle')=='Store walk Kincardine' and 'zebrafish' in page.inner_text('#nbBody'))
            # new notebook, section
            page.click('button:text-is("+ Notebook")'); page.fill('#nbnTitle','Retirement'); page.check('input[name=nbnA][value=personal]'); page.click('#modal button:text-is("Save")'); page.wait_for_timeout(1500)
            ok('new notebook with a General section', sql("select n.area||':'||s.title from note_notebooks n join note_sections s on s.notebook_id=n.id where n.title='Retirement'")=='personal:General')
            # delete page
            page.evaluate(f"nbOpenPage('{pid}')"); page.wait_for_timeout(1200); page.click('#nbBar button[title=More]'); page.once('dialog',lambda d:d.accept()); page.click('#modal button:has-text("Delete page")'); page.wait_for_timeout(1500)
            ok('page deleted with its photo, file and attachment row', sql(f"select count(*) from note_pages where id='{pid}'")=='0' and sql(f"select count(*) from note_attachments where page_id='{pid}'")=='0' and sql(f"select count(*) from storage.objects where name like '%{pid}/%'")=='0')
            ctx.close()
            # phone layout
            ctx,page=new_page(b,54389,errs); login(page,'owner@test'); page.set_viewport_size({'width':390,'height':844}); page.evaluate("nbState.page=null;nbState.view='nb';go('notes')"); page.wait_for_selector('.nb-app',timeout=15000)
            vis=lambda sel: page.is_visible(sel)
            ok('phone: notebooks first, one column', vis('#nbC1') and not vis('#nbC2') and not vis('#nbC3'))
            page.click('.nb-item[data-nb] >> text=Stores'); page.wait_for_timeout(800)
            ok('phone: notebook opens its sections', vis('#nbC2') and not vis('#nbC1'))
            page.click('.nb-item[data-sec] >> text=Port Elgin'); page.wait_for_timeout(600); page.click('.nb-item[data-page]'); page.wait_for_timeout(1200)
            ok('phone: page opens full screen with a back button', vis('#nbC3') and not vis('#nbC2') and vis('#nbC3 .nb-back'))
            page.click('#nbC3 .nb-back'); page.wait_for_timeout(300); ok('phone: back to the section', vis('#nbC2'))
            ctx.close()
            # privacy
            pe=sql("select id from profiles where email='pe@test'"); sql(f"update profiles set team_lead=true,lead_perms='{{payroll,see_pay,tabs,orders,invoices}}' where id='{pe}'")
            for who in ('kc@test','pe@test'):
                ctx,page=new_page(b,54389,errs); login(page,who); page.wait_for_timeout(2000)
                ok(f'{who}: no Notebooks menu and page blocked', 'Notebooks' not in page.inner_text('#sideNav') and (page.evaluate("go('notes')") or True) and 'Notebooks' not in page.inner_text('#content'))
                r=page.evaluate("""async(owner)=>{const o={};for(const t of ['note_notebooks','note_sections','note_pages','note_attachments']){const q=await client.from(t).select('*');o[t]=(q.data||[]).length}
                  const up=await client.storage.from('storeops-notes').upload(owner+'/x/hack.txt',new Blob(['x']),{contentType:'text/plain'});o.up=!!up.error;
                  const mine=await client.storage.from('storeops-notes').upload(profile.id+'/x/hack.txt',new Blob(['x']),{contentType:'text/plain'});o.mine=!!mine.error;return o}""",owner)
                ok(f'{who}: cannot read notes or use the notes storage', all(r[k]==0 for k in ['note_notebooks','note_sections','note_pages','note_attachments']) and r['up'] and r['mine'], json.dumps(r))
                ctx.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['shift_transfers','follow','WebSocket','net::','status of 4'])], str(errs)[:400])
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
