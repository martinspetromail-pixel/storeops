import os, sys, getpass, json, time, ssl, smtplib, re, ctypes
from pathlib import Path
from core import *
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
    if input("Configure Gmail sending account? [y/N] ").lower()=="y":
        user=input("Sender Gmail address: ").strip()
        pw=getpass.getpass("Gmail app password (not your normal password): ").replace(" ","")
        if not re.fullmatch(r"[a-zA-Z0-9._+-]+@gmail\.com",user,re.I) or len(pw)!=16:
            save(cfg)
            return print("Pricebook settings saved. Gmail unchanged. Check address and app password.")
        cfg.update(sender=user,mail=pw)
    save(cfg)
    print("Settings saved under this Windows account.")

def run(day,manual=False,scheduled=False,assisted=False,recover=False,teach=False,legacy=False,only=None):
    cfg=load()
    folder=root/str(day)
    folder.mkdir(exist_ok=True)
    marker=folder/'delivery.txt'
    if scheduled and marker.exists(): return
    if assisted: cfg={"downloads":cfg["downloads"],"assisted":True}
    files={}
    for site,name in STORES.items():
        if only and site!=only: continue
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
                log("Reusing checked PDF for "+name)
                continue
            except Exception: log("Cached PDF invalid. Downloading again.")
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
    print(folder)
    if not scheduled:
        if not manual and not assisted and not recover and not teach and not legacy and not only:
            cfg['tested']=True
            save(cfg)
        print("No email sent. Use option 4 to send the verified copies.")
        return
    deliver(day)

def deliver(day):
    cfg=load()
    folder=root/str(day)
    marker=folder/'delivery.txt'
    if marker.exists(): return log("Delivery already attempted. Check delivery.txt and Gmail Sent.")
    if not cfg.get('mail'): return log("Configure sender first.")
    files={s:(folder/filename(s,day)).read_bytes() for s in STORES}
    msg=message(cfg['sender'],files,day)
    import mailer
    if not mailer.send(cfg,log,msg,marker):
        raise MailStopped()

class MailStopped(Exception): pass

def diagnose(day):
    import mailer
    cfg=load()
    folder=root/str(day)
    marker=folder/'delivery.txt'
    if marker.exists():
        log("Delivery status | "+("Accepted by Gmail" if marker.read_text().startswith("Accepted by Gmail") else "Unconfirmed. Check Gmail Sent. Automatic retries held."))
    else: log("No delivery marker for "+str(day))
    for site in STORES:
        try:
            verify((folder/filename(site,day)).read_bytes(),site,day)
            log(site+" PDF verified")
        except Exception: log(site+" PDF missing or could not verify")
    if not cfg.get('mail'): return log("Set up sender with option 1.")
    mailer.send(cfg,log)

def attempt(fn,*args):
    try:
        fn(*args)
        return True
    except MailStopped: return False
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
        log("Management sign-in startup "+("requested for this Windows account" if enable else "removed"))
    except OSError:
        log("Windows blocked startup change. Check with IT. Use Start.cmd and option 5 manually.")

def disable():
    cfg=load()
    cfg['active']=False
    save(cfg)
    startup(False)
    log("Scheduling disabled. Report history retained.")

def batch(cfg):
    days,held=queue(root,cfg['first'],now())
    for d in held: log(str(d)+" | Delivery uncertain. Check Sent. No automatic resend.")
    if not days: log("No outstanding jobs due now.")
    for d in days:
        log("Processing sales for "+str(d))
        if not attempt(run,d,False,True):
            log("Batch paused. Close any leftover Pricebook windows. Press R to retry after fixing the issue.")
            return
        if not (root/str(d)/"delivery.txt").exists():
            log("No delivery marker. Batch stopped.")
            return

def schedule(resume=False):
    cfg=load()
    if resume and not cfg.get('active'): return
    if not (cfg.get('tested') and cfg.get('mail') and cfg.get('password')):
        print("Complete automatic test and sender setup first.")
        return
    if not resume:
        default=cfg.get('first',str(now().date()-timedelta(days=1)))
        print("Daily at 1 PM Eastern. One email per due date, both stores, to "+TO)
        print("Unsent dates are processed immediately, oldest first. Only local delivery history is known.")
        first=input("First sales date YYYY-MM-DD ["+default+"]: ").strip() or default
        start=date.fromisoformat(first)
        if start>=now().date(): return print("Choose yesterday or earlier.")
        days,held=queue(root,start.isoformat(),now())
        print(len(days),"due now,",len(held),"uncertain held. Start at sign-in for",os.environ.get('USERNAME','current user'))
        if input("Type ENABLE to activate daily email and sign-in startup: ")!="ENABLE": return
        cfg.update(first=start.isoformat(),active=True)
        save(cfg)
        startup(True)
    log("Active | 1 PM Eastern | "+TO+" | Keep console open. Q pauses, R checks backlog.")
    if resume:
        log("Waiting 30 seconds for Windows and network.")
        for i in range(30):
            if msvcrt.kbhit() and msvcrt.getwch().lower()=="q": return
            time.sleep(1)
    last=None
    while True:
        if msvcrt.kbhit():
            key=msvcrt.getwch().lower()
            if key=="q": return
            if key=="r": last=None
        current=latest(now())
        if current!=last:
            last=current
            attempt(batch,cfg)
        time.sleep(1)

if "--resume" in sys.argv:
    if not load().get('active'): sys.exit(0)
    attempt(schedule,True)

while True:
    day=now().date()-timedelta(days=1)
    print("\n  STOREOPS   /   SALES MIX     1083 + 1053     "+str(day))
    print("  1  Setup                       2  Run now - test only")
    print("  3  Import two PDFs             4  Email verified reports")
    print("  5  Start daily schedule        6  Open reports and log")
    print("  7  Remove saved settings       0  Exit")
    print("  8  Disable schedule and sign-in startup")
    print("  9  Assisted test - sign in and select store yourself")
    print(" 10  Recover existing PDF(s) and run missing stores - no email")
    print(" 11  Teach click positions - no email")
    print(" 12  Legacy welcome-page test - no email")
    print(" 13  Recalibrate calendar only - already signed in")
    print(" 14  Kincardine only - no email")
    print(" 15  Record actual calendar clicks - already signed in")
    print(" 16  Check PDFs, Gmail connection and login - no email")
    choice=input("> ").strip()
    if choice=="16": attempt(diagnose,day)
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
        if input(f"Type SEND to email {day} to {TO}: ").strip().lower()=="send": attempt(deliver,day)
        else: print("Cancelled. No email sent.")
    if choice=="5": attempt(schedule)
    if choice=="6": os.startfile(root)
    if choice=="7" and input("Type REMOVE to clear saved credentials: ")=="REMOVE": 
        startup(False)
        vault.unlink(missing_ok=True)
    if choice=="8": attempt(disable)
