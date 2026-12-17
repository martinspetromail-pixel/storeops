import os, sys, getpass, json, time, re, ctypes
from pathlib import Path
from core import *
import storeops_upload as su
import pricecheck as pc
dll_dir=os.add_dll_directory(str(Path(sys.executable).parent))
import win32crypt, msvcrt
root=Path(os.environ['LOCALAPPDATA'])/'StoreOpsSalesMix'
root.mkdir(exist_ok=True)
vault=root/'settings.bin'
lock=open(root/'instance.lock','a+b')
try: msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
except OSError: sys.exit("Another copy is running.")
def log(s):
    line=now().strftime("%Y-%m-%d %H:%M:%S ET ")+s
    print(line,flush=True)
    with open(root/'activity.txt','a',encoding='utf8') as f: print(line,file=f)

def load():
    if vault.exists(): return json.loads(win32crypt.CryptUnprotectData(vault.read_bytes(),None,None,None,1)[1])
    return {'downloads':str(Path.home()/'Downloads')}

def save(cfg):
    temp=vault.with_suffix('.tmp')
    temp.write_bytes(win32crypt.CryptProtectData(json.dumps(cfg).encode(),"StoreOps",None,None,None,1))
    temp.replace(vault)

def setup(cfg):
    print("Blank keeps existing values. Secrets are hidden. Enter locally only.")
    path=input("Edge download folder ["+cfg['downloads']+"]: ").strip().strip('"') or cfg['downloads']
    if not Path(path).is_dir(): return print("Folder not found. No changes saved.")
    cfg['downloads']=path
    if input("Configure Pricebook login? [y/N] ").lower()=="y":
        user=input("Member ID: ").strip()
        pw=getpass.getpass("Pricebook password: ")
        if user and pw: cfg.update(member=user,password=pw,tested=False)
    if input("Configure StoreOps upload? [y/N] ").lower()=="y":
        url=input("StoreOps upload address ["+(cfg.get('storeops_url') or su.DEFAULT_URL)+"]: ").strip() or cfg.get('storeops_url') or su.DEFAULT_URL
        key=getpass.getpass("StoreOps device key (from StoreOps, Sales reports page): ").strip()
        try:
            su.check_url(url)
            if not re.fullmatch(r"smx_[0-9a-f]{64}",key): raise su.Stop("The device key starts with smx_ and has 68 characters.")
        except su.Stop as e:
            save(cfg)
            return print("Pricebook settings saved. StoreOps unchanged. "+str(e))
        cfg.update(storeops_url=url,storeops_key=key)
        print("Use option 16 to check the StoreOps connection. Nothing is uploaded by setup.")
    save(cfg)
    print("Settings saved under this Windows account.")

def run(day,manual=False,scheduled=False,assisted=False,recover=False,teach=False,legacy=False,only=None):
    cfg=load()
    folder=root/str(day)
    folder.mkdir(exist_ok=True)
    rec=su.Receipts(root)
    if scheduled and all(rec.has(s,day) for s in STORES if not only or s==only): return
    if assisted: cfg={"downloads":cfg["downloads"],"assisted":True}
    files={}
    for site,name in STORES.items():
        if only and site!=only: continue
        if scheduled and rec.has(site,day): continue
        log(f"{name} {site} | {day}")
        target=folder/filename(site,day)
        if recover:
            path=input("Drag the "+name+" PDF here, or press Enter to run Pricebook for this store: ").strip().strip('"')
            if path:
                data=Path(path).read_bytes()
                verify(data,site,day)
                target.write_bytes(data)
                log("Verified and saved "+target.name)
                continue
        if scheduled and target.exists():
            try:
                verify(target.read_bytes(),site,day)
                good=True
            except Exception:
                good=False
                log("Cached PDF invalid. Downloading again.")
            if good:
                log("Reusing checked PDF for "+name)
                send_one(site,day,rec)
                continue
        if manual:
            p=input("Drag the "+name+" PDF here and press Enter: ").strip().strip('"')
            data=Path(p).read_bytes()
        else:
            if not assisted and not cfg.get("password"): return log("Use setup for Pricebook login first.")
            import portal
            session=dict(cfg,interactive=not scheduled,teach=teach,legacy=legacy)
            data=portal.collect(site,day,session,log)
            if session.get("helped"): assisted=True
        verify(data,site,day)
        target.write_bytes(data)
        files[site]=data
        log("Verified "+target.name)
        if scheduled: send_one(site,day,rec)   # each store on its own: a problem at one store never loses the other
    print(folder)
    if not scheduled:
        if not manual and not assisted and not recover and not teach and not legacy and not only:
            cfg['tested']=True
            save(cfg)
        print("Not uploaded. Use option 4 to upload the verified copies to StoreOps.")

def client(cfg=None):
    cfg=cfg or load()
    if not cfg.get('storeops_key'): raise su.Blocked("Set up the StoreOps device key with option 1.")
    return su.Client(cfg.get('storeops_url') or su.DEFAULT_URL,cfg['storeops_key'])

def send_one(site,day,rec=None,c=None,tries=3):
    """Upload one cached, verified PDF. Never opens Edge. Returns 'ok', 'stop', 'later' or 'missing'."""
    rec=rec or su.Receipts(root)
    if rec.has(site,day): return 'ok'
    path=root/str(day)/filename(site,day)
    if not path.exists(): return 'missing'
    try:
        su.send(c or client(),rec,site,day,path.read_bytes(),path.name,verify,log,tries=tries)
        return 'ok'
    except su.Blocked: raise
    except su.Stop as e:
        log(f"{STORES[site]} {day} | Needs attention | {e}")
        return 'stop'
    except su.Temporary as e:
        log(f"{STORES[site]} {day} | Not sent yet | {e}")
        return 'later'
    except Exception as e:   # the saved PDF failed core.verify (title, store or dates)
        log(f"{STORES[site]} {day} | Saved PDF failed the check ({str(e) or type(e).__name__}). Not sent.")
        return 'stop'

def upload(day):
    """Option 4: upload both verified copies for one day."""
    c=client()
    rec=su.Receipts(root)
    for site,name in STORES.items():
        r=send_one(site,day,rec,c)
        if r=='missing': log(f"{name} {day} | No saved PDF. Run or import it first.")
        elif r=='ok': log(f"{name} {day} | Confirmed by StoreOps")

def upload_range():
    """Option 17: upload saved PDFs for a date range without opening Edge."""
    c=client()
    rec=su.Receipts(root)
    first=date.fromisoformat(input("First sales date YYYY-MM-DD: ").strip())
    last=date.fromisoformat(input("Last sales date YYYY-MM-DD ["+str(now().date()-timedelta(days=1))+"]: ").strip() or str(now().date()-timedelta(days=1)))
    su.reconcile(c,rec,first,last,log)
    todo=[(d,s) for d,s in su.pending(rec,STORES,first,last) if (root/str(d)/filename(s,d)).exists()]
    missing=[(d,s) for d,s in su.pending(rec,STORES,first,last) if not (root/str(d)/filename(s,d)).exists()]
    print(len(todo),"saved PDF(s) to upload.",len(missing),"day/store(s) have no saved PDF (the daily run collects those).")
    for d,s in missing[:10]: print("   no PDF:",d,STORES[s])
    if not todo or input("Type UPLOAD to send them: ").strip().upper()!="UPLOAD": return print("Nothing uploaded.")
    for d,s in todo:
        if send_one(s,d,rec,c)=='later':
            return log("Stopped: StoreOps not reachable. Try again later; nothing is lost.")

def diagnose(day):
    """Option 16: check the saved PDFs and the StoreOps connection. Uploads nothing."""
    folder=root/str(day)
    for site,name in STORES.items():
        try:
            verify((folder/filename(site,day)).read_bytes(),site,day)
            log(f"{name} {site} | {day} PDF verified")
        except Exception: log(f"{name} {site} | {day} PDF missing or could not verify")
    c=client()
    p=c.ping()
    log("StoreOps reached | device: "+str(p.get('device')))
    server={x['business_unit']:x['name'] for x in p.get('stores',[])}
    for site,name in STORES.items():
        log(f"Business unit {site} -> "+(f"StoreOps store '{server[site]}'" if site in server else "NOT SET UP in StoreOps"))
    rec=su.Receipts(root)
    have={(x['business_unit'],x['business_date']) for x in c.receipts(day,day) if x.get('status')=='stored'}
    for site,name in STORES.items():
        log(f"{name} {day} | StoreOps "+("has it" if (site,str(day)) in have else "does not have it yet")+(" | confirmed here" if rec.has(site,day) else ""))
    log("Check complete. Nothing uploaded.")

def attempt(fn,*args,**kw):
    try:
        fn(*args,**kw)
        return True
    except (su.Stop,su.Temporary) as e:
        log("Stopped | "+str(e))
        return False
    except Exception as e:
        msg=type(e).__name__
        if type(e)==ValueError and str(e) in ("Missing report title","Store number missing or different","start date missing or different","end date missing or different","Incomplete PDF"): msg=str(e)
        if type(e).__name__=="Stop": msg=str(e)
        log("Stopped | "+msg+" | Check last step. Close report windows before retrying.")

import winreg, subprocess
from recovery import latest, queue
from datetime import date
KEY=r"Software\Microsoft\Windows\CurrentVersion\Run"
NAME="StoreOpsSalesMix"
command=subprocess.list2cmdline([sys.executable,"-B",str(Path(__file__).resolve()),"--resume"])

def startup(enable):
    try:
        if enable and len(command)>259:
            print("Move the app to a shorter local path and enable again.")
            return
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER,KEY,0,winreg.KEY_SET_VALUE) as key:
            if enable: winreg.SetValueEx(key,NAME,0,winreg.REG_SZ,command)
            else:
                try: winreg.DeleteValue(key,NAME)
                except FileNotFoundError: pass
        log("Starts when you sign in to Windows (your own startup list, no admin rights needed)" if enable else "Removed from your startup list")
    except OSError:
        log("Windows blocked startup change. Check with IT. Use Start.cmd and option 5 manually.")

def disable():
    cfg=load()
    cfg['active']=False
    save(cfg)
    startup(False)
    log("Scheduling disabled. Report history retained.")

def price_check(force=False):
    """Weekly price check for StoreOps Price compare: Friday-Sunday, at most once every 6 days (option 18 = now).
    Never stops or delays the Sales Mix work: any problem is logged and left for next week."""
    cfg=load()
    if not cfg.get('storeops_key'): return
    today=now().date()
    last=cfg.get('price_last')
    if not force:
        if today.weekday() not in (4,5,6): return
        if last and (today-date.fromisoformat(last)).days<6: return
    try:
        pc.run(pc.PriceClient(cfg.get('storeops_url') or su.DEFAULT_URL,cfg['storeops_key']),log=log)
        cfg=load();cfg['price_last']=str(today);save(cfg)
    except Exception as e:
        log("Price check not done ("+type(e).__name__+": "+str(e)[:200]+"). Sales reports are not affected; it will try again.")

def batch(cfg,manual=False):
    """Newest first. 1) send saved PDFs (no Edge), 2) collect the missing ones in Edge, each uploaded right away.
    Returns 'done', 'later' (StoreOps not reachable: try again soon) or 'paused' (needs a person)."""
    rec=su.Receipts(root)
    c=client(cfg)
    try: su.reconcile(c,rec,cfg['first'],latest(now()),log)
    except su.Temporary as e:
        log("StoreOps not reachable ("+str(e)+"). Will try again.")
        return 'later'
    items=[]
    for d,s in queue(rec,STORES,cfg['first'],now()):
        err=rec.last_error(s,d) or {}
        if err.get('stop') and not manual: log(f"{STORES[s]} {d} | Needs attention: {err['error']} | Press R to try again")
        else: items.append((d,s))
    if not items:
        log("No outstanding jobs due now.")
        price_check()
        return 'done'
    for d,s in items:
        if send_one(s,d,rec,c)=='later':
            log("StoreOps not reachable. Saved PDFs stay queued. Will try again.")
            return 'later'
    for d,s in items:
        if rec.has(s,d) or (rec.last_error(s,d) or {}).get('stop'): continue
        log("Processing sales for "+str(d)+" | "+STORES[s])
        if not attempt(run,d,False,True,only=s):
            log("Batch paused. Close any leftover Pricebook windows. Press R to retry after fixing the issue.")
            return 'paused'
        rec=su.Receipts(root)
        if not rec.has(s,d) and not (rec.last_error(s,d) or {}).get('stop'):
            log("Not confirmed by StoreOps yet. Will try again.")
            return 'later'
    price_check()
    return 'done'

def schedule(resume=False):
    cfg=load()
    if resume and not cfg.get('active'): return
    if not (cfg.get('tested') and cfg.get('storeops_key') and cfg.get('password')):
        print("Complete the automatic test (option 2) and StoreOps setup (option 1, then check with 16) first.")
        return
    if not resume:
        default=cfg.get('first',str(now().date()-timedelta(days=1)))
        print("Daily at 1 PM Eastern. Both stores' Sales Mix go to StoreOps for the previous day.")
        print("Missing dates are processed immediately, newest first (working backwards).")
        first=input("First sales date YYYY-MM-DD ["+default+"]: ").strip() or default
        start=date.fromisoformat(first)
        if start>=now().date(): return print("Choose yesterday or earlier.")
        rec=su.Receipts(root)
        su.reconcile(client(cfg),rec,start,latest(now()),log)
        todo=queue(rec,STORES,start,now())
        cached=[x for x in todo if (root/str(x[0])/filename(x[1],x[0])).exists()]
        print(len(todo),"store-days due now:",len(cached),"from saved PDFs,",len(todo)-len(cached),"to collect in Edge.")
        if todo: print("   from",min(d for d,_ in todo),"to",max(d for d,_ in todo))
        for s,name in STORES.items():
            n=sum(1 for d,x in todo if x==s)
            if n: print("  ",name,n,"day(s)")
        print("Start at sign-in for",os.environ.get('USERNAME','current user'))
        if input("Type ENABLE to activate daily upload and sign-in startup: ")!="ENABLE": return
        cfg.update(first=start.isoformat(),active=True)
        save(cfg)
        startup(True)
    log("Active | 1 PM Eastern | StoreOps upload | Keep console open. Q pauses, R checks backlog.")
    if resume:
        log("Waiting 30 seconds for Windows and network.")
        for i in range(30):
            if msvcrt.kbhit() and msvcrt.getwch().lower()=="q": return
            time.sleep(1)
    last=None
    retry_at=None
    waits=[300,900,1800,3600]
    tries=0
    while True:
        manual=False
        if msvcrt.kbhit():
            key=msvcrt.getwch().lower()
            if key=="q": return
            if key=="r": last=None; manual=True
        current=latest(now())
        if current!=last or (retry_at and time.time()>=retry_at):
            last=current
            result=None
            try: result=batch(cfg,manual)
            except su.Stop as e: log("Stopped | "+str(e))
            except Exception as e: log("Stopped | "+type(e).__name__+" | Press R to retry.")
            if result=='later':
                retry_at=time.time()+waits[min(tries,len(waits)-1)]
                tries+=1
                log("Next try at "+time.strftime("%H:%M",time.localtime(retry_at)))
            else:
                retry_at=None
                tries=0
        time.sleep(1)

def main():
    if "--resume" in sys.argv:
        if not load().get('active'): sys.exit(0)
        attempt(schedule,True)

    while True:
        day=now().date()-timedelta(days=1)
        print("\n  STOREOPS   /   SALES MIX  V16   1083 + 1053     "+str(day))
        print("  1  Setup                       2  Run now - test only, no upload")
        print("  3  Import two PDFs             4  Upload verified reports to StoreOps")
        print("  5  Start daily schedule        6  Open reports and log")
        print("  7  Remove saved settings       0  Exit")
        print("  8  Disable schedule and sign-in startup")
        print("  9  Assisted test - sign in and select store yourself")
        print(" 10  Recover existing PDF(s) and run missing stores - no upload")
        print(" 11  Teach click positions - no upload")
        print(" 12  Legacy welcome-page test - no upload")
        print(" 13  Recalibrate calendar only - already signed in")
        print(" 14  Kincardine only - no upload")
        print(" 15  Record actual calendar clicks - already signed in")
        print(" 16  Check PDFs and StoreOps connection - no upload")
        print(" 17  Upload saved PDFs for a date range - no Edge")
        print(" 18  Weekly price check now - reads your saved product links slowly")
        choice=input("> ").strip()
        if choice=="16": attempt(diagnose,day)
        if choice=="17": attempt(upload_range)
        if choice=="18": price_check(force=True)
        if choice=="14": attempt(lambda:run(day,only="1053"))
        if choice=="15":
            import guide
            attempt(guide.test_calendar,log,True)
        if choice=="13":
            import guide
            attempt(guide.test_calendar,log)
        if choice=="12": attempt(run,day,False,False,False,False,True)
        if choice=="11":
            import guide
            if guide.path.exists() and input("Reset saved click positions? [y/N] ").lower()=="y": guide.path.unlink()
            attempt(run,day,False,False,False,True)
        if choice=="10": attempt(run,day,False,False,False,True)
        if choice=="9": attempt(run,day,False,False,True)
        if choice=="0": break
        if choice=="1": attempt(setup,load())
        if choice=="2": attempt(run,day)
        if choice=="3": attempt(run,day,True)
        if choice=="4":
            if input(f"Type UPLOAD to send {day} for both stores to StoreOps: ").strip().upper()=="UPLOAD": attempt(upload,day)
            else: print("Cancelled. Nothing uploaded.")
        if choice=="5": attempt(schedule)
        if choice=="6": os.startfile(root)
        if choice=="7" and input("Type REMOVE to clear saved credentials: ")=="REMOVE": 
            startup(False)
            vault.unlink(missing_ok=True)
        if choice=="8": attempt(disable)

if __name__=="__main__":
    main()
