"""Select only a verified store and role. Never rely on dropdown order."""
import re,time

def clean(s):
    return " ".join((s or "").lower().split()).rstrip(" :")

def matches(s,goal):
    s=clean(s)
    if goal.isdigit():
        return bool(re.match(r"^(?:org unit\s*:?\s*)?"+goal+r"\b",s))
    return s in ("english retailer","role: english retailer","role english retailer")

def locate(controls,label,read):
    visible=[n for n in controls if n.ControlTypeName in
             ("ComboBoxControl","ListControl","EditControl","ButtonControl","TextControl","CustomControl","PaneControl")
             and not n.IsOffscreen and n.BoundingRectangle.width()>0]
    labels=[n.BoundingRectangle for n in visible if clean(n.Name)==label]
    options=[]
    for n in visible:
        if not n.IsEnabled: continue
        r=n.BoundingRectangle
        if r.width()<38 or "address" in clean(n.Name): continue
        kind=n.ControlTypeName
        direct=clean(n.Name)==label and kind in ("ComboBoxControl","ListControl")
        aligned=any(0<=r.left-a.right<350 and abs(r.ycenter()-a.ycenter())<=max(5,a.height()*.55) for a in labels)
        if not aligned and not direct and kind!="ComboBoxControl": continue
        s=read(n)
        semantic=bool(re.match(r"^\d{4}\b",clean(s))) if label=="org unit" else matches(s,'English Retailer')
        if not (direct or aligned or semantic): continue
        rank=(int(direct),int(aligned),int(semantic),int(kind=="ComboBoxControl"),int(kind=="ListControl"))
        options.append((rank,n))
    if not options: return None
    best=max(rank for rank,n in options)
    top=[n for rank,n in options if rank==best]
    return top[0] if len(top)==1 else None

def choose(w,site,log):
    import uiautomation as ui
    from portal import nodes,Stop,value,wait,find,mouse,press
    def read(n):
        try:
            selected=n.GetSelectionPattern().GetSelection()
            if len(selected)==1 and selected[0].Name: return selected[0].Name
        except Exception: pass
        v=value(n)
        if v: return v
        try:
            v=n.GetLegacyIAccessiblePattern().Value
            if v: return v
        except Exception: pass
        return n.Name
    def resolve(label):
        return locate(list(nodes(w)),label,read)
    def foreground():
        if ui.GetForegroundWindow()!=w.NativeWindowHandle: raise Stop("Keep the Pricebook window in front")
    def edit_store(n,goal):
        from portal import Stop
        foreground()
        r=n.BoundingRectangle
        buttons=[]
        for b in nodes(w):
            if b.ControlTypeName not in ("ButtonControl","ImageControl","CustomControl") or b.IsOffscreen: continue
            a=b.BoundingRectangle
            if abs(a.ycenter()-r.ycenter())<7 and 5<=a.width()<55 and -30<=a.left-r.right<=10:
                buttons.append(b)
        log("Opening Org Unit list for "+goal)
        if buttons:
            if not mouse(w,buttons[0]): press(buttons[0])
        else:
            n.SetFocus()
            time.sleep(.2)
            foreground()
            if not n.HasKeyboardFocus: raise Stop("Org Unit did not receive focus")
            ui.SendKeys("{Alt}{Down}",waitTime=.45)
        def option():
            roots=[w]
            other=ui.GetForegroundControl()
            if other and other.NativeWindowHandle!=w.NativeWindowHandle and other.ProcessId==w.ProcessId:
                roots.insert(0,other)
            for root in roots:
                for item in nodes(root):
                    if item.ControlTypeName not in ("ListItemControl","DataItemControl","TextControl","MenuItemControl","TreeItemControl","HyperlinkControl"): continue
                    if item.IsOffscreen or not matches(item.Name,goal): continue
                    rect=item.BoundingRectangle
                    if rect.width()>0 and abs(rect.left-r.left)<100 and abs(rect.top-r.top)<400:
                        return root,item
        try:
            root,item=wait(option,4)
        except Stop:
            foreground()
            if not n.HasKeyboardFocus: raise Stop("Store list not readable. Select "+goal+" manually.")
            log("Trying store number with dropdown keyboard search")
            ui.SendKeys(goal,interval=.06,waitTime=.4)
            foreground()
            if matches(read(n),goal):
                ui.SendKeys("{Tab}",waitTime=.4)
            else:
                ui.SendKeys("{Esc}",waitTime=.25)
                raise Stop("Could not confirm store "+goal+" in open list")
        else:
            log("Selecting "+goal+" in Org Unit list")
            if not mouse(root,item):
                try: item.GetSelectionItemPattern().Select()
                except Exception: press(item)
        try: wait(lambda:matches(read(resolve("org unit")),goal),5)
        except Stop: raise Stop("Store selection did not update to "+goal)
    def pick(label,goal):
        log("Checking "+label+" for "+goal)
        try: n=wait(lambda:resolve(label),8)
        except Stop:
            counts=[x.ControlTypeName for x in nodes(w) if not x.IsOffscreen]
            log("Visible controls | dropdowns="+str(counts.count("ComboBoxControl"))+" lists="+str(counts.count("ListControl")))
            raise Stop("Could not identify "+label+" row")
        log(label+" control | "+n.ControlTypeName)
        if matches(read(n),goal): return
        foreground()
        if label=="org unit" and n.ControlTypeName=="EditControl": return edit_store(n,goal)
        if n.ControlTypeName not in ("ComboBoxControl","ListControl"):
            raise Stop("Cannot safely change "+label+" using "+n.ControlTypeName)
        n.SetFocus()
        time.sleep(.2)
        def key(s):
            foreground()
            if not n.HasKeyboardFocus:
                hit=ui.GetFocusedControl()
                for _ in range(5):
                    if not hit: break
                    if ui.ControlsAreSame(n,hit): break
                    hit=hit.GetParentControl()
                if not hit or not ui.ControlsAreSame(n,hit): raise Stop("Lost focus on "+label)
            ui.SendKeys(s,waitTime=.32)
        key("{Home}")
        for i in range(12):
            current=read(n)
            if matches(current,goal):
                key("{Tab}")
                return
            if not clean(current) or i==11: break
            key("{Down}")
            if clean(read(n))==clean(current): break
        raise Stop("Selection could not be confirmed for "+label)
    pick("org unit",site)
    time.sleep(.45)
    pick("role","English Retailer")
    for label,goal in (("org unit",site),("role","English Retailer")):
        n=resolve(label)
        if not n or not matches(read(n),goal): raise Stop("Final check failed for "+label)
    log("Confirmed "+site+" and English Retailer")
    button=wait(lambda:find(w,"Continue"),6)
    foreground()
    if not mouse(w,button): press(button)
