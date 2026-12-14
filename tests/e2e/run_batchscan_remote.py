"""Batch Scan shutter remote (v44zh): turning it on runs a press test; any key the remote sends is learned and then takes photos;
no press within 9 seconds explains that the phone is keeping the (volume) button."""
import os, json, time
exec(open('run_batchscan.py').read().split('\ndef main():')[0])
def main():
    errs=[]
    with sync_playwright() as pw:
        b=launch(pw,'/home/claude/tests/cam/speckled.y4m'); srv=server('/home/claude/build/app',54414)
        try:
            ctx,page=new_page(b,54414,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':860})
            start(page,'standard')
            page.check('#bsShutter'); page.wait_for_timeout(500)
            ok('turning the shutter on asks for a test press', 'press the button on your remote once' in page.inner_text('#bsMsg'))
            page.wait_for_timeout(9300)
            m=page.inner_text('#bsMsg'); ok('no press: explains the phone is keeping the button, suggests the other button / Auto', 'keeping that button' in m and 'Android' in m and 'Auto' in m, m)
            ok('Auto is off while the shutter is on', not page.is_checked('#bsAuto'))
            page.uncheck('#bsShutter'); page.check('#bsShutter'); page.wait_for_timeout(400)
            page.keyboard.press('F9'); page.wait_for_timeout(500)
            ok('a remote that sends an unusual key is accepted', 'remote works' in page.inner_text('#bsMsg'))
            ok('the key is remembered', page.evaluate("localStorage.getItem('storeops_bs_shutter_key')")=='F9')
            n0=page.evaluate("BS.session.invoices.filter(i=>i.finished).length")
            ok('the test press took no photo', n0==0, n0)
            page.wait_for_timeout(4500); page.keyboard.press('F9'); page.wait_for_timeout(2500)
            n1=page.evaluate("BS.session.invoices.filter(i=>i.finished).length")
            ok('pressing the learned key takes a photo', n1==1, n1)
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
            ctx.close()
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
