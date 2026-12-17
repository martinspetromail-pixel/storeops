import ctypes,time,os,json
from pathlib import Path
import uiautomation as ui
from grid import point,month_delta
from datetime import datetime
import winsound
from core import now

path=Path(os.environ['LOCALAPPDATA'])/'StoreOpsSalesMix'/'positions.json'
user=ctypes.windll.user32

def read():
    return json.loads(path.read_text()) if path.exists() else {}

def keep(mapping):
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(mapping))
    tmp.replace(path)

def alert(message):
    user.MessageBoxW(None,message,"StoreOps | Point and tap Ctrl",0x40000)

def check():
    if user.GetAsyncKeyState(27)&0x8000: raise RuntimeError("Cancelled")

def mark(w,title,names):
    alert(title+"\n\n"+'\n'.join(str(i+1)+". "+name for i,name in enumerate(names))+"\n\nAfter OK, hover over each spot and tap Ctrl once. Wait for the beep. Do not click or type. Hold Esc to cancel.")
    ui.SetForegroundWindow(w.NativeWindowHandle)
    time.sleep(.4)
    return capture(w,names)

def capture(w,names,calendar=False):
    r=w.BoundingRectangle
    points=[]
    for i,name in enumerate(names):
        print("Point to "+name+" and tap Ctrl",flush=True)
        limit=time.monotonic()+120
        while True:
            check()
            if time.monotonic()>limit: raise TimeoutError()
            if user.GetAsyncKeyState(17)&0x8000:
                x,y=ui.GetCursorPos()
                while user.GetAsyncKeyState(17)&0x8000: time.sleep(.02)
                if not calendar and ui.GetForegroundWindow()!=w.NativeWindowHandle: raise RuntimeError("Wrong foreground window")
                points.append([x-r.left,y-r.top])
                try: winsound.Beep(600+i*160,120)
                except RuntimeError: winsound.MessageBeep()
                break
            time.sleep(.02)
    return dict(size=[r.width(),r.height()],points=points)

def coords(w,record,p):
    check()
    r=w.BoundingRectangle
    if any(abs(x-y)>4 for x,y in zip(record['size'],(r.width(),r.height()))):
        raise RuntimeError("Window size changed")
    if ui.GetForegroundWindow()!=w.NativeWindowHandle: raise RuntimeError("Time Period window is inactive")
    x,y=r.left+p[0],r.top+p[1]
    h=ui.GetAncestor(ui.WindowFromPoint(x,y),2)
    if h!=w.NativeWindowHandle and ui.GetAncestor(h,3)!=ui.GetAncestor(w.NativeWindowHandle,3):
        raise RuntimeError("Point outside expected window")
    return x,y

def tap(w,record,p):
    ui.Click(*coords(w,record,p))
    time.sleep(.35)

def login_fields(w,teach,details):
    from portal import Stop,edits,location,HOST
    from hashlib import sha256
    m=read()
    route,bottom=details
    tag=sha256(route.encode()).hexdigest()
    if m.get("route")!=tag or "login" not in m or m.get("mode")!="v9":
        if not teach: raise Stop("First use or changed login page. Run option 11.")
        if user.MessageBoxW(None,"Do you recognize the blank Pricebook Member ID and Password screen in Edge?\nVerified HTTPS host: "+HOST+"\n\nYes remembers this exact page path for future logins and lets you mark the fields. Choose No if unsure.","Confirm Pricebook login",0x40000|0x104)!=6:
            raise Stop("Login page not confirmed")
        m["login"]=mark(w,"Mark the two blank login fields.",["Member ID","Password"])
    record=m["login"]
    result=[]
    items=edits(w)
    for idx,p in enumerate(record["points"]):
        x,y=coords(w,record,p)
        matches=[]
        for n in items:
            a=n.BoundingRectangle
            if a.top>bottom and a.left<=x<a.right and a.top<=y<a.bottom and bool(n.IsPassword)==bool(idx):
                matches.append(n)
        if len(matches)!=1: raise Stop("Marked position did not match "+("Password" if idx else "Member ID")+". Reset with 11.")
        result.append(matches[0])
    a,b=[n.BoundingRectangle for n in result]
    if not (0<b.top-a.top<140 and abs(a.left-b.left)<30): raise Stop("Unrecognized field layout")
    current=location(w,True)
    if not isinstance(current,tuple) or current[0]!=route: raise Stop("Login address changed")
    m["mode"]="v9"
    m["route"]=tag
    keep(m)
    return result

def pixels(w):
    import struct,win32gui
    r=w.BoundingRectangle
    width,height=r.width(),r.height()
    if width<190 or height<100 or width*height>4000000: return
    pad=90
    width+=2*pad
    height+=2*pad
    src=win32gui.GetDC(0)
    dc=win32gui.CreateCompatibleDC(src)
    bmp=win32gui.CreateCompatibleBitmap(src,width,height)
    prev=win32gui.SelectObject(dc,bmp)
    try:
        win32gui.BitBlt(dc,0,0,width,height,src,r.left-pad,r.top-pad,0x40CC0020)
        win32gui.SelectObject(dc,prev)
        header=struct.pack("<IiiHHIIiiII",40,width,-height,1,32,0,0,0,0,0,0)
        buf=ctypes.create_string_buffer(width*height*4)
        if ctypes.windll.gdi32.GetDIBits(ctypes.c_void_p(int(dc)),ctypes.c_void_p(int(bmp)),0,height,buf,ctypes.create_string_buffer(header),0)==height:
            return width,height,buf.raw,pad
        raise RuntimeError("Windows could not capture calendar")
    finally:
        win32gui.DeleteDC(dc)
        win32gui.DeleteObject(bmp)
        win32gui.ReleaseDC(0,src)

def screen(w):
    from grid import detect,robust
    width,height,raw,pad=pixels(w)
    g=detect(width,height,raw) or robust(width,height,raw)
    if g:
        return tuple([v-pad for v in axis] for axis in g)

def changed(before,after,p):
    width,height,raw,pad=before
    x,y=p[0]+pad,p[1]+pad
    if after[:2]!=before[:2] or x<20 or y<20 or x>=width-20 or y>=height-20: return False
    hits=0
    for row in range(y-18,y+18):
        start=(row*width+x-18)*4+1
        hits+=sum(abs(a-b)>35 for a,b in zip(raw[start:start+144:4],after[2][start:start+144:4]))
    return hits>60

def calendar_point(w,record,p):
    # The calendar can have its own top-level popup, separate from the dialog.
    import win32process,win32gui
    from portal import Stop
    check()
    r=w.BoundingRectangle
    if [r.width(),r.height()]!=record['size']: raise Stop("Calendar dialog changed size")
    if not (-80<=p[0]<r.width()+80 and -80<=p[1]<r.height()+80): raise Stop("Date outside dialog bounds")
    x,y=r.left+p[0],r.top+p[1]
    dialog=w.NativeWindowHandle
    root=ui.GetAncestor(ui.WindowFromPoint(x,y),2)
    active=ui.GetForegroundWindow()
    def related(h):
        if h==dialog: return True
        if not h: return False
        owner=ui.GetAncestor(dialog,3)
        if owner and ui.GetAncestor(h,3)==owner: return True
        same=win32process.GetWindowThreadProcessId(h)[1]==win32process.GetWindowThreadProcessId(dialog)[1]
        return same and win32gui.GetClassName(h) in ("Internet Explorer_TridentPopup","Internet Explorer_Server","Internet Explorer_TridentDlgFrame","Chrome_WidgetWin_1","Chrome_WidgetWin_0","Static","#32768")
    if not related(active) or not related(root):
        raise Stop("Calendar focus mismatch | active="+win32gui.GetClassName(active)+" target="+win32gui.GetClassName(root))
    return x,y

def grid_tap(w,record,grid,p):
    from portal import Stop
    if screen(w)!=grid: raise Stop("Calendar moved or disappeared before click")
    x,y=calendar_point(w,record,p)
    ui.Click(x,y)
    time.sleep(.45)

def deliberate(w,record,p):
    from portal import Stop
    x,y=coords(w,record,p)
    ui.SetCursorPos(x,y)
    time.sleep(.40)
    if coords(w,record,p)!=(x,y) or max(abs(a-b) for a,b in zip(ui.GetCursorPos(),(x,y)))>2:
        raise Stop("Mouse moved before calendar click")
    user.mouse_event(2,0,0,0,0)
    try: time.sleep(.11)
    finally: user.mouse_event(4,0,0,0,0)
    time.sleep(.5)

def adjacent_icon(dlg,index):
    from portal import edits,text
    import re
    r=dlg.BoundingRectangle
    fields=[n.BoundingRectangle for n in edits(dlg) if re.fullmatch(r"\d{1,2}/\d{1,2}/\d{4}",text(n).strip())]
    if len(fields)!=2: return
    a,b=sorted(fields,key=lambda f:f.top)
    if abs(a.left-b.left)>5 or abs(a.right-b.right)>5 or not 8<=b.top-a.top<=65: return
    f=(a,b)[index]
    if not (r.width()*.34<f.right-r.left<r.width()*.65): return
    return [f.right-r.left+round(r.width()*.022), f.ycenter()-r.top]

def watch_click(dlg,icons,key,log):
    from portal import Stop
    log("Click the "+key+" calendar icon ONCE yourself. Leave the calendar open. Esc cancels.")
    winsound.MessageBeep()
    limit=time.monotonic()+90
    while time.monotonic()<limit:
        check()
        if user.GetAsyncKeyState(1)&0x8000:
            x,y=ui.GetCursorPos()
            r=dlg.BoundingRectangle
            p=[x-r.left,y-r.top]
            if not (.23*r.width()<p[0]<.8*r.width() and .37*r.height()<p[1]<.94*r.height()):
                raise Stop("Click was outside date area")
            while user.GetAsyncKeyState(1)&0x8000: time.sleep(.02)
            time.sleep(.45)
            return p
        time.sleep(.01)
    raise Stop("No manual calendar click detected")

def open_calendar(dlg,m,index,key,teach,log,force):
    from portal import Stop
    icons=m["icons"]
    if screen(dlg): raise Stop("A calendar is already open. Close it before running the test.")
    before=pixels(dlg)
    def probe():
        for _ in range(7):
            grid=screen(dlg)
            if grid: return grid
            time.sleep(.2)
    def save(p,g):
        icons['points'][index]=list(p)
        keep(m)
        log(key+" calendar opened. Verified click position "+str(p))
        return before,g
    if not force:
        points=[icons['points'][index]]
        try: alt=adjacent_icon(dlg,index)
        except Exception: alt=None
        if alt and max(abs(a-b) for a,b in zip(alt,points[0]))>3: points.append(alt)
        for i,p in enumerate(points):
            if i: log("Trying button beside visible date field")
            deliberate(dlg,icons,p)
            grid=probe()
            if grid: return save(p,grid)
            if substantial(before,pixels(dlg)):
                raise Stop("Dialog changed but grid was not recognized. Leave it visible for a screenshot.")
    if not teach: raise Stop("Calendar did not open. Use option 15 to record the icon.")
    if not force: log("No calendar appeared after automatic click.")
    p=watch_click(dlg,icons,key,log)
    grid=probe()
    if not grid: raise Stop("No grid after manual click. Position not saved.")
    return save(p,grid)

def substantial(before,after):
    width,height,raw,pad=before
    if after[:2]!=before[:2]: return True
    return sum(abs(a-b)>30 for a,b in zip(raw[1::16],after[2][1::16]))>700

def select_dates(dlg,dt,teach,log,force=False):
    from portal import Stop,wait
    from grid import target_point,month_point
    m=read()
    target=datetime.strptime(dt,"%m/%d/%Y").date()
    size=[dlg.BoundingRectangle.width(),dlg.BoundingRectangle.height()]
    log("Time Period window "+str(size))
    if 'icons' not in m or m['icons']['size']!=size:
        if not teach: raise Stop("Use option 11 to mark the calendar buttons")
        m['icons']=mark(dlg,"Mark the Time Period dialog.",["Start Date calendar icon","End Date calendar icon","Save & Close"])
        keep(m)
    icons=m['icons']
    for index,key in enumerate(('Start','End')):
        log("Opening "+key+" calendar for "+dt)
        before,grid=open_calendar(dlg,m,index,key,teach,log,force)
        log("Grid found | "+str(len(grid[1])-2)+" weeks")
        current=now().date()
        if current.year-target.year not in (0,1): raise Stop("Calendar year outside supported range")
        if current.year!=target.year:
            xs,ys=grid
            grid_tap(dlg,icons,grid,((xs[0]+xs[-1])//2,ys[0]-round(.10*(xs[-1]-xs[0]))))
            grid=wait(lambda:screen(dlg),5)
        if target.month!=current.month or current.year!=target.year:
            grid_tap(dlg,icons,grid,month_point(grid,target.month))
            grid=wait(lambda:screen(dlg),5)
        log("Clicking "+key+" day "+str(target.day))
        grid_tap(dlg,icons,grid,target_point(grid,target))
        wait(lambda:not screen(dlg),4)
        log(key+" calendar closed")
    log("Save & Close and verify both dates")
    tap(dlg,icons,icons['points'][2])

def active_dialog():
    import win32gui
    h=ui.GetForegroundWindow()
    if not h: return
    title=win32gui.GetWindowText(h).lower()
    cls=win32gui.GetClassName(h)
    if "webpage dialog" in title or cls=="Internet Explorer_TridentDlgFrame":
        return ui.ControlFromHandle(h)
    dlg=ui.ControlFromHandle(h)
    if not dlg: return
    from portal import find
    if "webpage dialog" in dlg.Name.lower() or (find(dlg,"Start Date:?") and find(dlg,"End Date:?") and find(dlg,r"Save\s*&?\s*Close")):
        return dlg

def identify():
    from portal import Stop
    alert("After OK, click the title bar of the small Pricebook Time Period window. Hover over its title bar and tap Ctrl. Do not click a calendar yet.")
    limit=time.monotonic()+45
    while time.monotonic()<limit:
        check()
        if user.GetAsyncKeyState(17)&0x8000:
            x,y=ui.GetCursorPos()
            h=ui.GetAncestor(ui.WindowFromPoint(x,y),2)
            while user.GetAsyncKeyState(17)&0x8000: time.sleep(.02)
            dlg=ui.ControlFromHandle(h)
            r=dlg.BoundingRectangle
            if h!=ui.GetForegroundWindow() or not (250<=r.width()<=1300 and 100<=r.height()<=750):
                raise Stop("Expected the small active Time Period dialog")
            return dlg
        time.sleep(.02)
    raise Stop("No dialog selected")

def test_calendar(log,force=False):
    from datetime import timedelta
    from portal import Stop
    if force: alert("After switching back to Time Period, wait for a beep. Click Start Date calendar once. Let the script choose the day. At the second beep click End Date calendar once. Do not click the dates.")
    alert("Open Pricebook Sales Mix > Time Period, with both calendars closed. After OK, switch to the Time Period dialog within 8 seconds. This will try yesterday's dates only. No report or email.")
    time.sleep(8)
    dlg=active_dialog()
    if not dlg: dlg=identify()
    m=read()
    if not force: m.pop('icons',None)
    for key in ('Start','End'): m.pop('manualGrid'+key,None)
    keep(m)
    select_dates(dlg,(now().date()-timedelta(days=1)).strftime("%m/%d/%Y"),True,log,force)
    log("Inspect both dates in Pricebook. Test finished without running or emailing a report.")
