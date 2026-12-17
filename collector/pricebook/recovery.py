from datetime import date,timedelta
def latest(t):
    """Last business date due at time t (Toronto): yesterday from 1 PM, else the day before."""
    return t.date()-timedelta(days=1 if t.hour>=13 else 2)

RECENT=7
def queue(receipts,sites,start,t):
    """(day, store) still without a StoreOps receipt. The last RECENT due days come first, newest first,
    so a long catch-up never holds up yesterday's sales (owner, 17 Dec). Older days follow, oldest first.
    Local files never count as sent."""
    day=date.fromisoformat(str(start))
    end=latest(t)
    cut=end-timedelta(days=RECENT)
    new,old=[],[]
    while day<=end:
        (new if day>cut else old).append([(day,s) for s in sites if not receipts.has(s,day)])
        day+=timedelta(days=1)
    return [x for g in reversed(new) for x in g]+[x for g in old for x in g]
