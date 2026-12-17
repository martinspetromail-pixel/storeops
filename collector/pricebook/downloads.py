from core import verify
def snapshot(folder):
    result={}
    for p in folder.glob("*"):
        if p.suffix.lower()!=".pdf": continue
        try:
            s=p.stat()
            result[p]=(s.st_mtime_ns,s.st_size)
        except OSError: pass
    return result

def match(folder,existing,site,day,log):
    for p,stamp in sorted(snapshot(folder).items(),key=lambda x:x[1],reverse=True):
        if existing.get(p)==stamp: continue
        try:
            data=p.read_bytes()
            if b"%%EOF" not in data[-2048:]: continue
            verify(data,site,day)
            return data
        except OSError: continue
        except Exception as exc:
            existing[p]=stamp
            reason=str(exc) if type(exc)==ValueError and str(exc) in ("Missing report title","Store number missing or different","start date missing or different","end date missing or different","Incomplete PDF") else "PDF could not be verified"
            log("Skipped PDF | "+reason)
