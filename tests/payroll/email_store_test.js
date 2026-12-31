// v81: email-invoice files each emailed invoice under the right store. Runs the real function against a small in-memory backend.
// node tests/payroll/email_store_test.js
const fs=require('fs'),path=require('path'),{stripTypeScriptTypes}=require('module');
const src=fs.readFileSync(path.join(__dirname,'../../build/app/supabase/functions/email-invoice/index.ts'),'utf8').replace(/^import .*$/m,'const createClient=()=>globalThis.__admin;');
let pass=0,n=0;const ok=(name,c,x)=>{n++;if(c)pass++;console.log(c?'PASS':'FAIL',name,c?'':JSON.stringify(x))};
let db,scan;
const get=(r,k)=>k.includes('->>')?r[k.split('->>')[0]]?.[k.split('->>')[1]]:r[k];
function from(t){let op='sel',val,f=[];const run=()=>{const rows=db[t]=db[t]||[];const m=rows.filter(r=>f.every(g=>g(r)));
  if(op==='ins'){rows.push({created_at:new Date().toISOString(),...val});return {data:null,error:null}}
  if(op==='upd'){m.forEach(r=>Object.assign(r,val));return {data:m.map(r=>({...r})),error:null}}
  if(op==='del'){db[t]=rows.filter(r=>!m.includes(r));return {data:null,error:null}}
  return {data:m.map(r=>({...r})),count:m.length,error:null}};
 const one=()=>{const r=run();return Promise.resolve({data:r.data[0]||null,error:null})};
 const q={select:()=>q,order:()=>q,limit:()=>q,insert:v=>{op='ins';val=v;return q},update:v=>{op='upd';val=v;return q},delete:()=>{op='del';return q},
  eq:(k,v)=>{f.push(r=>get(r,k)===v);return q},neq:(k,v)=>{f.push(r=>get(r,k)!==v);return q},gte:(k,v)=>{f.push(r=>get(r,k)>=v);return q},maybeSingle:one,single:one,then:(a,b)=>Promise.resolve(run()).then(a,b)};return q}
globalThis.__admin={from,storage:{from:()=>({upload:async()=>({error:null}),remove:async()=>({})})}};
let handler;globalThis.Deno={env:{get:k=>k==='ANTHROPIC_API_KEY'?'x':k==='CLAUDE_MODEL'?'':'x'},serve:h=>handler=h};
let sent;globalThis.fetch=async(u,o)=>{sent=JSON.parse(o.body);return new Response(JSON.stringify({stop_reason:'tool_use',content:[{type:'tool_use',name:'record_invoice',input:scan}]}),{status:200})};
eval(stripTypeScriptTypes(src));
let k=0;async function send(o,fields){scan={supplier:'Core-Mark',invoice_number:'3551327',invoice_date:new Date().toISOString().slice(0,10),currency:'CAD',subtotal:100,hst:13,gst:0,other_tax:0,total:113,tax_registration:'',expense_category:'',warnings:[],items:[],charges:[],store_location:'',...fields};
 const r=await handler(new Request('http://x',{method:'POST',body:JSON.stringify({token:'t',from:o.from,to:'storeopsinvoices@gmail.com',subject:o.subject||'Invoice',message_id:'m'+k,attachments:[{name:o.name||'BLOP25A1.pdf',mime:'application/pdf',data:btoa('pdf'+k++)}]})}));
 const j=await r.json();const s=db.invoice_submissions.at(-1),l=db.invoice_email_log.at(-1);return {j,s,l,store:s.store_id,flags:(s.review_flags||[]).join(),notes:(s.extracted_data?.review_notes||[]).join('|')}}
(async()=>{
 db={stores:[{id:'K',name:'Kincardine'},{id:'P',name:'Port Elgin'}],storeops_settings:[{key:'email_ingest_token',value:'t'}],profiles:[{id:'o',email:'o@x',role:'owner',active:true}],invoice_submissions:[],invoice_email_log:[]};
 const CM='Core-Mark EDI <itgsupport@pfgc.com>';let r;
 r=await send({from:CM},{store_location:'CANADIAN TIRE GAS BAR 1083, 5124 HWY 21 RR3, PORT ELGIN ON'});
 ok('Core-Mark direct, invoice says Port Elgin: filed under Port Elgin',r.s.status==='review'&&r.store==='P'&&r.l.store_id==='P'&&!r.flags,r);ok('and says so in the notes',/filed under Port Elgin/.test(r.notes),r.notes);
 ok('the AI is asked for the delivery store',sent.tools[0].input_schema.required.includes('store_location'));
 ok('it is told ship-to wins over sold-to',/SHIP TO[^]*ignore sold-to/.test(sent.tools[0].input_schema.properties.store_location.description));
 r=await send({from:'<LCBOnoreply@lcbo.com>',name:'Invoice_0901322362.pdf'},{supplier:'LCBO',invoice_number:'L1',store_location:'5124 Highway 21, Port Elgin, ON N0H 2C7'});ok('LCBO shipped to Port Elgin: filed under Port Elgin',r.store==='P'&&!r.flags,r);
 r=await send({from:CM},{invoice_number:'1',store_location:'Canadian Tire Gas+ 792 Broadway St, Kincardine ON'});ok('invoice says Kincardine: stays, no flag',r.store==='K'&&!r.flags,r);
 r=await send({from:CM},{invoice_number:'2',store_location:'CTP0001083'.replace('CTP','CTP ')});ok('only the store number printed: used',r.store==='P'&&!r.flags,r);
 r=await send({from:CM},{invoice_number:'3',store_location:'Canadian Tire Gas Bar'});ok('no store anywhere: flagged, not silently Kincardine',r.store==='K'&&r.flags==='store_check',r);
 r=await send({from:CM},{invoice_number:'4',store_location:'Bill to Kincardine, ship to Port Elgin'});ok('both towns printed: flagged',r.flags==='store_check',r);
 r=await send({from:'1083 Port Elgin <1083.Port_Elgin@ctpagent.ca>'},{invoice_number:'5',store_location:''});ok('forwarded from the Port Elgin mailbox: Port Elgin, no flag',r.store==='P'&&!r.flags,r);
 r=await send({from:'1083 Port Elgin <1083.Port_Elgin@ctpagent.ca>'},{invoice_number:'6',store_location:'Kincardine'});ok('mailbox and invoice disagree: not moved, flagged',r.store==='P'&&r.flags==='other_store',r);
 r=await send({from:'x@y.ca',name:'NPP Invoice-CTPA001083-REF.pdf'},{invoice_number:'7'});ok('store number in the file name still wins',r.store==='P'&&!r.flags,r);
 r=await send({from:'1053 Kincardine <1053.kincardine@ctpagent.ca>'},{store_location:'Kincardine'});ok('same invoice already under the other store: flagged',r.store==='K'&&r.flags==='both_stores'&&/already under Port Elgin/.test(r.notes),r);
 r=await send({from:'1053 Kincardine <1053.kincardine@ctpagent.ca>'},{total:50,subtotal:37,store_location:'Kincardine'});ok('same number, different total: not flagged',!r.flags,r);
 // v84: Core-Mark's PAD Statement (payment notice) is left out; everything else still comes in
 const PAD='Core-Mark Notification <BATCH-ID-PAD@pfgc.com>',cnt=()=>db.invoice_submissions.length+'/'+db.invoice_email_log.length;let c=cnt();sent=null;
 r=await send({from:PAD,name:'PAD Statement.PDF',subject:'PAD'});ok('Core-Mark PAD Statement: not saved, not read by AI, reason given',cnt()===c&&!sent&&r.j.added===0&&/payment notice/.test(r.j.skipped.join()),r.j);
 r=await send({from:'Martin <m@example.ca>',name:'PAD Statement.PDF',subject:'Fwd: Core-Mark PAD'});ok('forwarded copy: left out too',cnt()===c&&!sent,r.j);
 r=await send({from:PAD,name:'BLOP25A1.pdf'},{invoice_number:'20',store_location:'Kincardine'});ok('a real invoice from that address still comes in',r.j.invoices===1&&r.s.status==='review',r.j);
 r=await send({from:'ar@othersupplier.ca',name:'PAD Statement.pdf'},{supplier:'Other',invoice_number:'21'});ok('another supplier\'s PAD Statement still comes in',r.j.invoices===1,r.j);
 r=await send({from:PAD,name:'Notepad Statement.pdf'},{invoice_number:'22'});ok('only names starting with PAD Statement',r.j.invoices===1,r.j);
 db.stores=[{id:'K',name:'Paisley'}];r=await send({from:CM},{invoice_number:'8'});ok('a one-store copy is never asked which store',r.store==='K'&&r.s.status==='review'&&!r.flags,r);
 console.log(`${pass}/${n} passed`);process.exit(pass===n?0:1);
})();
