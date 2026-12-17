"""Synthetic Sales Mix PDFs for tests: header only, no real sales."""
from datetime import date
NAMES={"1083":"Port Elgin","1053":"Kincardine"}
def make(site,day,extra="",header_site=None,start=None,end=None):
    d=lambda x:(x or day).strftime("%m/%d/%Y")
    hs=header_site or site
    lines=["SYNTHETIC TEST FILE / NO REAL SALES","Sales Mix Report",
           f"Business Unit: {hs} - {NAMES.get(hs,'Test')} Start Business Date: {d(start)}",
           f"End Business Date: {d(end)}","Report Time: "+day.strftime("%m/%d/%Y")+" 13:05:00"+extra]
    text="BT /F1 11 Tf 50 780 Td 14 TL "+" ".join("("+l.replace("\\","\\\\").replace("(","\\(").replace(")","\\)")+") '" for l in lines)+" ET"
    objs=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
          "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
          "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
          f"<< /Length {len(text)} >>\nstream\n{text}\nendstream"]
    out=b"%PDF-1.4\n"
    offs=[]
    for i,o in enumerate(objs,1):
        offs.append(len(out))
        out+=f"{i} 0 obj\n{o}\nendobj\n".encode("latin1")
    x=len(out)
    out+=f"xref\n0 {len(objs)+1}\n0000000000 65535 f \n".encode()+b"".join(f"{o:010d} 00000 n \n".encode() for o in offs)
    out+=f"trailer\n<< /Size {len(objs)+1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF\n".encode()
    return out
