from downloads import snapshot,match
import os, time, subprocess, re
from pathlib import Path
import uiautomation as ui
from core import STORES,verify
from urllib.parse import urlsplit,parse_qsl

HOST="ctppricebook.corp.ad.ctc"
WELCOME="https://"+HOST+"/portal/welcome.htm"
URL="https://"+HOST+"/default.asp?FormMoniker=PE.PlatformForms.login.select&language=1"

def login_url(raw):
    u=urlsplit(raw.strip())
    return (u.scheme=="https" and u.netloc.lower()==HOST and u.path.lower()=="/default.asp"
            and sorted(parse_qsl(u.query,keep_blank_values=True))==[("FormMoniker","PE.PlatformForms.login.select"),("language","1")])

class Stop(Exception): pass

def wait(fn,seconds=25):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        try:
            x=fn()
            if x: return x
        except Stop: raise
        except Exception: pass
        time.sleep(.7)
    raise Stop("Control unavailable or timed out")

def windows():
    return [w for w in ui.GetRootControl().GetChildren() if w.ClassName in ("Chrome_WidgetWin_1","Internet Explorer_TridentDlgFrame","#32770","IEFrame")]

def nodes(w):
    return (n for n,d in ui.WalkControl(w,maxDepth=32))

def value(n):
    try: return n.GetValuePattern().Value or ""
    except Exception:
        try: return n.GetLegacyIAccessiblePattern().Value or ""
        except Exception: return ""

def in_page(n,w):
    for _ in range(45):
        n=n.GetParentControl()
        if not n: return None
        if n.ControlTypeName=="DocumentControl": return True
        if n.NativeWindowHandle==w.NativeWindowHandle: return False
    return None

def location(w,details=False):
    if w.ClassName!="Chrome_WidgetWin_1": return "not Edge browser frame"
    result="no browser URL exposed"
    for n,d in ui.WalkControl(w,maxDepth=18):
        if n.ControlTypeName!="EditControl" or n.IsPassword: continue
        if in_page(n,w) is not False: continue
        # Only inspect native browser chrome. Never use page text as origin evidence.
        name=n.Name.lower()
        if not ("address" in name or value(n).lower().startswith("https://"+HOST+"/") or "omnibox" in n.ClassName.lower() or
                "address" in n.AutomationId.lower() or "location" in name):
            result="unrecognized browser field"
            continue
        raw=value(n).strip()
        if not raw: result="empty address"; continue
        u=urlsplit(raw)
        if u.scheme!="https": result="HTTPS scheme unavailable"; continue
        if u.netloc.lower()!=HOST: return "different host"
        if details:
            if not login_url(raw): return "not the supplied login URL"
            return ("/default.asp",n.BoundingRectangle.bottom)
        if u.path and u.path!="/" and not u.path.lower().startswith("/portal/"):
            return "different path"
        return "verified"
    return result

def trusted(w):
    return location(w)=="verified"

def pair(w,items):
    pw=[n for n in items if n.IsPassword and in_page(n,w) is True]
    if len(pw)!=1: return
    password=pw[0]
    candidates=[n for n in items if not n.IsPassword and in_page(n,w) is True]
    named=[n for n in candidates if re.fullmatch(r"\s*member\s*id\s*:?\s*",n.Name,re.I)]
    if len(named)==1: return named[0],password
    if not find(w,r"Member\s*ID\s*:?"): return
    b=password.BoundingRectangle
    nearby=[]
    for n in candidates:
        a=n.BoundingRectangle
        if abs(a.left-b.left)<15 and abs(a.right-b.right)<20 and 0<b.top-a.top<110:
            nearby.append(n)
    if len(nearby)==1: return nearby[0],password

def find(w,regex,types=None):
    return next((n for n in nodes(w) if (not types or n.ControlTypeName in types) and re.fullmatch(regex,n.Name.strip(),re.I) and n.IsEnabled),None)

def press(n):
    p=n.GetPattern(ui.PatternId.InvokePattern)
    if p: p.Invoke()
    else: n.GetLegacyIAccessiblePattern().DoDefaultAction()

def click(w,regex):
    press(wait(lambda:find(w,regex,("ButtonControl","HyperlinkControl","MenuItemControl","TreeItemControl","SplitButtonControl","TextControl"))))

BUTTONS=("ButtonControl","HyperlinkControl","MenuItemControl","TreeItemControl","SplitButtonControl","TextControl")
LARGE=re.compile(r"extremely large size|only \d[\d,]* rows",re.I)

def _notice_win32():
    """Windows' own view: a visible dialog window (#32770) whose text says "extremely large size" / "only 450 rows" and
    that has exactly one OK button. Clicks it by posting the button's command to the dialog, which can't get stuck
    waiting on Pricebook. Returns True if one was closed."""
    try: import win32gui,win32con
    except ImportError: return False
    tops=[]
    win32gui.EnumWindows(lambda h,_:tops.append(h) or True,None)
    for h in tops:
        try:
            if win32gui.GetClassName(h)!="#32770" or not win32gui.IsWindowVisible(h): continue
            kids=[]
            try: win32gui.EnumChildWindows(h,lambda c,_:kids.append(c) or True,None)
            except Exception: pass
            if not LARGE.search(" ".join(win32gui.GetWindowText(c) for c in kids)): continue
            oks=[c for c in kids if win32gui.GetClassName(c)=="Button" and win32gui.GetWindowText(c).replace("&","").strip().lower()=="ok"]
            if len(oks)!=1: continue
            win32gui.PostMessage(h,win32con.WM_COMMAND,win32gui.GetDlgCtrlID(oks[0])&0xFFFF,oks[0])
            return True
        except Exception: continue
    return False

def large_notice():
    """OK button of Pricebook's "Message from webpage" notice for a big day ("Due to its extremely large size, only 450 rows
    ... have been downloaded"), else None, as UI Automation sees it. Only that exact notice: title, wording and a single
    OK button must all match. The PDF Report still has every row, so closing it is safe."""
    for top in windows():
        boxes=[top]+[n for n,d in ui.WalkControl(top,maxDepth=6) if n.ControlTypeName in ("WindowControl","PaneControl")]
        for box in boxes:
            if "message from webpage" not in (box.Name or "").lower(): continue
            inner=[n for n,d in ui.WalkControl(box,maxDepth=8)]
            if not any(LARGE.search(n.Name or "") for n in inner): continue
            ok=[n for n in inner if n.ControlTypeName=="ButtonControl" and (n.Name or "").strip().lower()=="ok" and n.IsEnabled]
            if len(ok)==1: return ok[0]
    return None

def close_notice():
    """Close Pricebook's big-report notice if it is open. True if it was there."""
    if _notice_win32(): return True
    ok=large_notice()
    if not ok: return False
    import threading
    threading.Thread(target=lambda:_quiet(press,ok),daemon=True).start()
    return True

def _quiet(fn,*a):
    try:
        with ui.UIAutomationInitializerInThread(): fn(*a)
    except Exception: pass

def press_later(w,regex):
    """Press a Pricebook button without waiting for it. A plain press waits until the page is done, and while Pricebook's
    "Message from webpage" notice is open that never happens (the script stopped there)."""
    import threading
    handle=w.NativeWindowHandle
    threading.Thread(target=lambda:_quiet(lambda:press(find(ui.ControlFromHandle(handle),regex,BUTTONS))),daemon=True).start()

def run_report(w):
    wait(lambda:find(w,"Run Report",BUTTONS))
    press_later(w,"Run Report")

def edits(w):
    return [n for n in nodes(w) if n.ControlTypeName=="EditControl" and "address" not in n.Name.lower() and n.IsEnabled and not n.IsOffscreen]

def setval(n,s):
    n.GetValuePattern().SetValue(s)
    if not n.IsPassword and value(n)!=s: raise Stop("Field did not retain its value")

def select(combo,regex):
    if re.search(regex,value(combo),re.I): return
    combo.GetExpandCollapsePattern().Expand()
    item=wait(lambda:next((n for n in nodes(combo) if n.ControlTypeName=="ListItemControl" and re.search(regex,n.Name,re.I)),None),5)
    item.GetSelectionItemPattern().Select()
    try: combo.GetExpandCollapsePattern().Collapse()
    except Exception: pass

def edge_window(w,edge):
    import win32api,win32process
    try:
        h=win32api.OpenProcess(0x410,False,w.ProcessId)
        try: return os.path.samefile(win32process.GetModuleFileNameEx(h,0),edge)
        finally: h.Close()
    except Exception: return False

def popup_login(welcome,fresh,settings,edge,log):
    import threading
    old=set()
    def invoke():
        try:
            with ui.UIAutomationInitializerInThread():
                click(ui.ControlFromHandle(source),"Login")
        except Exception: pass
    if welcome is not None:
        source=welcome.NativeWindowHandle
        old={x.NativeWindowHandle for x in windows()}
        threading.Thread(target=invoke,daemon=True).start()
    seen=set()
    observations=set()
    def locate():
        for x in fresh():
            try:
                handle=x.NativeWindowHandle
                if handle in old or not edge_window(x,edge): continue
                if handle not in seen:
                    log("New Edge window detected. Checking Member ID and Password.")
                    seen.add(handle)
                items=edits(x)
                details=location(x,True)
                info=f"Login check | exact login URL={isinstance(details,tuple)}, fields={len(items)}, protected={sum(bool(n.IsPassword) for n in items)}"
                if info not in observations:
                    log(info)
                    observations.add(info)
                if not isinstance(details,tuple): continue
                if sum(bool(n.IsPassword) for n in items)!=1: continue
                if find(x,"Continue"): return x,details
            except Exception: continue
    try: w,details=wait(locate,18)
    except Stop:
        raise Stop("Could not verify Edge address, password field and Continue button")
    import guide
    fields=None
    if not settings.get("teach"):
        available=edits(w)
        protected=[n for n in available if n.IsPassword and n.BoundingRectangle.top>details[1]]
        if len(protected)==1:
            pw=protected[0]
            b=pw.BoundingRectangle
            candidates=[n for n in available if not n.IsPassword and n.BoundingRectangle.top>details[1]
                        and 0<b.top-n.BoundingRectangle.top<120 and abs(n.BoundingRectangle.left-b.left)<20
                        and abs(n.BoundingRectangle.right-b.right)<25]
            if len(candidates)==1 and (find(w,r"Member\s*ID\s*:?") or re.search(r"member\s*id",candidates[0].Name,re.I)):
                fields=(candidates[0],pw)
    if not fields:
        fields=guide.login_fields(w,settings.get("teach"),details)
    def valid():
        current=location(w,True)
        return isinstance(current,tuple) and current[0]==details[0] and edge_window(w,edge)
    def active():
        return ui.GetForegroundWindow()==w.NativeWindowHandle
    def check_focus(n,secret):
        if not active() or bool(n.IsPassword)!=secret or not n.HasKeyboardFocus:
            raise Stop("Login field lost keyboard focus. No further input sent.")
    for n,key in zip(fields,("member","password")):
        secret=key=="password"
        label="password" if secret else "Member ID"
        log("Typing "+label+" using keyboard events")
        if not valid() or not active(): raise Stop("Pricebook must be in front")
        if not n.HasKeyboardFocus: focus(w,n)
        wait(lambda:n.HasKeyboardFocus,3)
        if not valid(): raise Stop("Login address changed")
        check_focus(n,secret)
        ui.SendKeys("{Ctrl}a",waitTime=.1)
        for ch in settings[key]:
            check_focus(n,secret)
            if ord(ch)<32 or ord(ch)>65535: raise Stop("Unsupported character. Use manual login.")
            if not ui.SendUnicodeChar(ch,charMode=True): raise Stop("Windows rejected keyboard input")
            time.sleep(.055)
        time.sleep(.22)
        check_focus(n,secret)
        if not secret and value(n)!=settings[key]:
            raise Stop("Member ID did not match. Login not submitted.")
        ui.SendKeys("{Tab}",waitTime=.45)
        if not secret and value(n)!=settings[key]:
            raise Stop("Member ID changed after Tab. Login not submitted.")
    if not valid() or not active(): raise Stop("Login window changed")
    log("Clicking Continue once")
    button=wait(lambda:find(w,"Continue"),5)
    if not mouse(w,button): press(button)
    return w

def mouse(w,n):
    r=n.BoundingRectangle
    if r.width()<=0 or r.height()<=0 or n.IsOffscreen: return False
    if ui.GetForegroundWindow()!=w.NativeWindowHandle: return False
    hit=ui.ControlFromPoint(r.xcenter(),r.ycenter())
    for _ in range(6):
        if not hit: break
        if ui.ControlsAreSame(hit,n):
            ui.Click(r.xcenter(),r.ycenter())
            return True
        hit=hit.GetParentControl()
    return False

def focus(w,n):
    try:
        if mouse(w,n): return
    except Exception: pass
    n.SetFocus()

def text(n):
    try: return value(n) or n.GetLegacyIAccessiblePattern().Value or n.Name or ""
    except Exception: return n.Name or ""

def selector(w):
    labels=[]
    choices=[]
    for n in nodes(w):
        if n.ControlTypeName not in ("TextControl","EditControl","ButtonControl","HyperlinkControl","ImageControl","CustomControl","PaneControl"): continue
        name=n.Name.strip()
        if name.lower().strip(":")=="time period" or re.search(r"\d+/\d+/\d{4}\s*-",name) or (n.ControlTypeName=="EditControl" and re.search(r"\d+/\d+/\d{4}\s*-",text(n))):
            labels.append(n.BoundingRectangle)
        elif re.fullmatch(r"\.\s*\.\s*\.|…",name) or (not name and n.ControlTypeName=="ButtonControl"):
            choices.append(n)
    ranked=[]
    for a in labels:
        for n in choices:
            b=n.BoundingRectangle
            if a.height()>0 and 0<b.width()<80 and abs(a.ycenter()-b.ycenter())<10 and -4<=b.left-a.right<600:
                ranked.append((b.left-a.right,n))
    if ranked: return min(ranked,key=lambda x:x[0])[1]
    if len(choices)==1 and choices[0].Name.strip(): return choices[0]

def dates(w,fresh,dt,log,settings):
    log("Locating the Time Period button by its row")
    button=wait(lambda:selector(w),8)
    log("Opening Time Period")
    if not mouse(w,button):
        import threading
        handle=w.NativeWindowHandle
        def launch():
            with ui.UIAutomationInitializerInThread():
                press(selector(ui.ControlFromHandle(handle)))
        threading.Thread(target=launch,daemon=True).start()
    log("Waiting for Time Period popup")
    import guide
    def dialog():
        dlg=guide.active_dialog()
        if dlg and dlg.NativeWindowHandle!=w.NativeWindowHandle: return dlg
    try: dlg=wait(dialog,8)
    except Stop:
        if not settings.get("interactive"): raise
        settings["helped"]=True
        log("Mark the open Time Period dialog")
        dlg=guide.identify()
    if settings.get("interactive") and "icons" not in guide.read(): settings["helped"]=True
    guide.select_dates(dlg,dt,settings.get("interactive"),log)
    log("Checking selected date range")
    from datetime import datetime
    def confirmed():
        for n in nodes(w):
            if n.ControlTypeName not in ("EditControl","TextControl"): continue
            values=re.findall(r"\d{1,2}/\d{1,2}/\d{4}",text(n))
            if len(values)==2 and all(datetime.strptime(v,"%m/%d/%Y").strftime("%m/%d/%Y")==dt for v in values): return True
    wait(confirmed,8)

def on_pricebook(w):
    """True when an Edge window's own address bar shows the Pricebook site (any page on it)."""
    return location(w) in ("verified","different path")

def close_pricebook(edge,log,seconds=15):
    """Pricebook won't open a second time while it is already open, so close any Edge window that is on Pricebook first.
    Only whole windows with Pricebook as their only tab: a window that also has other tabs is left alone and the run stops,
    so nothing else open in Edge is lost."""
    open_=[w for w in windows() if edge_window(w,edge) and on_pricebook(w)]
    if not open_: return 0
    for w in open_:
        if len([n for n in nodes(w) if n.ControlTypeName=="TabItemControl"])>1:
            raise Stop("Pricebook is open in an Edge window with other tabs. Close Pricebook there, then press R.")
    log("Closing Pricebook already open in Edge ("+str(len(open_))+" window"+("s" if len(open_)>1 else "")+")")
    handles={w.NativeWindowHandle for w in open_}
    for w in open_:
        try: w.GetWindowPattern().Close()
        except Exception: pass
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        if not any(w.NativeWindowHandle in handles for w in windows()): return len(open_)
        time.sleep(.5)
    raise Stop("Pricebook didn't close (a question may be open in its window). Close it, then press R.")

def collect(site,day,settings,log):
    folder=Path(settings["downloads"])
    existing=snapshot(folder)
    edge=next(Path(os.environ[k])/"Microsoft/Edge/Application/msedge.exe" for k in ("ProgramFiles(x86)","ProgramFiles","LOCALAPPDATA") if k in os.environ and (Path(os.environ[k])/"Microsoft/Edge/Application/msedge.exe").exists())
    close_pricebook(edge,log)
    before={w.NativeWindowHandle for w in windows()}
    def fresh():
        return [w for w in windows() if w.NativeWindowHandle not in before]
    def page(regex):
        return wait(lambda:next((w for w in fresh() if edge_window(w,edge) and find(w,regex)),None))
    log("Open a separate Edge window")
    legacy=settings.get("legacy",False)
    log("Opening welcome page" if legacy else "Opening direct login in Edge")
    subprocess.Popen([str(edge),"--new-window",WELCOME if legacy else URL])
    if settings.get("assisted"):
        log("Manual sign-in for "+site+" - "+STORES[site])
        input("In the NEW window sign in, choose "+site+" and English Retailer. At the dashboard press Enter here. ")
        welcome=None
    else:
        welcome=None
        try:
            if legacy:
                welcome=wait(lambda:next((w for w in fresh() if trusted(w) and edge_window(w,edge) and find(w,"Login")),None))
            else:
                log("Checking direct login fields in the new window")
            popup_login(welcome,fresh,settings,edge,log)
            log("Choose "+site)
            w=page("Org Unit:?")
            from storepick import choose
            choose(w,site,log)
        except Exception as exc:
            log("Login or store selection paused | "+(str(exc) if isinstance(exc,Stop) else type(exc).__name__))
            if not settings.get("interactive"): raise
            settings["helped"]=True
            input("Finish signing in manually in Edge. Choose "+site+" and English Retailer. At dashboard return here and press Enter. ")
    log("Sales Mix Report")
    w=page("Sales Mix Report")
    click(w,"Sales Mix Report")
    wait(lambda:find(w,"Run Report"))
    if not re.search(r"\b"+site+r"\b",w.Name) and not any(value(n)==site for n in nodes(w) if n.ControlTypeName=="EditControl"):
        raise Stop("Store not confirmed")
    log("Select previous business day")
    dt=day.strftime("%m/%d/%Y")
    try:
        dates(w,fresh,dt,log,settings)
        log("Run Report")
        run_report(w)
    except Exception as exc:
        log("Date step paused | "+(str(exc) if isinstance(exc,(Stop,RuntimeError)) else type(exc).__name__))
        if not settings.get("interactive"): raise
        settings["helped"]=True
        input("Set BOTH dates to "+dt+", Save & Close, click Run Report. When PDF Report appears, press Enter here. ")
    def save():
        for n in nodes(w):
            if n.Name.strip().lower()=="save" and n.ControlTypeName in ("ButtonControl","SplitButtonControl"):
                parent=n
                for _ in range(4):
                    parent=parent.GetParentControl()
                    if not parent or parent.ControlTypeName in ("WindowControl","DocumentControl"): break
                    names=[x.Name.lower() for x in nodes(parent)]
                    if "open" in names and "cancel" in names and HOST in " ".join(names): return n
    def downloaded():
        return match(folder,existing,site,day,log)
    def export():
        log("Watching Downloads and the report toolbar")
        sent=False
        saved=False
        viewer=False
        noticed=False
        ran=time.monotonic()
        quiet=0
        start=time.monotonic()
        limit=120
        while True:
            data=downloaded()
            if data: return data
            if time.monotonic()-start>=limit:
                if not settings.get("interactive"): raise Stop("No verified Sales Mix PDF in Downloads")
                settings["helped"]=True
                path=input("Drag the saved PDF into this console and press Enter, or Enter alone to rescan: ").strip().strip('"')
                if path:
                    data=Path(path).read_bytes()
                    verify(data,site,day)
                    return data
                return wait(downloaded,8)
            try:
                # A big day: Pricebook says only 450 rows were downloaded. OK first, then PDF Report (it has every row).
                if close_notice():
                    if not noticed: log("Big report notice from Pricebook: clicked OK (the PDF has every row)")
                    noticed=True
                    quiet=0
                    if sent and not viewer: sent=False   # PDF Report pressed while the notice was up: press it again
                    start=time.monotonic()
                    time.sleep(1.5)
                    continue
                quiet+=1
                # Let the report finish loading first, so the notice (if any) is up before PDF Report is pressed.
                if not sent and not viewer and (time.monotonic()-ran<10 or quiet<4):
                    time.sleep(.7)
                    continue
                if not sent and not viewer:
                    if find(w,"View HTML"):
                        viewer=True
                        log("PDF view is open. Checking for a saved file or Save prompt.")
                        start=time.monotonic()
                        limit=25 if settings.get("interactive") else 90
                    else:
                        button=find(w,"PDF Report")
                        if button:
                            data=downloaded()
                            if data: return data
                            sent=True
                            log("Opening PDF Report")
                            start=time.monotonic()
                            limit=25 if settings.get("interactive") else 90
                            press_later(w,"PDF Report")
                if (sent or viewer) and not saved:
                    button=save()
                    if button:
                        data=downloaded()
                        if data: return data
                        saved=True
                        log("Saving PDF and checking store and dates")
                        start=time.monotonic()
                        limit=60
                        press(button)
            except Exception:
                pass
            time.sleep(.7)
    data=export()
    log("Verified downloaded report for "+site+" | "+dt)
    log("Close dedicated window")
    for x in [w,welcome]:
        if x is None: continue
        try:
            if x.NativeWindowHandle in before: continue
            if len([n for n in nodes(x) if n.ControlTypeName=="TabItemControl"])>1: raise Stop("Extra tabs in report window")
            x.GetWindowPattern().Close()
        except Stop: raise
        except Exception: pass
    time.sleep(2)
    return data
