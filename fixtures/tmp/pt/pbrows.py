import subprocess,sys,json,time
from playwright.sync_api import sync_playwright
pdf=open(sys.argv[1],'rb').read()
srv=subprocess.Popen(['python3','-m','http.server','54399'],cwd='/home/claude/build/app',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL);time.sleep(1)
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']);pg=b.new_page()
  pg.route('**/__f.pdf',lambda r:r.fulfill(status=200,body=pdf,headers={'Content-Type':'application/pdf'}))
  pg.goto('http://localhost:54399/vendor/pdf.min.mjs')
  r=pg.evaluate("""async(n)=>{const pdfjs=await import('/vendor/pdf.min.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdf.worker.min.mjs';
  const data=new Uint8Array(await (await fetch('/__f.pdf')).arrayBuffer());const doc=await pdfjs.getDocument({data}).promise;const out=[];
  for(let p=1;p<=Math.min(n,doc.numPages);p++){const pg=await doc.getPage(p);const tc=await pg.getTextContent();const rows=[];
   for(const it of tc.items){if(!it.str||!it.str.trim())continue;const y=it.transform[5];let r=rows.find(r=>Math.abs(r.y-y)<=2.5);if(!r){r={y,a:[]};rows.push(r)}r.a.push({x:it.transform[4],s:it.str.trim()})}
   out.push(rows.sort((a,b)=>b.y-a.y).map(r=>r.a.sort((p,q)=>p.x-q.x)))}return out}""", int(sys.argv[2]))
  json.dump(r,open(sys.argv[3],'w'))
finally: srv.terminate()
