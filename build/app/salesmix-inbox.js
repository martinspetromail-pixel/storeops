/* StoreOps v63 — 📥 Sales reports (owner page). The work PC's Pricebook collector sends each store's Bulloch
   Sales Mix PDF for the day before (1 PM Toronto) to the salesmix-upload function (migration v44zx).
   The owner asked (15 Dec) for no approval step: when the owner opens StoreOps, every received report is imported
   automatically, oldest first (smxAutoImport): same store/date check, duplicate and overlap rules, and the same
   matching the Alcohol review pre-fills (alcMatchSales: saved matches, singles sold from packs, best guesses);
   unmatched items are skipped. Sales come off stock and go to Ordering. Each import is logged (import_note).
   "Missing days" lists store-days that never arrived. A manual "Import" (with the review) is still there.
   Also: a month-by-month grid (which days arrived / imported / missing), second copies for the same day (review),
   and the work PC sender keys (make one, turn one off). */
const SMX={month:null,rows:null,devices:[],err:null,busy:false,newKey:null,auto:false,autoMsg:''};
const smxDay=d=>new Date(d+'T12:00:00').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric'});
const smxWhen=ts=>ts?new Date(ts).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';
const smxStore=id=>stores.find(s=>s.id===id)?.name||'?';
const smxBuStores=()=>stores.filter(s=>s.business_unit).sort((a,b)=>a.name.localeCompare(b.name));

function smxLoad(){if(!SMX.busy)SMX.busy=smxLoadNow().finally(()=>{SMX.busy=false});return SMX.busy}
async function smxLoadNow(){
 try{await client.rpc('storeops_salesmix_sync_imported');
  // A whole year is about 730 reports, so read them a page at a time (owner, 18 Dec: a year of reports).
  const page_=i=>client.from('sales_reports').select('*').order('business_date',{ascending:false}).order('received_at',{ascending:false}).range(i,i+999);
  const [r,d]=await Promise.all([page_(0),client.from('salesmix_devices').select('id,name,created_at,revoked_at,last_seen_at,last_error,last_error_at').order('created_at')]);
  if(r.error)throw r.error;if(d.error)throw d.error;let rows=r.data||[];
  for(let i=1000;rows.length===i&&i<20000;i+=1000){const x=await page_(i);if(x.error)throw x.error;rows=rows.concat(x.data||[])}
  SMX.rows=rows;SMX.devices=d.data||[];SMX.err=null}
 catch(e){SMX.err=e.message||String(e);SMX.rows=SMX.rows||[]}
 smxDraw()}
const smxWaiting=()=>(SMX.rows||[]).filter(r=>r.status==='stored'&&!r.review_of&&!r.check_error).sort((a,b)=>a.business_date.localeCompare(b.business_date)||smxStore(a.store_id).localeCompare(smxStore(b.store_id)));
const smxReview=()=>(SMX.rows||[]).filter(r=>r.status==='review'||(r.check_error&&r.status==='stored'));
const smxDevName=id=>SMX.devices.find(d=>d.id===id)?.name||'work PC';

function renderSalesReports(){
 if(profile?.role!=='owner'){page='dashboard';return render()}
 setTimeout(()=>smxAutoImport().catch(e=>console.warn('sales auto import',e)),0);
 $('content').innerHTML=`<div class="page-title"><div><h1>📥 Sales reports</h1><div class="muted">Daily Bulloch Sales Mix for each store, sent by the work PC every day after 1 PM · only you see this page</div></div></div><div id="smxBody"><div class="card">⏳ Loading…</div></div>`;
 smxDraw();smxLoad()}
function smxDraw(){if(page!=='salesreports')return;const body=$('smxBody');if(!body)return;
 if(!SMX.rows){body.innerHTML='<div class="card">⏳ Loading…</div>';return}
 const wait=smxWaiting(),rev=smxReview(),devs=SMX.devices.filter(d=>!d.revoked_at);
 const row=r=>`<tr data-smx="${r.id}"><td><b>${esc(smxStore(r.store_id))}</b></td><td>${smxDay(r.business_date)}</td><td class="smalltext">${smxWhen(r.received_at)} · ${esc(smxDevName(r.device_id))}${r.receive_count>1?` · sent ${r.receive_count}×, kept once`:''}</td>
  <td style="white-space:nowrap"><button class="btn small" onclick="smxView('${r.id}')">View</button> <button class="btn small primary" onclick="smxImport('${r.id}')">Import ›</button></td></tr>`;
 body.innerHTML=`${SMX.err?`<div class="card error">Couldn't load: ${esc(SMX.err)}. The v63 database update may not be installed yet.</div>`:''}
 <div class="card"><div class="section-title">Waiting to import${wait.length?` · ${wait.length}`:''}</div>
  ${SMX.autoMsg?`<div class="notice" style="margin-bottom:8px">${SMX.auto?'⏳ ':'✓ '}${esc(SMX.autoMsg)}</div>`:''}
  ${wait.length?`<div class="smalltext" style="margin-bottom:8px">These import automatically while StoreOps is open. To check one yourself first, import oldest first. <b>Import</b> opens the usual sales import for that store with the report already loaded: check the matches, then <b>Apply</b> to take the sales off stock and add them to Ordering. Nothing changes until you apply.</div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Store</th><th>Sales day</th><th>Received</th><th></th></tr></thead><tbody>${wait.map(row).join('')}</tbody></table></div>`:'<div class="empty">Nothing waiting. ✓</div>'}</div>
 ${(()=>{const miss=smxMissing();return `<div class="card" style="margin-top:14px${miss.length?';border-left:4px solid var(--warn,#d97706)':''}"><div class="section-title">Missing days${miss.length?` · ${miss.length}`:''}</div>${miss.length?`<div class="smalltext" style="margin-bottom:6px">Never arrived from the work PC. It catches up by itself the next time it runs (the work PC on and signed in); if a day stays here, use option 17 on the PC or import that day's PDF on the Alcohol page.</div><div class="table-wrap"><table class="table" style="min-width:0"><tbody>${miss.slice(0,60).map(m=>`<tr><td>${smxDay(m.day)}</td><td><b>${esc(m.store.name)}</b></td></tr>`).join('')}</tbody></table></div>${miss.length>60?`<div class="smalltext">…and ${miss.length-60} more</div>`:''}`:'<div class="empty">None. Every day since the first report arrived. ✓</div>'}</div>`})()}
 ${(()=>{const done=(SMX.rows||[]).filter(r=>r.status==='imported').sort((a,b)=>b.business_date.localeCompare(a.business_date)||smxStore(a.store_id).localeCompare(smxStore(b.store_id))).slice(0,40);return done.length?`<div class="card" style="margin-top:14px"><div class="section-title">Import log</div>${done.map(r=>`<details class="task" style="display:block"><summary><b>${esc(smxStore(r.store_id))} · ${smxDay(r.business_date)}</b> <span class="smalltext">imported ${smxWhen(r.imported_at)}${r.import_note?' · '+esc(r.import_note.split('\n')[0]):''}</span></summary><div class="smalltext" style="white-space:pre-wrap;margin-top:6px">${esc(r.import_note||'Imported through the review screen.')}</div><button class="btn small" style="margin-top:6px" onclick="smxView('${r.id}')">View PDF</button></details>`).join('')}</div>`:''})()}
 ${rev.length?`<div class="card" style="margin-top:14px;border-left:4px solid var(--warn,#d97706)"><div class="section-title">Needs a look · ${rev.length}</div>${rev.map(smxReviewRow).join('')}</div>`:''}
 <div class="card" style="margin-top:14px" id="smxGridCard">${smxGrid()}</div>
 <div class="card" style="margin-top:14px"><div class="section-title">Work PC sender</div>
  <div class="smalltext" style="margin-bottom:8px">Business units: ${smxBuStores().map(s=>`<b>${esc(s.business_unit)}</b> = ${esc(s.name)}`).join(' · ')||'none set'}. The sender can only send reports here; it can't open StoreOps.</div>
  ${devs.length?devs.map(d=>`<div class="task smx-dev"><div class="task-main"><b>${esc(d.name)}</b><div class="task-meta">Last heard from ${smxWhen(d.last_seen_at)} · added ${smxWhen(d.created_at)}</div>${d.last_error?`<div class="task-meta">Last problem: ${esc(d.last_error)} (${smxWhen(d.last_error_at)})</div>`:''}</div><div class="task-actions"><button class="btn small danger" onclick="smxRevoke('${d.id}')">Turn off</button></div></div>`).join(''):'<div class="empty">No sender set up yet.</div>'}
  <div class="toolbar" style="margin-top:8px"><button class="btn" onclick="smxNewKey()">+ New sender key</button></div></div>`}
function smxReviewRow(r){const first=(SMX.rows||[]).find(x=>x.id===r.review_of);
 if(r.check_error)return `<div class="task"><div class="task-main"><b>${esc(smxStore(r.store_id))} · ${smxDay(r.business_date)}: didn't match</b><div class="task-meta">${esc(r.check_error)}</div></div><div class="task-actions"><button class="btn small" onclick="smxView('${r.id}')">View</button> <button class="btn small" onclick="smxResolve('${r.id}','ignore')">Ignore it</button></div></div>`;
 return `<div class="task"><div class="task-main"><b>${esc(smxStore(r.store_id))} · ${smxDay(r.business_date)}: a second, different copy arrived</b><div class="task-meta">Received ${smxWhen(r.received_at)}. The first copy (${smxWhen(first?.received_at)}) ${first?.status==='imported'?'is already imported, so it stays':'was kept'}. A re-printed report can differ only by its print time. Nothing was added twice.</div></div>
 <div class="task-actions"><button class="btn small" onclick="smxView('${r.id}')">View new</button> ${first?`<button class="btn small" onclick="smxView('${first.id}')">View first</button>`:''} <button class="btn small" onclick="smxResolve('${r.id}','ignore')">Keep first</button>${first&&first.status!=='imported'?` <button class="btn small" onclick="smxResolve('${r.id}','use_instead')">Use new one</button>`:''}</div></div>`}
// One month at a time, with ‹ › to step back through older months (owner, 18 Dec: a whole year of reports).
const smxIso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function smxMonths(){const main=(SMX.rows||[]).filter(r=>!r.review_of);const last=smxIso(new Date(Date.now()-864e5)).slice(0,7);
 const first=main.reduce((m,r)=>r.business_date<m?r.business_date:m,last+'-01').slice(0,7);const out=[];
 for(let m=last;m>=first;){out.push(m);const [y,mo]=m.split('-').map(Number);m=mo===1?`${y-1}-12`:`${y}-${String(mo-1).padStart(2,'0')}`}
 return out}
function smxMonthStep(dir){const ms=smxMonths();const i=Math.max(0,ms.indexOf(SMX.month||ms[0]));SMX.month=ms[Math.min(ms.length-1,Math.max(0,i+dir))];
 const c=$('smxGridCard');if(c)c.innerHTML=smxGrid()}
function smxGrid(){const list=smxBuStores();if(!list.length)return '<div class="section-title">Days received</div><div class="empty">No stores have a business unit set.</div>';
 const main=new Map((SMX.rows||[]).filter(r=>!r.review_of).map(r=>[r.store_id+'|'+r.business_date,r]));
 const ms=smxMonths();if(!ms.includes(SMX.month))SMX.month=ms[0];const i=ms.indexOf(SMX.month);
 const [y,mo]=SMX.month.split('-').map(Number);const yest=smxIso(new Date(Date.now()-864e5));const days=[];
 for(let d=new Date(y,mo,0,12);d.getMonth()===mo-1;d.setDate(d.getDate()-1)){const x=smxIso(d);if(x<=yest)days.push(x)}
 const got=s=>days.filter(d=>main.get(s.id+'|'+d)).length;
 const cell=(s,d)=>{const r=main.get(s.id+'|'+d);if(!r)return `<td title="Not received" style="color:#9ca3af">—</td>`;
  return r.status==='imported'?`<td title="Imported ${smxWhen(r.imported_at)}">✅</td>`:`<td title="Received, not imported yet">📥</td>`};
 const name=new Date(y,mo-1,15).toLocaleDateString('en-CA',{month:'long',year:'numeric'});
 return `<div class="row between" style="align-items:center;gap:8px;flex-wrap:wrap"><div class="section-title" style="margin:0">Days received · ${esc(name)}</div>
  <div class="row" style="gap:6px"><button class="btn small" id="smxOlder" onclick="smxMonthStep(1)" ${i>=ms.length-1?'disabled':''}>‹ Older</button><button class="btn small" id="smxNewer" onclick="smxMonthStep(-1)" ${i<=0?'disabled':''}>Newer ›</button></div></div>
  <div class="smalltext" style="margin:6px 0">${list.map(s=>`${esc(s.name)} ${got(s)} of ${days.length} days`).join(' · ')}. ✅ imported · 📥 received, waiting · — not received (yesterday's arrives after 1 PM)</div>
  <div class="table-wrap"><table class="table" style="min-width:0"><thead><tr><th>Day</th>${list.map(s=>`<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${days.map(d=>`<tr><td>${smxDay(d)}</td>${list.map(s=>cell(s,d)).join('')}</tr>`).join('')}</tbody></table></div>`}

async function smxView(id){const r=(SMX.rows||[]).find(x=>x.id===id);if(!r)return;const w=window.open('','_blank');
 const {data,error}=await client.storage.from('storeops-salesmix').createSignedUrl(r.file_path,600);if(error){w?.close();return toast(error.message)}
 if(w)w.location=data.signedUrl;else location.href=data.signedUrl}
async function smxResolve(id,action){
 if(action==='use_instead'&&!confirm('Use the new copy for this day instead of the first one? The first one is kept but set aside.'))return;
 const {error}=await client.rpc('storeops_salesmix_resolve',{p_id:id,p_action:action});if(error)return toast(error.message);toast('Done');smxLoad()}
async function smxRevoke(id){if(!confirm('Turn this sender off? The work PC will stop being able to send reports until you give it a new key.'))return;
 const {error}=await client.rpc('storeops_salesmix_revoke_device',{p_id:id});if(error)return toast(error.message);toast('Sender turned off');smxLoad()}
async function smxNewKey(){const name=prompt('Name this sender (e.g. Work PC Kincardine office)','Work PC');if(name===null)return;
 const {data,error}=await client.rpc('storeops_salesmix_add_device',{p_name:name});if(error)return toast(error.message);
 modal(`<h2>New sender key</h2><p class="smalltext">Copy this key into the Sales Mix program on the work PC. It is shown <b>only now</b>; StoreOps keeps only a scrambled copy. If it's lost, make a new one and turn the old one off.</p>
 <div class="row" style="gap:6px"><input id="smxKey" readonly value="${esc(data.token)}" style="flex:1;font-family:monospace;font-size:12px"><button class="btn" onclick="navigator.clipboard?.writeText($('smxKey').value).then(()=>toast('Copied'),()=>{$('smxKey').select();toast('Select and copy it')})">Copy</button></div>
 <ol class="smalltext" style="margin-top:10px;padding-left:18px"><li>On the work PC, start the Sales Mix program (Start.cmd).</li><li>Choose <b>1 Setup</b>, answer <b>y</b> to "Configure StoreOps upload", press Enter for the address, and paste this key.</li><li>Choose <b>16</b> to check the connection (sends nothing).</li><li>Choose <b>17</b> to send saved reports, then <b>5</b> to start the daily schedule.</li></ol>
 <div class="modal-actions"><button class="btn primary" onclick="closeModal();smxLoad()">Done</button></div>`)}

// Import a received report through the normal Alcohol sales import (alcohol.js), for that report's store.
async function smxImport(id){const r=(SMX.rows||[]).find(x=>x.id===id);if(!r)return;
 if(typeof alcSalesImportStart!=='function')return toast('Alcohol page not available');
 const older=smxWaiting().find(x=>x.store_id===r.store_id&&x.business_date<r.business_date);
 if(older&&!confirm(`${smxStore(r.store_id)} still has ${smxDay(older.business_date)} waiting. Import that one first so no day is skipped. Import ${smxDay(r.business_date)} anyway?`))return;
 toast('Opening the report…');
 try{const {data:blob,error}=await client.storage.from('storeops-salesmix').download(r.file_path);if(error)throw error;
  const file=new File([blob],r.file_name||`SalesMix_${r.business_unit}_${r.business_date}.pdf`,{type:'application/pdf'});
  if(selectedStoreId!==r.store_id){selectedStoreId=r.store_id;const sel=$('storeSelect');if(sel)sel.value=r.store_id}
  await loadAlcohol(true);
  alcSalesImportStart();window.alcSalesExpect={id:r.id,bu:r.business_unit,date:r.business_date,store:smxStore(r.store_id)};
  const inp=$('alcSFile');if(inp)inp.style.display='none';
  $('alcSOut').insertAdjacentHTML('beforebegin',`<div class="notice" id="smxFrom">📥 ${esc(smxStore(r.store_id))} · ${smxDay(r.business_date)} · sent by ${esc(smxDevName(r.device_id))}</div>`);
  await alcSalesRead(file)}
 catch(e){toast(e.message||String(e))}}
// Called by alcohol.js when the import read a different store or date than the work PC said.
async function smxCheckFailed(id,msg){try{await client.rpc('storeops_salesmix_set_check',{p_id:id,p_error:msg})}catch(e){}}
// Called by alcohol.js after Apply: mark imported and offer the next one.
async function smxAfterImport(){window.alcSalesExpect=null;await smxLoad();const n=smxWaiting().length;
 const acts=document.querySelector('#modal .modal-actions')||document.querySelector('.modal-actions');
 if(acts&&!document.getElementById('smxNext')){const b=document.createElement('button');b.id='smxNext';b.className='btn';b.textContent=n?`📥 Next report (${n} waiting)`:'📥 Back to sales reports';
  b.onclick=()=>{closeModal();if(n){const nx=smxWaiting()[0];go('salesreports');smxImport(nx.id)}else go('salesreports')};acts.prepend(b)}}

/* ---------- automatic import (owner's browser) ---------- */
async function smxStoreData(sid){const [p,e,i,a]=await Promise.all([alcRowsAll('alcohol_products',q=>q.eq('store_id',sid).order('name')),
  alcRowsAll('alcohol_stock_events',q=>q.eq('store_id',sid).order('created_at')),alcRowsAll('alcohol_imports',q=>q.eq('store_id',sid).order('created_at',{ascending:false})),
  alcRowsAll('alcohol_product_aliases',q=>q.eq('store_id',sid).order('alias_key'))]);return {products:p,events:e,imports:i,aliases:a,salesLines:[]}}
async function smxImportOne(r){const name=smxStore(r.store_id);
 const {data:blob,error}=await client.storage.from('storeops-salesmix').download(r.file_path);if(error)throw error;
 const buf=await blob.arrayBuffer(),sha=r.sha256,pdfLines=await alcPdfLines(buf),rep=AP().parseSalesMix(pdfLines);
 if((rep.businessUnit&&rep.businessUnit!==r.business_unit)||rep.periodStart!==r.business_date||rep.reportedEnd!==r.business_date){
  await smxCheckFailed(r.id,`This report reads as business unit ${rep.businessUnit||'?'}, ${rep.periodStart} to ${rep.reportedEnd}, but it was sent as ${name} (${r.business_unit}) for ${r.business_date}. Not imported.`);return 'check'}
 const keep={...ALC};let res;
 try{Object.assign(ALC,await smxStoreData(r.store_id),{loadedFor:null});
  if(ALC.imports.some(i=>i.file_sha256===sha)){await client.rpc('storeops_salesmix_sync_imported');return 'done'}
  const overl=ALC.imports.find(i=>i.kind==='sales_mix'&&i.affects_stock&&i.period_start<=rep.periodEnd&&i.period_end>=rep.periodStart);const affects=!overl;
  alcMatchSales(rep);
  const lines=[],skipped=[],guessed=[];
  for(const it of rep.items){if(it.productId&&it.ppu>0&&it.units>0){lines.push({product_id:it.productId,packs:Math.round(it.units*it.ppu*1000)/1000,alias_key:it.guess?'':it.key,packs_per_unit:it.ppu,label:it.name});if(it.guess)guessed.push(`${it.name} → ${alcProd(it.productId)?.name||'?'}`)}
   else if(it.units>0)skipped.push(`${it.name} (${it.units})`)}
  if(!lines.length){   // nothing to take off stock that day: still keep the day's sales for Ordering
   let gro='';try{const g=await groSaveSales(r.store_id,sha,r.file_name,pdfLines,false);gro=g.duplicate?'':`Ordering: ${g.lines} items.`}catch(e){gro='Ordering: not saved ('+String(e.message||e).replace(/^OVERLAP:\s*/,'')+').'}
   res=['No beer, wine or liquor to take off stock.',skipped.length?`Not matched, skipped (${skipped.length}): ${skipped.join('; ')}.`:'',gro].filter(Boolean).join('\n');
   await client.rpc('storeops_salesmix_set_note',{p_id:r.id,p_note:res,p_done:true});return 'done'}
  const path=`${r.store_id}/sales_mix/${sha}.pdf`;
  const up=await client.storage.from('storeops-alcohol').upload(path,new Blob([buf],{type:'application/pdf'}),{upsert:false,contentType:'application/pdf'});
  if(up.error&&!/exist|duplicate/i.test(up.error.message))throw new Error('Could not save the document: '+up.error.message);
  const {data,error:e2}=await client.rpc('storeops_alcohol_apply_import',{p_store:r.store_id,p_kind:'sales_mix',p_sha:sha,p_file_name:r.file_name,p_file_path:path,p_doc_ref:null,p_period_start:rep.periodStart,p_period_end:rep.periodEnd,p_lines:lines,p_skipped:skipped.map(x=>({pos:x})),p_affects_stock:affects});
  if(e2)throw e2;
  let gro='';if(affects){try{const g=await groSaveSales(r.store_id,sha,r.file_name,pdfLines,false);gro=g.duplicate?'':`Ordering: ${g.lines} items.`}catch(e){gro='Ordering: not saved ('+String(e.message||e).replace(/^OVERLAP:\s*/,'')+').'}}
  const nap=data?.not_applied||[],na=nap.length,nLate=nap.filter(x=>/after/.test(x.reason||'')).length;
  res=[affects?`${data?.applied??(lines.length-na)} products taken off stock${na?`; ${[na-nLate?`${na-nLate} not counted yet`:'',nLate?`${nLate} counted on or after this day`:''].filter(Boolean).join(', ')}, so not subtracted`:''}.`:`${lines.length} products saved as history only: overlaps the report for ${overl.period_start} to ${overl.period_end}.`,
   guessed.length?`Best-guess matches (${guessed.length}): ${guessed.join('; ')}.`:'',skipped.length?`Not matched, skipped (${skipped.length}): ${skipped.join('; ')}.`:'',gro].filter(Boolean).join('\n');
 }finally{Object.assign(ALC,keep,{loadedFor:null})}
 await client.rpc('storeops_salesmix_set_note',{p_id:r.id,p_note:res});await client.rpc('storeops_salesmix_sync_imported');return 'done'}
// One run at a time: a second call (dashboard redraw, page open) waits for the running one.
function smxAutoImport(){if(profile?.role!=='owner'||typeof alcMatchSales!=='function')return Promise.resolve(0);
 if(!SMX.autoP)SMX.autoP=smxAutoRun().finally(()=>{SMX.autoP=null});return SMX.autoP}
async function smxAutoRun(){
 try{const t=+localStorage.getItem('storeops_smx_lock')||0;if(Date.now()-t<180000)return;localStorage.setItem('storeops_smx_lock',String(Date.now()))}catch(e){}
 SMX.auto=true;let n=0,bad=0,err='';
 try{await smxLoad();for(const r of smxWaiting()){SMX.autoMsg=`Importing ${smxStore(r.store_id)} ${smxDay(r.business_date)}…`;smxDraw();
   try{(await smxImportOne(r))==='done'?n++:bad++}catch(e){bad++;err=e.message||String(e);console.warn('sales auto import',e)}
   try{localStorage.setItem('storeops_smx_lock',String(Date.now()))}catch(e){}}}
 finally{SMX.auto=false;SMX.autoMsg=n||bad?`Imported ${n} report${n===1?'':'s'} automatically${bad?`; ${bad} couldn't be${err?` (${err}; tried again next time StoreOps opens)`:' (see Needs a look)'}`:''}.`:'';try{localStorage.removeItem('storeops_smx_lock')}catch(e){}
  await smxLoad();if(n&&page==='alcohol'&&typeof loadAlcohol==='function')loadAlcohol(true)}
 return n}
// Store-days that never arrived: from the first report received to the last day due (the PC sends yesterday after 1 PM; 3 PM grace).
function smxMissing(){const main=(SMX.rows||[]).filter(r=>!r.review_of&&r.status!=='ignored');if(!main.length)return [];
 const first=main.reduce((m,r)=>r.business_date<m?r.business_date:m,main[0].business_date);const have=new Set(main.map(r=>r.store_id+'|'+r.business_date));
 const now=new Date(),due=new Date(now.getFullYear(),now.getMonth(),now.getDate()-(now.getHours()>=15?1:2),12);
 const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;const out=[];
 for(let d=new Date(first+'T12:00:00');d<=due;d.setDate(d.getDate()+1)){const day=iso(d);for(const s of smxBuStores())if(!have.has(s.id+'|'+day))out.push({store:s,day})}
 return out.reverse()}

/* ---------- owner home screen ---------- */
async function smxDash(){if(page!=='dashboard'||profile?.role!=='owner')return;
 try{await smxAutoImport()}catch(e){console.warn('sales auto import',e)}
 if(page!=='dashboard')return;const host=$('dashTodayCard');if(!host)return;
 const card=host.querySelector('.card');if(!card||card.querySelector('#smxDash'))return;
 if(!SMX.rows)await smxLoad();if(SMX.err)return;
 const miss=smxMissing(),problems=smxReview().length,imported=SMX.autoMsg;
 if(!miss.length&&!problems&&!imported)return;if(card.querySelector('#smxDash'))return;
 const d=document.createElement('div');d.id='smxDash';
 const ms=miss.slice(0,4).map(m=>`${m.store.name} ${smxDay(m.day)}`).join(', ')+(miss.length>4?` and ${miss.length-4} more`:'');
 d.innerHTML=`<div class="task" style="border-left:4px solid ${miss.length||problems?'var(--warn,#d97706)':'var(--brand,#2563eb)'}"><div class="task-main"><b>📥 ${miss.length?`Sales report${miss.length>1?'s':''} missing: ${esc(ms)}`:problems?`${problems} sales report${problems>1?'s':''} need a look`:esc(imported)}</b><div class="task-meta">${miss.length?'The work PC sends them when it next runs. ':''}${imported&&(miss.length||problems)?esc(imported):''}</div></div><div class="task-actions"><button class="btn small" onclick="go('salesreports')">Open</button></div></div>`;
 card.appendChild(d)}
if(typeof fillDashToday==='function'){const _smxToday=fillDashToday;fillDashToday=async function(){await _smxToday.apply(this,arguments);try{await smxDash()}catch(e){}}}

// The dashboard's "Bulloch sales report due → Import" (calendar.js) uses a report the work PC already sent, if one is waiting.
if(typeof dashSalesImport==='function'){const _smxDashImport=dashSalesImport;dashSalesImport=async function(storeId){
 if(profile?.role==='owner'){try{if(!SMX.rows)await smxLoad();const nx=smxWaiting().find(r=>r.store_id===storeId);if(nx){go('salesreports');return smxImport(nx.id)}}catch(e){}}
 return _smxDashImport.apply(this,arguments)};window.dashSalesImport=dashSalesImport}
if(!ownerNav.some(n=>n[0]==='salesreports')){const i=ownerNav.findIndex(n=>n[0]==='alcohol');ownerNav.splice(i>=0?i+1:ownerNav.length,0,['salesreports','📥','Sales reports'])}
{const _smxRender=render;render=function(){if(page==='salesreports'){$('content').classList.remove('is-home');return renderSalesReports()}return _smxRender.apply(this,arguments)}}
Object.assign(window,{smxMonthStep,smxGrid,smxAutoImport,smxImportOne,smxMissing,SMX,smxLoad,smxDraw,smxView,smxResolve,smxRevoke,smxNewKey,smxImport,smxCheckFailed,smxAfterImport,smxDash,renderSalesReports,render});
