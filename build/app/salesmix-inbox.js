/* StoreOps v63 — 📥 Sales reports (owner page). The work PC's Pricebook collector sends each store's Bulloch
   Sales Mix PDF for the day before (1 PM Toronto) to the salesmix-upload function (migration v44zx).
   Received reports wait here. "Import" opens the normal Alcohol "Import sales" review with the received file:
   the same store/date checks, duplicate checks, product matching, stock subtraction and Ordering sales as a
   hand upload. Nothing changes stock until you press Apply there.
   Also: a 30-day grid (which days arrived / imported / missing), second copies for the same day (review),
   and the work PC sender keys (make one, turn one off). */
const SMX={rows:null,devices:[],err:null,busy:false,newKey:null};
const smxDay=d=>new Date(d+'T12:00:00').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric'});
const smxWhen=ts=>ts?new Date(ts).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—';
const smxStore=id=>stores.find(s=>s.id===id)?.name||'?';
const smxBuStores=()=>stores.filter(s=>s.business_unit).sort((a,b)=>a.name.localeCompare(b.name));

async function smxLoad(){if(SMX.busy)return;SMX.busy=true;
 try{await client.rpc('storeops_salesmix_sync_imported');
  const [r,d]=await Promise.all([client.from('sales_reports').select('*').order('business_date',{ascending:false}).order('received_at',{ascending:false}).limit(500),
   client.from('salesmix_devices').select('id,name,created_at,revoked_at,last_seen_at,last_error,last_error_at').order('created_at')]);
  if(r.error)throw r.error;if(d.error)throw d.error;SMX.rows=r.data||[];SMX.devices=d.data||[];SMX.err=null}
 catch(e){SMX.err=e.message||String(e);SMX.rows=SMX.rows||[]}
 SMX.busy=false;smxDraw()}
const smxWaiting=()=>(SMX.rows||[]).filter(r=>r.status==='stored'&&!r.review_of&&!r.check_error).sort((a,b)=>a.business_date.localeCompare(b.business_date)||smxStore(a.store_id).localeCompare(smxStore(b.store_id)));
const smxReview=()=>(SMX.rows||[]).filter(r=>r.status==='review'||(r.check_error&&r.status==='stored'));
const smxDevName=id=>SMX.devices.find(d=>d.id===id)?.name||'work PC';

function renderSalesReports(){
 if(profile?.role!=='owner'){page='dashboard';return render()}
 $('content').innerHTML=`<div class="page-title"><div><h1>📥 Sales reports</h1><div class="muted">Daily Bulloch Sales Mix for each store, sent by the work PC every day after 1 PM · only you see this page</div></div></div><div id="smxBody"><div class="card">⏳ Loading…</div></div>`;
 smxDraw();smxLoad()}
function smxDraw(){if(page!=='salesreports')return;const body=$('smxBody');if(!body)return;
 if(!SMX.rows){body.innerHTML='<div class="card">⏳ Loading…</div>';return}
 const wait=smxWaiting(),rev=smxReview(),devs=SMX.devices.filter(d=>!d.revoked_at);
 const row=r=>`<tr data-smx="${r.id}"><td><b>${esc(smxStore(r.store_id))}</b></td><td>${smxDay(r.business_date)}</td><td class="smalltext">${smxWhen(r.received_at)} · ${esc(smxDevName(r.device_id))}${r.receive_count>1?` · sent ${r.receive_count}×, kept once`:''}</td>
  <td style="white-space:nowrap"><button class="btn small" onclick="smxView('${r.id}')">View</button> <button class="btn small primary" onclick="smxImport('${r.id}')">Import ›</button></td></tr>`;
 body.innerHTML=`${SMX.err?`<div class="card error">Couldn't load: ${esc(SMX.err)}. The v63 database update may not be installed yet.</div>`:''}
 <div class="card"><div class="section-title">Waiting to import${wait.length?` · ${wait.length}`:''}</div>
  ${wait.length?`<div class="smalltext" style="margin-bottom:8px">Import oldest first. <b>Import</b> opens the usual sales import for that store with the report already loaded: check the matches, then <b>Apply</b> to take the sales off stock and add them to Ordering. Nothing changes until you apply.</div>
  <div class="table-wrap"><table class="table"><thead><tr><th>Store</th><th>Sales day</th><th>Received</th><th></th></tr></thead><tbody>${wait.map(row).join('')}</tbody></table></div>`:'<div class="empty">Nothing waiting. ✓</div>'}</div>
 ${rev.length?`<div class="card" style="margin-top:14px;border-left:4px solid var(--warn,#d97706)"><div class="section-title">Needs a look · ${rev.length}</div>${rev.map(smxReviewRow).join('')}</div>`:''}
 <div class="card" style="margin-top:14px"><div class="section-title">Last 30 days</div>${smxGrid()}</div>
 <div class="card" style="margin-top:14px"><div class="section-title">Work PC sender</div>
  <div class="smalltext" style="margin-bottom:8px">Business units: ${smxBuStores().map(s=>`<b>${esc(s.business_unit)}</b> = ${esc(s.name)}`).join(' · ')||'none set'}. The sender can only send reports here; it can't open StoreOps.</div>
  ${devs.length?`<table class="table"><thead><tr><th>Sender</th><th>Last heard from</th><th>Last problem</th><th></th></tr></thead><tbody>${devs.map(d=>`<tr><td><b>${esc(d.name)}</b><div class="smalltext">added ${smxWhen(d.created_at)}</div></td><td>${smxWhen(d.last_seen_at)}</td><td class="smalltext">${d.last_error?`${esc(d.last_error)} (${smxWhen(d.last_error_at)})`:'—'}</td><td><button class="btn small danger" onclick="smxRevoke('${d.id}')">Turn off</button></td></tr>`).join('')}</tbody></table>`:'<div class="empty">No sender set up yet.</div>'}
  <div class="toolbar" style="margin-top:8px"><button class="btn" onclick="smxNewKey()">+ New sender key</button></div></div>`}
function smxReviewRow(r){const first=(SMX.rows||[]).find(x=>x.id===r.review_of);
 if(r.check_error)return `<div class="task"><div class="task-main"><b>${esc(smxStore(r.store_id))} · ${smxDay(r.business_date)}: didn't match</b><div class="task-meta">${esc(r.check_error)}</div></div><div class="task-actions"><button class="btn small" onclick="smxView('${r.id}')">View</button> <button class="btn small" onclick="smxResolve('${r.id}','ignore')">Ignore it</button></div></div>`;
 return `<div class="task"><div class="task-main"><b>${esc(smxStore(r.store_id))} · ${smxDay(r.business_date)}: a second, different copy arrived</b><div class="task-meta">Received ${smxWhen(r.received_at)}. The first copy (${smxWhen(first?.received_at)}) ${first?.status==='imported'?'is already imported, so it stays':'was kept'}. A re-printed report can differ only by its print time. Nothing was added twice.</div></div>
 <div class="task-actions"><button class="btn small" onclick="smxView('${r.id}')">View new</button> ${first?`<button class="btn small" onclick="smxView('${first.id}')">View first</button>`:''} <button class="btn small" onclick="smxResolve('${r.id}','ignore')">Keep first</button>${first&&first.status!=='imported'?` <button class="btn small" onclick="smxResolve('${r.id}','use_instead')">Use new one</button>`:''}</div></div>`}
function smxGrid(){const list=smxBuStores();if(!list.length)return '<div class="empty">No stores have a business unit set.</div>';
 const main=new Map((SMX.rows||[]).filter(r=>!r.review_of).map(r=>[r.store_id+'|'+r.business_date,r]));
 const days=[];const t=new Date(dateISO()+'T12:00:00');for(let i=1;i<=30;i++){const x=new Date(t);x.setDate(t.getDate()-i);days.push(x.toISOString().slice(0,10))}
 const cell=(s,d)=>{const r=main.get(s.id+'|'+d);if(!r)return `<td title="Not received" style="color:#9ca3af">—</td>`;
  return r.status==='imported'?`<td title="Imported ${smxWhen(r.imported_at)}">✅</td>`:`<td title="Received, not imported yet">📥</td>`};
 return `<div class="smalltext" style="margin-bottom:6px">✅ imported · 📥 received, waiting · — not received (today's report arrives after 1 PM tomorrow)</div><div class="table-wrap"><table class="table"><thead><tr><th>Day</th>${list.map(s=>`<th>${esc(s.name)}</th>`).join('')}</tr></thead><tbody>${days.map(d=>`<tr><td>${smxDay(d)}</td>${list.map(s=>cell(s,d)).join('')}</tr>`).join('')}</tbody></table></div>`}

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

/* ---------- owner home screen ---------- */
async function smxDash(){if(page!=='dashboard'||profile?.role!=='owner')return;const host=$('dashTodayCard');if(!host)return;
 const card=host.querySelector('.card');if(!card||card.querySelector('#smxDash'))return;
 const {data,error}=await client.from('sales_reports').select('id,business_date,status,review_of,received_at').order('received_at',{ascending:false}).limit(60);if(error||!data)return;
 const waiting=data.filter(r=>r.status==='stored'&&!r.review_of).length,review=data.filter(r=>r.status==='review').length;
 const last=data[0]?.received_at,stale=last&&(Date.now()-Date.parse(last))>2.5*864e5;
 if(!waiting&&!review&&!stale)return;if(card.querySelector('#smxDash'))return;
 const d=document.createElement('div');d.id='smxDash';
 d.innerHTML=`<div class="task" style="border-left:4px solid var(--brand,#2563eb)"><div class="task-main"><b>📥 ${waiting?`${waiting} daily sales report${waiting>1?'s':''} waiting to import`:review?`${review} sales report${review>1?'s':''} need a look`:'No sales report from the work PC lately'}</b><div class="task-meta">${stale?`Last one arrived ${smxWhen(last)}. Check the work PC program is running. `:''}${waiting?'Import them to update stock and Ordering.':''}</div></div><div class="task-actions"><button class="btn small" onclick="go('salesreports')">Open</button></div></div>`;
 card.appendChild(d)}
if(typeof fillDashToday==='function'){const _smxToday=fillDashToday;fillDashToday=async function(){await _smxToday.apply(this,arguments);try{await smxDash()}catch(e){}}}

// The dashboard's "Bulloch sales report due → Import" (calendar.js) uses a report the work PC already sent, if one is waiting.
if(typeof dashSalesImport==='function'){const _smxDashImport=dashSalesImport;dashSalesImport=async function(storeId){
 if(profile?.role==='owner'){try{if(!SMX.rows)await smxLoad();const nx=smxWaiting().find(r=>r.store_id===storeId);if(nx){go('salesreports');return smxImport(nx.id)}}catch(e){}}
 return _smxDashImport.apply(this,arguments)};window.dashSalesImport=dashSalesImport}
if(!ownerNav.some(n=>n[0]==='salesreports')){const i=ownerNav.findIndex(n=>n[0]==='alcohol');ownerNav.splice(i>=0?i+1:ownerNav.length,0,['salesreports','📥','Sales reports'])}
{const _smxRender=render;render=function(){if(page==='salesreports'){$('content').classList.remove('is-home');return renderSalesReports()}return _smxRender.apply(this,arguments)}}
Object.assign(window,{SMX,smxLoad,smxDraw,smxView,smxResolve,smxRevoke,smxNewKey,smxImport,smxCheckFailed,smxAfterImport,smxDash,renderSalesReports,render});
