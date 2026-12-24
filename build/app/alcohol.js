/* StoreOps v44: alcohol inventory & ordering.
   Per-store catalogue, UPC scan counts, Bulloch Sales Mix import, Beer Store / LCBO receiving, suggested orders + CSV.
   All stock changes are append-only events in Supabase; counts and imports go through database functions. */
const ALC={products:[],events:[],imports:[],salesLines:[],aliases:[],loadedFor:null,filter:'all',busy:false};
const AP=()=>window.AlcoholParsers;
const alcN=v=>Number.isFinite(Number(v))?Number(v):0;
const alcQ=v=>Math.round(v*100)/100;
const alcOwner=()=>profile?.role==='owner';
const alcStoreId=()=>(alcOwner()||isLead())?(selectedStoreId&&selectedStoreId!=='ALL'?selectedStoreId:null):profile?.store_id;
const alcStoreName=id=>stores.find(s=>s.id===(id||alcStoreId()))?.name||'';
const alcUpc=v=>String(v||'').replace(/\D/g,'').replace(/^0+/,'');
const alcSupplierLabel={beer_store:'Beer Store',lcbo:'LCBO',other:'Other / direct'};
const alcDay=86400000;
const alcProd=id=>ALC.products.find(p=>p.id===id);
const alcUnits=p=>Math.max(1,alcN(p?.retail_units_per_pack)||1);
const alcParentOf=p=>p&&p.parent_product_id?alcProd(p.parent_product_id):null;
// A single that is sold out of a 12/6-pack resolves to that pack; ppu scales so one single = 1/12 of the pack.
function alcResolve(pid,ppu){const p=alcProd(pid),par=alcParentOf(p);if(!par)return {pid,ppu};return {pid:par.id,ppu:Math.round(ppu*alcUnits(p)/alcUnits(par)*1e6)/1e6,from:p}}
const alcPpuLabel=(ppu)=>ppu<1?` (each sold = 1/${Math.round(1/ppu)} pack)`:'';
function alcStockText(p,stock){const u=alcUnits(p);if(u<=1)return String(stock);const whole=Math.floor(stock+1e-9),singles=Math.round((stock-whole)*u);return `${whole} pk${singles?` + ${singles} single${singles>1?'s':''}`:''}`}
const alcDays=(a,b)=>Math.round((Date.parse(b+'T12:00:00Z')-Date.parse(a+'T12:00:00Z'))/alcDay)+1;

async function alcRowsAll(table,build){const out=[];for(let n=0;;n+=1000){const {data,error}=await build(client.from(table).select('*')).range(n,n+999);if(error)throw error;out.push(...data);if(data.length<1000)return out}}
async function loadAlcohol(force){
 const sid=alcStoreId();if(!sid)return;
 if(!force&&ALC.loadedFor===sid)return drawAlcohol();
 try{
  const [p,e,i,s,a]=await Promise.all([
   alcRowsAll('alcohol_products',q=>q.eq('store_id',sid).order('name')),
   alcRowsAll('alcohol_stock_events',q=>q.eq('store_id',sid).order('created_at')),
   alcRowsAll('alcohol_imports',q=>q.eq('store_id',sid).order('created_at',{ascending:false})),
   alcRowsAll('alcohol_sales_lines',q=>q.eq('store_id',sid).order('import_id')),
   alcRowsAll('alcohol_product_aliases',q=>q.eq('store_id',sid).order('alias_key'))]);
  Object.assign(ALC,{products:p,events:e,imports:i,salesLines:s,aliases:a,loadedFor:sid});
  if(ALC.fixedOk===undefined){if(p.length)ALC.fixedOk='target_packs' in p[0];else{const r=await client.from('alcohol_products').select('target_packs').limit(1);ALC.fixedOk=!r.error}}  // v44zk column present?
 }catch(err){$('alcoholBody').innerHTML=`<div class="card">Alcohol module unavailable: ${esc(err.message)}. The v44 database update may not be installed yet.</div>`;return}
 drawAlcohol();
}

// ---------- Calculations ----------
function alcStock(id){let s=0,counted=false;for(const e of ALC.events)if(e.product_id===id){s+=alcN(e.quantity_packs);if((e.event_type==='opening'||e.event_type==='adjustment')&&!e.reason)counted=true}return {stock:alcQ(s),counted}}
function alcSalesBasis(){
 // Weekly sales from imported Bulloch reports: regular imports in the last 8 weeks (need >= 14 days of data), else latest history-only import.
 const today=dateISO(),cut=new Date(Date.now()-56*alcDay).toISOString().slice(0,10);
 const recent=ALC.imports.filter(i=>i.kind==='sales_mix'&&i.affects_stock&&i.period_end>=cut);
 const days=recent.reduce((s,i)=>s+alcDays(i.period_start,i.period_end),0);
 if(days>=14)return {imports:recent,days,label:`last ${days} days of imported sales`};
 // Not enough recent days yet: the longest report ending within 45 days of the newest one, plus any later reports that don't
 // overlap it. (Using only a 3-day stock report would show 0 sales for everything that didn't sell in those 3 days.)
 const all=ALC.imports.filter(i=>i.kind==='sales_mix'&&i.period_start&&i.period_end);
 if(all.length){const latest=all.map(i=>i.period_end).sort().at(-1),near=new Date(Date.parse(latest+'T12:00:00Z')-45*alcDay).toISOString().slice(0,10);
  const base=all.filter(i=>i.period_end>=near).sort((a,b)=>alcDays(b.period_start,b.period_end)-alcDays(a.period_start,a.period_end))[0];
  const use=[base];for(const i of all.filter(i=>i!==base&&i.period_start>base.period_end).sort((a,b)=>a.period_start.localeCompare(b.period_start)))if(!use.some(u=>u.period_start<=i.period_end&&u.period_end>=i.period_start))use.push(i);
  const d=use.reduce((s,i)=>s+alcDays(i.period_start,i.period_end),0);
  return {imports:use,days:d,label:use.length>1?`reports ${use[0].period_start} to ${use.at(-1).period_end}`:`report ${base.period_start} to ${base.period_end}`}}
 return {imports:[],days:0,label:'no sales imported yet'};
}
function alcPlan(p,basis,days){
 basis=basis||alcSalesBasis();
 let weekly=0,source='manual';
 if(!p.use_manual_sales&&basis.days>0){const ids=new Set(basis.imports.map(i=>i.id));const sold=ALC.salesLines.filter(l=>l.product_id===p.id&&ids.has(l.import_id)).reduce((s,l)=>s+alcN(l.packs),0);weekly=sold*7/basis.days;source='imported'}
 else weekly=alcN(p.weekly_sales_packs);
 const {stock,counted}=alcStock(p.id);
 // v44zk: a fixed on-hand target (packs) is the owner's minimum: the order fills up to it. If sales over the target weeks
 // (or the order's day override) call for more, the product is flagged so the owner can raise it.
 const fixed=alcFixed(p),weeks=days>0?days/7:alcN(p.target_weeks),salesTarget=weekly*weeks,target=fixed?fixed:salesTarget;
 const need=Math.max(0,target-stock),cases=counted?Math.ceil(alcQ(need)/p.supplier_packs_per_case):null;
 const raiseTo=fixed&&salesTarget>fixed+0.001?Math.ceil(alcQ(salesTarget)/p.supplier_packs_per_case)*p.supplier_packs_per_case:null;
 return {weekly:alcQ(weekly),source,stock,counted,target:alcQ(target),weeks,fixed:!!fixed,raiseTo,cases,cost:cases&&p.unit_cost?alcQ(cases*p.supplier_packs_per_case*p.unit_cost):null};
}

// ---------- Main screen ----------
function renderAlcohol(){
 const owner=alcOwner(),sid=alcStoreId();
 $('content').innerHTML=`<div class="page-title"><div><h1>${owner?'Alcohol Inventory & Ordering':'Alcohol Count & Receiving'}</h1><div class="muted">${esc(alcStoreName()||'Select one store')} · inventory is kept separately for each store</div></div></div><div id="alcoholBody"></div>`;
 if(!sid){$('alcoholBody').innerHTML='<div class="card">Select Kincardine or Port Elgin at the top of the page. Each store has its own alcohol stock and orders.</div>';return}
 if(ALC.loadedFor!==sid)$('alcoholBody').innerHTML='<div class="card">Loading alcohol inventory…</div>';
 loadAlcohol(ALC.loadedFor!==sid);
}
function drawAlcohol(){
 const body=$('alcoholBody');if(!body)return;const owner=alcOwner(),basis=alcSalesBasis();
 const active=ALC.products.filter(p=>p.active&&!p.parent_product_id),children=ALC.products.filter(p=>p.active&&p.parent_product_id);
 const plans=new Map(active.map(p=>[p.id,alcPlan(p,basis)]));
 const counted=active.filter(p=>plans.get(p.id).counted).length;
 const toOrder=active.filter(p=>plans.get(p.id).cases>0);
 const needsCount=active.filter(p=>!plans.get(p.id).counted&&plans.get(p.id).weekly>0).length;
 const f=ALC.filter;
 const rows=f==='singles'?children:active.filter(p=>{const pl=plans.get(p.id);return f==='all'||(f==='order'&&pl.cases>0)||(f==='uncounted'&&!pl.counted)||(f==='counted'&&pl.counted)||(f==='fixed'&&pl.fixed)||(f==='raise'&&pl.raiseTo)||(f===p.supplier)});
 const lastSales=ALC.imports.find(i=>i.kind==='sales_mix');
 body.innerHTML=`
 <div class="card"><div class="toolbar" style="flex-wrap:wrap;gap:8px">
  <button class="btn primary" onclick="alcStartScan('count')">📷 Scan &amp; count</button>
  <button class="btn" onclick="alcDeliveryStart()">🚚 Receive delivery</button>
  ${owner?'<button class="btn" onclick="alcSalesImportStart()">📄 Import Bulloch sales PDF</button><button class="btn" onclick="alcStartScan(\'move\')">⇄ Transfer / 🗑 damaged</button><button class="btn" onclick="alcExportOrder()">⬇ Order CSV</button><button class="btn" onclick="alcProductModal()">+ Product</button><button class="btn" onclick="alcPriceListStart()">Import price list</button><button class="btn" onclick="alcHistoryModal()">History</button>':''}
  ${(owner||(typeof leadCan==='function'&&leadCan('invoices')))?'<button class="btn" onclick="ocOpen()">🔎 Order check</button>':''}
 </div>
 <div class="smalltext" style="margin-top:10px">${counted} of ${active.length} products counted${children.length?` · ${children.length} singles are sold out of packs`:''}${owner?` · ${toOrder.length} to order · sales basis: ${esc(basis.label)}${alcLastSales()?` · next sales report starts <b>${esc(alcNextDay(alcLastSales().period_end))}</b>`:''}${needsCount?` · <b>${needsCount} selling products still need an opening count</b>`:''}`:''}</div></div>
 ${!active.length?`<div class="card" style="margin-top:16px">${owner?'No products yet. Use <b>Import price list</b> to load the Canadian Tire Beer &amp; Wine "Full Product List" (LCBO #, UPC, Pack/Case, cost) for this store.':'No products have been set up for this store yet. Ask the owner.'}</div>`:`
 <div class="card" style="margin-top:16px">
 <div class="toolbar" style="flex-wrap:wrap;gap:8px"><input id="alcoholSearch" placeholder="Search name, UPC or LCBO #" oninput="alcFilterRows()" style="flex:1;min-width:180px">
  <select onchange="ALC.filter=this.value;drawAlcohol()">${[['all','All products'],['uncounted','Not counted yet'],['counted','Counted'],...(owner?[['order','Suggested to order'],...(ALC.fixedOk?[['fixed','📌 Minimum on hand'],['raise','⬆ Minimum looks too low']]:[]),['beer_store','Beer Store'],['lcbo','LCBO'],['other','Other / direct'],['singles','Singles sold from packs']]:[])].map(([v,l])=>`<option value="${v}" ${f===v?'selected':''}>${l}</option>`).join('')}</select></div>
 <div style="overflow-x:auto;margin-top:10px"><table class="table"><thead><tr><th>Product</th><th>Stock (packs)</th>${owner?'<th>Weekly sales</th><th>Target</th><th>Order (cases)</th>':''}<th></th></tr></thead><tbody>
 ${rows.slice(0,400).map(p=>{if(p.parent_product_id){const par=alcParentOf(p);return `<tr class="alcohol-row" data-search="${esc((p.name+' '+(p.upc||'')+' '+(p.supplier_code||'')).toLowerCase())}"><td><b>${esc(p.name)}</b><div class="smalltext">Sold out of <b>${esc(par?.name||'?')}</b> — counted, sold and ordered as that pack</div></td><td colspan="${owner?4:1}" class="muted">see pack</td><td>${owner?`<button class="btn small" onclick="alcProductModal('${p.id}')">Edit</button>`:''}</td></tr>`}
 const pl=plans.get(p.id);return `<tr class="alcohol-row" data-search="${esc((p.name+' '+(p.upc||'')+' '+(p.supplier_code||'')).toLowerCase())}">
  <td><b>${esc(p.name)}</b><div class="smalltext">${esc(alcSupplierLabel[p.supplier]||'')} ${esc(p.supplier_code||'')} · UPC ${esc(p.upc||'—')} · ${p.supplier_packs_per_case}/case${alcUnits(p)>1?` · ${alcUnits(p)} per pack`:''}</div></td>
  <td>${pl.counted?`${pl.stock<0?'⚠ ':''}${esc(alcStockText(p,pl.stock))}`:'<span class="muted">not counted</span>'}</td>
  ${owner?`<td>${pl.weekly}${pl.source==='manual'&&pl.weekly?' <span class="smalltext">(manual)</span>':''}</td><td>${pl.fixed?`<b>${esc(alcFixedText(p))}</b> <span class="badge">📌 minimum</span>${pl.raiseTo?alcRaiseHtml(p,pl):''}`:`${pl.target} <span class="smalltext">(${alcN(p.target_weeks)} wk)</span>`}</td><td><b>${pl.cases==null?(pl.weekly>0?'count first':'—'):pl.cases}</b></td>`:''}
  <td style="white-space:nowrap"><button class="btn small" onclick="alcCountModal('${p.id}')">Count</button>${owner?` <button class="btn small" onclick="alcMoveModal('${p.id}')">Move / remove</button> <button class="btn small" onclick="alcProductModal('${p.id}')">Edit</button>`:''}</td></tr>`}).join('')||'<tr><td colspan="6">No products match.</td></tr>'}
 ${rows.length>400?`<tr><td colspan="6" class="smalltext">Showing 400 of ${rows.length}. Search to narrow the list.</td></tr>`:''}
 </tbody></table></div></div>`}
 ${owner?'<div class="smalltext" style="margin-top:12px">Suggested cases = (weekly sales × target weeks − stock) ÷ packs per case, rounded up. A 📌 minimum on hand orders up to that amount instead, and is flagged ⬆ when sales over the target weeks call for more. Products are only ordered once they have a physical count. Check suggestions before ordering.</div>':''}`;
}
function alcFilterRows(){const q=($('alcoholSearch')?.value||'').trim().toLowerCase(),qd=alcUpc(q);document.querySelectorAll('.alcohol-row').forEach(r=>r.style.display=(!q||r.dataset.search.includes(q)||(qd&&r.dataset.search.includes(qd)))?'':'none')}

// ---------- Counting ----------
function alcCountSessionOpen(id){let last=null,after=false;for(const e of ALC.events){if(e.product_id!==id)continue;if((e.event_type==='opening'||e.event_type==='adjustment')&&!e.reason){if(!last||e.created_at>last){last=e.created_at;after=false}}else if(last&&e.created_at>last)after=true}
 return !!last&&!after&&(Date.now()-new Date(last).getTime())<12*3600000}
async function alcRefreshProduct(id){try{const p=ALC.products.find(x=>x.id===id);const par=p&&alcParentOf(p);const pid=par?par.id:id;
 const {data,error}=await client.from('alcohol_stock_events').select('*').eq('product_id',pid).order('created_at');if(error)return;
 ALC.events=ALC.events.filter(e=>e.product_id!==pid).concat(data||[]).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)))}catch(e){}}
async function alcCountModal(id,fromScan,mode){await alcRefreshProduct(id);return alcCountModalDraw(id,fromScan,mode)}
function alcCountModalDraw(id,fromScan,mode){
 let p=ALC.products.find(x=>x.id===id);if(!p)return;let via=null;const par=alcParentOf(p);if(par){via=p;p=par;id=p.id}
 const u=alcUnits(p),ppc=p.supplier_packs_per_case;const {stock,counted}=alcStock(id);const owner=alcOwner();
 const canAdd=counted&&(owner||alcCountSessionOpen(id));
 if(counted&&!canAdd){modal(`<h2>${esc(p.name)}</h2><p>This product's count is finished${''} (counted ${esc(alcCountWords(p,stock))}). Only the owner can record a correction now.</p><div class="modal-actions">${fromScan?'<button class="btn primary" onclick="alcStartScan(\'count\')">Scan next</button>':''}<button class="btn" onclick="closeModal()">Close</button></div>`);return}
 mode=!counted?'new':(mode==='correct'?'correct':'add');
 const fresh=mode!=='correct';const inp=(idn,val)=>`<input id="${idn}" type="number" min="0" step="1" inputmode="numeric" value="${val}" oninput="alcCountTotal(${ppc},${u},'${mode}',${stock})">`;
 modal(`<h2>${mode==='new'?'Opening count':mode==='add'?'Add to count':owner?'Correct total':'Fix count'}</h2><b>${esc(p.name)}</b>${via?`<div class="smalltext" style="margin-top:4px">📦 You scanned <b>${esc(via.name)}</b>. Singles are sold out of this pack, so count them here as loose singles.</div>`:''}<div class="smalltext">UPC ${esc(p.upc||'—')} · ${u>1?`${ppc} ${u}-packs per case · ${u} singles per pack`:`${ppc} singles per case`}. ${mode==='new'?'Count everything in the cooler, on displays and in the backroom — or count one spot now and scan it again later to add the rest.':''}</div>
 ${counted?`<div class="notice" style="margin:10px 0">Already counted: <b>${esc(alcCountWords(p,stock))}</b>.${mode==='add'?' Enter only what you are counting <b>now</b> — it will be added.':' Enter the <b>full correct total</b> — it replaces the count above.'}</div>`:''}
 ${counted?`<div class="row" style="gap:6px;margin-bottom:6px"><button class="btn small ${mode==='add'?'primary':''}" onclick="alcCountModalDraw('${id}',${fromScan?'true':'false'},'add')">➕ Add more</button><button class="btn small ${mode==='correct'?'primary':''}" onclick="alcCountModalDraw('${id}',${fromScan?'true':'false'},'correct')">✏️ ${owner?'Correct total':'Fix count'}</button></div>`:''}
 <div class="form-grid"><div class="field"><label>Cases <span class="smalltext">(${ppc} ${u>1?u+'-packs':'singles'} per case)</span></label>${inp('acCases',fresh?'':0)}</div>
 <div class="field"><label>${u>1?`${u}-packs <span class="smalltext">(unopened, not in a case)</span>`:'Singles <span class="smalltext">(not in a case)</span>'}</label>${inp('acLoose',fresh?'':Math.max(0,Math.floor(stock+1e-9)))}</div>
 ${u>1?`<div class="field"><label>Singles <span class="smalltext">(loose, from opened ${u}-packs)</span></label>${inp('acSingles',fresh?'':Math.max(0,Math.round((stock-Math.floor(stock+1e-9))*u)))}</div>`:''}</div>
 <div class="smalltext" id="acTotal" style="font-size:14px;font-weight:700"></div>
 <div class="field"><label>Note (optional)</label><input id="acNote" placeholder="e.g. cooler + backroom"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="acSave" onclick="alcSaveCount('${id}',${fromScan?'true':'false'},'${mode}')">${mode==='add'?'Add to count':'Save count'}</button></div>`);
 alcCountTotal(ppc,u,mode,stock);window._acShownStock=Math.round(ALC.events.filter(e=>e.product_id===id).reduce((t,e)=>t+alcN(e.quantity_packs),0)*1000)/1000;
 setTimeout(()=>$(mode==='add'?'acLoose':'acLoose')?.focus(),50);
 ['acCases','acLoose','acSingles','acNote'].forEach(k=>{const el=$(k);if(el){el.setAttribute('enterkeyhint','done');el.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('acSave')?.click()}})}});
}
function alcCountWords(p,stock){const u=alcUnits(p),ppc=p.supplier_packs_per_case||1;if(u<=1){const n=Math.round(stock*1000)/1000,c=Math.floor(n/ppc+1e-9),r=Math.round((n-c*ppc)*1000)/1000;return `${n} single${n===1?'':'s'}`+(c&&ppc>1?` (${c} case${c>1?'s':''}${r?` + ${r}`:''})`:'')}const whole=Math.floor(stock+1e-9),sg=Math.round((stock-whole)*u);if(!whole&&sg)return `${sg} single${sg>1?'s':''}`;return `${whole} ${u}-pack${whole===1?'':'s'}${sg?` + ${sg} single${sg>1?'s':''}`:''} (${Math.round(stock*u)} singles)`}
function alcCountTotal(ppc,u=1,mode='new',stock=0){const el=$('acTotal');if(!el)return;const fake={retail_units_per_pack:u,supplier_packs_per_case:ppc};const t=alcN($('acCases').value)*ppc+alcN($('acLoose').value)+alcN($('acSingles')?.value)/u;
 el.textContent=mode==='add'?(t>0?`Adding ${alcCountWords(fake,t)} → new total ${alcCountWords(fake,Math.round((stock+t)*1000)/1000)}`:''):(t>0||mode==='correct'?'Total: '+alcCountWords(fake,t):'')}
async function alcSaveCount(id,again,mode='new'){
 const p=alcProd(id),ppc=p.supplier_packs_per_case,u=alcUnits(p);const c=$('acCases').value,l=$('acLoose').value,sv=$('acSingles')?.value??'';
 if(c===''&&l===''&&sv==='')return toast(mode==='add'?'Enter how many you are adding':'Enter the count');const cases=Number(c||0),loose=Number(l||0),singles=Number(sv||0);
 if(![cases,loose,singles].every(n=>Number.isInteger(n)&&n>=0))return toast('Enter whole numbers');
 const total=Math.round((cases*ppc+loose+singles/u)*1000)/1000;
 if(mode==='add'&&total<=0)return toast('Enter how many you are adding');
 $('acSave').disabled=true;const note=$('acNote').value.trim()||null;
 const {data,error}=mode==='add'?await client.rpc('storeops_alcohol_add_to_count',{p_product:id,p_add:total,p_note:note})
  :mode==='new'?await client.rpc('storeops_alcohol_count_new',{p_product:id,p_counted:total,p_note:note})
  :await client.rpc('storeops_alcohol_set_count',{p_product:id,p_counted:total,p_expected:window._acShownStock??null,p_note:note});
 if(error){$('acSave').disabled=false;return toast(error.message)}
 toast(data?.merged?`Someone had already counted this item, so your count of ${alcCountWords(p,total)} was added to theirs · total now ${alcCountWords(p,Number(data.stock))}`:mode==='add'?`Added ${alcCountWords(p,total)} · total now ${alcCountWords(p,Number(data?.stock))}`:data?.changed===false?'Count matches stock':'Count saved: '+alcCountWords(p,total));
 await loadAlcohol(true);
 if(again)alcStartScan('count');else closeModal();
}

// ---------- UPC scanning (native BarcodeDetector, else ZXing for iPhone/Safari; manual entry always available) ----------
let alcScanStop=null;
function alcLoadScript(src){return new Promise((ok,bad)=>{if(document.querySelector(`script[src="${src}"]`))return ok();const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>bad(new Error('Could not load '+src));document.head.appendChild(s)})}
/* v44zu: short UPC-E barcodes (8 digits, e.g. Player's "0 593713 5") → the full 12-digit UPC-A that price lists and count sheets use. */
function upcEtoA(code){const e=String(code||'').replace(/\D/g,'');if(e.length!==8||!/^[01]/.test(e))return e;const d=e.slice(1,7),l=d[5];let m,p;
 if('012'.includes(l)){m=d.slice(0,2)+l+'00';p='00'+d.slice(2,5)}else if(l==='3'){m=d.slice(0,3)+'00';p='000'+d.slice(3,5)}else if(l==='4'){m=d.slice(0,4)+'0';p='0000'+d[4]}else{m=d.slice(0,5);p='0000'+l}
 return e[0]+m+p+e[7]}
function scanCode(code,fmt){const f=String(fmt??'').toLowerCase();return (f==='upc_e'||f==='15')?upcEtoA(code):String(code||'')}
async function alcStartScan(mode,onCode){
 alcStopScan(true);
 modal(`<h2>Scan barcode</h2><div class="smalltext">Point the back camera at the UPC. Good light helps.</div>
 <video id="alcVideo" autoplay playsinline muted style="width:100%;max-height:320px;background:#111;border-radius:10px;margin-top:8px"></video>
 <div class="field" style="margin-top:10px"><label>Or type / search</label><input id="alcManual" inputmode="search" placeholder="UPC, LCBO # or name" onfocus="alcStopScan(true)" oninput="alcStopScan(true)" onkeydown="if(event.key==='Enter')alcManualLookup('${mode}')"></div>
 <div id="alcScanMsg" class="smalltext"></div>
 <div class="modal-actions"><button class="btn" onclick="alcScanClose('${mode}')">${mode==='delivery'?'Back':'Close'}</button><button class="btn primary" onclick="alcManualLookup('${mode}')">Find</button></div>`);
 window.alcScanHandler=onCode||(code=>alcLookup(code,mode));
 const msg=t=>{const m=$('alcScanMsg');if(m)m.textContent=t};
 if(!navigator.mediaDevices?.getUserMedia){msg('Camera not available in this browser. Type the UPC instead.');return}
 const video=$('alcVideo');let done=false;
 const found=(code,fmt)=>{if(done)return;code=scanCode(code,fmt);
  // Ignore the barcode that was just scanned while it is still in front of the camera ("scan next" loop).
  const last=window.alcLastScan;if(last&&last.code===code&&Date.now()-last.t<2500){last.t=Date.now();msg('Already counted — show the next item');return}
  window.alcLastScan={code,t:Date.now()};done=true;try{navigator.vibrate?.(80)}catch(e){}alcStopScan(true);window.alcScanHandler(code)};
 try{
  const formats=['ean_13','upc_a','ean_8','upc_e'];
  if('BarcodeDetector' in window&&(await BarcodeDetector.getSupportedFormats()).some(f=>formats.includes(f))){
   const det=new BarcodeDetector({formats});const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
   video.srcObject=stream;await video.play();let timer;
   const tick=async()=>{if(done)return;try{const r=await det.detect(video);if(r.length)return found(r[0].rawValue,r[0].format)}catch(e){}timer=setTimeout(tick,150)};tick();
   alcScanStop=()=>{done=true;clearTimeout(timer);stream.getTracks().forEach(t=>t.stop())};
  }else{
   await alcLoadScript('./vendor/zxing-browser.min.js?v=44');
   const hints=new Map([[2,[ZXingBrowser.BarcodeFormat?.EAN_13??7,ZXingBrowser.BarcodeFormat?.UPC_A??14,ZXingBrowser.BarcodeFormat?.EAN_8??6,ZXingBrowser.BarcodeFormat?.UPC_E??15]]]);
   const reader=new ZXingBrowser.BrowserMultiFormatReader(hints);
   const controls=await reader.decodeFromConstraints({video:{facingMode:{ideal:'environment'}}},video,(res)=>{if(res)found(res.getText(),res.getBarcodeFormat?.())});
   alcScanStop=()=>{done=true;controls.stop()};
  }
 }catch(e){msg('Camera could not start ('+(e.name==='NotAllowedError'?'permission denied — allow camera access in browser settings':e.message)+'). Type the UPC instead.')}
}
function alcScanClose(mode){alcStopScan(mode==='delivery');if(mode==='delivery')alcDelRestore()}
function alcStopScan(keepModal){try{alcScanStop?.()}catch(e){}alcScanStop=null;if(!keepModal)closeModal()}
function alcFind(q){
 const d=alcUpc(q),t=String(q||'').trim().toLowerCase();
 const viaPack=list=>{const out=[];for(const p of list){const t=alcParentOf(p)||p;if(!out.includes(t))out.push(t)}return out};
 if(d){const byUpc=ALC.products.filter(p=>p.active&&alcUpc(p.upc)===d);if(byUpc.length)return window.alcFindRaw?byUpc:viaPack(byUpc);
  // UPC-A scanned as EAN-13 or with/without check digit differences
  const loose=ALC.products.filter(p=>p.active&&p.upc&&(alcUpc(p.upc).slice(0,-1)===d.slice(0,-1)&&d.length>=11));if(loose.length)return loose;
  const byCode=ALC.products.filter(p=>p.active&&p.supplier_code===String(q).trim());if(byCode.length)return byCode}
 if(t.length<2)return [];
 const words=t.split(/\s+/);const hits=ALC.products.filter(p=>p.active&&words.every(w=>p.name.toLowerCase().includes(w)));return (window.alcFindRaw?hits:viaPack(hits)).slice(0,15);
}
function alcManualLookup(mode){const v=$('alcManual')?.value||'';if(!v.trim())return;alcStopScan(true);window.alcScanHandler?window.alcScanHandler(v):alcLookup(v,mode)}
function alcLookup(code,mode){
 window.alcFindRaw=true;const raw=alcFind(code);window.alcFindRaw=false;
 const hits=[];for(const p of raw){const t=alcParentOf(p)||p;if(!hits.some(h=>(alcParentOf(h)||h).id===t.id))hits.push(p)}
 const open=mode==='move'?'alcMoveModal':'alcCountModal';
 if(hits.length===1)return mode==='move'?alcMoveModal(hits[0].id,true):alcCountModal(hits[0].id,true);
 if(hits.length>1)return modal(`<h2>Choose product</h2>${hits.map(p=>`<button class="btn" style="display:block;width:100%;text-align:left;margin:6px 0" onclick="${open}('${p.id}',true)">${esc(p.name)}<div class="smalltext">UPC ${esc(p.upc||'—')} · ${p.supplier_packs_per_case}/case</div></button>`).join('')}<div class="modal-actions"><button class="btn" onclick="alcStartScan('${mode==='move'?'move':'count'}')">Scan again</button><button class="btn" onclick="closeModal()">Close</button></div>`);
 const digits=alcUpc(code);
 modal(`<h2>Not found</h2><p>No product in ${esc(alcStoreName())} matches <b>${esc(code)}</b>.</p>${alcOwner()&&digits?`<p>Add it as a new product?</p>`:'<p>Search by name instead, or tell the owner this UPC is missing.</p>'}
 <div class="field"><label>Search by name</label><input id="alcManual" placeholder="e.g. coors 6x473" onkeydown="if(event.key==='Enter'){window.alcScanHandler=null;alcManualLookup('count')}"></div>
 <div class="modal-actions">${alcOwner()&&digits?`<button class="btn" onclick="alcProductModal(null,'${esc(digits)}')">Add product</button>`:''}<button class="btn" onclick="alcStartScan('${mode==='move'?'move':'count'}')">Scan again</button><button class="btn primary" onclick="window.alcScanHandler=null;alcManualLookup('count')">Search</button></div>`);
}

// ---------- Products (owner) ----------
function alcProductModal(id,upc){
 if(!alcOwner())return;const p=ALC.products.find(x=>x.id===id)||{upc:upc||'',supplier:'beer_store',supplier_packs_per_case:24,target_weeks:2,active:true};
 modal(`<h2>${id?'Edit':'Add'} product</h2><div class="field"><label>Retail pack name</label><input id="apName" value="${esc(p.name||'')}" placeholder="Coors Light 6X473 ml Can"></div>
 <div class="form-grid"><div class="field"><label>UPC</label><input id="apUpc" inputmode="numeric" value="${esc(p.upc||'')}"></div><div class="field"><label>LCBO # / supplier code</label><input id="apCode" value="${esc(p.supplier_code||'')}"></div>
 <div class="field"><label>Supplier</label><select id="apSup">${Object.entries(alcSupplierLabel).map(([v,l])=>`<option value="${v}" ${p.supplier===v?'selected':''}>${l}</option>`).join('')}</select></div>
 <div class="field"><label>Retail packs per supplier case</label><input id="apCase" type="number" min="1" step="1" value="${p.supplier_packs_per_case}"></div>
 <div class="field"><label>Target weeks of stock</label><input id="apWeeks" type="number" min="0.5" max="26" step="0.5" value="${p.target_weeks}"></div>
 ${ALC.fixedOk?`<div class="field"><label>Or keep a minimum on hand <span class="smalltext">(blank = use weeks; flagged ⬆ if sales need more)</span></label><div class="row" style="gap:6px"><input id="apFixed" type="number" min="0" step="0.5" style="width:90px" value="${alcFixedQty(p).qty??''}"><select id="apFixedUnit" style="width:auto"><option value="cases" ${alcFixedQty(p).unit==='cases'?'selected':''}>cases</option><option value="packs" ${alcFixedQty(p).unit==='packs'?'selected':''}>packs</option></select></div></div>`:''}
 <div class="field"><label>Unit cost (per retail pack, optional)</label><input id="apCost" type="number" min="0" step="0.01" value="${p.unit_cost??''}"></div>
 <div class="field"><label>Singles in one pack (12 for a 12-pack, 1 for a single)</label><input id="apUnits" type="number" min="1" step="1" value="${alcUnits(p)}"></div></div>
 ${(()=>{const f=AP().formatOf(p.name||'');const packs=ALC.products.filter(m=>m.id!==p.id&&m.active&&!m.parent_product_id&&alcUnits(m)>1&&(!f||(AP().formatOf(m.name)||{}).ml===f.ml)).sort((a,b)=>alcUnits(b)-alcUnits(a)||a.name.localeCompare(b.name));
  return alcUnits(p)===1&&id?`<div class="field"><label>Sold as singles out of a pack?</label><select id="apParent"><option value="">No — this single is stocked and ordered on its own</option>${packs.map(m=>`<option value="${m.id}" ${p.parent_product_id===m.id?'selected':''}>${esc(m.name)} (${alcUnits(m)} per pack)</option>`).join('')}</select><div class="smalltext">When set, each single sold comes off the pack's stock (1/12 of a 12-pack), scanning the single counts the pack, and the pack is what gets ordered.</div></div>`:''})()}
 <div class="field"><label><input type="checkbox" id="apManual" ${p.use_manual_sales?'checked':''} style="width:auto"> Use a manual weekly sales figure instead of imported sales</label><input id="apWeekly" type="number" min="0" step="0.1" value="${p.weekly_sales_packs||0}"></div>
 ${id?`<div class="field"><label><input type="checkbox" id="apActive" ${p.active?'checked':''} style="width:auto"> Active (untick if the store no longer carries it)</label></div>`:''}
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="alcSaveProduct('${id||''}')">Save</button></div>`);
}
async function alcSaveProduct(id){
 const d={name:$('apName').value.trim(),upc:$('apUpc').value.replace(/\D/g,'')||null,supplier_code:$('apCode').value.trim()||null,supplier:$('apSup').value,supplier_packs_per_case:Number($('apCase').value),target_weeks:Number($('apWeeks').value),unit_cost:$('apCost').value===''?null:Number($('apCost').value),retail_units_per_pack:Number($('apUnits').value),use_manual_sales:$('apManual').checked,weekly_sales_packs:Number($('apWeekly').value||0)};
 if(id)d.active=$('apActive').checked;
 if($('apFixed')){const r=alcFixedRead($('apFixed').value,$('apFixedUnit').value,d.supplier_packs_per_case);if(r===false)return toast('The fixed amount must be more than 0, or blank');d.target_packs=r}
 if($('apParent')){d.parent_product_id=$('apParent').value||null;if(d.parent_product_id&&ALC.products.some(c=>c.parent_product_id===id))return toast('Other singles already sell out of this product');if(d.parent_product_id&&ALC.events.some(e=>e.product_id===id))return toast('This single already has its own stock history. Correct its count to 0 first, then link it to the pack.')}
 if(!Number.isInteger(d.retail_units_per_pack)||d.retail_units_per_pack<1)return toast('Singles per pack must be a whole number');
 if(!d.name||!Number.isInteger(d.supplier_packs_per_case)||d.supplier_packs_per_case<1||!(d.target_weeks>0&&d.target_weeks<=26)||!(d.weekly_sales_packs>=0))return toast('Check name, case size, target weeks and weekly sales');
 const {error}=id?await client.from('alcohol_products').update(d).eq('id',id):await client.from('alcohol_products').insert({...d,store_id:alcStoreId()});
 if(error)return toast(/upc_store/.test(error.message)?'Another product in this store already has that UPC':/code_store/.test(error.message)?'Another product already has that supplier code':error.message);
 closeModal();toast('Product saved');loadAlcohol(true);
}
function alcPriceListStart(){
 modal(`<h2>Import price list</h2><p class="smalltext">Choose the Canadian Tire <b>Beer &amp; Wine Pricing List</b> (.xlsx). The <b>Full Product List</b> tab is used. Products are matched by LCBO #. New products are added, existing ones get updated name, UPC, case size and cost. Target weeks, counts and stock are never changed.</p>
 <input type="file" id="alcPLFile" accept=".xlsx,.xls">
 ${stores.length>1?`<label class="row" style="gap:8px;margin-top:10px;font-weight:600"><input type="checkbox" id="alcPLAll" checked style="width:auto"> Apply to all stores (${stores.map(s=>esc(s.name)).join(' and ')})</label>`:''}
 <div id="alcPLOut" class="smalltext" style="margin-top:10px"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button><button class="btn primary" id="alcPLGo" onclick="alcPriceListRead()">Preview</button></div>`);
}
function alcPricePlan(products,parsed){const byCode=new Map(products.filter(p=>p.supplier_code).map(p=>[p.supplier_code,p]));const add=[],upd=[];
 for(const r of parsed.products){const ex=byCode.get(r.supplier_code);if(!ex)add.push(r);else if(['name','upc','supplier','category','brand'].some(k=>String(ex[k]??'')!==String(r[k]??''))||Number(ex.retail_units_per_pack||1)!==Number(r.retail_units_per_pack||1)||Number(ex.supplier_packs_per_case)!==Number(r.supplier_packs_per_case)||(ex.unit_cost==null)!==(r.unit_cost==null)||Math.abs(Number(ex.unit_cost||0)-Number(r.unit_cost||0))>0.00005)upd.push({id:ex.id,...r})}
 return {add,upd}}
async function alcPriceListRead(){
 const f=$('alcPLFile').files[0];if(!f)return toast('Choose the workbook');$('alcPLGo').disabled=true;
 try{const wb=XLSX.read(await f.arrayBuffer(),{type:'array'});const ws=wb.Sheets['Full Product List']||wb.Sheets[wb.SheetNames.find(n=>/full\s*product/i.test(n))];if(!ws)throw new Error('No "Full Product List" tab in this workbook.');
  const parsed=AP().parsePriceList(XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null}));
  const targets=$('alcPLAll')?.checked?stores.map(s=>s.id):[alcStoreId()];const plans=[];
  for(const sid of targets){const products=sid===ALC.loadedFor?ALC.products:await alcRowsAll('alcohol_products',q=>q.eq('store_id',sid).order('name'));plans.push({sid,name:stores.find(s=>s.id===sid)?.name||'',...alcPricePlan(products,parsed),products})}
  window.alcPL={plans};
  $('alcPLOut').innerHTML=`${parsed.products.length} products read · ${parsed.skipped.length} skipped${plans.map(p=>`<div style="margin-top:4px"><b>${esc(p.name)}:</b> ${p.add.length} new · ${p.upd.length} to update</div>`).join('')}${parsed.skipped.length?`<details><summary>Skipped rows</summary>${parsed.skipped.map(esc).join('<br>')}</details>`:''}`;
  $('alcPLGo').textContent='Apply to '+plans.map(p=>p.name).join(' and ');$('alcPLGo').onclick=alcPriceListApply;
 }catch(e){$('alcPLOut').textContent=e.message}finally{$('alcPLGo').disabled=false}
}
async function alcPriceListApply(){
 const {plans}=window.alcPL||{};if(!plans)return;$('alcPLGo').disabled=true;const out=[];const fails=[];
 for(const pl of plans){const sid=pl.sid;let ok=0;
  const taken=new Set(pl.products.map(p=>alcUpc(p.upc)).filter(Boolean));
  for(let i=0;i<pl.add.length;i+=200){const chunk=pl.add.slice(i,i+200).map(r=>({...r,store_id:sid,upc:r.upc&&taken.has(alcUpc(r.upc))?null:r.upc}));
   const {error}=await client.from('alcohol_products').insert(chunk);if(error){for(const r of chunk){const e=await client.from('alcohol_products').insert(r);if(e.error)fails.push(pl.name+' · '+r.name+': '+e.error.message);else ok++}}else ok+=chunk.length;
   $('alcPLOut').textContent=`${pl.name}: adding… ${ok}`}
  for(const r of pl.upd){const {id,...d}=r;const {error}=await client.from('alcohol_products').update(d).eq('id',id);if(error)fails.push(pl.name+' · '+r.name+': '+error.message);else ok++;if(ok%25===0)$('alcPLOut').textContent=`${pl.name}: updating… ${ok}`}
  // Pair singles with their 12-pack (else 6-pack). Never overrides a pairing already set, and skips singles that already have stock history.
  const [prods,evs]=await Promise.all([alcRowsAll('alcohol_products',q=>q.eq('store_id',sid).order('name')),alcRowsAll('alcohol_stock_events',q=>q.eq('store_id',sid).order('created_at'))]);
  const used=new Set(evs.map(e=>e.product_id));
  const links=AP().linkSingles(prods.filter(p=>p.active)).filter(l=>!l.single.parent_product_id&&!l.pack.parent_product_id&&!used.has(l.single.id));
  let linked=0;for(const l of links){const {error}=await client.from('alcohol_products').update({parent_product_id:l.pack.id}).eq('id',l.single.id);if(error)fails.push(pl.name+' · '+l.single.name+': '+error.message);else linked++}
  out.push(`<b>${esc(pl.name)}:</b> ${ok} saved${linked?`, ${linked} singles set to sell out of 12-packs/6-packs`:''}`)}
 await loadAlcohol(true);
 $('alcPLOut').innerHTML=`Done.<br>${out.join('<br>')}${fails.length?`<br>${fails.length} failed<details open><summary>Problems</summary>${fails.map(esc).join('<br>')}</details>`:''}<div style="margin-top:4px">Change any single/pack pairing on the product's Edit screen.</div>`;
}

// ---------- File helpers ----------
async function alcSha256(buf){const h=await crypto.subtle.digest('SHA-256',buf);return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('')}
let alcPdfjs=null;
async function alcPdfLib(){if(!alcPdfjs){alcPdfjs=await import('./vendor/pdf.min.mjs');alcPdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',location.href).href}return alcPdfjs}
async function alcPdfLines(buf){const pdf=await (await alcPdfLib()).getDocument({data:new Uint8Array(buf.slice(0))}).promise;return AP().pdfTextLines(pdf)}
// v76: one stored Sales Mix report read once for every page that needs it: the beer & wine lines (Alcohol Profit), the
// tobacco lines (Tobacco Profit) and the till totals (Trends). Each part is kept on this phone after the first time, and two
// pages asking for the same report at once share one download. need = the parts wanted ('a', 't', 'v'); a part already
// on this phone is not downloaded again.
const alcReportReads=new Map();
function alcReadSalesReport(imp,need){need=need||'atv';const k=imp.file_sha256||imp.id,keys={a:'storeops_apr_'+k,t:'storeops_tpr2_'+k,v:'storeops_trd2_'+k};
 const get=key=>{try{return JSON.parse(localStorage.getItem(key)||'null')}catch(e){return null}},put=(key,v)=>{try{localStorage.setItem(key,JSON.stringify(v))}catch(e){}};
 const out={a:get(keys.a),t:get(keys.t),v:get(keys.v)};if(!(out.v&&Number.isFinite(out.v.net)))out.v=null;
 if([...need].every(x=>out[x]))return Promise.resolve(out);
 if(alcReportReads.has(k))return alcReportReads.get(k);
 const job=(async()=>{const {data,error}=await client.storage.from(imp.bucket||'storeops-alcohol').download(String(imp.file_path).split('\n')[0]);if(error)throw new Error('Could not open a stored sales report: '+error.message);
  const lines=await alcPdfLines(await data.arrayBuffer());
  if(!out.a){out.a=AP().parseSalesMix(lines).items.map(i=>({key:i.key,name:i.name,units:i.units,net:i.net}));put(keys.a,out.a)}
  if(!out.t){out.t=AP().parseSalesAll(lines,{reductions:true}).items.filter(i=>TPR_DEPT.test(i.department||'')).map(i=>({key:i.key,name:i.name,department:i.department,units:i.units,net:i.net,red:i.red||0}));put(keys.t,out.t)}
  if(!out.v){out.v=alcTillTotals(AP().parseSalesAll(lines));put(keys.v,out.v)}
  return out})();
 alcReportReads.set(k,job);job.then(()=>alcReportReads.delete(k),()=>alcReportReads.delete(k));return job}
// Whole-till sales (every department). Fuel (RUL/PUL/MUL/LSD departments) and lottery (On-Line, Scratch) kept apart.
const TRD_FUEL=/^(RUL|PUL|MUL|LSD|SUL|ULSD|Diesel)\b/i,TRD_LOTTO=/^(On-?Line|Scratch|Lotto|Lottery|OLG)\b/i;
function alcTillTotals(r){const v={net:0,fuel:0,lotto:0};
 for(const i of r.items){const n=+i.net||0,dp=String(i.department||'').trim();v.net+=n;if(TRD_FUEL.test(dp))v.fuel+=n;else if(TRD_LOTTO.test(dp))v.lotto+=n}
 for(const k in v)v[k]=Math.round(v[k]*100)/100;return v}
async function alcUploadDoc(kind,sha,file){
 const ext=(file.name.split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,5);const path=`${alcStoreId()}/${kind}/${sha}.${ext}`;
 const {error}=await client.storage.from('storeops-alcohol').upload(path,file,{upsert:false,contentType:file.type||'application/octet-stream'});
 if(error&&!/exist|duplicate/i.test(error.message)){
  if(/row-level security|unauthori[sz]ed|jwt/i.test(error.message)){const {data}=await client.auth.getSession();if(!data?.session)throw new Error('You are signed out on this device. Sign out, sign back in, then attach the document again')}
  throw new Error('Could not save the document: '+error.message)}
 return path;
}
function alcImportErr(e){const m=e?.message||String(e);return m.startsWith('DUPLICATE:')?'⚠ '+m.replace('DUPLICATE:','Already imported —'):m}

// ---------- Bulloch Sales Mix import (owner) ----------
function alcSalesImportStart(){
 window.alcSalesExpect=null;   // v63: set by the 📥 Sales reports page (salesmix-inbox.js) when it opens a received report
 modal(`<h2>Import Bulloch Sales Mix</h2><p class="smalltext">Choose the Sales Mix Report PDF for <b>${esc(alcStoreName())}</b>.${(()=>{const l=alcLastSales();return l?` <b>Run it starting ${alcNextDay(l.period_end)}</b> (the day after the last report ended) <b>and ending yesterday</b>. Skipped weeks are fine: one report can cover several weeks.`:''})()} Beer, wine and liquor lines are read automatically, matched to products, and subtracted from stock after you review them. The same file or overlapping dates cannot be imported twice.</p>
 <input type="file" id="alcSFile" accept="application/pdf,.pdf"><div id="alcSOut" class="smalltext" style="margin-top:10px"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="alcSGo" onclick="alcSalesRead()">Read report</button></div>`);
}
async function alcSalesRead(preset){
 const file=(preset instanceof Blob?preset:null)||$('alcSFile').files[0];if(!file)return toast('Choose the PDF');$('alcSGo').disabled=true;$('alcSOut').textContent='Reading PDF…';
 try{
  const buf=await file.arrayBuffer(),sha=await alcSha256(buf);
  const dupe=ALC.imports.find(i=>i.file_sha256===sha);if(dupe)throw new Error(`⚠ This exact file was already imported (${dupe.period_start} to ${dupe.period_end}).`);
  const pdfLines=await alcPdfLines(buf);const r=AP().parseSalesMix(pdfLines);
  const ex=window.alcSalesExpect;   // a report the work PC sent: it must be the store and day it was sent for
  if(ex&&((r.businessUnit&&r.businessUnit!==ex.bu)||r.periodStart!==ex.date||r.reportedEnd!==ex.date)){const m=`This report reads as business unit ${r.businessUnit||'?'}, ${r.periodStart} to ${r.reportedEnd}, but it was sent as ${ex.store} (${ex.bu}) for ${ex.date}. Not imported.`;if(typeof smxCheckFailed==='function')smxCheckFailed(ex.id,m);throw new Error('⚠ '+m)}
  const store=alcStoreName(),norm=x=>String(x||'').toLowerCase().replace(/[^a-z]/g,''),other=stores.find(x=>x.id!==alcStoreId()&&norm(x.name)&&norm(r.storeName).includes(norm(x.name)));if(other&&!norm(r.storeName).includes(norm(store)))throw new Error(`This report is for ${r.storeName} (business unit ${r.businessUnit}), but ${store} is selected. Switch store first.`);
  const days=alcDays(r.periodStart,r.periodEnd);
  const last=alcLastSales();let gap='';
  if(last&&r.periodStart>alcNextDay(last.period_end)&&r.periodStart>last.period_end)gap=`<div class="error">⚠ Gap: the last report applied to stock ended ${last.period_end}, but this one starts ${r.periodStart}. Sales from ${alcNextDay(last.period_end)} to the day before ${r.periodStart} would never come off stock, so stock will read too high. Run the Bulloch report from <b>${alcNextDay(last.period_end)}</b> to ${r.periodEnd} instead.</div>`;
  const overl=ALC.imports.find(i=>i.kind==='sales_mix'&&i.affects_stock&&i.period_start<=r.periodEnd&&i.period_end>=r.periodStart);
  alcMatchSales(r);
  window.alcSales={r,sha,file,days,pdfLines};
  // v44zn: a report that ends today (or later) only has part of today's sales; the next report would start tomorrow and the
  // rest of today would never come off stock. So it can't be applied to stock: run it ending yesterday instead.
  const yest=(()=>{const x=new Date(dateISO()+'T12:00:00Z');x.setUTCDate(x.getUTCDate()-1);return x.toISOString().slice(0,10)})();
  const endsToday=r.periodEnd>=dateISO()?`⚠ This report ends ${r.periodEnd}, so ${r.periodEnd===dateISO()?"today's":'those'} sales are only partly in it. Run it again ending <b>${yest}</b> (yesterday) to subtract it from stock; this one can only be saved as sales history.`:'';
  const history=days>21||!!overl||!!endsToday;
  $('alcSOut').innerHTML=gap+`<b>${esc(r.storeName||'')} · ${r.periodStart} to ${r.periodEnd}</b> (${days} days) · ${r.items.length} alcohol items · ${r.parsedUnits} units${r.warnings.map(w=>`<div>⚠ ${esc(w)}</div>`).join('')}
  ${endsToday?`<div class="error">${endsToday}</div>`:''}
  ${overl?`<div>⚠ These dates overlap a report already applied to stock (${overl.period_start} to ${overl.period_end}), so it can only be saved as sales history.</div>`:''}
  <div class="field" style="margin-top:8px"><label><input type="radio" name="alcSMode" value="stock" ${history?'':'checked'} ${overl||endsToday?'disabled':''} style="width:auto"> Subtract these sales from stock (normal weekly import)</label>
  <label><input type="radio" name="alcSMode" value="history" ${history?'checked':''} style="width:auto"> Sales history only — use for weekly averages, don't change stock${days>21?' (recommended for a long report like this)':''}</label></div>
  <div class="smalltext">Match each POS item to a product once; StoreOps remembers it next time. Singles that are sold out of 12-packs are matched to the 12-pack automatically (1 single = 1/12 pack). Leave unmatched to skip.</div>
  ${(()=>{const saved=r.items.filter(i=>/saved match/.test(i.auto||'')).length,guess=r.items.filter(i=>i.guess).length,sk=r.items.filter(i=>!i.productId).length;return `<div class="notice" style="margin-top:8px">${saved?`<b>${saved}</b> remembered from before · `:''}<b>${guess}</b> filled in as best matches (highlighted — glance over them) · <b>${sk}</b> left as skip. Items you don't carry can stay on skip.${sk&&alcOwner()?` <button class="btn small primary" id="alcAiBtn" onclick="alcAiMatch()" style="margin-left:6px">🤖 Match the rest with AI</button><span id="alcAiMsg" class="smalltext"></span>`:''}</div>`})()}
  <label class="row" style="gap:6px;margin-top:6px;font-weight:600"><input type="checkbox" style="width:auto" onchange="document.querySelectorAll('#alcSTable tr[data-matched]').forEach(r=>r.style.display=this.checked&&r.dataset.matched==='1'?'none':'')"> Show only items still set to skip</label>
  <div style="max-height:45vh;overflow:auto;margin-top:8px"><table class="table" id="alcSTable"><thead><tr><th>POS item</th><th>Sold</th><th>Product</th><th>Packs per item sold</th></tr></thead><tbody>
  ${r.items.map((it,i)=>`<tr data-matched="${it.productId?1:0}" ${it.guess?'style="background:#fefce8"':''}><td>${esc(it.name)}<div class="smalltext">${esc(it.auto||'')}${it.refundUnits?` · ${it.refundUnits} refunded`:''}</div></td><td>${it.units}</td>
   <td><select id="alcSP${i}" style="max-width:260px"><option value="">— skip —</option>${it.productId?`<option value="${it.productId}" data-ppu="${it.ppu}" selected>${esc(ALC.products.find(p=>p.id===it.productId)?.name||'')}${alcPpuLabel(it.ppu)}</option>`:''}${(it.suggest||[]).filter(s=>s.p.id!==it.productId).map(s=>`<option value="${s.p.id}" data-ppu="${s.packsPerUnit}">${esc(s.p.name)}${alcPpuLabel(s.packsPerUnit)}</option>`).join('')}<option value="__search">Search all products…</option></select></td>
   <td><input id="alcSU${i}" type="number" min="0.001" step="0.001" value="${it.ppu}" style="width:80px"></td></tr>`).join('')}</tbody></table></div>`;
  r.items.forEach((it,i)=>{const sel=$('alcSP'+i);sel.addEventListener('change',()=>{const tr=sel.closest('tr');if(tr){tr.dataset.matched=sel.value&&sel.value!=='__search'?'1':'0';tr.style.background=''}});sel.onchange=()=>{if(sel.value==='__search')return alcPickProduct(sel);const o=sel.selectedOptions[0];let ppu=o?.dataset.ppu?Number(o.dataset.ppu):1;
   const x=alcResolve(sel.value,ppu);if(x.from){if(![...sel.options].some(op=>op.value===x.pid)){const op=document.createElement('option');op.value=x.pid;op.textContent=alcProd(x.pid).name+alcPpuLabel(x.ppu);sel.insertBefore(op,sel.lastElementChild)}sel.value=x.pid;toast('Single sold out of '+alcProd(x.pid).name)}
   $('alcSU'+i).value=x.ppu}});
  $('alcSGo').disabled=false;$('alcSGo').textContent='Apply import';$('alcSGo').onclick=alcSalesApply;
 }catch(e){$('alcSOut').innerHTML=esc(e.message);$('alcSGo').disabled=false}
}
// Match each POS line to a product the way the review screen pre-fills it (v63: also used by the automatic import).
// it.auto = why; it.guess = best guess only (not remembered unless the owner applies it in the review).
function alcMatchSales(r){
  const aliasMap=new Map(ALC.aliases.filter(a=>a.source==='pos').map(a=>[a.alias_key,a]));
  const active=ALC.products.filter(p=>p.active);const countedIds=new Set(ALC.events.filter(e=>(e.event_type==='opening'||e.event_type==='adjustment')&&!e.reason).map(e=>e.product_id));
  r.items.forEach(it=>{const a=aliasMap.get(it.key);if(a&&ALC.products.some(p=>p.id===a.product_id)){const x=alcResolve(a.product_id,alcN(a.packs_per_unit));it.productId=x.pid;it.ppu=x.ppu;it.auto='saved match'+alcPpuLabel(x.ppu)}
  else{const seen=new Set();const raw=AP().suggestProducts(it.name,active,8,countedIds);it.confident=AP().confidentMatch(it.name,raw);it.suggest=raw.map(s=>{const x=alcResolve(s.p.id,s.packsPerUnit);return {p:alcProd(x.pid),packsPerUnit:x.ppu,via:x.from,score:s.score}}).filter(s=>!seen.has(s.p.id)&&seen.add(s.p.id)).slice(0,6);
   // Pre-select when the best match is a single sold out of a pack: that pairing is deliberate, not a guess.
   const top=it.suggest[0],second=it.suggest[1];if(top&&top.via&&(!second||top.score-second.score>=1)){it.productId=top.p.id;it.ppu=top.packsPerUnit;it.auto='single sold from pack'+alcPpuLabel(top.packsPerUnit)}
   else if(top&&it.confident){it.productId=top.p.id;it.ppu=top.packsPerUnit;it.auto='best match — please check';it.guess=true}else{it.productId='';it.ppu=1}}});
}
// Ask the AI to match the POS names still on "skip" against this store's price list. Results are filled in for the owner to check.
async function alcAiMatch(){const S=window.alcSales;if(!S)return;const r=S.r;const btn=$('alcAiBtn'),msgEl=$('alcAiMsg');
 const todo=r.items.map((it,i)=>({it,i})).filter(({i})=>!$('alcSP'+i)?.value);if(!todo.length)return toast('Nothing left to match');
 const prods=ALC.products.filter(p=>p.active);btn.disabled=true;msgEl.textContent=` Matching ${todo.length} items… (about 20–60 seconds)`;
 try{const {data,error}=await client.functions.invoke('match-alcohol-names',{body:{items:todo.map(({it})=>({key:it.key,name:it.name})),products:prods.map(p=>({id:p.id,name:p.name,code:p.supplier_code||''}))}});
  if(error){let m=data?.error||error.message;try{const d=await error.context?.json();m=d?.error||m}catch{}throw new Error(m)}if(data?.error)throw new Error(data.error);
  const byKey=new Map((data.matches||[]).map(m=>[m.key,m]));let filled=0,rejected=0;
  for(const {it,i} of todo){const m=byKey.get(it.key);if(!m||!m.product_id||m.confidence==='low')continue;const p=alcProd(m.product_id);if(!p)continue;
   const f=AP().formatOf(it.name),pf=AP().formatOf(p.name);if(f&&pf&&f.ml!==pf.ml){rejected++;continue}
   let ppu=1;if(f&&pf&&f.units<pf.units){if(pf.units%f.units){rejected++;continue}ppu=f.units/pf.units}else if(f&&pf&&f.units>pf.units){rejected++;continue}
   const x=alcResolve(p.id,ppu);const sel=$('alcSP'+i);if(!sel)continue;
   if(![...sel.options].some(o=>o.value===x.pid)){const o=document.createElement('option');o.value=x.pid;o.dataset.ppu=x.ppu;o.textContent=alcProd(x.pid).name+alcPpuLabel(x.ppu);sel.insertBefore(o,sel.options[1]||null)}
   sel.value=x.pid;$('alcSU'+i).value=x.ppu;const tr=sel.closest('tr');tr.dataset.matched='1';tr.style.background='#eff6ff';
   const note=tr.querySelector('td .smalltext');if(note)note.textContent='AI match'+(m.confidence==='medium'?' (less sure)':'')+' — please check'+alcPpuLabel(x.ppu);filled++}
  const left=r.items.filter((it,i)=>!$('alcSP'+i)?.value).length;
  msgEl.innerHTML=` <b>${filled}</b> more matched by AI (blue rows — please check)${rejected?`, ${rejected} rejected for size mismatch`:''}. ${left} left on skip — likely items not in your price list.`;
 }catch(e){msgEl.textContent=' '+e.message;btn.disabled=false}}
function alcPickProduct(sel){
 const q=prompt('Search product name, UPC or LCBO #');sel.value='';if(!q)return;const hits=alcFind(q);if(!hits.length)return toast('No products match');
 hits.slice(0,15).forEach(p=>{if(![...sel.options].some(o=>o.value===p.id)){const o=document.createElement('option');o.value=p.id;o.textContent=p.name;sel.insertBefore(o,sel.lastElementChild)}});sel.value=hits[0].id;toast(hits.length>1?`${hits.length} matches added to the list`:'Selected '+hits[0].name);
}
// The stores sell the same products: a POS name matched at one store is remembered for the other stores too
// (same product found by LCBO # / supplier code, else UPC). Never overrides a match another store already has.
async function alcShareAliases(lines){
 const here=alcStoreId(),others=stores.filter(s=>s.id!==here);if(!others.length)return 0;
 const mine=new Map(ALC.products.map(p=>[p.id,p]));let n=0;
 for(const st of others){const theirs=await alcRowsAll('alcohol_products',q=>q.eq('store_id',st.id));
  const byCode=new Map(theirs.filter(p=>p.supplier_code).map(p=>[p.supplier+'|'+p.supplier_code,p])),byUpc=new Map(theirs.filter(p=>p.upc).map(p=>[alcUpc(p.upc),p]));
  const rows=[];for(const l of lines){const p=mine.get(l.product_id);if(!p||!l.alias_key)continue;const t=(p.supplier_code&&byCode.get(p.supplier+'|'+p.supplier_code))||(p.upc&&byUpc.get(alcUpc(p.upc)));
   if(t)rows.push({store_id:st.id,product_id:t.id,source:'pos',alias_key:l.alias_key,packs_per_unit:l.packs_per_unit})}
  const seen=new Set();const uniq=rows.filter(r=>!seen.has(r.alias_key)&&seen.add(r.alias_key));
  for(let k=0;k<uniq.length;k+=200){const {error}=await client.from('alcohol_product_aliases').upsert(uniq.slice(k,k+200),{onConflict:'store_id,source,alias_key',ignoreDuplicates:true});if(error)throw error;n+=uniq.slice(k,k+200).length}}
 return n}
async function alcSalesApply(){
 const {r,sha,file}=window.alcSales;const affects=document.querySelector('input[name=alcSMode]:checked')?.value==='stock';
 const lines=[],skipped=[];
 r.items.forEach((it,i)=>{const x=alcResolve($('alcSP'+i).value,Number($('alcSU'+i).value)),pid=x.pid,ppu=x.ppu;
  if(pid&&pid!=='__search'&&ppu>0&&it.units>0)lines.push({product_id:pid,packs:Math.round(it.units*ppu*1000)/1000,alias_key:it.key,packs_per_unit:ppu,label:it.name});
  else if(it.units>0)skipped.push({pos:it.name,units:it.units})});
 if(!lines.length)return toast('Match at least one item');
 if(!confirm(`${affects?'Subtract':'Record as history'} ${lines.length} matched items (${skipped.length} skipped) for ${r.periodStart} to ${r.periodEnd}?`))return;
 $('alcSGo').disabled=true;$('alcSGo').textContent='Saving…';
 try{const path=await alcUploadDoc('sales_mix',sha,file);
  const {data,error}=await client.rpc('storeops_alcohol_apply_import',{p_store:alcStoreId(),p_kind:'sales_mix',p_sha:sha,p_file_name:file.name,p_file_path:path,p_doc_ref:null,p_period_start:r.periodStart,p_period_end:r.periodEnd,p_lines:lines,p_skipped:skipped,p_affects_stock:affects});
  if(error)throw error;
  if(alcOwner())alcShareAliases(lines).catch(e=>console.warn('share matches',e));
  let gro='';if(affects&&typeof groSaveSales==='function'&&window.alcSales.pdfLines){try{const g=await groSaveSales(alcStoreId(),sha,file.name,window.alcSales.pdfLines,false);gro=g.duplicate?'':`<p class="smalltext">🛒 Also saved ${g.lines} items for suggested orders (Ordering page).</p>`}catch(e){gro=`<p class="smalltext">🛒 Not saved for suggested orders: ${esc(String(e.message||e).replace(/^OVERLAP:\s*/,''))}</p>`}}
  const na=(data.not_applied||[]).length;
  const fromInbox=!!window.alcSalesExpect;
  modal(`<h2>Sales imported</h2><p>${lines.length} products recorded${affects?`; ${data.applied} subtracted from stock`:' as sales history (stock unchanged)'}.</p>${na?`<p class="smalltext">${na} products were not subtracted because their opening count was taken during or after this report period (those sales are already reflected in the count).</p>`:''}${skipped.length?`<p class="smalltext">${skipped.length} POS items were skipped.</p>`:''}${gro}<div class="modal-actions"><button class="btn primary" onclick="closeModal()">Done</button></div>`);
  loadAlcohol(true);
  if(fromInbox&&typeof smxAfterImport==='function')smxAfterImport();
 }catch(e){$('alcSGo').disabled=false;$('alcSGo').textContent='Apply import';toast(alcImportErr(e));$('alcSOut').insertAdjacentHTML('afterbegin',`<div class="error">${esc(alcImportErr(e))}</div>`)}
}

// ---------- Deliveries: Beer Store / LCBO (staff and owner) ----------
function alcDeliveryStart(){
 window.alcDel={lines:[]};window.alcDelHtml=null;
 modal(`<h2>Receive delivery</h2><p class="smalltext">Attach the Beer Store bill of lading or LCBO delivery document: a PDF, or a photo of <b>every page</b>. StoreOps reads the delivery number and items, so you don't need to type them; check them against what actually arrived, then confirm. The same delivery can't be received twice for ${esc(alcStoreName())}.</p>
 <div class="form-grid"><div class="field"><label>Supplier</label><select id="adKind"><option value="beer_store">Beer Store</option><option value="lcbo">LCBO</option></select></div>
 <div class="field"><label>Delivery / invoice number <span class="smalltext">(optional)</span></label><input id="adRef" autocomplete="off" placeholder="Read from the document" onblur="alcDelRefCheck()"></div></div>
 <div class="field"><label>Delivery document (PDF or photos of all pages)</label><input type="file" id="adFile" accept="application/pdf,image/*" multiple onchange="alcDelFile()"></div>
 <div id="adMsg" class="smalltext"></div><div id="adLines"></div>
 <div class="toolbar" style="gap:8px;margin-top:8px"><button class="btn" onclick="alcStartScan('delivery',alcDelScanned)">📷 Scan item</button><button class="btn" onclick="alcDelSearch()">+ Add by name</button></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="adGo" onclick="alcDelApply()">Confirm received</button></div>`);
 alcDelDraw();
}
function alcDelSnapshot(){const d=window.alcDel;if(!d)return;d.kind=$('adKind')?.value||d.kind;d.ref=$('adRef')?.value??d.ref;d.lines.forEach((l,i)=>{const c=$('adC'+i),x=$('adL'+i);if(c)l.cases=c.value;if(x)l.loose=x.value});(d.unmatched||[]).forEach((u,i)=>{if(!u.add||!$('adnN'+i))return;u.add.name=$('adnN'+i).value;u.add.qty=$('adnQ'+i).value;u.add.ppc=$('adnC'+i).value;u.add.units=$('adnU'+i).value})}
function alcDelMsg(){const d=window.alcDel,b=$('adMsg');if(d&&b)b.innerHTML=(d.dupMsg||'')+(d.msg||'')}
function alcDelRestore(){const d=window.alcDel;modal(window.alcDelHtml);if(d.kind)$('adKind').value=d.kind;if(d.ref)$('adRef').value=d.ref;alcDelMsg();alcDelDraw()}
function alcDelDraw(){
 const d=window.alcDel,box=$('adLines');if(!box)return;window.alcDelHtml=window.alcDelHtml||$('modal').innerHTML;
 const btn=(i,add)=>`<div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap">${add?'':`<button class="btn small" onclick="alcDelNew(${i})">Add as new product</button>`}<button class="btn small" onclick="alcDelMatch(${i})">${add?'Already in my list':'Choose product'}</button><button class="btn small" onclick="alcDelSnapshot();window.alcDel.skipped.push(window.alcDel.unmatched.splice(${i},1)[0]);alcDelDraw()">Skip line</button></div>`;
 // v83: a line that isn't in the product list is a new product: it is added when the delivery is confirmed.
 const um=(d.unmatched||[]).map((u,i)=>{const a=u.add;if(!a)return `<div class="card" style="margin:6px 0;border-left:4px solid #d97706"><b>Not matched:</b> ${esc(u.label)}${btn(i)}</div>`;
  const num=(id,l,v)=>`<div style="flex:1;min-width:84px"><label class="smalltext" for="${id}">${l}</label><input id="${id}" type="number" min="1" step="1" inputmode="numeric" value="${esc(String(v??''))}" style="width:100%"></div>`;
  return `<div class="card" style="margin:6px 0;border-left:4px solid #15803d"><b>🆕 New product</b> — added to inventory when you confirm<div class="smalltext">Document: ${esc(u.label)}</div>
  <label class="smalltext" for="adnN${i}">Name</label><input id="adnN${i}" value="${esc(a.name)}" autocomplete="off" style="width:100%">
  <div class="row" style="gap:6px;margin-top:6px">${num('adnQ'+i,'Packs received',a.qty)}${num('adnC'+i,'Packs per case',a.ppc)}${num('adnU'+i,'Cans per pack',a.units)}</div>
  ${a.like?`<div class="smalltext" style="margin-top:6px;color:#b45309">⚠ Similar to one you have: <b>${esc(a.like.name)}</b> <button class="btn small" onclick="alcDelUse(${i},'${a.like.id}')">It's this one</button></div>`:''}${btn(i,true)}</div>`}).join('');
 box.innerHTML=um+(d.lines.length?`<table class="table"><thead><tr><th>Product</th><th>Cases</th><th>Loose packs</th><th></th></tr></thead><tbody>${d.lines.map((l,i)=>{const p=ALC.products.find(x=>x.id===l.product_id);return `<tr><td>${esc(p?.name||'?')}<div class="smalltext">${p?.supplier_packs_per_case||'?'}/case${l.hint?' · document: '+esc(l.hint):''}</div>${(l.warn||[]).map(w=>`<div class="smalltext" style="color:#b45309">⚠ ${esc(w)} — check the delivery</div>`).join('')}</td><td><input id="adC${i}" type="number" min="0" step="1" inputmode="numeric" value="${l.cases??''}" style="width:70px"></td><td><input id="adL${i}" type="number" min="0" step="1" inputmode="numeric" value="${l.loose??''}" style="width:70px"></td><td><button class="btn small" onclick="alcDelSnapshot();window.alcDel.lines.splice(${i},1);alcDelDraw()">✕</button></td></tr>`}).join('')}</tbody></table>`:'<div class="smalltext" style="margin-top:8px">No items added yet.</div>')+((d.skipped||[]).length?`<div class="smalltext">Skipped: ${d.skipped.map(x=>esc(x.label)).join('; ')}</div>`:'');
}
async function alcDelRefCheck(){const ref=($('adRef')?.value||'').trim().toUpperCase();if(!ref){window.alcDel.dupMsg='';return alcDelMsg()}const kind=$('adKind').value;
 const hit=ALC.imports.find(i=>i.kind===kind&&String(i.doc_ref||'').trim().toUpperCase()===ref)||ALC.events.find(e=>e.event_type==='receipt'&&String(e.source_ref||'').trim().toUpperCase()===ref);
 window.alcDel.dupMsg=hit?`<div class="error">⚠ Delivery ${esc(ref)} was already received on ${esc(String(hit.created_at).slice(0,10))}. Do not receive it again.</div>`:'';alcDelMsg()}
// Phone photos: shrink to a readable size and save as JPEG (also turns iPhone HEIC into JPEG where the browser can).
async function alcPrepImage(file){
 try{const bmp=await createImageBitmap(file);const k=Math.min(1,2200/Math.max(bmp.width,bmp.height));const c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
  const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',0.85));if(blob)return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'})}catch(e){}
 return file;
}
async function alcDelFile(){
 const d=window.alcDel,files=[...($('adFile').files||[])];if(!files.length)return;alcDelSnapshot();
 d.unmatched=[];d.skipped=[];d.lines=d.lines.filter(l=>!l.fromDoc);
 const msg=t=>{d.msg=t;alcDelMsg()};msg('Preparing document…');
 try{
  d.pages=[];for(const f of files.slice(0,6)){const isPdf=/pdf/i.test(f.type)||/\.pdf$/i.test(f.name);const file=isPdf?f:await alcPrepImage(f);const buf=await file.arrayBuffer();d.pages.push({file,isPdf,buf,sha:await alcSha256(buf)})}
  if(files.length>6)toast('Only the first 6 pages are used');
  d.sha=d.pages.length===1?d.pages[0].sha:await alcSha256(new TextEncoder().encode(d.pages.map(p=>p.sha).join(':')).buffer);
  const dupe=ALC.imports.find(i=>i.file_sha256===d.sha||d.pages.some(p=>p.sha===i.file_sha256));
  if(dupe)return msg(`<div class="error">⚠ This exact document was already received (${esc(dupe.doc_ref||'')}, ${esc(String(dupe.created_at).slice(0,10))}).</div>`);
  let doc=null;
  if(d.pages.length===1&&d.pages[0].isPdf){try{const lines=await alcPdfLines(d.pages[0].buf);const r=AP().parseDelivery(lines,null);if(r.lines.length)doc=r}catch(e){}}
  msg('Uploading…');d.paths=[];for(const p of d.pages)d.paths.push(await alcUploadDoc('delivery',p.sha,p.file));
  if(!doc){msg('Reading the document… (about 20–40 seconds)');
   const {data,error}=await client.functions.invoke('scan-alcohol-delivery',{body:{store_id:alcStoreId(),paths:d.paths}});
   if(error){let m=error.message;try{m=(await error.context.json()).error||m}catch(e){}throw new Error(m)}doc=data}
  alcDelApplyDoc(doc);
 }catch(e){msg(`Document attached (${d.pages?.length||0} page${d.pages?.length===1?'':'s'}). Couldn't read it automatically: ${esc(e.message)}. Add the items by scanning or searching.`)}
}
function alcDelApplyDoc(doc){
 const d=window.alcDel;if(doc.supplier)$('adKind').value=doc.supplier;if(doc.delivery_number&&!$('adRef').value.trim())$('adRef').value=String(doc.delivery_number).trim();
 alcDelSnapshot();
 const r=AP().mapDeliveryLines(doc,ALC.products.filter(p=>p.active),ALC.aliases);
 for(const m of r.matched){const ppc=m.product.supplier_packs_per_case;const ex=d.lines.find(l=>l.product_id===m.product.id);
  if(ex){const tot=(Number(ex.cases||0)*ppc+Number(ex.loose||0))+m.packs;ex.cases=Math.floor(tot/ppc);ex.loose=tot%ppc;ex.hint+=' + '+m.label;ex.warn=[...(ex.warn||[]),...m.warn];ex.doc=(ex.doc||0)+m.packs}
  else d.lines.push({product_id:m.product.id,cases:Math.floor(m.packs/ppc),loose:Math.round((m.packs%ppc)*1000)/1000,hint:m.label+(m.byName?' · matched by name':''),warn:m.warn,code:m.code,manualCode:!!(m.byName&&m.code),fromDoc:true,doc:m.packs})}
 d.unmatched=r.unmatched;d.short=r.short||[];for(const u of d.unmatched)u.add=alcDelNewFrom(u);
 const nNew=d.unmatched.filter(u=>u.add).length,nPick=d.unmatched.length-nNew;
 const ACCT={'33267':'kincardine','33264':'port elgin'};const shipNo=(String(doc.ship_to||'').match(/\b(33267|33264)\b/)||[])[1];
 const other=stores.find(x=>x.id!==alcStoreId()&&doc.ship_to&&(doc.ship_to.toLowerCase().includes(x.name.toLowerCase())||(shipNo&&ACCT[shipNo]===x.name.toLowerCase())));
 const parts=[`Read ${(doc.lines||[]).length} lines: <b>${r.matched.length} matched</b>${nNew?`, <b>${nNew} new</b>`:''}${nPick?`, <b>${nPick} need a product</b>`:''}${d.short.length?`, <b>${d.short.length} not picked up</b>`:''}. Check each against what arrived.`];
 if(d.short.length)parts.push(`<div class="card" style="margin:6px 0;border-left:4px solid #b91c1c"><b>Ordered but not picked up</b> (nothing added to stock):<ul style="margin:4px 0 0 18px">${d.short.map(x=>`<li>${esc(x.label)}${x.product?` <span class="smalltext">(${esc(x.product.name)})</span>`:''}</li>`).join('')}</ul></div>`);
 if(other)parts.unshift(`<div class="error">⚠ This document is addressed to ${esc(other.name)}, not ${esc(alcStoreName())}.</div>`);
 for(const w of doc.warnings||[])parts.push(`<div style="color:#b45309">⚠ ${esc(w)}</div>`);
 d.msg=parts.join('');alcDelDraw();alcDelRefCheck();
}
// What a new line would be saved as, plus the closest product of the same size already in the list (in case it isn't really new).
function alcDelNewFrom(u){const n=AP().newProductFromLine(u.line);if(!n)return null;const f=AP().formatOf(n.name);
 const same=ALC.products.filter(p=>{const pf=p.active&&!p.parent_product_id&&AP().formatOf(p.name);return pf&&f&&pf.ml===f.ml&&pf.units===f.units});
 const s=AP().suggestProducts(n.name,same,1)[0];
 return {...n,qty:Number(u.qty)>0?u.qty:'',like:s&&s.score>=9?{id:s.p.id,name:s.p.name}:null}}
function alcDelNew(i){alcDelSnapshot();const u=window.alcDel.unmatched[i];if(!u)return;u.add=alcDelNewFrom(u)||{name:String(u.line?.description||'').trim(),units:1,ppc:'',qty:Number(u.qty)>0?u.qty:''};alcDelDraw()}
function alcDelUse(i,id){alcDelSnapshot();window.alcDelMI=i;window.alcDelMatchHits=[alcProd(id)];window.alcDelHtml=window.alcDelHtml||$('modal').innerHTML;alcDelMatchPick(0)}
// Saves the new products, then moves them to the received lines (so a retry never adds them twice).
async function alcDelAddNew(kind){const d=window.alcDel,done=[];
 for(const u of d.unmatched.filter(u=>u.add)){const a=u.add;
  const {data,error}=await client.rpc('storeops_alcohol_delivery_product',{p_store:alcStoreId(),p_kind:kind,p_name:a.name.trim(),p_code:u.code||null,p_code_is_alias:u.line?.order_qty!=null,p_units:Number(a.units),p_case:Number(a.ppc)});
  if(error)throw error;const p=data.product,qty=Number(a.qty),ppc=p.supplier_packs_per_case;
  const k=ALC.products.findIndex(x=>x.id===p.id);if(k>=0)ALC.products[k]=p;else ALC.products.push(p);
  d.unmatched.splice(d.unmatched.indexOf(u),1);if(data.status==='added')done.push(p.name);
  const docQty=Number(u.qty)>0?Number(u.qty):null,ex=d.lines.find(l=>l.product_id===p.id);
  if(ex){const t=Number(ex.cases||0)*ppc+Number(ex.loose||0)+qty;ex.cases=Math.floor(t/ppc);ex.loose=t%ppc;if(docQty!=null)ex.doc=(ex.doc||0)+docQty}
  else d.lines.push({product_id:p.id,cases:Math.floor(qty/ppc),loose:qty%ppc,hint:u.label,code:u.code,fromDoc:true,doc:docQty})}
 alcDelDraw();return done}
function alcDelMatch(i){
 alcDelSnapshot();const d=window.alcDel,u=d.unmatched[i];if(!u)return;window.alcDelHtml=window.alcDelHtml||$('modal').innerHTML;window.alcDelMI=i;
 const guess=(AP().descFormat(u.line?.description||'')?.words||String(u.line?.description||'').toLowerCase().replace(/[^a-z ]+/g,' ').split(/\s+/).filter(Boolean)).join(' ');
 modal(`<h2>Choose product</h2><div class="smalltext">${esc(u.label)}</div>
 <div class="field"><label>Search</label><input id="admQ" value="${esc(guess)}" placeholder="Name, UPC or LCBO #" autocomplete="off" oninput="clearTimeout(window._admT);window._admT=setTimeout(alcDelMatchRun,200)"></div>
 <div id="admHits" style="max-height:50vh;overflow-y:auto"></div>
 <div class="modal-actions"><button class="btn" onclick="alcDelRestore()">Back</button></div>`);
 alcDelMatchRun();setTimeout(()=>$('admQ')?.focus(),50)}
function alcDelMatchRun(){const box=$('admHits');if(!box)return;const q=$('admQ').value.trim();
 const words=q.toLowerCase().split(/\s+/).filter(Boolean),d=alcUpc(q);
 let hits=d&&d.length>=6?alcFind(q):words.length?ALC.products.filter(p=>p.active&&!p.parent_product_id&&words.every(w=>p.name.toLowerCase().includes(w)||String(p.supplier_code||'')===w)):[];
 hits=hits.slice(0,40);window.alcDelMatchHits=hits;
 box.innerHTML=hits.length?hits.map((p,k)=>`<button type="button" class="task" style="width:100%;text-align:left;cursor:pointer;background:none" onclick="alcDelMatchPick(${k})"><div class="task-main"><b>${esc(p.name)}</b><div class="task-meta">${p.supplier_packs_per_case}/case · ${esc(alcSupplierLabel[p.supplier]||p.supplier||'')}${p.supplier_code?' · '+esc(p.supplier_code):''}</div></div></button>`).join('')
  :`<div class="smalltext">${q?'No products match — try fewer words.':'Type a name, UPC or LCBO #.'}</div>`}
function alcDelMatchPick(k){const d=window.alcDel,i=window.alcDelMI,u=d.unmatched[i],p=(window.alcDelMatchHits||[])[k];if(!u||!p)return;
 const ppc=p.supplier_packs_per_case,qty=Number(u.qty)||0;d.unmatched.splice(i,1);
 d.lines.push({product_id:p.id,cases:Math.floor(qty/ppc),loose:qty%ppc,hint:u.label,code:u.code,manualCode:true,fromDoc:true,doc:qty,warn:qty?[]:['quantity unreadable']});alcDelRestore()}
function alcDelScanned(code){const hits=alcFind(code);alcDelRestore();if(hits.length===1)return alcDelAdd(hits[0].id);toast(hits.length?'Several matches: use Add by name':'Not in catalogue: '+code)}
function alcDelSearch(){alcDelSnapshot();const q=prompt('Product name, UPC or LCBO #');if(!q)return;const hits=alcFind(q);if(!hits.length)return toast('No products match');if(hits.length===1)return alcDelAdd(hits[0].id);
 const html=$('modal').innerHTML;window.alcDelHtml=html;modal(`<h2>Choose product</h2>${hits.map(p=>`<button class="btn" style="display:block;width:100%;text-align:left;margin:6px 0" onclick="alcDelRestore();alcDelAdd('${p.id}')">${esc(p.name)}<div class="smalltext">${p.supplier_packs_per_case}/case · ${esc(p.supplier_code||'')}</div></button>`).join('')}<div class="modal-actions"><button class="btn" onclick="alcDelRestore()">Back</button></div>`)}
function alcDelAdd(id){alcDelSnapshot();const d=window.alcDel;if(d.lines.some(l=>l.product_id===id)){toast('Already in the list');return alcDelDraw()}d.lines.push({product_id:id,cases:'',loose:''});alcDelDraw();setTimeout(()=>$('adC'+(d.lines.length-1))?.focus(),50)}
async function alcDelApply(){
 alcDelSnapshot();const d=window.alcDel,kind=$('adKind').value;
 if(!d.pages?.length)return toast('Attach the delivery document (PDF or photos)');
 // v67: the number is optional. Blank (not on the document or not readable) = the document's fingerprint; the same document still can't be received twice.
 const ref=$('adRef').value.trim()||('DOC-'+String(d.sha||'').slice(0,8).toUpperCase());const fresh=(d.unmatched||[]).filter(u=>u.add),left=(d.unmatched||[]).length-fresh.length;if(!d.lines.length&&!fresh.length)return toast('Add the items received');
 for(const u of fresh){const a=u.add,whole=(v,max)=>{const n=Number(v);return Number.isInteger(n)&&n>=1&&n<=max};
  if(String(a.name||'').trim().length<3)return toast('Enter a name for the new product');if(!whole(a.qty,10000))return toast(`Enter the packs received for ${a.name}, or skip the line`);if(!whole(a.ppc,200)||!whole(a.units,48))return toast(`Check packs per case and cans per pack for ${a.name}`)}
 if(left&&!confirm(`${left} document line(s) have no product and will be skipped. Continue?`))return;
 const build=()=>{const lines=[];for(const l of d.lines){const p=alcProd(l.product_id),c=Number(l.cases||0),x=Number(l.loose||0);
  if(!Number.isInteger(c)||c<0||x<0||!Number.isFinite(x))return null;const packs=Math.round((c*p.supplier_packs_per_case+x)*1000)/1000;
  if(packs>0)lines.push({product_id:p.id,packs,...(l.manualCode&&l.code?{alias_key:l.code}:{})})}return lines};
 let lines=build();if(!lines)return toast('Quantities must be whole numbers');
 if(!lines.length&&!fresh.length)return toast('Enter quantities');
 const total=Math.round((lines.reduce((s,l)=>s+l.packs,0)+fresh.reduce((s,u)=>s+Number(u.add.qty),0))*1000)/1000;if(!confirm(`Receive ${lines.length+fresh.length} products (${total} retail packs) on ${kind==='lcbo'?'LCBO':'Beer Store'} delivery ${ref}?${fresh.length?`\n\nNew products to add to inventory:\n${fresh.map(u=>'• '+u.add.name.trim()).join('\n')}`:''}`))return;
 $('adGo').disabled=true;
 try{if(!d.paths?.length){d.paths=[];for(const p of d.pages)d.paths.push(await alcUploadDoc('delivery',p.sha,p.file))}
  if(fresh.length){d.added=[...(d.added||[]),...await alcDelAddNew(kind)];lines=build()}
  const skipped=[...(d.skipped||[]),...(d.unmatched||[])].map(u=>({line:u.label}));
  const {data:imp,error}=await client.rpc('storeops_alcohol_apply_import',{p_store:alcStoreId(),p_kind:kind,p_sha:d.sha,p_file_name:d.pages.map(p=>p.file.name).join(', '),p_file_path:d.paths.join('\n'),p_doc_ref:ref,p_period_start:null,p_period_end:null,p_lines:lines,p_skipped:skipped,p_affects_stock:true});
  if(error)throw error;closeModal();window.alcDelHtml=null;
  let chk=null;try{chk=await alcRecordCheck(imp?.import_id,d)}catch(e){console.warn('order check',e)}
  toast(`Delivery ${ref} received: ${total} packs`+(d.added?.length?` · ${d.added.length} new product${d.added.length>1?'s':''} added`:'')+(chk?.issues?` · ⚠ ${chk.issues} item${chk.issues>1?'s':''} differ from the ${chk.order_id?'order':'document'}`:''));loadAlcohol(true);
  if(chk?.issues&&typeof ocShowCheck==='function'&&(alcOwner()||(typeof leadCan==='function'&&leadCan('invoices'))))setTimeout(()=>ocShowCheck(chk.check_id),400);
}catch(e){$('adGo').disabled=false;window.alcDel.msg=`<div class="error">${esc(alcImportErr(e))}</div>`;alcDelMsg()}
}

// ---------- Order builder (owner): editable quantities, Beer Store 48-case minimum, LCBO delivery fee tiers ----------
const ALC_BS_MIN=48;
// Beer Store minimum counts case equivalents: a 12-can case (a 12-pack, or a case of two 6-packs) is half a case; bigger cases count 1.
// Cans per case come from the name ("12X473" = 12 a pack) × packs per case, falling back to singles per pack.
function alcBsCans(p){const m=String(p.name||'').match(/(?:^|[^\d.])(\d{1,2})\s*[xX]\s*\d{3}/);const per=m?+m[1]:(+p.retail_units_per_pack||1);return per*(+p.supplier_packs_per_case||1)}
function alcBsEq(p){return alcBsCans(p)<=12?0.5:1}
const alcBsTotal=lines=>lines.reduce((a,l)=>a+l.cases*alcBsEq(l.p),0);
const alcHalf=v=>Number.isInteger(v)?String(v):String(Math.floor(v))+'½';
// LCBO delivery charge per case by order size; under 15 cases is a flat $100.
const ALC_LCBO_TIERS=[[15,4.50],[20,3.80],[25,3.10],[30,2.30],[50,2.10],[70,1.90],[100,1.70],[150,1.55],[200,1.40]];
function alcLcboFee(c){if(c<=0)return 0;if(c<15)return 100;let rate=0;for(const [min,r] of ALC_LCBO_TIERS)if(c>=min)rate=r;return Math.round(c*rate*100)/100}
const alcMoney=v=>Number(v||0).toLocaleString('en-CA',{style:'currency',currency:'CAD'});
function alcLastSales(){return ALC.imports.filter(i=>i.kind==='sales_mix'&&i.affects_stock).sort((a,b)=>b.period_end.localeCompare(a.period_end))[0]}
function alcNextDay(d){const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+1);return x.toISOString().slice(0,10)}
// Which supplier a product is ORDERED from. "Other" products in the price list are ordered with the
// Beer Store if they are beer, otherwise (wine, RTD) with the LCBO.
function alcOrderSupplier(p){if(p.supplier==='other')return String(p.category||'').toLowerCase()==='beer'?'beer_store':'lcbo';return p.supplier}
function alcOrderDays(){try{return Number(localStorage.getItem('storeops_order_days_'+alcStoreId()))||0}catch(e){return 0}}
function alcExportOrder(days){
 if(days===undefined)days=alcOrderDays();
 const basis=alcSalesBasis();const groups={};let uncounted=0;
 for(const p of ALC.products.filter(p=>p.active&&!p.parent_product_id)){const pl=alcPlan(p,basis,days);if(pl.cases==null&&pl.weekly>0)uncounted++;
  if(pl.counted&&(pl.cases>0||pl.weekly>0))(groups[alcOrderSupplier(p)]=groups[alcOrderSupplier(p)]||[]).push({p,pl,cases:pl.cases||0,suggested:pl.cases||0})}
 window.alcOrd={groups,basis,uncounted,days,sup:window.alcOrd?.sup&&groups[window.alcOrd.sup]?window.alcOrd.sup:(Object.keys(groups).find(k=>groups[k].some(l=>l.cases>0))||Object.keys(groups)[0])};
 if(!Object.keys(groups).length)return toast(uncounted?`Nothing to order yet: ${uncounted} selling products still need a count`:'Nothing to order. Import sales and count stock first.');
 alcOrderDraw();
}
function alcOrderDraw(){
 const o=window.alcOrd,sup=o.sup,lines=o.groups[sup]||[],store=alcStoreName();
 const shown=lines.filter(l=>l.cases>0||l.suggested>0).sort((a,b)=>a.p.name.localeCompare(b.p.name));
 const total=lines.reduce((a,l)=>a+l.cases,0),cost=lines.reduce((a,l)=>a+(l.p.unit_cost?l.cases*l.p.supplier_packs_per_case*l.p.unit_cost:0),0);
 let rule='';
 const eq=sup==='beer_store'?alcBsTotal(lines):total,halves=sup==='beer_store'&&lines.some(l=>l.cases>0&&alcBsEq(l.p)<1);
 if(sup==='beer_store'){const short=ALC_BS_MIN-eq;
  rule=short>0?`<div class="card" style="margin:8px 0;border-left:4px solid #d97706"><b>${alcHalf(eq)} of ${ALC_BS_MIN} cases</b>${halves?' <span class="smalltext">(12-packs count as ½)</span>':''} — ${alcHalf(short)} short of the Beer Store minimum. <button class="btn small primary" onclick="alcTopUp(${ALC_BS_MIN})">Top up to ${ALC_BS_MIN}</button><div class="smalltext">Adds cases to the products that would run out soonest. You can change any line after.</div></div>`
   :`<div class="smalltext" style="margin:8px 0">✅ ${alcHalf(eq)} cases${halves?' (12-packs count as ½)':''} — meets the ${ALC_BS_MIN}-case minimum.</div>`}
 if(sup==='lcbo'){const fee=alcLcboFee(total);let best=null;
  let near=null;for(let t=total+1;t<=total+20;t++){const f=alcLcboFee(t);if(f<fee&&!near)near={t,f};if(f<fee&&(!best||f<best.f))best={t,f}}
  const opt=x=>`<div style="margin-top:6px">Adding <b>${x.t-total}</b> case${x.t-total>1?'s':''} lowers delivery to <b>${alcMoney(x.f)}</b> (saves ${alcMoney(fee-x.f)}). <button class="btn small primary" onclick="alcTopUp(${x.t})">Add ${x.t-total}</button></div>`;
  rule=`<div class="card" style="margin:8px 0;border-left:4px solid #2563eb">LCBO delivery: <b>${alcMoney(fee)}</b> for ${total} cases${total>0&&total<15?' (flat rate under 15 cases)':total?` (${alcMoney(fee/total)}/case)`:''}.${near?opt(near):''}${best&&best.t!==near.t?opt(best):''}</div>`}
 modal(`<h2>Suggested order · ${esc(store)}</h2>
 <div class="toolbar" style="gap:6px;flex-wrap:wrap">${Object.keys(o.groups).map(k=>`<button class="btn small ${k===sup?'primary':''}" onclick="window.alcOrd.sup='${k}';alcOrderDraw()">${alcSupplierLabel[k]}</button>`).join('')}</div>
 <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0"><label style="font-weight:700">Order enough for</label><input id="alcOrdDays" type="number" min="1" max="120" step="1" inputmode="numeric" placeholder="—" value="${o.days||''}" style="width:72px"><span>days</span>
  ${[7,10,14,21,28].map(d=>`<button class="btn small ${o.days===d?'primary':''}" onclick="alcSetOrderDays(${d})">${d}</button>`).join('')}<button class="btn small ${o.days?'':'primary'}" onclick="alcSetOrderDays(0)">Each product's target</button><button class="btn small" onclick="alcSetOrderDays(Number($('alcOrdDays').value))">Apply</button></div>
 <p class="smalltext">Based on ${esc(o.basis.label)}. ${o.days?`Every product is ordered up to <b>${o.days} days</b> of stock (${alcQ(o.days/7)} weeks), replacing each product's own target${lines.some(l=>l.pl.fixed)?' — except 📌 minimums, which fill up to their set amount (flagged ⬆ if that many days of sales needs more)':''}.`:'Each product is ordered up to its own target weeks of stock, or its 📌 minimum on hand.'}${o.uncounted?` <b>${o.uncounted} selling products are not counted and are left out.</b>`:''}</p>
 ${rule}
 <div style="max-height:45vh;overflow:auto"><table class="table"><thead><tr><th>Product</th><th>Stock</th><th>Sells/wk</th><th>Suggested</th><th>Order cases</th></tr></thead><tbody>
 ${shown.map(l=>{const i=lines.indexOf(l);return `<tr><td>${esc(l.p.name)}<div class="smalltext">${esc(l.p.supplier_code||'')} · ${l.p.supplier_packs_per_case}/case${sup==='beer_store'&&alcBsEq(l.p)<1?' · counts ½ to the minimum':''}${l.p.supplier==='other'?' · alternate supplier':''}</div></td><td>${esc(alcStockText(l.p,l.pl.stock))}</td><td>${l.pl.weekly}</td><td>${l.suggested}${ALC.fixedOk?` <button class="btn small" title="Set a minimum to keep on hand" onclick="alcFixedModal('${l.p.id}',true)">${l.pl.fixed?'📌 '+esc(alcFixedText(l.p)):'📌'}</button>${l.pl.raiseTo?alcRaiseHtml(l.p,l.pl,true):''}`:''}</td><td><input type="number" min="0" step="1" inputmode="numeric" value="${l.cases}" style="width:64px" onchange="alcOrdSet(${i},this.value)"></td></tr>`}).join('')||'<tr><td colspan="5">Nothing suggested for this supplier.</td></tr>'}
 </tbody></table></div>
 <div style="margin-top:8px"><b>${total} cases</b>${sup==='beer_store'&&eq!==total?` (${alcHalf(eq)} toward the minimum)`:''}${cost?` · est. product cost ${alcMoney(cost)} before tax &amp; deposit`:''}</div>
 <div class="modal-actions"><button class="btn" onclick="alcOrdAdd()">+ Add product</button><button class="btn" onclick="closeModal()">Close</button>${ALC_UPLOAD[sup]?`<button class="btn" onclick="alcUploadFile('${sup}')" ${total?'':'disabled'} title="Just the file for the ${alcSupplierLabel[sup]} website">⬇ Upload file only</button>`:''}<button class="btn primary" onclick="alcDownloadOrder('${sup}')" ${total?'':'disabled'}>${ALC_UPLOAD[sup]?'Download CSV + upload file':'Download CSV'}</button></div>`);
}
function alcSetOrderDays(d){d=Number(d)||0;if(d&&!(Number.isInteger(d)&&d>=1&&d<=120))return toast('Enter 1 to 120 days');
 const edited=Object.values(window.alcOrd?.groups||{}).flat().some(l=>l.cases!==l.suggested);if(edited&&!confirm('Recalculate the order for the new number of days? Cases you changed by hand will be reset.'))return;
 try{d?localStorage.setItem('storeops_order_days_'+alcStoreId(),d):localStorage.removeItem('storeops_order_days_'+alcStoreId())}catch(e){}alcExportOrder(d)}
function alcOrdSet(i,v){const n=Number(v);if(!Number.isInteger(n)||n<0)return toast('Whole cases only');window.alcOrd.groups[window.alcOrd.sup][i].cases=n;alcOrderDraw()}
// Add cases one at a time to whichever product would run out soonest after this order (lowest weeks of cover).
function alcTopUp(target){
 const o=window.alcOrd,lines=o.groups[o.sup];const cand=lines.filter(l=>l.pl.weekly>0);
 if(!cand.length)return toast('No counted products with sales to top up');
 const bs=o.sup==='beer_store',w=l=>bs?alcBsEq(l.p):1;   // Beer Store: a 12-pack case only adds ½ toward the minimum
 let total=bs?alcBsTotal(lines):lines.reduce((a,l)=>a+l.cases,0);
 while(total<target-1e-9){let best=null,bc=Infinity;for(const l of cand){const cover=(l.pl.stock+l.cases*l.p.supplier_packs_per_case)/l.pl.weekly;if(cover<bc){bc=cover;best=l}}best.cases++;total+=w(best)}
 alcOrderDraw();
}
/* + Add product: search as you type, see the matches, tap the one you want (it used to add the first match without asking). */
function alcOrdAdd(){const o=window.alcOrd;if(!o)return;window.alcOrdAddHits=[];
 modal(`<h2>Add to the ${esc(alcSupplierLabel[o.sup])} order</h2>
 <div class="field"><label>Search</label><input id="aoaQ" placeholder="Name, UPC or ${o.sup==='lcbo'?'LCBO #':'code'} — e.g. coors 24, white claw mango" autocomplete="off" oninput="alcOrdAddSoon()"></div>
 <div id="aoaHits" style="max-height:52vh;overflow-y:auto"><div class="smalltext">Type at least 2 letters, or a UPC.</div></div>
 <div class="modal-actions"><button class="btn" onclick="alcOrderDraw()">Back to the order</button></div>`);
 setTimeout(()=>$('aoaQ')?.focus(),50)}
let _aoaT=null;function alcOrdAddSoon(){clearTimeout(_aoaT);_aoaT=setTimeout(alcOrdAddRun,200)}
function alcOrdAddSearch(q){const o=window.alcOrd,t=String(q||'').trim().toLowerCase();if(!t)return [];
 const ofSup=p=>alcOrderSupplier(p)===o.sup;
 const d=alcUpc(q);if(d&&d.length>=6){const r=alcFind(q).filter(ofSup);if(r.length)return r}
 if(t.length<2)return [];
 const words=t.split(/\s+/).filter(Boolean),seen=new Set(),out=[];
 for(const p0 of ALC.products){if(!p0.active)continue;const n=p0.name.toLowerCase();if(!words.every(w=>n.includes(w)||String(p0.supplier_code||'')===w))continue;
  const p=alcParentOf(p0)||p0;if(seen.has(p.id)||!p.active||!ofSup(p))continue;seen.add(p.id);out.push(p)}
 const lines=o.groups[o.sup],wk=p=>{const l=lines.find(x=>x.p.id===p.id);return l?l.pl.weekly:alcPlan(p,o.basis,o.days).weekly};
 return out.map(p=>({p,w:wk(p)||0,starts:p.name.toLowerCase().startsWith(words[0])})).sort((a,b)=>(b.starts-a.starts)||(b.w-a.w)||a.p.name.localeCompare(b.p.name)).slice(0,40).map(x=>x.p)}
function alcOrdAddRun(){const box=$('aoaHits');if(!box)return;const o=window.alcOrd,q=$('aoaQ').value,hits=alcOrdAddSearch(q);window.alcOrdAddHits=hits;
 if(!String(q).trim()||(String(q).trim().length<2&&!alcUpc(q))){box.innerHTML='<div class="smalltext">Type at least 2 letters, or a UPC.</div>';return}
 if(!hits.length){box.innerHTML=`<div class="smalltext">No ${esc(alcSupplierLabel[o.sup])} product matches "${esc(q)}". Try fewer or shorter words.</div>`;return}
 const lines=o.groups[o.sup];
 box.innerHTML=hits.map((p,i)=>{const l=lines.find(x=>x.p.id===p.id),pl=l?l.pl:alcPlan(p,o.basis,o.days);
  return `<button type="button" class="task" style="width:100%;text-align:left;cursor:pointer;background:none" onclick="alcOrdAddPick(${i})"><div class="task-main"><b>${esc(p.name)}</b>
   <div class="task-meta">${p.supplier_code?esc(p.supplier_code)+' · ':''}${p.supplier_packs_per_case} per case · stock ${alcQ(pl.stock)} · sells ${alcQ(pl.weekly)}/wk${l?` · <b>on this order: ${l.cases} case${l.cases===1?'':'s'}</b>`:''}</div></div><span class="btn small primary" style="pointer-events:none">+1 case</span></button>`}).join('')+(hits.length>=40?'<div class="smalltext">Showing the first 40 — add a word to narrow it down.</div>':'')}
function alcOrdAddPick(i){const o=window.alcOrd,p=(window.alcOrdAddHits||[])[i];if(!p)return;const lines=o.groups[o.sup];
 let l=lines.find(x=>x.p.id===p.id);if(!l){l={p,pl:alcPlan(p,o.basis,o.days),cases:0,suggested:0};lines.push(l)}l.cases++;
 toast(`Added 1 case of ${p.name} (${l.cases} on the order)`);alcOrdAddRun()}
function alcDownloadOrder(s){
 const g=window.alcOrd.groups[s].filter(l=>l.cases>0),store=alcStoreName();
 const head=['Store','Supplier','LCBO # / Code','Order Cases','Product','UPC','Packs Per Case','Singles Per Pack','Stock Packs','Weekly Sales Packs','Ordered For (weeks)','Suggested Cases','Unit Cost','Est. Cost'];
 const data=g.sort((a,b)=>a.p.name.localeCompare(b.p.name)).map(({p,pl,cases,suggested})=>[store,alcSupplierLabel[alcOrderSupplier(p)]+(p.supplier==='other'?' (alternate supplier)':''),p.supplier_code||'',cases,p.name,p.upc||'',p.supplier_packs_per_case,alcUnits(p),pl.stock,pl.weekly,alcQ(pl.weeks),suggested,p.unit_cost??'',p.unit_cost?alcQ(cases*p.supplier_packs_per_case*p.unit_cost):'']);
 const total=g.reduce((a,l)=>a+l.cases,0);
 if(s==='lcbo')data.push([],['','','','','LCBO delivery charge ('+total+' cases)','','','','','','','','',alcLcboFee(total)]);
 const cell=v=>{let t=String(v??'');if(/^[=+\-@]/.test(t)&&!/^-?\d/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
 const csv='﻿'+[head,...data].map(r=>r.map(cell).join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download=`alcohol_order_${store.replace(/\W+/g,'_')}_${s}_${dateISO()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
 alcSaveOrder(s,g).catch(e=>toast('Order downloaded, but not saved for the delivery check: '+e.message));
 if(ALC_UPLOAD[s])setTimeout(()=>alcUploadFile(s),700);
}
/* The Beer Store and LCBO websites' order upload: the same plain "sku,qty" file (their download_template.csv) — no BOM,
   Unix line endings, no blank line at the end. sku = the supplier code (Beer Store code / LCBO #), qty = cases.
   The same code on two lines is added together. */
const ALC_UPLOAD={beer_store:'beer_store_upload',lcbo:'lcbo_upload'};
function alcUploadText(lines){const by=new Map(),noCode=[],merged=new Set();
 for(const l of lines){if(!(l.cases>0))continue;const code=String(l.p.supplier_code||'').trim();if(!code){noCode.push(l.p.name);continue}
  if(by.has(code))merged.add(code);by.set(code,(by.get(code)||0)+l.cases)}
 const text=['sku,qty',...[...by].map(([c,q])=>`${/[",\n]/.test(c)?'"'+c.replace(/"/g,'""')+'"':c},${q}`)].join('\n');
 return {text,noCode,merged:[...merged],count:by.size}}
const alcBeerStoreFile=alcUploadText;
function alcUploadFile(sup){const o=window.alcOrd;if(!o||!ALC_UPLOAD[sup])return;const r=alcUploadText(o.groups[sup]||[]),lab=alcSupplierLabel[sup];
 if(!r.count)return toast(`Nothing with a${sup==='lcbo'?'n LCBO #':' '+lab+' code'} to upload`);
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([r.text],{type:'text/csv'}));a.download=`${ALC_UPLOAD[sup]}_${alcStoreName().replace(/\W+/g,'_')}_${dateISO()}.csv`;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1500);
 const warn=[r.merged.length?`code ${r.merged.join(', ')} was on two lines — cases added together`:'',r.noCode.length?`left out (no ${sup==='lcbo'?'LCBO #':lab+' code'}): ${r.noCode.slice(0,3).join(', ')}${r.noCode.length>3?'…':''}`:''].filter(Boolean);
 toast(`${lab} upload file: ${r.count} item${r.count===1?'':'s'}`+(warn.length?' · '+warn.join(' · '):''))}
function alcBeerStoreUpload(){return alcUploadFile('beer_store')}
// Save the downloaded order so the delivery can be checked against it. Downloading again the same day replaces that day's open order.
async function alcSaveOrder(s,g){
 if(s!=='beer_store'&&s!=='lcbo')return;
 const lines=g.map(({p,cases})=>({product_id:p.id,name:p.name,code:p.supplier_code||'',ppc:p.supplier_packs_per_case,cases,packs:cases*p.supplier_packs_per_case,unit_cost:p.unit_cost??null}));
 const total_cases=g.reduce((a,l)=>a+l.cases,0),est=g.reduce((a,l)=>a+(l.p.unit_cost?l.cases*l.p.supplier_packs_per_case*l.p.unit_cost:0),0);
 const row={store_id:alcStoreId(),supplier:s,order_date:dateISO(),lines,total_cases,est_cost:est?Math.round(est*100)/100:null,updated_at:new Date().toISOString()};
 const {data:ex,error:e1}=await client.from('alcohol_orders').select('id').eq('store_id',row.store_id).eq('supplier',s).eq('order_date',row.order_date).eq('status','open').limit(1);if(e1)throw e1;
 const {error}=ex?.length?await client.from('alcohol_orders').update(row).eq('id',ex[0].id):await client.from('alcohol_orders').insert(row);if(error)throw error;
 toast(`Order saved: ${total_cases} cases. The delivery will be checked against it.`);
}
// What the document billed vs what arrived, for every line (including lines received as 0).
async function alcRecordCheck(importId,d){
 if(!importId)return null;const agg=new Map();
 for(const l of d.lines){const p=alcProd(l.product_id);if(!p)continue;const r=Math.round((Number(l.cases||0)*p.supplier_packs_per_case+Number(l.loose||0))*1000)/1000;
  const a=agg.get(p.id)||{product_id:p.id,billed:null,received:0};a.received=Math.round((a.received+r)*1000)/1000;if(l.doc!=null)a.billed=Math.round(((a.billed||0)+Number(l.doc))*1000)/1000;agg.set(p.id,a)}
 const lines=[...agg.values(),...[...(d.skipped||[]),...(d.unmatched||[])].map(u=>({product_id:null,label:String(u.label||'').slice(0,200),billed:Number.isFinite(Number(u.qty))?Number(u.qty):null}))];
 const {data,error}=await client.rpc('storeops_alcohol_record_check',{p_import:importId,p_lines:lines});if(error)throw error;return data;
}

// ---------- History (owner) ----------
async function alcHistoryModal(){
 const names=Object.fromEntries(stores.map(s=>[s.id,s.name]));const label={sales_mix:'Sales report',beer_store:'Beer Store delivery',lcbo:'LCBO delivery'};
 modal(`<h2>History · ${esc(alcStoreName())}</h2><div style="max-height:60vh;overflow:auto"><table class="table"><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th>Products</th><th></th></tr></thead><tbody>
 ${ALC.imports.map(i=>`<tr><td>${esc(String(i.created_at).slice(0,10))}</td><td>${label[i.kind]}${i.kind==='sales_mix'&&!i.affects_stock?' (history only)':''}</td><td>${esc(i.doc_ref||`${i.period_start} to ${i.period_end}`)}</td><td>${i.line_count}${(i.skipped||[]).length?` <span class="smalltext">(${i.skipped.length} skipped)</span>`:''}</td><td>${i.file_path?String(i.file_path).split('\n').map((fp,k,a)=>`<button class="btn small" onclick="alcOpenDoc('${esc(fp)}')">${a.length>1?'Page '+(k+1):'View'}</button>`).join(' '):''}</td></tr>`).join('')||'<tr><td colspan="5">Nothing imported yet.</td></tr>'}
 </tbody></table>
 ${(()=>{const mv=ALC.events.filter(e=>e.reason).slice().reverse().slice(0,200);const lbl={transfer_out:'⇄ Sent',transfer_in:'⇄ Received',damaged:'🗑 Damaged'};
  return `<h3 style="margin-top:18px">Transfers &amp; damaged</h3>${mv.length?`<table class="table"><thead><tr><th>Date</th><th>Type</th><th>Product</th><th>Qty</th><th>Note</th></tr></thead><tbody>${mv.map(e=>{const p=alcProd(e.product_id);return `<tr><td>${esc(String(e.created_at).slice(0,10))}</td><td>${lbl[e.reason]||esc(e.reason)}</td><td>${esc(p?.name||'?')}</td><td>${p?esc(alcCountWords(p,Math.abs(alcN(e.quantity_packs)))):Math.abs(alcN(e.quantity_packs))}</td><td class="smalltext">${esc(e.notes||'')}</td></tr>`}).join('')}</tbody></table>`:'<div class="smalltext">None yet.</div>'}`})()}
 </div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);
}
async function alcOpenDoc(path){const w=window.open('','_blank');const {data,error}=await client.storage.from('storeops-alcohol').createSignedUrl(path,600);if(error){w?.close();return toast(error.message)}if(w)w.location=data.signedUrl;else location.href=data.signedUrl}


// ---------- Owner: transfer to the other store / remove damaged stock ----------
function alcMoveModal(id,fromScan,tab){
 if(!alcOwner())return toast('Only the owner can transfer or remove stock');
 let p=ALC.products.find(x=>x.id===id);if(!p)return;let via=null;const par=alcParentOf(p);if(par){via=p;p=par;id=p.id}
 const u=alcUnits(p),ppc=p.supplier_packs_per_case,{stock,counted}=alcStock(id);const others=stores.filter(s=>s.id!==alcStoreId());
 tab=tab==='transfer'&&others.length?'transfer':'damaged';
 const inp=k=>`<input id="${k}" type="number" min="0" step="1" inputmode="numeric" oninput="alcMoveTotal(${ppc},${u},${stock},'${tab}')" enterkeyhint="done" onkeydown="if(event.key==='Enter'){event.preventDefault();$('amSave').click()}">`;
 modal(`<h2>${tab==='transfer'?'⇄ Transfer to other store':'🗑 Remove damaged'}</h2><b>${esc(p.name)}</b>${via?`<div class="smalltext">📦 You scanned <b>${esc(via.name)}</b> — singles come out of this pack.</div>`:''}
 <div class="notice" style="margin:10px 0">${esc(alcStoreName())} stock: <b>${counted||stock?esc(alcCountWords(p,stock)):'not counted yet'}</b></div>
 <div class="row" style="gap:6px;margin-bottom:6px"><button class="btn small ${tab==='damaged'?'primary':''}" onclick="alcMoveModal('${id}',${fromScan?'true':'false'},'damaged')">🗑 Damaged</button>${others.length?`<button class="btn small ${tab==='transfer'?'primary':''}" onclick="alcMoveModal('${id}',${fromScan?'true':'false'},'transfer')">⇄ Transfer</button>`:''}</div>
 ${tab==='transfer'?`<div class="field"><label>Send to</label><select id="amTo">${others.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>`:''}
 <div class="form-grid"><div class="field"><label>Cases <span class="smalltext">(${ppc} ${u>1?u+'-packs':'singles'} per case)</span></label>${inp('amCases')}</div>
 <div class="field"><label>${u>1?`${u}-packs`:'Singles'}</label>${inp('amLoose')}</div>
 ${u>1?`<div class="field"><label>Singles <span class="smalltext">(loose)</span></label>${inp('amSingles')}</div>`:''}</div>
 <div id="amTotal" style="font-size:14px;font-weight:700"></div>
 <div class="field"><label>${tab==='transfer'?'Note (optional)':'Reason / note (optional)'}</label><input id="amNote" placeholder="${tab==='transfer'?'e.g. ran out at Port Elgin':'e.g. dropped case, leaking cans, expired'}"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="amSave" onclick="alcSaveMove('${id}',${fromScan?'true':'false'},'${tab}')">${tab==='transfer'?'Transfer':'Remove from stock'}</button></div>`);
 setTimeout(()=>$('amLoose')?.focus(),50);
}
function alcMoveQty(ppc,u){return Math.round((alcN($('amCases')?.value)*ppc+alcN($('amLoose')?.value)+alcN($('amSingles')?.value)/u)*1000)/1000}
function alcMoveTotal(ppc,u,stock,tab){const t=alcMoveQty(ppc,u),fake={retail_units_per_pack:u,supplier_packs_per_case:ppc},el=$('amTotal');if(!el)return;
 if(!(t>0)){el.textContent='';return}const left=Math.round((stock-t)*1000)/1000,to=$('amTo');
 el.innerHTML=`${tab==='transfer'?`Moving ${esc(alcCountWords(fake,t))} to ${esc(to?to.options[to.selectedIndex].text:'')}`:`Removing ${esc(alcCountWords(fake,t))}`} → ${esc(alcStoreName())} left: ${left<0?'<span style="color:var(--bad)">':''}${esc(left<0?left+' (more than in stock)':alcCountWords(fake,left))}${left<0?'</span>':''}`}
async function alcSaveMove(id,again,tab){
 const p=alcProd(id),ppc=p.supplier_packs_per_case,u=alcUnits(p);const vals=['amCases','amLoose','amSingles'].map(k=>$(k)?.value??'');
 if(vals.every(v=>v===''))return toast(tab==='transfer'?'Enter how many to transfer':'Enter how many to remove');
 if(!vals.every(v=>v===''||(Number.isInteger(Number(v))&&Number(v)>=0)))return toast('Enter whole numbers');
 const qty=alcMoveQty(ppc,u);if(!(qty>0))return toast('Enter a number above 0');
 const {stock}=alcStock(id);if(qty>stock+1e-9&&!confirm(`That is more than the ${alcCountWords(p,stock)} the app shows in stock. Continue anyway?`))return;
 $('amSave').disabled=true;const note=$('amNote').value.trim()||null;
 const {data,error}=tab==='transfer'?await client.rpc('storeops_alcohol_transfer',{p_product:id,p_to_store:$('amTo').value,p_packs:qty,p_note:note}):await client.rpc('storeops_alcohol_write_off',{p_product:id,p_packs:qty,p_note:note});
 if(error){$('amSave').disabled=false;return toast(error.message)}
 toast(tab==='transfer'?`Moved ${alcCountWords(p,qty)} to ${data.to_store}${data.created?' (added to its product list)':''}`:`Removed ${alcCountWords(p,qty)} as damaged`);
 await loadAlcohol(true);if(again)alcStartScan('move');else closeModal();
}

/* ---------- v44zk: fixed on-hand target (packs), an alternative to target weeks ---------- */
function alcFixed(p){const t=Number(p?.target_packs);return ALC.fixedOk&&t>0?t:0}
// show / edit in cases when it's whole cases, otherwise packs
function alcFixedQty(p){const t=alcFixed(p);if(!t)return {qty:null,unit:'cases'};const c=t/p.supplier_packs_per_case;return Number.isInteger(alcQ(c))&&c>=1?{qty:alcQ(c),unit:'cases'}:{qty:alcQ(t),unit:'packs'}}
function alcFixedText(p){const q=alcFixedQty(p);return q.qty==null?'':`${q.qty} ${q.unit==='cases'?(q.qty===1?'case':'cases'):(q.qty===1?'pack':'packs')}`}
function alcFixedRead(v,unit,perCase){if(String(v).trim()==='')return null;const n=Number(v);if(!(n>0))return false;return alcQ(unit==='cases'?n*perCase:n)}
// ⬆ flag: sales over the target weeks need more than the owner's minimum; one tap raises it to that (whole cases)
function alcRaiseHtml(p,pl,inOrder){const c=pl.raiseTo/p.supplier_packs_per_case,txt=`${alcQ(c)} case${c===1?'':'s'}`;
 return `<div class="alc-raise"><span>⬆ Sales need about ${txt}</span> <button class="btn small" onclick="alcRaiseFixed('${p.id}',${pl.raiseTo},${inOrder?'true':'false'})">Raise to ${txt}</button></div>`}
async function alcRaiseFixed(id,packs,inOrder){window._alcFixedBack=inOrder;const p=ALC.products.find(x=>x.id===id);if(!p)return;
 const {error}=await client.from('alcohol_products').update({target_packs:packs}).eq('id',id);if(error)return toast(error.message);p.target_packs=packs;toast(`Minimum for ${p.name} raised to ${alcFixedText(p)}`);
 if(inOrder&&window.alcOrd){alcFixedRefreshOrder(p)}else loadAlcohol(true)}
function alcFixedRefreshOrder(p){const o=window.alcOrd;for(const ls of Object.values(o.groups))for(const l of ls)if(l.p.id===p.id){const was=l.cases===l.suggested;l.pl=alcPlan(p,o.basis,o.days);l.suggested=l.pl.cases||0;if(was)l.cases=l.suggested}alcOrderDraw()}
function alcFixedModal(id,fromOrder){const p=ALC.products.find(x=>x.id===id);if(!p)return;const q=alcFixedQty(p),back=fromOrder?'alcOrderDraw()':'closeModal()';
 window._alcFixedBack=fromOrder;
 modal(`<h2>📌 Minimum on hand · ${esc(p.name)}</h2><div class="smalltext">${p.supplier_packs_per_case} packs per case · now: ${alcFixed(p)?esc(alcFixedText(p))+' minimum':alcN(p.target_weeks)+' weeks of sales'}</div>
 <div class="row" style="gap:6px;margin-top:12px"><input id="afQty" type="number" min="0" step="0.5" style="width:90px" value="${q.qty??''}" placeholder="e.g. 3"><select id="afUnit" style="width:auto"><option value="cases" ${q.unit==='cases'?'selected':''}>cases</option><option value="packs" ${q.unit==='packs'?'selected':''}>packs</option></select></div>
 <div class="smalltext" style="margin-top:6px">The order fills up to this. If sales over ${alcN(p.target_weeks)} weeks call for more, it's flagged ⬆ so you can raise it. Leave blank to go back to ${alcN(p.target_weeks)} weeks of sales.</div>
 <div class="modal-actions"><button class="btn" onclick="${fromOrder?'alcOrderDraw()':'closeModal()'}">Cancel</button><button class="btn primary" onclick="alcFixedSave('${id}')">Save</button></div>`)}
async function alcFixedSave(id){const p=ALC.products.find(x=>x.id===id);const r=alcFixedRead($('afQty').value,$('afUnit').value,p.supplier_packs_per_case);if(r===false)return toast('Enter more than 0, or leave blank');
 const {error}=await client.from('alcohol_products').update({target_packs:r}).eq('id',id);if(error)return toast(error.message);p.target_packs=r;
 toast(r?`Keeping ${alcFixedText(p)} of ${p.name} on hand`:`${p.name} back to weeks of sales`);
 if(window._alcFixedBack&&window.alcOrd)alcFixedRefreshOrder(p);else{closeModal();loadAlcohol(true)}}
Object.assign(window,{alcFixedModal,alcFixedSave,alcRaiseFixed});
(function(){if(document.getElementById('alcRaiseStyle'))return;const st=document.createElement('style');st.id='alcRaiseStyle';st.textContent='.alc-raise{margin-top:4px;padding:4px 8px;border-radius:8px;background:#fff6e0;border:1px solid #f5c26b;color:#92400e;font-size:12px;font-weight:700;display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap}';document.head.appendChild(st)})();
