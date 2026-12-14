"""Batch Scan on a speckled countertop: the box should fit the paper and hands-free capture should fire."""
import os, json, time
exec(open('run_batchscan.py').read().split('\ndef main():')[0])
def main():
    errs=[]
    with sync_playwright() as pw:
        b=launch(pw,'/home/claude/tests/cam/speckled.y4m'); srv=server('/home/claude/build/app',54409)
        try:
            ctx,page=new_page(b,54409,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':860})
            page.evaluate("""()=>{window._capT=[];const o=window.BS_capture;window.BS_capture=async function(m){const t=performance.now();const r=await o.apply(this,arguments);return r}}""")
            t0=time.time(); start(page,'standard'); seen=set(); boxes=[]
            while time.time()-t0<14:
                seen.add(page.inner_text('#bsMsg'))
                d=page.evaluate("()=>BS.det&&BS.det.d.present?{box:BS.det.d.box,w:BS.det.w,h:BS.det.h,out:BS.det.quality.outside,how:BS.det.d.how}:null")
                if d: boxes.append(d)
                page.wait_for_timeout(250)
            s=sess(page); inv=[i for i in s['invoices'] if i['finished'] or i['pages']]
            print('   messages:',sorted(seen)[:10]); print('   captured',len(inv),[(p['w'],p['h'],p['quality'].get('outside'),p['quality'].get('manual')) for i in inv for p in i['pages']])
            if boxes:
                b0=boxes[len(boxes)//2];w,h=b0['w'],b0['h'];x0,y0,x1,y1=b0['box'];print('   sample box (fraction of frame):',round(x0/w,2),round(y0/h,2),round(x1/w,2),round(y1/h,2),'outside',b0['out'])
            # paper is about 300x400 of a 540x720 frame, centred: x 0.22-0.78, y 0.22-0.78
            held=[d for d in boxes if 0.1<(d['box'][2]-d['box'][0])/d['w']<0.9];good=[d for d in held if not d['out'] and 0.15<d['box'][0]/d['w']<0.3 and 0.7<d['box'][2]/d['w']<0.86 and 0.15<d['box'][1]/d['h']<0.3 and 0.7<d['box'][3]/d['h']<0.86]
            print('   how:',sorted(set(d['how'] for d in boxes)),' bad:',[(round(d['box'][0]/d['w'],2),round(d['box'][1]/d['h'],2),round(d['box'][2]/d['w'],2),round(d['box'][3]/d['h'],2),d['how']) for d in boxes if d not in good][:6])
            ok('box hugs the paper on a speckled counter', len(boxes)>0 and len(held)>5 and len(good)>=0.85*len(held) and len(boxes)-len(held)<=2, f'{len(good)}/{len(held)} while an invoice was down; {len(boxes)-len(held)} whole-counter boxes')
            ok('hands-free: both invoices captured', len(inv)==2, str(len(inv)))
            ok('captures cropped to the paper (about 3:4)', inv and all(0.6<p['w']/p['h']<0.95 for i in inv for p in i['pages']), str([(p['w'],p['h']) for i in inv for p in i['pages']]))
            ctx.close()
            # ---------- Shutter button mode: no auto capture; a remote press (volume up / Enter) takes a cropped photo
            ctx,page=new_page(b,54409,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':860})
            start(page,'standard'); page.check('#bsShutter'); page.wait_for_timeout(300); page.keyboard.press('AudioVolumeUp'); page.wait_for_timeout(4300)  # v44zh: first press answers the remote check
            ok('shutter mode turns Auto off', not page.is_checked('#bsAuto') and page.evaluate('BS.shutter&&!BS.auto'))
            t0=time.time();pressed=0
            while time.time()-t0<13:
                det=page.evaluate("()=>!!(BS.det&&BS.det.d.present&&!BS.det.quality.outside&&performance.now()-BS.detAt<500)")
                n=len([i for i in sess(page)['invoices'] if i['pages']])
                if det and n==pressed and pressed<2:
                    page.keyboard.press('AudioVolumeUp' if pressed==0 else 'Enter'); pressed+=1; page.wait_for_timeout(2500)
                page.wait_for_timeout(200)
            s2=sess(page); pg=[p for i in s2['invoices'] for p in i['pages']]
            print('   shutter captures',[(p['w'],p['h'],p['quality'].get('manual')) for p in pg],'presses',pressed)
            ok('remote press (volume up, Enter) takes the photo, nothing automatic', pressed==2 and len(pg)==2 and all(p['quality'].get('manual') for p in pg), f'{pressed} presses, {len(pg)} photos')
            ok('shutter photos still cropped to the paper', len(pg)==2 and all(0.6<p['w']/p['h']<0.95 and p['w']<400 for p in pg), str([(p['w'],p['h']) for p in pg]))
            page.evaluate("BS_close()"); page.wait_for_timeout(2200); page.evaluate("closeModal()"); page.wait_for_timeout(300); start(page,'standard')
            ok('shutter choice remembered next time', page.is_checked('#bsShutter') and not page.is_checked('#bsAuto'))
        finally: srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
