from datetime import date,timedelta
def latest(t):
    """Last business date due at time t (Toronto): yesterday from 1 PM, else the day before."""
    return t.date()-timedelta(days=1 if t.hour>=13 else 2)

def queue(receipts,sites,start,t):
    """(day, store) still without a StoreOps receipt, oldest first. Local files never count as sent."""
    day=date.fromisoformat(str(start))
    end=latest(t)
    out=[]
    while day<=end:
        out+=[(day,s) for s in sites if not receipts.has(s,day)]
        day+=timedelta(days=1)
    return out
