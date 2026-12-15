from datetime import date,timedelta
def latest(t):
    return t.date()-timedelta(days=1 if t.hour>=13 else 2)

def queue(root,start,t):
    day=date.fromisoformat(start)
    end=latest(t)
    pending=[]
    uncertain=[]
    while day<=end:
        marker=root/str(day)/"delivery.txt"
        if not marker.exists():
            pending.append(day)
        elif not marker.read_text().startswith("Accepted by Gmail "):
            uncertain.append(day)
        day+=timedelta(days=1)
    return pending,uncertain
