from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
import re, hashlib, io
from pypdf import PdfReader

TZ=ZoneInfo("America/Toronto")
STORES={"1083":"Port Elgin","1053":"Kincardine"}

def now():
    return datetime.now(TZ)

def due(t):
    if t.hour>=13:
        return t.date()-timedelta(days=1)

def check(text,site,day):
    t=" ".join(text.lower().split())
    if "sales mix report" not in t: raise ValueError("Missing report title")
    units=re.findall(r"business\s*unit\s*:?\s*(\d+)",t)
    if set(units)!={site}: raise ValueError("Store number missing or different")
    for label in ("start","end"):
        dates=re.findall(label+r"\s*business\s*date\s*:?\s*(\d{1,2}/\d{1,2}/\d{4})",t)
        if {datetime.strptime(x,"%m/%d/%Y").date() for x in dates}!={day}:
            raise ValueError(label+" date missing or different")

def verify(data,site,day):
    if not data.startswith(b"%PDF-") or b"%%EOF" not in data[-2048:]:
        raise ValueError("Incomplete PDF")
    pdf=PdfReader(io.BytesIO(data))
    check(pdf.pages[0].extract_text(),site,day)
    return hashlib.sha256(data).hexdigest()

def filename(site,day):
    return STORES[site].replace(" ","")+"_SalesMix_"+str(day)+".pdf"
