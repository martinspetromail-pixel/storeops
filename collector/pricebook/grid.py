from datetime import date
def month_delta(source,target):
    return 12*(target.year-source.year)+target.month-source.month

def cell(target,first=6):
    start=target.replace(day=1)
    return divmod((start.weekday()-first)%7+target.day-1,7)

def point(target,first,corner,right,below):
    row,col=cell(target,first)
    dx=(right[0]-corner[0])/6
    dy=below[1]-corner[1]
    if not (8<=dx<=120 and 8<=dy<=100): raise ValueError("Grid spacing")
    return round(corner[0]+dx*col),round(corner[1]+dy*row)

def groups(ids):
    out=[]
    for i in ids:
        if not out or i>out[-1]+2: out.append(i)
        else: out[-1]=i
    return out

def detect(width,height,raw):
    # Top-down BGRX. Locate the seven-column table inside the calendar.
    import re
    dark=bytes(int(i<93) for i in range(256))
    rows=[]
    for i in range(height):
        line=raw[i*width*4+1:(i+1)*width*4:4].translate(dark)
        rows.append(line)
    runs=re.compile(b"\x01{91,550}")
    candidates={}
    for y,line in enumerate(rows):
        for run in runs.finditer(line):
            a,b=run.span()
            if b-a>width*.65: continue
            key=next((k for k in candidates if abs(a-k[0])<4 and abs(b-k[1])<4),(a,b))
            candidates.setdefault(key,[]).append(y)
    for (a,b),ys in candidates.items():
        ys=groups(i for i in range(min(ys),max(ys)+1) if sum(rows[i][a:b])>.80*(b-a))
        if not 6<=len(ys)<=8: continue
        step=(b-a)/7
        gaps=[y-x for x,y in zip(ys,ys[1:])]
        if min(gaps)<step*.4 or max(gaps)>step*1.55: continue
        lines=groups(x for x in range(a-2,b+2) if 0<=x<width and sum(row[x] for row in rows[ys[0]:ys[-1]])>(ys[-1]-ys[0])*.74)
        if len(lines)==8 and all(abs(x-a-i*step)<step*.22 for i,x in enumerate(lines)):
            return lines,ys
    return None

def target_point(grid,day):
    xs,ys=grid
    r,c=cell(day)
    if r+2>=len(ys): raise ValueError("Day outside visible calendar")
    return (xs[c]+xs[c+1])//2,(ys[r+1]+ys[r+2])//2

def month_point(grid,month):
    xs,ys=grid
    r,c=divmod(month-1,2)
    return round(xs[0]-(44-25*c)*(xs[-1]-xs[0])/184),round(ys[0]+(r+.5)*(ys[-1]-ys[0])/6)

def robust(width,height,raw):
    # Recover broken horizontal borders and partially highlighted cells.
    for level in (105,155):
        lut=bytes(int(i<level) for i in range(256))
        rows=[raw[y*width*4+1:(y+1)*width*4:4].translate(lut) for y in range(height)]
        import re
        runs=re.compile(b"\x01{8,}")
        bands={}
        for y,row in enumerate(rows):
            spans=[]
            for run in runs.finditer(row):
                a,b=run.span()
                if spans and a-spans[-1][1]<=5: spans[-1][1]=b
                else: spans.append([a,b])
            for a,b in spans:
                if not 95<=b-a<=440: continue
                key=next((k for k in bands if abs(k[0]-a)<=5 and abs(k[1]-b)<=5),(a,b))
                bands.setdefault(key,[]).append(y)
        for (a,b),ys in bands.items():
            if len(ys)<4: continue
            pitch=(b-a)/7
            lines=groups(y for y in range(height) if sum(rows[y][a:b])>.68*(b-a) and sum(rows[y][b:b+10])<8 and sum(rows[y][max(0,a-7):a])<6)
            for idx,first in enumerate(lines):
                seq=[first]
                for lower in lines[idx+1:]:
                    gap=lower-seq[-1]
                    if gap>pitch*1.5: break
                    if gap>pitch*.43: seq.append(lower)
                if not 6<=len(seq)<=8: continue
                h=seq[-1]-first
                strengths=[sum(row[x] for row in rows[first:seq[-1]]) for x in range(max(a-5,0),min(width,b+5))]
                xs=[]
                for i in range(8):
                    expected=a+i*pitch-max(a-5,0)
                    candidates=[j for j,v in enumerate(strengths) if abs(j-expected)<pitch*.23 and v>=h*.66]
                    if not candidates:
                        xs.append(None)
                        continue
                    xs.append(max(candidates,key=lambda j:strengths[j])+max(a-5,0))
                if xs.count(None)<=1 and xs[0] and xs[-1]:
                    return [x if x is not None else (xs[i-1]+xs[i+1])//2 for i,x in enumerate(xs)],seq
