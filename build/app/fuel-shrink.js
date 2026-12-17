/* StoreOps v69 – Fuel Shrink Log (Gasoline Shrinkage Control Log), both stores.
   Staff photograph the handwritten weekly sheet. Claude reads the day rows once (paperwork-read step 'shrink', Sonnet).
   Staff check the numbers and save. Saved days go in fuel_shrink_days, the upload in fuel_shrink_uploads.
   The app works out the weekly totals, YTD totals and % of sales, and the work computer prints the updated sheet:
   it keeps StoreOps open with "print automatically" turned on, and prints each new upload once.
   Chrome started with --kiosk-printing prints without the print window.
   The sheet follows the owner's yearly workbook: ISO weeks, one tab per 4 weeks (Weeks 1-4 … Weeks 49-52, Week 53),
   YTD from week 1. ⬇ Excel fills that workbook (templates/fuel-shrink-template.xlsx, made by tools/make_shrink_template.py)
   for the whole year; the owner can import past weeks from a filled-in copy.
   Table and photos: migration v44zz_fuel_shrink (photos in the storeops-paperwork bucket under <store>/shrink/). */
const FS={storeId:null,draft:null,uploads:[],days:new Map(),start:null,block:null,station:'',busy:false,imp:null};
const FS_FUELS=[['rul','RUL'],['pul','PUL'],['dsl','DSL']],FS_PARTS=['delivery','sales','shrink'];
const FS_COLS=FS_FUELS.flatMap(([f])=>FS_PARTS.map(p=>f+'_'+p));
const FS_PRINT_KEY='storeops_fs_autoprint',FS_TEMPLATE='./templates/fuel-shrink-template.xlsx';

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
const fsPct=(shrink,sales)=>sales>0?(shrink/sales*100).toFixed(2):'';// the workbook shows (shrink ÷ sales) × 100 with 2 decimals
const fsDateLabel=s=>{const d=fsD(s);return String(d.getUTCDate()).padStart(2,'0')+'-'+d.toLocaleString('en-CA',{month:'short',timeZone:'UTC'}).replace('.','')+'-'+String(d.getUTCFullYear()).slice(2)};
const fsDay=s=>'MTWTFSS'[(fsD(s).getUTCDay()+6)%7];
const fsStoreName=id=>stores.find(s=>s.id===id)?.name||'';
const fsIsoYear=s=>fsD(fsAdd(s,3-((fsD(s).getUTCDay()+6)%7))).getUTCFullYear();
const fsWeek1=y=>fsMonday(y+'-01-04');
/* The workbook tab a date falls on: Weeks 1-4, 5-8 … 49-52, or Week 53. */
function fsBlock(s){const year=fsIsoYear(s),w=fsWeekNo(s),first=w>=53?53:Math.floor((w-1)/4)*4+1;
 return {year,first,weeks:first===53?1:4,start:fsAdd(fsWeek1(year),(first-1)*7),label:first===53?'Week 53':`Weeks ${first}-${first+3}`}}
const fsBlockEnd=b=>fsAdd(b.start,b.weeks*7-1);
const fsSerial=s=>Math.round((fsD(s)-Date.UTC(1899,11,30,12))/864e5);// Excel date number

/* The sheet: weeks from a Monday, each with 7 day rows, a Total row and a YTD Total row (from week 1, like the workbook). */
function fsBuildSheet(days,start,weeks=4){const out=[];
 const sum=(from,to)=>{const t=Object.fromEntries(FS_COLS.map(c=>[c,0]));for(const [d,r] of days)if(d>=from&&d<=to)for(const c of FS_COLS)t[c]+=+(r[c]||0);return t};
 for(let w=0;w<weeks;w++){const ws=fsAdd(start,w*7),we=fsAdd(ws,6);
  const rows=[...Array(7)].map((_,i)=>{const d=fsAdd(ws,i);return {date:d,day:fsDay(d),vals:days.get(d)||null}});
  out.push({week:fsWeekNo(ws),ws,we,rows,total:sum(ws,we),ytd:sum(fsWeek1(fsIsoYear(ws)),we)})}
 return out}

/* ---------- loading ---------- */
async function fsLoad(){const sid=FS.storeId;
 const up=await client.from('fuel_shrink_uploads').select('*').eq('store_id',sid).order('created_at',{ascending:false}).limit(20);if(up.error)throw up.error;
 if(sid!==FS.storeId)return;// the store was changed while loading
 FS.uploads=up.data||[];FS.station=FS.uploads.find(u=>u.station)?.station||'';
 if(!FS.start){const last=FS.uploads[0];FS.block=fsBlock(last?.last_date||dateISO());FS.start=FS.block.start}
 await fsLoadDays(sid,fsWeek1(FS.block.year),fsBlockEnd(FS.block))}
async function fsLoadDays(sid,from,to){const r=await client.from('fuel_shrink_days').select('*').eq('store_id',sid).gte('log_date',from).lte('log_date',to).order('log_date');if(r.error)throw r.error;
 if(sid!==FS.storeId)return;
 FS.days=new Map((r.data||[]).map(x=>[x.log_date,x]))}

/* ---------- page ---------- */
async function renderFuelShrink(){const c=$('content'),mgr=isMgr(),token=FS.token=(FS.token||0)+1;// a newer render (e.g. store changed while loading) wins
 if(!FS.storeId||!mgr)FS.storeId=mgr?(selectedStoreId&&selectedStoreId!=='ALL'?selectedStoreId:stores[0]?.id):profile.store_id;
 if(!FS.storeId){c.innerHTML='<div class="empty">No store set for your account.</div>';return}
 const storePick=mgr?`<select id="fsStore" onchange="fsPickStore(this.value)">${stores.map(s=>`<option value="${s.id}" ${s.id===FS.storeId?'selected':''}>${esc(s.name)}</option>`).join('')}</select>`:'';
 c.innerHTML=`<div class="page-title"><div><h1>⛽ Fuel Shrink Log</h1><div class="muted">Take a photo of the Gasoline Shrinkage Control Log each week. The app reads it, adds up the totals and the work computer prints the updated sheet.</div></div><div class="row">${storePick}</div></div>
 <div class="card" id="fsUploadCard"></div>
 <div class="card" style="margin-top:16px"><div class="row between"><div class="section-title" style="margin:0" id="fsSheetTitle">Sheet</div><div class="row"><button class="btn small" aria-label="Earlier weeks" onclick="fsShift(-1)">‹</button><input type="date" id="fsStart" aria-label="Sheet starts" value="${FS.start||''}" onchange="fsSetStart(this.value)"><button class="btn small" aria-label="Later weeks" onclick="fsShift(1)">›</button><button class="btn small" onclick="fsPrint()">🖨 Print</button><button class="btn small" onclick="fsExcel()">⬇ Excel</button></div></div><div id="fsSheet" class="table-wrap" style="margin-top:10px">Loading…</div></div>
 <div class="card" style="margin-top:16px"><div class="section-title">Recent uploads</div><div id="fsUploads">Loading…</div></div>
 <div class="card" style="margin-top:16px" id="fsPrinterCard"></div>${profile.role==='owner'?'<div class="card" style="margin-top:16px" id="fsImportCard"></div>':''}`;
 fsDrawUpload();fsDrawPrinterCard();fsDrawImport();
 try{await fsLoad()}catch(e){$('fsSheet').innerHTML=`<div class="smalltext">Couldn't load: ${esc(e.message||String(e))}</div>`;return}
 if(token!==FS.token)return;
 if($('fsStart'))$('fsStart').value=FS.start;
 fsDrawSheet();fsDrawUploads()}
function fsPickStore(v){FS.storeId=v;FS.start=null;FS.draft=null;FS.imp=null;renderFuelShrink()}
async function fsSetStart(v){if(!v)return;FS.block=fsBlock(v);FS.start=FS.block.start;if($('fsStart'))$('fsStart').value=FS.start;await fsLoadDays(FS.storeId,fsWeek1(FS.block.year),fsBlockEnd(FS.block));fsDrawSheet()}
function fsShift(n){const b=FS.block||fsBlock(dateISO());fsSetStart(n>0?fsAdd(fsBlockEnd(b),1):fsAdd(b.start,-1))}

function fsSheetTable(sheet){const head=`<tr><th>Week #</th><th>Day</th><th>Date</th>${FS_FUELS.map(([,F])=>`<th>Deliveries</th><th>${F} Sales</th><th>${F} Shrink</th><th>% of Sls</th>`).join('')}</tr>`;
 const cell=v=>`<td class="${v<0?'neg':''}">${fsFmt(v)}</td>`;
 const body=sheet.map(w=>w.rows.map((r,i)=>`<tr><td class="l">${i===0?w.week:''}</td><td>${r.day}</td><td class="l">${fsDateLabel(r.date)}</td>${FS_FUELS.map(([f])=>FS_PARTS.map(p=>cell(r.vals?fsNum(r.vals[f+'_'+p]):null)).join('')+'<td></td>').join('')}</tr>`).join('')+
  [['Total',w.total],['YTD Total',w.ytd]].map(([l,t])=>`<tr class="tot"><td></td><td></td><td class="l">${l}</td>${FS_FUELS.map(([f])=>FS_PARTS.map(p=>cell(t[f+'_'+p])).join('')+`<td>${fsPct(t[f+'_shrink'],t[f+'_sales'])}</td>`).join('')}</tr>`).join('')).join('');
 return `<table class="fs-table"><thead>${head}</thead><tbody>${body}</tbody></table>`}
function fsDrawSheet(){const el=$('fsSheet');if(!el||!FS.block)return;const b=FS.block;if($('fsSheetTitle'))$('fsSheetTitle').textContent=`${b.label}, ${b.year}${FS.station?' · Station #'+FS.station:''}`;
 el.innerHTML=fsSheetTable(fsBuildSheet(FS.days,FS.start,b.weeks))+'<div class="smalltext" style="margin-top:6px">% of Sls = shrink ÷ sales × 100. YTD Total counts from week 1, using the days saved in StoreOps. ⬇ Excel fills in your yearly workbook with every saved day.</div>'}
function fsDrawUploads(){const el=$('fsUploads');if(!el)return;
 el.innerHTML=FS.uploads.length?FS.uploads.map(u=>`<div class="task"><div class="task-main"><b>${u.first_date?fsDateLabel(u.first_date)+' to '+fsDateLabel(u.last_date):'Upload'}</b> · ${u.day_count} day${u.day_count===1?'':'s'}${u.changed_count?` (${u.changed_count} changed)`:''}<div class="task-meta">${esc(u.uploaded_name||'staff')} · ${new Date(u.created_at).toLocaleString('en-CA')} · ${u.source==='excel'?'Imported from Excel':u.printed_at?'Printed '+new Date(u.printed_at).toLocaleString('en-CA'):'Waiting for the work computer to print'}</div></div><div class="row"><button class="btn small" onclick="fsOpenUpload('${u.id}')">View</button>${u.printed_at?`<button class="btn small" onclick="fsReprint('${u.id}')">Print again</button>`:''}</div></div>`).join(''):'<div class="empty">No uploads yet.</div>'}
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
  FS.draft=null;FS.start=null;toast(`Saved ${ds.length} day${ds.length===1?'':'s'} ✓ — the work computer will print it`);renderFuelShrink()}
 catch(e){if(btn)btn.disabled=false;toast("Couldn't save: "+(e.message||e))}}

/* ---------- printing and Excel ---------- */
/* The printout is drawn from the workbook's own layout (templates/fuel-shrink-layout.json, made from the owner's file by
   tools/make_shrink_template.py): the same column widths, row heights, Arial sizes, borders, slashed % boxes, dotted cells,
   margins, centring and footer as printing the tab from Excel — with the numbers Excel would show (General, d-mmm-yy, 0.00, #DIV/0!). */
const FS_LAYOUT_URL='./templates/fuel-shrink-layout.json';let FS_LAYOUT=null;
async function fsLayout(){if(!FS_LAYOUT){const r=await fetch(FS_LAYOUT_URL);if(!r.ok)throw new Error('The print layout did not load. Refresh while online.');FS_LAYOUT=await r.json()}return FS_LAYOUT}
const FS_STATIONS={'Kincardine':'1053','Port Elgin':'1083'};// used until a photo or import gives the station
const fsStation=(storeId,station)=>station||FS_STATIONS[fsStoreName(storeId)]||'';
const fsXlNum=v=>{if(v==null)return '';const r=Math.round(v*10)/10;return String(r)};// Excel "General"
const fsXlDate=s=>{const d=fsD(s);return d.getUTCDate()+'-'+d.toLocaleString('en-CA',{month:'short',timeZone:'UTC'}).replace('.','')+'-'+String(d.getUTCFullYear()).slice(2)};// d-mmm-yy
const fsXlPct=(shrink,sales)=>sales?(shrink/sales*100).toFixed(2):'#DIV/0!';// =(Shrink/Sales)*100, 0.00
/* What each cell shows on one tab: A1 title (from the layout), J1 station, and per week: week #, dates, days, totals, YTD. */
function fsTabValues(sheet,station){const v={J1:station};const parts=[['D','E','F','G','rul'],['H','I','J','K','pul'],['L','M','N','O','dsl']];
 sheet.forEach((w,b)=>{const r0=5+9*b;v['A'+r0]=String(w.week);
  w.rows.forEach((r,i)=>{v['C'+(r0+i)]=fsXlDate(r.date);if(r.vals)for(const [d,s,k,,f] of parts){v[d+(r0+i)]=fsXlNum(fsNum(r.vals[f+'_delivery']));v[s+(r0+i)]=fsXlNum(fsNum(r.vals[f+'_sales']));v[k+(r0+i)]=fsXlNum(fsNum(r.vals[f+'_shrink']))}});
  [[r0+7,w.total],[r0+8,w.ytd]].forEach(([row,t])=>{for(const [d,s,k,p,f] of parts){v[d+row]=fsXlNum(t[f+'_delivery']);v[s+row]=fsXlNum(t[f+'_sales']);v[k+row]=fsXlNum(t[f+'_shrink']);v[p+row]=fsXlPct(t[f+'_shrink'],t[f+'_sales'])}})});
 return v}
function fsPrintDoc(L,storeId,station,sheet,block){
 const rows=block.weeks===1?13:40,cols='ABCDEFGHIJKLMNO'.split(''),vals=fsTabValues(sheet,fsStation(storeId,station));
 const px=w=>Math.trunc(((256*w+Math.trunc(128/7))/256)*7);// Excel column width → pixels (Arial 10)
 const span={},hidden=new Set();for(const m of L.merges){const [a,z]=m.split(':'),[,c1,r1]=a.match(/([A-Z]+)(\d+)/),[,c2,r2]=z.match(/([A-Z]+)(\d+)/);if(+r1>rows)continue;
  span[a]={rs:+r2-+r1+1,cs:cols.indexOf(c2)-cols.indexOf(c1)+1};for(let r=+r1;r<=+r2;r++)for(let c=cols.indexOf(c1);c<=cols.indexOf(c2);c++)if(r!==+r1||c!==cols.indexOf(c1))hidden.add(cols[c]+r)}
 const bd=n=>n===2?'2.25pt double #000':n?(n===3?'1.5pt':'0.75pt')+' solid #000':'none';
 const cell=ref=>{const s=L.cells[ref]||[10,0,'',0,0,0,0,0,'','General',''];let [sz,b,al,l,r,t,bo,dg,fill,,txt]=s;
  // a merged box takes its right/bottom border from its last cell, like Excel
  const sp=span[ref];if(sp){const [,c,rw]=ref.match(/([A-Z]+)(\d+)/);const last=L.cells[cols[cols.indexOf(c)+sp.cs-1]+(+rw+sp.rs-1)];if(last){r=r||last[4];bo=bo||last[6]}}
  const val=vals[ref]!=null?vals[ref]:txt;const num=val!==''&&!isNaN(+val);
  const cls=dg?' class="dg"':fill==='gray'?' class="gy"':'';
  return `<td${sp?` rowspan="${sp.rs}" colspan="${sp.cs}"`:''}${cls} style="font-size:${sz}pt;${b?'font-weight:bold;':''}text-align:${al||(num?'right':'left')};border-left:${bd(l)};border-right:${bd(r)};border-top:${bd(t)};border-bottom:${bd(bo)}">${esc(val)}</td>`};
 let body='';for(let r=1;r<=rows;r++){body+=`<tr style="height:${L.rows[r-1]}pt">`+cols.filter(c=>!hidden.has(c+r)).map(c=>cell(c+r)).join('')+'</tr>'}
 const m=L.margins,W=11-m.left-m.right,H=8.5-m.top-m.bottom;
 return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(L.title)} ${esc(fsStation(storeId,station))} - ${esc(block.label)}</title><style>
 @page{size:11in 8.5in;margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
 html,body{margin:0;padding:0}body{font-family:Arial,Helvetica,sans-serif;color:#000}
 .page{position:relative;width:11in;height:8.5in;overflow:hidden}
 .area{position:absolute;left:${m.left}in;top:${m.top}in;width:${W}in;height:${H}in;display:flex;align-items:center;justify-content:center}
 table{border-collapse:collapse;table-layout:fixed}td{padding:0 1.5pt;white-space:nowrap;overflow:hidden;vertical-align:bottom;line-height:1.1}
 .ft{position:absolute;left:0;right:0;bottom:${m.footer}in;text-align:center;font-size:10pt}
 td.dg{background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none' viewBox='0 0 10 10'%3E%3Cline x1='0' y1='10' x2='10' y2='0' stroke='black' stroke-width='0.75' vector-effect='non-scaling-stroke'/%3E%3C/svg%3E") 0 0/100% 100% no-repeat}
 td.gy{background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='4' height='4'%3E%3Crect width='1' height='1' fill='black'/%3E%3C/svg%3E") 0 0/3pt 3pt}</style></head><body><div class="page"><div class="area">
 <table><colgroup>${L.cols.map(w=>`<col style="width:${px(w)*0.75}pt">`).join('')}</colgroup>${body}</table></div><div class="ft">${esc(L.footer)}</div></div></body></html>`}
function fsPrintHtml(html){return new Promise(res=>{const f=document.createElement('iframe');f.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';f.setAttribute('aria-hidden','true');
 f.onload=()=>{try{f.contentWindow.focus();f.contentWindow.print()}catch(e){console.warn('print',e)}setTimeout(res,2000);setTimeout(()=>f.remove(),60000)};f.srcdoc=html;document.body.appendChild(f);window._fsLastPrint=html;(window._fsPrints=window._fsPrints||[]).push(html)})}
async function fsPrint(){try{fsPrintHtml(fsPrintDoc(await fsLayout(),FS.storeId,FS.station,fsBuildSheet(FS.days,FS.start,FS.block.weeks),FS.block))}catch(e){toast(e.message||String(e))}}
/* Fill the yearly workbook. Day cells D–F, H–J, L–N of each tab; rows 5, 14, 23, 32 start the tab's 4 weeks.
   'Weeks 1-4'!C5 (Monday of week 1) and J1 (station #) set the year and station; every other date and total is a formula,
   and the template tells Excel to recalculate when it opens. */
const FS_XCOLS=['D','E','F','H','I','J','L','M','N'];
async function fsFillTemplate(year,station,days){await payScript('./vendor/fflate.min.js','fflate');
 const res=await fetch(FS_TEMPLATE);if(!res.ok)throw new Error('The Excel template did not load. Refresh while online.');
 const z=fflate.unzipSync(new Uint8Array(await res.arrayBuffer())),dec=new TextDecoder(),enc=new TextEncoder();
 const wbx=dec.decode(z['xl/workbook.xml']),rels=dec.decode(z['xl/_rels/workbook.xml.rels']);
 const fileOf=id=>'xl/'+(rels.match(new RegExp(`<Relationship [^>]*Id="${id}"[^>]*>`))[0].match(/Target="([^"]+)"/)[1]);
 const tabs=[...wbx.matchAll(/<sheet name="([^"]+)"[^>]*r:id="(rId\d+)"/g)].map(m=>({name:m[1],file:fileOf(m[2]),first:+(m[1].match(/\d+/)||[0])[0]}));
 const set=(x,ref,v)=>x.replace(new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`),(m,a)=>{a=a.replace(/ t="\w+"/,'');
  return typeof v==='number'?`<c r="${ref}"${a}><v>${v}</v></c>`:`<c r="${ref}"${a} t="inlineStr"><is><t>${esc(v)}</t></is></c>`});
 const w1=fsWeek1(year);
 for(const t of tabs){if(!t.first||!z[t.file])continue;let x=dec.decode(z[t.file]);
  if(t.first===1){x=set(x,'C5',fsSerial(w1));if(station)x=set(x,'J1',/^\d+$/.test(station)?+station:station)}
  for(let b=0;b<(t.first===53?1:4);b++)for(let i=0;i<7;i++){const d=fsAdd(w1,((t.first-1+b)*7)+i),r=days.get(d);if(!r)continue;
   FS_COLS.forEach((c,k)=>{const v=fsNum(r[c]);if(v!=null)x=set(x,FS_XCOLS[k]+(5+9*b+i),v)})}
  z[t.file]=enc.encode(x)}
 return fflate.zipSync(z)}
async function fsExcel(){const b=FS.block;if(!b)return;
 try{const r=await client.from('fuel_shrink_days').select('*').eq('store_id',FS.storeId).gte('log_date',fsWeek1(b.year)).lt('log_date',fsWeek1(b.year+1)).order('log_date');if(r.error)throw r.error;
  const out=await fsFillTemplate(b.year,fsStation(FS.storeId,FS.station),new Map((r.data||[]).map(x=>[x.log_date,x])));
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([out],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  a.download=`Gasoline Shrinkage Control Log - ${fsStoreName(FS.storeId)} - ${b.year}.xlsx`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
 catch(e){toast("Couldn't make the Excel file: "+(e.message||e))}}

/* ---------- owner: bring in past weeks from a filled-in workbook ---------- */
function fsDrawImport(){const el=$('fsImportCard');if(!el)return;const m=FS.imp;
 el.innerHTML=`<div class="section-title">Bring in past weeks from Excel</div><div class="smalltext">Choose your filled-in Gasoline Shrinkage Control Log (.xlsx) so the YTD totals are right. Days already in StoreOps are kept as they are.</div>
 <div class="toolbar" style="margin-top:8px"><input type="file" id="fsImpFile" accept=".xlsx" onchange="fsImportPick(this)"></div>
 ${m?`<div class="notice" style="margin-top:8px">${m.days.length?`Found <b>${m.days.length}</b> days (${fsDateLabel(m.days[0].date)} to ${fsDateLabel(m.days[m.days.length-1].date)})${m.station?`, station #${esc(m.station)}`:''}. <b>${m.fresh.length}</b> are new for ${esc(fsStoreName(FS.storeId))}${m.days.length-m.fresh.length?`; ${m.days.length-m.fresh.length} already saved will be kept`:''}.`:'No filled-in days found in that file.'}</div>
 ${m.fresh.length?`<div class="toolbar"><button class="btn primary" id="fsImpGo" onclick="fsImportSave()">Import ${m.fresh.length} days into ${esc(fsStoreName(FS.storeId))}</button><button class="btn" onclick="FS.imp=null;fsDrawImport()">Cancel</button></div>`:''}`:''}`}
function fsParseWorkbook(wb){const first=wb.Sheets['Weeks 1-4'];if(!first)throw new Error('This is not the shrinkage log workbook (no "Weeks 1-4" tab).');
 const c5=first.C5?.v;if(typeof c5!=='number')throw new Error('Could not find the first date (Weeks 1-4, cell C5).');
 const w1=fsMonday(fsAdd('1899-12-30',Math.round(c5))),year=fsIsoYear(fsAdd(w1,3)),station=first.J1?.v!=null?String(first.J1.v).trim():'',days=[];
 for(const name of wb.SheetNames){const fw=+(name.match(/^Weeks? (\d+)/)||[])[1];if(!fw)continue;const ws=wb.Sheets[name];
  for(let b=0;b<(fw===53?1:4);b++)for(let i=0;i<7;i++){const row=5+9*b+i,vals=FS_XCOLS.map(col=>{const c=ws[col+row];return c&&typeof c.v==='number'?c.v:null});
   if(vals.every(v=>v==null))continue;days.push({date:fsAdd(w1,(fw-1+b)*7+i),...Object.fromEntries(FS_COLS.map((c,k)=>[c,vals[k]]))})}}
 days.sort((a,b)=>a.date.localeCompare(b.date));return {year,station,days}}
async function fsImportPick(input){const f=input.files?.[0];if(!f)return;
 try{if(typeof XLSX==='undefined')throw new Error('Excel library did not load. Refresh while online.');
  const m=fsParseWorkbook(XLSX.read(await f.arrayBuffer(),{type:'array'}));const today=dateISO();m.days=m.days.filter(d=>d.date<=today);
  const have=new Set();if(m.days.length){const r=await client.from('fuel_shrink_days').select('log_date').eq('store_id',FS.storeId).gte('log_date',m.days[0].date).lte('log_date',m.days[m.days.length-1].date);if(r.error)throw r.error;(r.data||[]).forEach(x=>have.add(x.log_date))}
  m.fresh=m.days.filter(d=>!have.has(d.date));FS.imp=m;fsDrawImport()}
 catch(e){toast(e.message||String(e))}}
async function fsImportSave(){const m=FS.imp;if(!m?.fresh.length)return;const btn=$('fsImpGo');if(btn)btn.disabled=true;
 try{const sid=FS.storeId;for(let i=0;i<m.fresh.length;i+=200){const r=await client.from('fuel_shrink_days').insert(m.fresh.slice(i,i+200).map(d=>({store_id:sid,log_date:d.date,...Object.fromEntries(FS_COLS.map(c=>[c,d[c]]))})));if(r.error)throw r.error}
  const ds=m.fresh.map(d=>d.date);const r=await client.from('fuel_shrink_uploads').insert({store_id:sid,source:'excel',station:m.station||null,first_date:ds[0],last_date:ds[ds.length-1],day_count:ds.length});if(r.error)throw r.error;
  toast(`Imported ${ds.length} days ✓`);FS.imp=null;renderFuelShrink()}
 catch(e){if(btn)btn.disabled=false;toast("Couldn't import: "+(e.message||e))}}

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
  const r=await client.from('fuel_shrink_uploads').select('id,store_id,station,first_date,last_date').is('printed_at',null).in('store_id',sids).gte('created_at',since).order('created_at');
  for(const u of r.data||[]){// claim it first so two computers never print the same sheet
   const c=await client.from('fuel_shrink_uploads').update({printed_at:new Date().toISOString()}).eq('id',u.id).is('printed_at',null).select('id');if(!(c.data||[]).length)continue;
   const blocks=[fsBlock(u.first_date||dateISO())];const lb=fsBlock(u.last_date||u.first_date||dateISO());if(lb.start!==blocks[0].start)blocks.push(lb);// an upload across two tabs prints both
   const station=u.station||(await client.from('fuel_shrink_uploads').select('station').eq('store_id',u.store_id).not('station','is',null).order('created_at',{ascending:false}).limit(1)).data?.[0]?.station||'';
   for(const bk of blocks){const d=await client.from('fuel_shrink_days').select('*').eq('store_id',u.store_id).gte('log_date',fsWeek1(bk.year)).lte('log_date',fsBlockEnd(bk));
    await fsPrintHtml(fsPrintDoc(await fsLayout(),u.store_id,station,fsBuildSheet(new Map((d.data||[]).map(x=>[x.log_date,x])),bk.start,bk.weeks),bk))}
   if(page==='fuelshrink'&&FS.storeId===u.store_id){FS.uploads.forEach(x=>{if(x.id===u.id)x.printed_at=new Date().toISOString()});fsDrawUploads()}}}
 catch(e){console.warn('fuel shrink auto print',e)}finally{FS._polling=false}}
setInterval(fsPoll,60000);setTimeout(fsPoll,8000);

Object.assign(window,{fsImportPick,fsImportSave,fsParseWorkbook,fsFillTemplate,fsBlock,FS,renderFuelShrink,fsPickStore,fsSetStart,fsShift,fsPrint,fsExcel,fsAddPhotos,fsRead,fsSet,fsAddRow,fsDelRow,fsCancel,fsSave,fsOpenUpload,fsReprint,fsToggleAuto,fsPoll,fsBuildSheet,fsWeekNo,fsMonday,fsPrintDoc,fsLayout,fsTabValues,leadNav});
