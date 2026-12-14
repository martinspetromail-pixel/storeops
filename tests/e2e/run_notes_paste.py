"""Notebooks (v44zn): paste or drag photos straight into a page."""
import base64
exec(open('run_e2e.py').read().split('\ndef main():')[0])
def caret_end(page):
    page.evaluate("()=>{const el=document.querySelector('#nbBody');el.focus();const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r)}")
def main():
    png=base64.b64encode(open('/home/claude/tests/e2e/upc.png','rb').read()).decode()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); srv=server('/home/claude/build/app',54389); errs=[]
        try:
            ctx,page=new_page(b,54389,errs); login(page,'owner@test'); page.wait_for_timeout(1500)
            page.evaluate("go('notes')"); page.wait_for_selector('text=No notebooks yet',timeout=15000)
            page.click('button:text-is("Create starter notebooks")'); page.wait_for_selector('.nb-app',timeout=15000)
            page.click('.nb-item[data-sec] >> text=Kincardine'); page.wait_for_timeout(500)
            page.click('[data-newpage]'); page.wait_for_selector('.nb-tpl'); page.click('.nb-tpl button:has-text("Blank")'); page.wait_for_selector('#nbBody',timeout=10000)
            caret_end(page); page.keyboard.type('Before the picture')
            page.evaluate("""png=>{const bin=atob(png),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
              const dt=new DataTransfer();dt.items.add(new File([u],'image.png',{type:'image/png'}));
              document.querySelector('#nbBody').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}""",png)
            page.wait_for_function("document.querySelectorAll('#nbBody img[data-path]').length===1",timeout=15000); page.wait_for_timeout(2500)
            ok('pasted picture goes into the page', page.evaluate("()=>!!document.querySelector('#nbBody img[data-path]').getAttribute('src')"))
            ok('pasted picture is placed after the text where the cursor was', page.evaluate("()=>{const t=document.querySelector('#nbBody').innerHTML;return t.indexOf('Before the picture')<t.indexOf('<img')}"))
            ok('saved with the page and stored in the notes bucket', 'data-path' in sql("select body_html from note_pages order by updated_at desc limit 1") and sql("select count(*) from storage.objects where bucket_id='storeops-notes'")>='1')
            page.evaluate("""png=>{const bin=atob(png),u=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
              const dt=new DataTransfer();dt.items.add(new File([u],'a.png',{type:'image/png'}));dt.items.add(new File([u],'b.png',{type:'image/png'}));
              const b=document.querySelector('#nbBody'),r=b.getBoundingClientRect();b.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientX:r.left+10,clientY:r.bottom-5,bubbles:true,cancelable:true}))}""",png)
            page.wait_for_function("document.querySelectorAll('#nbBody img[data-path]').length===3",timeout=15000)
            ok('two pictures dragged onto the page are both added', True)
            page.evaluate("""()=>{const dt=new DataTransfer();dt.setData('text/html','<b>bold words</b>');dt.setData('text/plain','bold words');caret=document.querySelector('#nbBody');caret.focus();
              caret.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true}))}""")
            page.wait_for_timeout(500)
            ok('pasting text still works', 'bold words' in page.inner_text('#nbBody'))
            ok('no browser errors', not [e for e in errs if 'WebSocket' not in e and '400' not in e], errs)
        finally:
            b.close(); srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
