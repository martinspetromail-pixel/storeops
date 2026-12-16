/* StoreOps v69 – Fuel Shrink Log (Gasoline Shrinkage Control Log), both stores.
   Staff photograph the handwritten weekly sheet. Claude reads the day rows once (paperwork-read step 'shrink', Sonnet).
   Staff check the numbers and save. Saved days go in fuel_shrink_days, the upload in fuel_shrink_uploads.
   The app works out the weekly totals, YTD totals and % of sales, and the work computer prints the updated sheet:
   it keeps StoreOps open with "print automatically" turned on, and prints each new upload once.
   Chrome started with --kiosk-printing prints without the print window.
   Table and photos: migration v44zz_fuel_shrink (photos in the storeops-paperwork bucket under <store>/shrink/). */
const FS={storeId:null,draft:null,uploads:[],days:new Map(),start:null,station:'',busy:false};
const FS_FUELS=[['rul','RUL'],['pul','PUL'],['dsl','DSL']],FS_PARTS=['delivery','sales','shrink'];
const FS_COLS=FS_FUELS.flatMap(([f])=>FS_PARTS.map(p=>f+'_'+p));
const FS_WEEKS=4,FS_PRINT_KEY='storeops_fs_autoprint';

(function(){const s=document.createElement('style');s.textContent=`
.fs-table{border-collapse:collapse;width:100%;font-size:13px}
.fs-table th,.fs-table td{border:1px solid var(--line,#ccc);padding:3px 5px;text-align:right;white-space:nowrap}
.fs-table th{background:var(--soft,#f3f3f3);text-align:center}
.fs-table td.l{text-align:left}
.fs-table tr.tot td{font-weight:700;background:var(--soft,#f6f6f6)}
.fs-table input{width:74px;text-align:right;padding:3px 4px}
.fs-table tr.chg td{background:#fff6d6}
.fs-table td.neg{color:var(--bad,#b00)}
`;document.head.appendChild(s)})();

/* ---------- navigation (owner, leads and staff) ---------- */
if(!ownerNav.some(n=>n[0]==='fuelshrink')){const i=ownerNav.findIndex(n=>n[0]==='paperwork');ownerNav.splice(i>=0?i+1:1,0,['fuelshrink','⛽','Fuel Shrink Log'])}
if(!employeeNav.some(n=>n[0]==='fuelshrink')){const i=employeeNav.findIndex(n=>n[0]==='paperwork');employeeNav.splice(i>=0?i+1:1,0,['fuelshrink','⛽','Fuel Shrink Log'])}
{const _fsLeadNav=leadNav;leadNav=function(){const n=_fsLeadNav();if(!n.some(x=>x[0]==='fuelshrink')){const i=n.findIndex(x=>x[0]==='paperwork');n.splice(i>=0?i+1:1,0,['fuelshrink','⛽','Fuel Shrink Log'])}return n}}
{const _fsRender=render;render=function(){if(page==='fuelshrink'){$('content').classList.remove('is-home');return renderFuelShrink()}return _fsRender.apply(this,arguments)}}

/* ---------- dates and numbers (pure; also used by the test) ---------- */
const fsD=s=>new Date(s+'T12:00:00Z');
const fsISO=d=>d.toISOString().slice(0,10);
const fsAdd=(s,n)=>{const d=fsD(s);d.setUTCDate(d.getUTCDate()+n);return fsISO(d)};
const fsMonday=s=>{const d=fsD(s);return fsAdd(s,-((d.getUTCDay()+6)%7))};
function fsWeekNo(s){const th=fsD(fsAdd(s,3-((fsD(s).getUTCDay()+6)%7)));const jan1=Date.UTC(th.getUTCFullYear(),0,1);return 1+Math.floor((th-jan1)/864e5/7)}// ISO week: the week's Thursday decides the year
const fsNum=v=>v===null||v===undefined||v===''||isNaN(+v)?null:+v;
const fsFmt=v=>v==null?'':(Math.round(v*10)/10).toLocaleString('en-CA');
const fsPct=(shrink,sales)=>sales>0?(shrink/sales*100).toFixed(2)+'%':'—';
const fsDateLabel=s=>{const d=fsD(s);return String(d.getUTCDate()).padStart(2,'0')+'-'+d.toLocaleString('en-CA',{month:'short',timeZone:'UTC'}).replace('.','')+'-'+String(d.getUTCFullYear()).slice(2)};
const fsDay=s=>'MTWTFSS'[(fsD(s).getUTCDay()+6)%7];
const fsStoreName=id=>stores.find(s=>s.id===id)?.name||'';

/* The sheet: FS_WEEKS weeks from a Monday, each with 7 day rows, a Total row and a YTD Total row (from Jan 1 of the week's year). */
function fsBuildSheet(days,start,weeks=FS_WEEKS){const out=[];
 const sum=(from,to)=>{const t=Object.fromEntries(FS_COLS.map(c=>[c,0]));for(const [d,r] of days)if(d>=from&&d<=to)for(const c of FS_COLS)t[c]+=+(r[c]||0);return t};
 for(let w=0;w<weeks;w++){const ws=fsAdd(start,w*7),we=fsAdd(ws,6);
  const rows=[...Array(7)].map((_,i)=>{const d=fsAdd(ws,i);return {date:d,day:fsDay(d),vals:days.get(d)||null}});
  out.push({week:fsWeekNo(ws),ws,we,rows,total:sum(ws,we),ytd:sum(we.slice(0,4)+'-01-01',we)})}
 return out}

/* ---------- loading ---------- */
async function fsLoad(){const sid=FS.storeId;
 const up=await client.from('fuel_shrink_uploads').select('*').eq('store_id',sid).order('created_at',{ascending:false}).limit(20);if(up.error)throw up.error;
 FS.uploads=up.data||[];FS.station=FS.uploads.find(u=>u.station)?.station||'';
 if(!FS.start){const last=FS.uploads[0];FS.start=fsMonday(last?.first_date||dateISO())}
 await fsLoadDays(sid,FS.start.slice(0,4)+'-01-01',fsAdd(FS.start,FS_WEEKS*7-1))}
async function fsLoadDays(sid,from,to){const r=await client.from('fuel_shrink_days').select('*').eq('store_id',sid).gte('log_date',from).lte('log_date',to).order('log_date');if(r.error)throw r.error;
 FS.days=new Map((r.data||[]).map(x=>[x.log_date,x]))}

/* ---------- page ---------- */
async function renderFuelShrink(){const c=$('content'),mgr=isMgr();
 if(!FS.storeId||!mgr)FS.storeId=mgr?(selectedStoreId&&selectedStoreId!=='ALL'?selectedStoreId:stores[0]?.id):profile.store_id;
 if(!FS.storeId){c.innerHTML='<div class="empty">No store set for your account.</div>';return}
 const storePick=mgr?`<select id="fsStore" onchange="fsPickStore(this.value)">${stores.map(s=>`<option value="${s.id}" ${s.id===FS.storeId?'selected':''}>${esc(s.name)}</option>`).join('')}</select>`:'';
 c.innerHTML=`<div class="page-title"><div><h1>⛽ Fuel Shrink Log</h1><div class="muted">Take a photo of the Gasoline Shrinkage Control Log each week. The app reads it, adds up the totals and the work computer prints the updated sheet.</div></div><div class="row">${storePick}</div></div>
 <div class="card" id="fsUploadCard"></div>
 <div class="card" style="margin-top:16px"><div class="row between"><div class="section-title" style="margin:0">Sheet${FS.station?' · Station #'+esc(FS.station):''}</div><div class="row"><button class="btn small" aria-label="Earlier weeks" onclick="fsShift(-1)">‹</button><input type="date" id="fsStart" aria-label="Sheet starts" value="${FS.start||''}" onchange="fsSetStart(this.value)"><button class="btn small" aria-label="Later weeks" onclick="fsShift(1)">›</button><button class="btn small" onclick="fsPrint()">🖨 Print</button><button class="btn small" onclick="fsExcel()">⬇ Excel</button></div></div><div id="fsSheet" class="table-wrap" style="margin-top:10px">Loading…</div></div>
 <div class="card" style="margin-top:16px"><div class="section-title">Recent uploads</div><div id="fsUploads">Loading…</div></div>
 <div class="card" style="margin-top:16px" id="fsPrinterCard"></div>`;
 fsDrawUpload();fsDrawPrinterCard();
 try{await fsLoad()}catch(e){$('fsSheet').innerHTML=`<div class="smalltext">Couldn't load: ${esc(e.message||String(e))}</div>`;return}
 if($('fsStart'))$('fsStart').value=FS.start;
 fsDrawSheet();fsDrawUploads()}
function fsPickStore(v){FS.storeId=v;FS.start=null;FS.draft=null;renderFuelShrink()}
async function fsSetStart(v){if(!v)return;FS.start=fsMonday(v);$('fsStart').value=FS.start;await fsLoadDays(FS.storeId,FS.start.slice(0,4)+'-01-01',fsAdd(FS.start,FS_WEEKS*7-1));fsDrawSheet()}
function fsShift(n){fsSetStart(fsAdd(FS.start||fsMonday(dateISO()),n*7*FS_WEEKS))}

function fsSheetTable(sheet){const head=`<tr><th>Week #</th><th>Day</th><th>Date</th>${FS_FUELS.map(([,F])=>`<th>Deliveries</th><th>${F} Sales</th><th>${F} Shrink</th><th>% of Sls</th>`).join('')}</tr>`;
 const cell=v=>`<td class="${v<0?'neg':''}">${fsFmt(v)}</td>`;
 const body=sheet.map(w=>w.rows.map((r,i)=>`<tr><td class="l">${i===0?w.week:''}</td><td>${r.day}</td><td class="l">${fsDateLabel(r.date)}</td>${FS_FUELS.map(([f])=>FS_PARTS.map(p=>cell(r.vals?fsNum(r.vals[f+'_'+p]):null)).join('')+'<td></td>').join('')}</tr>`).join('')+
  [['Total',w.total],['YTD Total',w.ytd]].map(([l,t])=>`<tr class="tot"><td></td><td></td><td class="l">${l}</td>${FS_FUELS.map(([f])=>FS_PARTS.map(p=>cell(t[f+'_'+p])).join('')+`<td>${fsPct(t[f+'_shrink'],t[f+'_sales'])}</td>`).join('')}</tr>`).join('')).join('');
 return `<table class="fs-table"><thead>${head}</thead><tbody>${body}</tbody></table>`}
function fsDrawSheet(){const el=$('fsSheet');if(!el)return;el.innerHTML=fsSheetTable(fsBuildSheet(FS.days,FS.start))+'<div class="smalltext" style="margin-top:6px">% of Sls = shrink ÷ sales. YTD Total counts from January 1, using the days saved in StoreOps.</div>'}
function fsDrawUploads(){const el=$('fsUploads');if(!el)return;
 el.innerHTML=FS.uploads.length?FS.uploads.map(u=>`<div class="task"><div class="task-main"><b>${u.first_date?fsDateLabel(u.first_date)+' to '+fsDateLabel(u.last_date):'Upload'}</b> · ${u.day_count} day${u.day_count===1?'':'s'}${u.changed_count?` (${u.changed_count} changed)`:''}<div class="task-meta">${esc(u.uploaded_name||'staff')} · ${new Date(u.created_at).toLocaleString('en-CA')} · ${u.printed_at?'Printed '+new Date(u.printed_at).toLocaleString('en-CA'):'Waiting for the work computer to print'}</div></div><div class="row"><button class="btn small" onclick="fsOpenUpload('${u.id}')">View</button>${u.printed_at?`<button class="btn small" onclick="fsReprint('${u.id}')">Print again</button>`:''}</div></div>`).join(''):'<div class="empty">No uploads yet.</div>'}
async function fsOpenUpload(id){const u=FS.uploads.find(x=>x.id===id);if(!u)return;if(u.first_date)await fsSetStart(u.first_date);
 if(u.photos?.length){const {data}=await client.storage.from(PW_BUCKET).createSignedUrls(u.photos,3600);const url=(data||[]).find(x=>x.signedUrl)?.signedUrl;if(url){const d=document.createElement('div');d.className='pw-big';d.innerHTML=`<img src="${url}" alt="Shrink log photo">`;d.onclick=()=>d.remove();document.body.appendChild(d)}}}
async function fsReprint(id){const {error}=await client.from('fuel_shrink_uploads').update({printed_at:null}).eq('id',id);if(error)return toast(error.message);toast('Sent to the work computer again');const u=FS.uploads.find(x=>x.id===id);if(u)u.printed_at=null;fsDrawUploads()}

/* ---------- upload, read, check, save ---------- */
function fsDrawUpload(){const el=$('fsUploadCard');if(!el)return;const d=FS.draft;
 if(!d){el.innerHTML=`<div class="section-title">Upload this week's sheet</div><div class="toolbar"><label class="btn primary">📷 Take or choose photo<input type="file" accept="image/*" capture="environment" multiple hidden onchange="fsAddPhotos(this)"></label></div><div class="smalltext">Lay the sheet flat, fill the frame, no glare. If it doesn't fit, take two photos (top half, bottom half). ${FS.busy?'<b>⏳ Working…</b>':''}</div>`;return}
 if(d.reading){el.innerHTML='<div class="section-title">Reading the sheet…</div><div class="smalltext">⏳ This takes about 20–40 seconds.</div>';return}
 const rows=d.days;const chg=r=>{const o=FS.saved?.get(r.date);return o&&FS_COLS.some(c=>fsNum(o[c])!==fsNum(r[c]))};
 el.innerHTML=`<div class="section-title">Check the numbers</div>
 <div class="smalltext">Compare each row with the paper. Fix anything that's wrong, then save. Yellow rows replace numbers already saved for that day.</div>
 ${d.unclear?.length?`<div class="notice" style="margin-top:8px">⚠ Please check: ${d.unclear.map(esc).join(' · ')}</div>`:''}
 <div class="toolbar" style="margin-top:8px"><label>Station # <input id="fsStation" value="${esc(d.station||FS.station||'')}" style="width:80px"></label></div>
 <div class="table-wrap"><table class="fs-table" id="fsReview"><thead><tr><th>Date</th>${FS_FUELS.map(([,F])=>`<th>${F} Deliv.</th><th>${F} Sales</th><th>${F} Shrink</th>`).join('')}<th></th></tr></thead><tbody>
 ${rows.map((r,i)=>`<tr class="${chg(r)?'chg':''}"><td class="l"><input type="date" value="${r.date||''}" style="width:130px" onchange="fsSet(${i},'date',this.value)"></td>${FS_COLS.map(c=>`<td><input type="number" step="any" inputmode="decimal" data-c="${c}" value="${r[c]??''}" onchange="fsSet(${i},'${c}',this.value)"></td>`).join('')}<td><button class="btn small" aria-label="Remove row" onclick="fsDelRow(${i})">✕</button></td></tr>`).join('')}
 </tbody></table></div>
 <div class="toolbar" style="margin-top:8px"><button class="btn" onclick="fsAddRow()">+ Add a day</button><button class="btn" onclick="fsRead(true)">↻ Read again</button><span style="flex:1"></span><button class="btn" onclick="fsCancel()">Cancel</button><button class="btn primary" id="fsSave" onclick="fsSave()">Save &amp; print</button></div>`}
async function fsAddPhotos(input){const files=[...(input.files||[])].slice(0,3);input.value='';if(!files.length||FS.busy)return;
 FS.busy=true;fsDrawUpload();const sid=FS.storeId,paths=[];
 try{for(const f of files){const blob=await pwShrink(f);const path=`${sid}/shrink/${dateISO()}-${Date.now()}-${Math.random().toString(36).slice(2,7)}.jpg`;
   const {error}=await client.storage.from(PW_BUCKET).upload(path,blob,{contentType:'image/jpeg'});if(error)throw error;paths.push(path)}}
 catch(e){FS.busy=false;fsDrawUpload();return toast('Upload failed: '+(e.message||e))}
 FS.busy=false;FS.draft={store_id:sid,photos:paths,days:[],unclear:[],station:''};await fsRead()}
async function fsRead(){const d=FS.draft;if(!d||d.reading)return;d.reading=true;fsDrawUpload();
 try{const {data,error}=await client.functions.invoke('paperwork-read',{body:{step:'shrink',store_id:d.store_id,paths:d.photos}});
  if(error||data?.error)throw new Error(await pwErr(error,data));
  const x=data.read||{};d.station=x.station||d.station;d.unclear=(x.unclear||[]).slice(0,10);
  d.days=(x.days||[]).filter(r=>/^\d{4}-\d{2}-\d{2}$/.test(r.date||'')).map(r=>Object.fromEntries([['date',r.date],...FS_COLS.map(c=>[c,fsNum(r[c])])])).sort((a,b)=>a.date.localeCompare(b.date));
  if(!d.days.length)toast("Couldn't find any filled-in days. Try a clearer photo, or type them in.");else toast('Read ✓ — please check the numbers')}
 catch(e){toast("Couldn't read it: "+(e.message||e)+' — type the numbers in.');if(!d.days.length)d.days=[fsBlankRow(dateISO())]}
 d.reading=false;await fsLoadSaved();fsDrawUpload()}
async function fsLoadSaved(){const d=FS.draft;FS.saved=new Map();const ds=d.days.map(r=>r.date).filter(Boolean);if(!ds.length)return;
 const r=await client.from('fuel_shrink_days').select('*').eq('store_id',d.store_id).in('log_date',ds);FS.saved=new Map((r.data||[]).map(x=>[x.log_date,x]))}
const fsBlankRow=date=>Object.fromEntries([['date',date],...FS_COLS.map(c=>[c,null])]);
function fsSet(i,k,v){const r=FS.draft?.days[i];if(!r)return;r[k]=k==='date'?v:fsNum(v);if(k==='date')fsLoadSaved().then(fsDrawUpload)}
function fsAddRow(){const d=FS.draft;const last=d.days[d.days.length-1]?.date;d.days.push(fsBlankRow(last?fsAdd(last,1):dateISO()));fsDrawUpload()}
function fsDelRow(i){FS.draft.days.splice(i,1);fsDrawUpload()}
async function fsCancel(){const d=FS.draft;if(d?.photos?.length)await client.storage.from(PW_BUCKET).remove(d.photos);FS.draft=null;fsDrawUpload()}
function fsCheckDraft(d){const today=dateISO(),seen=new Set();
 for(const r of d.days){if(!/^\d{4}-\d{2}-\d{2}$/.test(r.date||''))return 'Every row needs a date.';if(r.date>today)return `${fsDateLabel(r.date)} hasn't happened yet — check the date.`;
  if(seen.has(r.date))return `${fsDateLabel(r.date)} is in the list twice.`;seen.add(r.date);if(FS_COLS.every(c=>r[c]==null))return `${fsDateLabel(r.date)} has no numbers — remove the row or fill it in.`}
 if(!d.days.length)return 'There are no days to save.';return ''}
async function fsSave(){const d=FS.draft;if(!d)return;d.station=($('fsStation')?.value||'').trim();const bad=fsCheckDraft(d);if(bad)return toast(bad);
 const btn=$('fsSave');if(btn)btn.disabled=true;
 try{const changed=d.days.filter(r=>{const o=FS.saved?.get(r.date);return o&&FS_COLS.some(c=>fsNum(o[c])!==fsNum(r[c]))}).length;
  const up=await client.from('fuel_shrink_days').upsert(d.days.map(r=>({store_id:d.store_id,log_date:r.date,...Object.fromEntries(FS_COLS.map(c=>[c,r[c]]))})),{onConflict:'store_id,log_date'});if(up.error)throw up.error;
  const ds=d.days.map(r=>r.date).sort();
  const ins=await client.from('fuel_shrink_uploads').insert({store_id:d.store_id,station:d.station||null,photos:d.photos,first_date:ds[0],last_date:ds[ds.length-1],day_count:ds.length,changed_count:changed});if(ins.error)throw ins.error;
  FS.draft=null;FS.start=fsMonday(ds[0]);toast(`Saved ${ds.length} day${ds.length===1?'':'s'} ✓ — the work computer will print it`);renderFuelShrink()}
 catch(e){if(btn)btn.disabled=false;toast("Couldn't save: "+(e.message||e))}}

/* ---------- printing and Excel ---------- */
function fsPrintDoc(storeId,station,sheet){const name=fsStoreName(storeId);
 return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Gasoline Shrinkage Control Log - ${esc(name)}</title><style>
 @page{size:letter landscape;margin:8mm}body{font-family:Arial,Helvetica,sans-serif;margin:0;color:#000}
 h1{text-align:center;font-size:16px;margin:0 0 6px}h1 u{display:inline-block;min-width:120px}
 table{border-collapse:collapse;width:100%;font-size:10.5px}th,td{border:1px solid #000;padding:1.5px 4px;text-align:right;white-space:nowrap}
 th{text-align:center;background:#eee}td.l{text-align:left}tr.tot td{font-weight:bold;background:#f2f2f2}tr.wk td{border-top:2px solid #000}
 .neg{color:#000}.ft{font-size:9px;margin-top:4px;text-align:right}</style></head><body>
 <h1>Gasoline Shrinkage Control Log - Station # <u>${esc(station||'')}</u> &nbsp; <span style="font-weight:normal;font-size:12px">(${esc(name)})</span></h1>
 ${fsSheetTable(sheet).replace(/<tr><td class="l">(\d+)<\/td>/g,'<tr class="wk"><td class="l">$1</td>')}
 <div class="ft">Printed by StoreOps ${esc(new Date().toLocaleString('en-CA'))}</div></body></html>`}
function fsPrintHtml(html){return new Promise(res=>{const f=document.createElement('iframe');f.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';f.setAttribute('aria-hidden','true');
 f.onload=()=>{try{f.contentWindow.focus();f.contentWindow.print()}catch(e){console.warn('print',e)}setTimeout(res,2000);setTimeout(()=>f.remove(),60000)};f.srcdoc=html;document.body.appendChild(f);window._fsLastPrint=html;(window._fsPrints=window._fsPrints||[]).push(html)})}
function fsPrint(){fsPrintHtml(fsPrintDoc(FS.storeId,FS.station,fsBuildSheet(FS.days,FS.start)))}
function fsExcel(){if(typeof XLSX==='undefined')return toast('Excel library did not load. Refresh while online.');
 const sheet=fsBuildSheet(FS.days,FS.start),aoa=[[],[null,null,null,null,'Gasoline Shrinkage Control Log - Station #',null,null,FS.station||''],[],['Week #','Day','Date',...FS_FUELS.flatMap(([,F])=>['Deliveries',F+' Sales',F+' Shrink','% of Sls'])]];
 const pct=(s,v)=>v>0?{t:'n',v:s/v,z:'0.00%'}:null;
 for(const w of sheet){w.rows.forEach((r,i)=>aoa.push([i===0?w.week:null,r.day,r.date,...FS_FUELS.flatMap(([f])=>[...FS_PARTS.map(p=>r.vals?fsNum(r.vals[f+'_'+p]):null),null])]));
  for(const [l,t] of [['Total',w.total],['YTD Total',w.ytd]])aoa.push([null,null,l,...FS_FUELS.flatMap(([f])=>[...FS_PARTS.map(p=>t[f+'_'+p]),pct(t[f+'_shrink'],t[f+'_sales'])])])}
 const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!cols']=[7,5,11,...Array(12).fill(11)].map(wch=>({wch}));
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Shrink log');
 XLSX.writeFile(wb,`Fuel shrink log ${fsStoreName(FS.storeId)} ${FS.start}.xlsx`)}

/* ---------- the work computer: print new uploads automatically ---------- */
function fsAutoStores(){try{const v=JSON.parse(localStorage.getItem(FS_PRINT_KEY)||'[]');return Array.isArray(v)?v:[]}catch(e){return []}}
function fsDrawPrinterCard(){const el=$('fsPrinterCard');if(!el)return;const on=new Set(fsAutoStores());const mine=isMgr()?stores:stores.filter(s=>s.id===profile.store_id);
 el.innerHTML=`<div class="section-title">🖨 Work computer printing</div>
 <div class="smalltext">Turn this on <b>only on the computer next to the printer</b>. While StoreOps is open on it, every new upload prints once, by itself.</div>
 <div class="toolbar" style="margin-top:8px">${mine.map(s=>`<label><input type="checkbox" data-fs-auto="${s.id}" ${on.has(s.id)?'checked':''} onchange="fsToggleAuto('${s.id}',this.checked)"> Print ${esc(s.name)} sheets on this computer</label>`).join('')}</div>
 <details style="margin-top:6px"><summary class="smalltext">Set up the work computer (one time)</summary><div class="smalltext" style="margin-top:6px">
 1. Make the HP LaserJet the <b>default printer</b> in Windows (Settings → Printers).<br>
 2. Right-click the Chrome shortcut → Properties. At the end of <b>Target</b>, add a space and <code>--kiosk-printing</code>. Close Chrome fully and open it from that shortcut. Chrome then prints straight to the default printer without the print window.<br>
 3. Open StoreOps, sign in, tick the box above, and leave the StoreOps tab open (the computer can lock, but not sleep).</div></details>`}
function fsToggleAuto(sid,on){const s=new Set(fsAutoStores());on?s.add(sid):s.delete(sid);localStorage.setItem(FS_PRINT_KEY,JSON.stringify([...s]));toast(on?'This computer will print new sheets':'Automatic printing off');if(on)fsPoll()}
async function fsPoll(){if(!profile||FS._polling)return;const sids=fsAutoStores();if(!sids.length)return;FS._polling=true;
 try{const since=new Date(Date.now()-3*864e5).toISOString();
  const r=await client.from('fuel_shrink_uploads').select('id,store_id,station,first_date').is('printed_at',null).in('store_id',sids).gte('created_at',since).order('created_at');
  for(const u of r.data||[]){// claim it first so two computers never print the same sheet
   const c=await client.from('fuel_shrink_uploads').update({printed_at:new Date().toISOString()}).eq('id',u.id).is('printed_at',null).select('id');if(!(c.data||[]).length)continue;
   const start=fsMonday(u.first_date||dateISO());const d=await client.from('fuel_shrink_days').select('*').eq('store_id',u.store_id).gte('log_date',start.slice(0,4)+'-01-01').lte('log_date',fsAdd(start,FS_WEEKS*7-1));
   const station=u.station||(await client.from('fuel_shrink_uploads').select('station').eq('store_id',u.store_id).not('station','is',null).order('created_at',{ascending:false}).limit(1)).data?.[0]?.station||'';
   await fsPrintHtml(fsPrintDoc(u.store_id,station,fsBuildSheet(new Map((d.data||[]).map(x=>[x.log_date,x])),start)));
   if(page==='fuelshrink'&&FS.storeId===u.store_id){FS.uploads.forEach(x=>{if(x.id===u.id)x.printed_at=new Date().toISOString()});fsDrawUploads()}}}
 catch(e){console.warn('fuel shrink auto print',e)}finally{FS._polling=false}}
setInterval(fsPoll,60000);setTimeout(fsPoll,8000);

Object.assign(window,{FS,renderFuelShrink,fsPickStore,fsSetStart,fsShift,fsPrint,fsExcel,fsAddPhotos,fsRead,fsSet,fsAddRow,fsDelRow,fsCancel,fsSave,fsOpenUpload,fsReprint,fsToggleAuto,fsPoll,fsBuildSheet,fsWeekNo,fsMonday,fsPrintDoc,leadNav});
