from datetime import date,timedelta
def latest(t):
    """Last business date due at time t (Toronto): yesterday from 1 PM, else the day before."""
    return t.date()-timedelta(days=1 if t.hour>=13 else 2)

def queue(receipts,sites,start,t):
    """(day, store) still without a StoreOps receipt, newest first, so a long catch-up (a whole year) never
    holds up yesterday's sales and the recent months fill in first (owner, 17 Dec). Local files never count as sent."""
    day=latest(t)
    first=date.fromisoformat(str(start))
    out=[]
    while day>=first:
        out+=[(day,s) for s in sites if not receipts.has(s,day)]
        day-=timedelta(days=1)
    return out
