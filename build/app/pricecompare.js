/* StoreOps v68 — ⚖️ Price compare (owner, and team leads with the ordering permission). Phase 1 of weekly ordering.
   One row per item, one column per store (Core-Mark, Walmart, Food Basics, No Frills): pack price, pack size, unit cost,
   deal end, limit, stock and price age; cheapest highlighted; suggested store after the trip threshold; savings vs
   all Core-Mark. Each item ↔ store link (source_items) is checked once by the owner; prices only come from that link:
   Core-Mark from its invoices / the pricebook, the others from the weekly work-PC check of the saved product page,
   or typed in from a flyer, receipt or shelf tag. Nothing is ordered from here.
   Data: migration v44zz (buy_sources, pc_items, source_items, price_checks, price_check_runs). Math: price-math.js. */
const PC={tab:'sheet',q:'',cat:'',only:'',sort:'spend',days:28,loaded:false,busy:false};
const pcMoney=v=>v==null||!isFinite(+v)?'':'$'+(+v).toFixed(2);
const pcUnitMoney=v=>v==null||!isFinite(+v)?'':'$'+(+v).toFixed(Math.abs(+v)<1?3:2);
const pcToday=()=>dateISO();
const PC_DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const PC_SEARCH={walmart:'https://www.walmart.ca/en/search?q=',foodbasics:'https://www.foodbasics.ca/search?filter=',nofrills:'https://www.nofrills.ca/en/search?search-bar='};
function pcAllowed(){return profile?.role==='owner'}

async function pcLoad(){PC.busy=true;
 const from=new Date(Date.parse(pcToday()+'T12:00:00Z')-PC.days*864e5).toISOString().slice(0,10);
 const q=async p=>{const {data,error}=await p;if(error)throw error;return data||[]};
 const [sources,items,cands,runs]=await Promise.all([
  q(client.from('buy_sources').select('*').order('sort')),
  q(client.from('pc_items').select('*')),
  q(client.rpc('storeops_pc_candidates',{p_from:from})),
  q(client.from('price_check_runs').select('*').order('started_at',{ascending:false}).limit(10))]);
 PC.sources=sources;PC.cands=cands;PC.runs=runs;PC.items=items;
 const bcs=items.map(i=>i.barcode);
 PC.tab_items=bcs.length?await q(client.from('tab_items').select('barcode,name,department,retail_price,pb_supplier,supplier,vendor_code,pb_pack,pb_case_cost').in('barcode',bcs)):[];
 PC.maps=bcs.length?await q(client.from('source_items').select('*').in('barcode',bcs)):[];
 const ids=PC.maps.map(m=>m.id);PC.checks=[];
 for(let i=0;i<ids.length;i+=150){PC.checks.push(...await q(client.from('price_checks').select('*').in('source_item_id',ids.slice(i,i+150)).order('checked_at',{ascending:false}).order('id',{ascending:false}).limit(5000)))}
 PC.latest=new Map();for(const c of PC.checks)if(!PC.latest.has(c.source_item_id))PC.latest.set(c.source_item_id,c);
 PC.lastOk=new Map();for(const c of PC.checks)if(c.status==='ok'&&!PC.lastOk.has(c.source_item_id))PC.lastOk.set(c.source_item_id,c);
 PC.loaded=true;PC.busy=false;pcBuild()}

// rows for the sheet: item info, weekly sales, offers per store, and the plan
function pcBuild(){const today=pcToday(),srcById=new Map(PC.sources.map(s=>[s.id,s])),candBy=new Map(PC.cands.map(c=>[c.barcode,c])),tiBy=new Map(PC.tab_items.map(t=>[t.barcode,t]));
 PC.rows=PC.items.map(it=>{const t=tiBy.get(it.barcode)||{},c=candBy.get(it.barcode);
  const weekly=c&&c.days?(+c.units)*7/c.days:0,need=Math.ceil(weekly-1e-9);
  const maps=PC.maps.filter(m=>m.barcode===it.barcode);
  const offers=maps.map(m=>{const s=srcById.get(m.source_id);const latest=PC.latest.get(m.id),ok=PC.lastOk.get(m.id);
   return {key:s?.key,map:m,upp:+m.units_per_pack,status:m.status,chk:latest&&latest.status==='ok'?latest:null,shown:ok||null,latest}}).filter(o=>o.key);
  const shelfWeeks=it.shelf_life_days?it.shelf_life_days/7:null;
  const extraOk=shelfWeeks!=null?Math.max(0,Math.floor(weekly*(Math.min(shelfWeeks,8)-1))):need;
  return {barcode:it.barcode,it,t,c,weekly,need,offers,extraOk,name:t.name||c?.name||it.barcode,dept:t.department||c?.department||'',retail:t.retail_price}});
 PC.plan=pcPlan(PC.rows.map(r=>({barcode:r.barcode,need:r.need,extraOk:r.extraOk,offers:r.offers})),PC.sources,today);
 const pBy=new Map(PC.plan.items.map(p=>[p.barcode,p]));
 const base=PC.sources.find(s=>s.is_baseline)?.key;
 for(const r of PC.rows){r.p=pBy.get(r.barcode);
  // best usable offer per store (lowest unit cost), and the cheapest store overall
  r.best={};for(const o of r.offers){const u=o.shown?pcUnitCost(o.shown,o.upp,today):null;o.u=u;o.usable=pcUsable(o,today);
   const cur=r.best[o.key];if(!cur||(o.usable&&!cur.usable)||(o.usable===cur.usable&&u&&(!cur.u||u.unit<cur.u.unit)))r.best[o.key]=o}
  let ch=null;for(const o of Object.values(r.best))if(o.usable&&o.u&&(!ch||o.u.unit<ch.u.unit-1e-9))ch=o;r.cheapest=ch?.key||null;
  const bo=r.best[base];r.baseUnit=bo?.usable&&bo.u?bo.u.unit:null;
  r.spend=r.weekly*(r.baseUnit??(+r.c?.cost_each||0));
  r.save=r.p?.baseline&&r.p.plan&&!r.p.plan.short?r.p.baseline.needCost-r.p.plan.needCost:null;
  r.attention=PC.sources.some(s=>s.active&&!r.offers.some(o=>o.key===s.key))||r.offers.some(o=>o.status==='proposed'||o.status==='broken'||(o.status==='verified'&&!o.usable))}}

function renderPriceCompare(){if(!pcAllowed()){page='dashboard';return render()}
 $('content').innerHTML=`<div class="page-title"><div><h1>⚖️ Price compare</h1><div class="muted">Where each item is cheapest this week: Core-Mark, Walmart, Food Basics or No Frills. Nothing is ordered from here.</div></div>
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn small" onclick="pcCsv()">⬇ CSV</button><button class="btn small" onclick="pcExcel()">⬇ Excel</button><button class="btn small" onclick="pcHelp()">How it works</button></div></div>
  <div class="row" style="gap:6px;margin-bottom:10px">${[['sheet','Sheet'],['items','Items to compare'],['stores','Stores']].map(([k,l])=>`<button class="btn ${PC.tab===k?'primary':''}" onclick="pcTab('${k}')">${l}</button>`).join('')}</div>
  <div id="pcBody"><div class="card smalltext">Loading…</div></div>`;
 if(!PC.loaded&&!PC.busy)pcLoad().then(pcDraw).catch(e=>{PC.busy=false;$('pcBody').innerHTML=`<div class="card">Couldn't load: ${esc(e.message||String(e))}</div>`});else if(PC.loaded)pcDraw()}
function pcTab(k){PC.tab=k;renderPriceCompare()}
async function pcReload(){PC.loaded=false;await pcLoad();pcDraw()}
function pcDraw(){if(page!=='prices'||!$('pcBody'))return;({sheet:pcDrawSheet,items:pcDrawItems,stores:pcDrawStores}[PC.tab]||pcDrawSheet)()}

/* ---------- Sheet ---------- */
function pcSources(){return PC.sources.filter(s=>s.active)}
function pcCell(r,s){const o=r.best[s.key];const today=pcToday();
 if(!o)return `<td class="pc-cell pc-none" onclick="pcOpen('${esc(r.barcode)}','${s.key}')"><span class="smalltext">+ link</span></td>`;
 if(o.status==='not_carried')return `<td class="pc-cell pc-none" onclick="pcOpen('${esc(r.barcode)}','${s.key}')"><span class="smalltext">not carried</span></td>`;
 const c=o.shown,u=o.u,age=c?pcAge(c.price_date,today):null,st=o.status;
 const flag=st==='proposed'?'<span class="pc-tag warn">check link</span>':st==='broken'?'<span class="pc-tag bad">broken link</span>':o.latest&&o.latest.status!=='ok'?`<span class="pc-tag bad">${esc(o.latest.status.replace('_',' '))}</span>`:'';
 if(!c||!u)return `<td class="pc-cell" onclick="pcOpen('${esc(r.barcode)}','${s.key}')">${flag}<span class="smalltext">no price yet</span></td>`;
 const deal=u.multibuy?`${u.multibuy.qty} for ${pcMoney(u.multibuy.price)}`:u.deal?'sale':'';
 return `<td class="pc-cell ${r.cheapest===s.key?'pc-best':''} ${o.usable?'':'pc-unusable'}" onclick="pcOpen('${esc(r.barcode)}','${s.key}')">${flag}
  <div class="pc-unit">${pcUnitMoney(u.unit)}<span class="smalltext"> each</span></div>
  <div class="smalltext">${pcMoney(u.pack)} / ${+o.upp}${deal?` · <b>${esc(deal)}</b>`:''}${c.sale_ends&&u.deal?` · ends ${esc(c.sale_ends.slice(5))}`:''}${u.limit?` · limit ${u.limit}`:''}${c.in_stock==='no'?' · <b>out of stock</b>':''}</div>
  <div class="smalltext pc-age ${age.cls}">${esc(c.method)} · ${age.days===0?'today':age.days+'d ago'}</div></td>`}
function pcFiltered(){let rows=PC.rows.slice();const q=PC.q.trim().toLowerCase();
 if(q)rows=rows.filter(r=>r.name.toLowerCase().includes(q)||r.barcode.includes(q));
 if(PC.cat)rows=rows.filter(r=>r.dept===PC.cat);
 if(PC.only==='save')rows=rows.filter(r=>r.save>0.004);
 if(PC.only==='attention')rows=rows.filter(r=>r.attention);
 const by={spend:(a,b)=>b.spend-a.spend,save:(a,b)=>(b.save??-1e9)-(a.save??-1e9),name:(a,b)=>a.name.localeCompare(b.name)}[PC.sort];return rows.sort(by)}
function pcDrawSheet(){const srcs=pcSources(),P=PC.plan,cats=[...new Set(PC.rows.map(r=>r.dept).filter(Boolean))].sort();
 if(!PC.rows.length){$('pcBody').innerHTML=`<div class="card"><p>No items picked yet.</p><button class="btn primary" onclick="pcTab('items')">Pick items to compare</button></div>`;return}
 const rows=pcFiltered(),blocked=PC.sources.filter(s=>s.blocked_at),todo=PC.rows.filter(r=>r.attention).length;
 const storeLine=s=>{const x=P.stores[s.key];if(!x)return'';return `<tr><td>${esc(s.name)}</td><td>${x.items}</td><td>${pcMoney(x.cost)}</td><td>${s.is_baseline?'—':pcMoney(x.net)}</td><td class="smalltext">${esc(x.reason)}${x.under_minimum?` · <b>under the ${pcMoney(s.order_minimum)} minimum</b>`:''}</td></tr>`};
 $('pcBody').innerHTML=`${blocked.map(s=>`<div class="notice">⛔ ${esc(s.name)}'s website refused the weekly price check (${esc(s.blocked_note||'')}). Its prices aren't being updated automatically; add them from flyers or receipts, or clear it on the Stores tab to try again.</div>`).join('')}
  <div class="card"><div class="row" style="gap:18px;flex-wrap:wrap">
   <div><div class="smalltext">One week of sales, cheapest stores</div><div style="font-size:1.5em;font-weight:700">${pcMoney(P.total)}</div></div>
   <div><div class="smalltext">Same items all from Core-Mark</div><div style="font-size:1.5em;font-weight:700">${pcMoney(P.baselineTotal)}</div></div>
   <div><div class="smalltext">Savings vs all Core-Mark</div><div style="font-size:1.5em;font-weight:700;color:var(--green,#15803d)">${pcMoney(P.savingsVsBaseline)}</div></div>
   <div><div class="smalltext">Need your check</div><div style="font-size:1.5em;font-weight:700">${todo}</div></div></div>
   <table class="table" style="margin-top:10px"><thead><tr><th>Store</th><th>Items</th><th>Basket</th><th>Saves after fees</th><th></th></tr></thead><tbody>${srcs.map(storeLine).join('')}</tbody></table>
   <div class="smalltext">A store only gets items if its basket saves more than its trip threshold after fees. Savings count only the units you need (extra from rounding up to a case isn't counted as spending). Qty = one week of sales until on-hand counts are in.</div></div>
  <div class="card"><div class="toolbar" style="gap:8px;flex-wrap:wrap">
   <input id="pcQ" type="search" placeholder="Search item or UPC" value="${esc(PC.q)}" oninput="PC.q=this.value;pcDrawRows()" style="flex:1;min-width:180px">
   <select onchange="PC.cat=this.value;pcDrawRows()"><option value="">All categories</option>${cats.map(c=>`<option ${PC.cat===c?'selected':''}>${esc(c)}</option>`).join('')}</select>
   <select onchange="PC.only=this.value;pcDrawRows()"><option value="">All items</option><option value="save" ${PC.only==='save'?'selected':''}>Cheaper than Core-Mark</option><option value="attention" ${PC.only==='attention'?'selected':''}>Needs your check</option></select>
   <select onchange="PC.sort=this.value;pcDrawRows()"><option value="spend" ${PC.sort==='spend'?'selected':''}>Sort: spend</option><option value="save" ${PC.sort==='save'?'selected':''}>Sort: savings</option><option value="name" ${PC.sort==='name'?'selected':''}>Sort: name</option></select></div>
   <div style="overflow:auto;margin-top:8px"><table class="table pc-sheet"><thead><tr><th>Item</th><th>Retail</th><th>Sold / wk</th><th>On hand</th><th>Qty</th>${srcs.map(s=>`<th>${esc(s.name)}</th>`).join('')}<th>Suggested</th><th>Line cost</th><th>Saves vs Core-Mark</th></tr></thead><tbody id="pcRows"></tbody></table></div></div>
  <style>.pc-sheet td,.pc-sheet th{vertical-align:top;white-space:nowrap}.pc-cell{cursor:pointer;min-width:120px}.pc-cell:hover{background:#f5f7fb}.pc-best{background:#dcfce7!important;outline:2px solid #16a34a}.pc-unusable{opacity:.55}.pc-unit{font-weight:700}.pc-age.fresh{color:#15803d}.pc-age.aging{color:#b45309}.pc-age.stale{color:#b91c1c}.pc-tag{display:inline-block;font-size:.72em;padding:0 5px;border-radius:6px;margin-bottom:2px}.pc-tag.warn{background:#fef3c7}.pc-tag.bad{background:#fee2e2}.pc-none{color:#888}</style>`;
 pcDrawRows()}
function pcSuggest(r){if(!r.p||!r.need)return {txt:r.need?'—':'no sales',cost:null};const name=k=>PC.sources.find(s=>s.key===k)?.name||k;
 const lines=r.p.plan.lines;if(!lines.length)return {txt:'no usable price',cost:null};
 return {txt:lines.map(l=>`${name(l.key)} ${l.packs} × ${+l.units/l.packs}${l.kind!=='regular'?' ('+l.kind+')':''}`).join(' + ')+(r.p.plan.short?` · ${r.p.plan.short} short`:''),cost:r.p.plan.cost}}
function pcDrawRows(){const el=$('pcRows');if(!el)return;const srcs=pcSources();
 el.innerHTML=pcFiltered().map(r=>{const sg=pcSuggest(r);return `<tr><td><b>${esc(r.name)}</b><div class="smalltext">${esc(r.barcode)} · ${esc(r.dept)}</div></td><td>${pcMoney(r.retail)}</td><td>${r.weekly?r.weekly.toFixed(1):'0'}</td><td class="smalltext">not counted</td><td>${r.need}</td>
  ${srcs.map(s=>pcCell(r,s)).join('')}<td class="smalltext" style="white-space:normal;min-width:140px">${esc(sg.txt)}</td><td>${pcMoney(sg.cost)}</td><td>${r.save==null?'<span class="smalltext">no Core-Mark price</span>':`<b style="color:${r.save>0.004?'#15803d':'inherit'}">${pcMoney(r.save)}</b>`}</td></tr>`}).join('')||'<tr><td colspan="20" class="smalltext">Nothing matches.</td></tr>'}

/* ---------- One item at one store: the link and its prices ---------- */
function pcOpen(bc,key,mapId){const r=PC.rows.find(x=>x.barcode===bc),s=PC.sources.find(x=>x.key===key);if(!r||!s)return;
 const maps=r.offers.filter(o=>o.key===key).map(o=>o.map);const m=mapId==='new'?null:maps.find(x=>x.id===mapId)||r.best[key]?.map||null;
 window._pc={bc,key,map:m};const hist=m?PC.checks.filter(c=>c.source_item_id===m.id).slice(0,12):[];
 const t=r.t||{},q=encodeURIComponent((r.name||'').replace(/\s+[A-Z]{3,5}$/,'')),search=PC_SEARCH[key];
 const stLabel={proposed:'⚠ Not checked yet',verified:'✓ Checked by you',broken:'✗ Broken — check again',not_carried:'Not carried'}[m?.status]||'No link yet';
 modal(`<h2>${esc(r.name)} at ${esc(s.name)}</h2>
  <div class="smalltext">Your item: UPC <b>${esc(bc)}</b> · ${esc(r.dept)} · sells for ${pcMoney(r.retail)} each${t.vendor_code?` · Core-Mark code ${esc(t.vendor_code)}`:''}</div>
  ${maps.length>1||m?`<div class="row" style="gap:4px;margin:8px 0;flex-wrap:wrap">${maps.map(x=>`<button class="btn small ${m&&x.id===m.id?'primary':''}" onclick="pcOpen('${esc(bc)}','${key}','${x.id}')">${+x.units_per_pack} per pack</button>`).join('')}<button class="btn small" onclick="pcOpen('${esc(bc)}','${key}','new')">+ another pack size</button></div>`:''}
  <div class="card" style="margin:8px 0"><div class="row between"><b>Link</b><span class="smalltext">${stLabel}${m?.broken_reason?' · '+esc(m.broken_reason):''}</span></div>
   ${!m&&search?`<p class="smalltext">Find it on the ${esc(s.name)} website (opens in a new tab), make sure it's the same product and size, then paste its link below.</p><a class="btn small" target="_blank" rel="noopener" href="${search+q}">🔎 Search ${esc(s.name)} for “${esc(decodeURIComponent(q))}”</a> <a class="btn small" target="_blank" rel="noopener" href="${search+encodeURIComponent(bc)}">🔎 Search by UPC</a>`:''}
   <div class="field"><label>${key==='coremark'?'Core-Mark item code':'Store product number (optional)'}</label><input id="pcmSku" value="${esc(m?.store_sku||'')}"></div>
   ${key!=='coremark'?`<div class="field"><label>Product page link</label><input id="pcmUrl" placeholder="${esc(s.url_base||'https://')}" value="${esc(m?.product_url||'')}"></div>`:''}
   <div class="row" style="gap:8px"><div class="field" style="flex:2"><label>Name at ${esc(s.name)}</label><input id="pcmName" value="${esc(m?.name_seen||'')}"></div>
    <div class="field" style="flex:1"><label>Size</label><input id="pcmSize" value="${esc(m?.size_seen||'')}"></div></div>
   <div class="row" style="gap:8px"><div class="field" style="flex:1"><label>Sellable units in what they sell</label><input id="pcmUnits" type="number" min="1" step="1" value="${m?+m.units_per_pack:(key==='coremark'?(+t.pb_pack||1):1)}"></div>
    <div class="field" style="flex:1"><label>UPC shown on their page (if any)</label><input id="pcmGtin" value="${esc(m?.gtin_seen||'')}"></div></div>
   <div class="smalltext">Example: a case of 12 bottles = 12. A single = 1. A 3-pack you'd split and sell separately = 3.</div>
   <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">
    <button class="btn primary" onclick="pcMapSave('verified')">✓ Right product — save</button>
    <button class="btn" onclick="pcMapSave('${m?.status==='verified'?'verified':'proposed'}')">Save, check later</button>
    ${m?`<button class="btn" onclick="pcMapSave('broken')">✗ Wrong product</button>`:''}
    <button class="btn" onclick="pcMapSave('not_carried')">Not carried there</button></div></div>
  ${m&&m.status!=='not_carried'?`<div class="card" style="margin:8px 0"><b>Add a price</b> <span class="smalltext">(from a flyer, receipt or shelf tag; one pack as they sell it)</span>
   <div class="row" style="gap:8px;flex-wrap:wrap">
    <div class="field" style="flex:1"><label>Where from</label><select id="pcfMethod"><option value="flyer">Flyer</option><option value="receipt">Receipt</option><option value="manual">Shelf tag / website</option>${key==='coremark'?'<option value="invoice">Invoice</option>':''}</select></div>
    <div class="field" style="flex:1"><label>Price date</label><input id="pcfDate" type="date" value="${pcToday()}"></div></div>
   <div class="row" style="gap:8px;flex-wrap:wrap">
    <div class="field" style="flex:1"><label>Regular price</label><input id="pcfReg" type="number" step="0.01" min="0"></div>
    <div class="field" style="flex:1"><label>Sale price</label><input id="pcfSale" type="number" step="0.01" min="0"></div>
    <div class="field" style="flex:1"><label>Multi-buy: how many</label><input id="pcfMbq" type="number" step="1" min="2" placeholder="e.g. 2"></div>
    <div class="field" style="flex:1"><label>for $</label><input id="pcfMbp" type="number" step="0.01" min="0" placeholder="e.g. 5.00"></div></div>
   <div class="row" style="gap:8px;flex-wrap:wrap">
    <div class="field" style="flex:1"><label>Limit</label><input id="pcfLim" type="number" step="1" min="1"></div>
    <div class="field" style="flex:1"><label>Deal ends</label><input id="pcfEnds" type="date"></div>
    <div class="field" style="flex:1"><label>Deal starts</label><input id="pcfStarts" type="date"></div>
    <div class="field" style="flex:1"><label>In stock</label><select id="pcfStock"><option value="unknown">Don't know</option><option value="yes">Yes</option><option value="no">No</option></select></div></div>
   <div class="field"><label>Note</label><input id="pcfEv" placeholder="e.g. Food Basics flyer Dec 18–24, page 3"></div>
   <button class="btn primary" onclick="pcPriceSave()">Save price</button></div>
   <div class="card" style="margin:8px 0"><b>Price history</b>${hist.length?`<table class="table"><thead><tr><th>Date</th><th>From</th><th>Price</th><th>Each</th><th></th></tr></thead><tbody>${hist.map(c=>{const u=c.status==='ok'?pcUnitCost(c,m.units_per_pack,c.price_date):null;
     return `<tr><td>${esc(c.price_date)}</td><td>${esc(c.method)}</td><td>${c.status!=='ok'?`<b>${esc(c.status.replace('_',' '))}</b>`:[c.regular_price!=null?pcMoney(c.regular_price):'',c.sale_price!=null?'sale '+pcMoney(c.sale_price):'',c.multibuy_qty?`${c.multibuy_qty} for ${pcMoney(c.multibuy_price)}`:'',c.limit_qty?'limit '+c.limit_qty:'',c.sale_ends?'ends '+c.sale_ends:''].filter(Boolean).join(' · ')}</td><td>${u?pcUnitMoney(u.unit):''}</td><td class="smalltext">${esc(c.evidence||'')}</td></tr>`}).join('')}</tbody></table>`:'<div class="smalltext">No prices yet.</div>'}</div>`:''}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
async function pcMapSave(status){const x=window._pc;if(!x)return;const s=PC.sources.find(v=>v.key===x.key);
 const v=id=>($(id)?.value||'').trim(),units=Number(v('pcmUnits'));
 if(!(units>0)||!Number.isInteger(units))return toast('Sellable units must be a whole number, 1 or more');
 const url=v('pcmUrl')||null;
 if(status==='verified'){
  if(x.key==='coremark'&&!v('pcmSku'))return toast('Add the Core-Mark item code');
  if(x.key!=='coremark'&&!url)return toast('Paste the product page link first');
  if(url&&s.url_base&&!url.startsWith(s.url_base))return toast(`The link must start with ${s.url_base}`);
  if(!v('pcmName'))return toast(`Type the product name as ${s.name} shows it, so a change can be spotted later`)}
 const row={store_sku:v('pcmSku')||null,product_url:url,name_seen:v('pcmName')||null,size_seen:v('pcmSize')||null,gtin_seen:v('pcmGtin').replace(/\D/g,'')||null,units_per_pack:units,status};
 try{let id=x.map?.id;
  if(id){const {error}=await client.from('source_items').update(row).eq('id',id);if(error)throw error}
  else{const {data,error}=await client.from('source_items').insert({...row,source_id:s.id,barcode:x.bc,proposed_by:'manual'}).select('id').single();if(error)throw error;id=data.id}
  if(x.key==='coremark'&&status==='verified'){const {error}=await client.rpc('storeops_pc_refresh_coremark');if(error)throw error}
  toast(status==='verified'?'Saved as checked':'Saved');await pcReload();pcOpen(x.bc,x.key,id)}
 catch(e){toast(/duplicate|unique/i.test(e.message||'')?'That pack size is already linked for this store':e.message)}}
async function pcPriceSave(){const x=window._pc;if(!x?.map)return;const v=id=>($(id)?.value||'').trim(),n=id=>v(id)===''?null:Number(v(id));
 const row={source_item_id:x.map.id,method:v('pcfMethod'),price_date:v('pcfDate')||pcToday(),regular_price:n('pcfReg'),sale_price:n('pcfSale'),
  multibuy_qty:n('pcfMbq'),multibuy_price:n('pcfMbp'),limit_qty:n('pcfLim'),sale_ends:v('pcfEnds')||null,sale_starts:v('pcfStarts')||null,in_stock:v('pcfStock')||'unknown',status:'ok',evidence:v('pcfEv')||null};
 if(row.regular_price==null&&row.sale_price==null&&row.multibuy_price==null)return toast('Type a price');
 if((row.multibuy_qty==null)!==(row.multibuy_price==null))return toast('A multi-buy needs both how many and the price');
 if(row.multibuy_qty!=null&&!(row.multibuy_qty>=2))return toast('A multi-buy is 2 or more');
 if(row.price_date>pcToday())return toast("The price date can't be in the future");
 if(x.map.status!=='verified'&&!confirm("This link isn't checked yet, so this price won't be used until you tick ✓ Right product. Save it anyway?"))return;
 const {error}=await client.from('price_checks').insert(row);if(error)return toast(error.message);
 toast('Price saved');await pcReload();pcOpen(x.bc,x.key,x.map.id)}

/* ---------- Items to compare ---------- */
function pcDrawItems(){const c=PC.cands,n=PC.items.length;
 $('pcBody').innerHTML=`<div class="card"><p class="smalltext">Items sold in the last ${PC.days} days (both stores), linked to the pricebook by their till name, ranked by what you spend on them (units × cost).
  Tobacco, alcohol, lotto, fuel, and Coke, Pepsi, Red Bull, Jack Link's, Great Canadian Meat and Krispy Kernels are left out.</p>
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn primary" onclick="pcAddTop(20)">Add the top 20</button><button class="btn" onclick="pcProposeCm()">Link Core-Mark items by UPC</button>
  <span class="smalltext">${n} item${n===1?'':'s'} being compared.</span></div></div>
  <div class="card"><table class="table"><thead><tr><th></th><th>Item</th><th>Supplier</th><th>Sold / wk</th><th>Cost each</th><th>Spend / wk</th><th>Shelf life (days)</th></tr></thead><tbody>
  ${c.slice(0,150).map((x,i)=>{const it=PC.items.find(p=>p.barcode===x.barcode),wk=x.days?x.units*7/x.days:0;return `<tr><td><input type="checkbox" ${x.compared?'checked':''} onchange="pcToggle(${i},this.checked)"></td>
   <td>${esc(x.name)}<div class="smalltext">${esc(x.barcode)} · ${esc(x.department||'')}</div></td><td class="smalltext">${esc(x.supplier||'')}</td><td>${wk.toFixed(1)}</td><td>${pcUnitMoney(x.cost_each)}</td><td>${pcMoney(x.cost_each!=null?wk*x.cost_each:null)}</td>
   <td>${it?`<input type="number" min="1" step="1" style="width:80px" value="${it.shelf_life_days||''}" placeholder="—" onchange="pcShelf('${esc(x.barcode)}',this.value)">`:''}</td></tr>`}).join('')||'<tr><td colspan="7" class="smalltext">No sales yet.</td></tr>'}</tbody></table>
  ${c.length>150?`<div class="smalltext">Showing the top 150 of ${c.length}.</div>`:''}</div>`}
async function pcToggle(i,on){const x=PC.cands[i];if(!x)return;
 const {error}=on?await client.from('pc_items').insert({barcode:x.barcode}):await client.from('pc_items').delete().eq('barcode',x.barcode);
 if(error)return toast(error.message);x.compared=on;await pcReload()}
async function pcAddTop(n){const add=PC.cands.filter(x=>!x.compared).slice(0,Math.max(0,n-PC.items.length));if(!add.length)return toast(`Already comparing ${PC.items.length} items`);
 const {error}=await client.from('pc_items').insert(add.map(x=>({barcode:x.barcode})));if(error)return toast(error.message);
 const {data,error:e2}=await client.rpc('storeops_pc_propose_coremark');if(e2)return toast(e2.message);
 toast(`Added ${add.length} items · ${data||0} Core-Mark links to check`);await pcReload()}
async function pcProposeCm(){const {data,error}=await client.rpc('storeops_pc_propose_coremark');if(error)return toast(error.message);toast(`${data||0} Core-Mark links to check`);await pcReload()}
async function pcShelf(bc,v){const d=v===''?null:Number(v);if(d!=null&&!(d>0&&Number.isInteger(d)))return toast('Whole days');
 const {error}=await client.from('pc_items').update({shelf_life_days:d}).eq('barcode',bc);if(error)return toast(error.message);await pcReload()}

/* ---------- Stores ---------- */
function pcDrawStores(){$('pcBody').innerHTML=PC.sources.map((s,i)=>`<div class="card"><div class="row between"><h3 style="margin:0">${esc(s.name)}${s.is_baseline?' <span class="smalltext">(savings are measured against this one)</span>':''}</h3>
  <label class="smalltext"><input type="checkbox" ${s.active?'checked':''} id="pcsActive${i}"> Use this store</label></div>
  ${s.blocked_at?`<div class="notice">⛔ The website refused the price check on ${esc(String(s.blocked_at).slice(0,10))}: ${esc(s.blocked_note||'')} <button class="btn small" onclick="pcUnblock(${i})">Try again next week</button></div>`:''}
  <div class="row" style="gap:8px;flex-wrap:wrap">
   <div class="field" style="flex:2;min-width:180px"><label>Which location</label><input id="pcsBranch${i}" value="${esc(s.branch||'')}" placeholder="e.g. Port Elgin, Hwy 21"></div>
   <div class="field" style="flex:1;min-width:120px"><label>How you get it</label><select id="pcsDel${i}">${['delivery','pickup','in_store'].map(v=>`<option value="${v}" ${s.delivery===v?'selected':''}>${{delivery:'Delivery',pickup:'Pickup',in_store:'In store'}[v]}</option>`).join('')}</select></div>
   <div class="field" style="flex:1;min-width:110px"><label>Order day</label><select id="pcsOrd${i}"><option value="">—</option>${PC_DAYS.map((d,k)=>`<option value="${k}" ${s.order_weekday===k?'selected':''}>${d}</option>`).join('')}</select></div>
   <div class="field" style="flex:1;min-width:110px"><label>${s.delivery==='delivery'?'Delivery day':'Pickup day'}</label><select id="pcsPick${i}"><option value="">—</option>${PC_DAYS.map((d,k)=>`<option value="${k}" ${s.pickup_weekday===k?'selected':''}>${d}</option>`).join('')}</select></div></div>
  <div class="row" style="gap:8px;flex-wrap:wrap">
   <div class="field" style="flex:1"><label>Order minimum $</label><input id="pcsMin${i}" type="number" step="0.01" value="${s.order_minimum??''}"></div>
   <div class="field" style="flex:2"><label>Minimum note</label><input id="pcsMinN${i}" value="${esc(s.minimum_note||'')}"></div>
   <div class="field" style="flex:1"><label>Fee per order $</label><input id="pcsFee${i}" type="number" step="0.01" value="${s.fee_flat??0}"></div>
   <div class="field" style="flex:2"><label>Fee note</label><input id="pcsFeeN${i}" value="${esc(s.fee_note||'')}" placeholder="e.g. pickup fee under $50"></div>
   ${s.is_baseline?'':`<div class="field" style="flex:1"><label>Only worth the trip if it saves $</label><input id="pcsThr${i}" type="number" step="1" value="${s.trip_threshold}"></div>`}</div>
  <div class="row" style="gap:6px"><button class="btn primary" onclick="pcStoreSave(${i})">Save</button>
   ${s.key==='coremark'?`<button class="btn" onclick="pcRefreshCm()">Refresh Core-Mark prices from invoices / pricebook</button>`:`<span class="smalltext">Prices: weekly website check from the work PC (${s.price_method==='web'?'on':'off'}), plus flyers and receipts you add.</span>`}</div></div>`).join('')
  +`<div class="card"><b>Website checks (work PC)</b>${PC.runs.length?`<table class="table"><thead><tr><th>Started</th><th>Planned</th><th>OK</th><th>Failed</th><th>Blocked</th><th>Note</th></tr></thead><tbody>${PC.runs.map(r=>`<tr><td>${esc(String(r.started_at).slice(0,16).replace('T',' '))}</td><td>${r.planned}</td><td>${r.ok}</td><td>${r.failed}</td><td>${r.blocked}</td><td class="smalltext">${esc(r.note||(r.finished_at?'':'not finished'))}</td></tr>`).join('')}</tbody></table>`:'<div class="smalltext">No checks have run yet.</div>'}</div>`}
async function pcStoreSave(i){const s=PC.sources[i],v=id=>($(id)?.value??'').trim(),num=id=>v(id)===''?null:Number(v(id));
 const row={active:$('pcsActive'+i).checked,branch:v('pcsBranch'+i)||null,delivery:v('pcsDel'+i),order_weekday:num('pcsOrd'+i),pickup_weekday:num('pcsPick'+i),
  order_minimum:num('pcsMin'+i),minimum_note:v('pcsMinN'+i)||null,fee_flat:num('pcsFee'+i)??0,fee_note:v('pcsFeeN'+i)||null,updated_at:new Date().toISOString()};
 if(!s.is_baseline)row.trip_threshold=num('pcsThr'+i)??25;
 if([row.order_minimum,row.fee_flat,row.trip_threshold].some(x=>x!=null&&!(x>=0)))return toast('Amounts must be 0 or more');
 const {error}=await client.from('buy_sources').update(row).eq('id',s.id);if(error)return toast(error.message);toast('Saved');await pcReload()}
async function pcUnblock(i){const {error}=await client.from('buy_sources').update({blocked_at:null,blocked_note:null}).eq('id',PC.sources[i].id);if(error)return toast(error.message);toast('It will be tried on the next weekly check');await pcReload()}
async function pcRefreshCm(){const {data,error}=await client.rpc('storeops_pc_refresh_coremark');if(error)return toast(error.message);toast(`${data||0} Core-Mark price${data===1?'':'s'} updated`);await pcReload()}

/* ---------- Export ---------- */
function pcTable(){const srcs=pcSources(),today=pcToday();
 const head=['Item','UPC','Category','Retail','Sold per week','On hand','Qty needed (1 week)'];
 for(const s of srcs)head.push(`${s.name} pack price`,`${s.name} pack size`,`${s.name} unit cost`,`${s.name} deal ends`,`${s.name} limit`,`${s.name} in stock`,`${s.name} last checked`,`${s.name} link`);
 head.push('Cheapest','Suggested','Line cost','Savings vs Core-Mark');
 const rows=pcFiltered().map(r=>{const out=[r.name,r.barcode,r.dept,r.retail??'',+r.weekly.toFixed(2),'',r.need];
  for(const s of srcs){const o=r.best[s.key],c=o?.shown,u=o?.u;
   out.push(u?+u.pack.toFixed(2):'',o?+o.upp:'',u?+u.unit.toFixed(4):'',c&&u?.deal?c.sale_ends||'':'',u?.limit||'',c?.in_stock||'',c?c.price_date:'',o?({verified:'checked',proposed:'not checked',broken:'BROKEN',not_carried:'not carried'}[o.status]):'')}
  const sg=pcSuggest(r);out.push(PC.sources.find(s=>s.key===r.cheapest)?.name||'',sg.txt,sg.cost??'',r.save==null?'':+r.save.toFixed(2));return out});
 return [head,...rows]}
function pcCsv(){if(!PC.loaded)return;const csv=pcTable().map(r=>r.map(v=>{const s=String(v??'');return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s}).join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv'}));a.download=`price_compare_${pcToday()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
function pcExcel(){if(!PC.loaded)return;if(typeof XLSX==='undefined')return toast('Excel export needs the internet; use CSV');
 const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(pcTable());ws['!freeze']={xSplit:1,ySplit:1};XLSX.utils.book_append_sheet(wb,ws,'Price compare');
 const P=PC.plan,st=[['Store','Items','Basket','Saves after fees','Note'],...pcSources().map(s=>{const x=P.stores[s.key]||{};return [s.name,x.items||0,x.cost||0,s.is_baseline?'':x.net,x.reason||'']}),[],['Total (cheapest stores)',P.total],['Same items all Core-Mark',P.baselineTotal],['Savings',P.savingsVsBaseline]];
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(st),'Summary');XLSX.writeFile(wb,`price_compare_${pcToday()}.xlsx`)}

function pcHelp(){modal(`<h2>How Price compare works</h2><ul class="smalltext" style="line-height:1.6">
 <li><b>Each item is linked to each store once, by you.</b> Core-Mark links are proposed from the pricebook by UPC; for the other stores, search their website from the link box, check it's the same product and size, and paste the link. Prices only ever come from that link. If a page disappears or shows another product, the link is marked broken and waits for you — nothing similar is swapped in.</li>
 <li><b>Unit cost</b> = pack price ÷ sellable units in the pack, so a Core-Mark case and a Walmart single compare fairly. Multi-buys (“2 for $5”) only count when you buy 2; limits cap how many get the deal.</li>
 <li><b>Prices:</b> Core-Mark from your newest Core-Mark invoice for that item code (else the pricebook). Walmart, Food Basics and No Frills: a slow check of each saved page once a week from the work PC, plus flyer, receipt or shelf prices you add. Green = this week, amber = 1–2 weeks old, red = older (not used).</li>
 <li><b>Trip threshold:</b> a store only gets items if its basket saves more than its threshold (default $25) after fees; otherwise those items go back to the next cheapest.</li>
 <li><b>Out of stock</b> or unchecked links are never used. Quantity is one week of sales until on-hand counts start.</li>
 <li>Nothing is ordered from this page.</li></ul><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}

/* ---------- wiring: owner menu after Ordering ---------- */
if(!ownerNav.some(n=>n[0]==='prices')){const i=ownerNav.findIndex(n=>n[0]==='orders');ownerNav.splice(i>=0?i+1:ownerNav.length,0,['prices','⚖️','Price compare'])}
{const _pcRender=render;render=function(){if(page==='prices'){$('content').classList.remove('is-home');return renderPriceCompare()}return _pcRender.apply(this,arguments)}}
Object.assign(window,{PC,pcLoad,pcBuild,renderPriceCompare,pcTab,pcReload,pcDraw,pcDrawRows,pcOpen,pcMapSave,pcPriceSave,pcToggle,pcAddTop,pcProposeCm,pcShelf,pcStoreSave,pcUnblock,pcRefreshCm,pcCsv,pcExcel,pcHelp,pcTable});
