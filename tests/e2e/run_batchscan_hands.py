"""Batch Scan with a hand in view (v44zh): capture once after the hand leaves, never with the hand in the picture,
never the bare counter, and no second copy when the hand comes back to straighten or pick up the invoice."""
import os, json, time, sys
exec(open('run_batchscan.py').read().split('\ndef main():')[0])
STATS="""async()=>{const out=[]; for(const inv of BS.session.invoices){for(const p of inv.pages){const im=await new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.src=p.thumb});const c=document.createElement('canvas');c.width=200;c.height=Math.round(200*im.height/im.width);const x=c.getContext('2d');x.drawImage(im,0,0,c.width,c.height);
  const d=x.getImageData(0,0,c.width,c.height).data;let skin=0,bright=0,n=d.length/4;
  for(let i=0;i<d.length;i+=4){const r=d[i],g=d[i+1],bl=d[i+2];if(r>150&&r-g>=30&&r-g<=70&&g-bl>=15&&g-bl<=55)skin++;if(Math.abs(r-150)<32&&Math.abs(g-132)<32&&Math.abs(bl-116)<32)bright++}
  out.push({inv:inv.seq,skin:+(skin/n).toFixed(3),bright:+(bright/n).toFixed(2),dh:p.dhash,manual:p.quality.manual})}}return out}"""
def main():
    errs=[]
    with sync_playwright() as pw:
        b=launch(pw,'/home/claude/tests/cam/hands.y4m'); srv=server('/home/claude/build/app',54412)
        try:
            ctx,page=new_page(b,54412,errs); login(page,'owner@test'); page.select_option('#storeSelect',KC); page.set_viewport_size({'width':412,'height':860})
            t0=time.time(); start(page,'standard'); seen=[]
            while time.time()-t0<22.0:
                m=page.inner_text('#bsMsg')
                if not seen or seen[-1][1]!=m: seen.append((round(time.time()-t0,1),m))
                page.wait_for_timeout(150)
            st=page.evaluate(STATS)
            print('   messages:'); [print('     ',t,m) for t,m in seen]
            print('   captures:',st)
            ok('exactly two captures (A once, B once)', len(st)==2, len(st))
            ok('no capture has the hand in it', all(s['skin']<0.01 for s in st), [s['skin'] for s in st])
            ok('no capture of the bare counter (under 30% counter-coloured)', all(s['bright']<0.3 for s in st), [s['bright'] for s in st])
            if len(st)==2: ok('the two captures are different invoices', sum(a!=b for a,b in zip(bin(int(st[0]['dh'],16))[2:].zfill(64),bin(int(st[1]['dh'],16))[2:].zfill(64)))>8)
            ok('tells you it is waiting for your hand', any('hand' in m.lower() for _,m in seen))
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket','net::','status of 4'])], str(errs)[:300])
            ctx.close()
        finally: srv.terminate(); b.close()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")
main()
