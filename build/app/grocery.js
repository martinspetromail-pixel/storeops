/* StoreOps v44w – Suggested orders for Core-Mark, Walmart, Frito Lay and other grocery suppliers.
   Weekly Bulloch sales + pricebook items + invoices (where each item is actually bought).
   An order refills what sold since the last order for that supplier, in its pack size; part packs carry forward. */
const _groRender=render;
render=function(){if(page==='orders'){if(!groCan()){page='dashboard';return _groRender()}$('content').classList.remove('is-home');return renderOrders()}return _groRender()};
const groCan=()=>profile?.role==='owner'||(typeof leadCan==='function'&&leadCan('orders'));
const GRO={store:null,items:[],byKey:new Map(),byBc:new Map(),srcBy:new Map(),sources:[],orders:[],imports:[],names:new Map(),sup:null,view:null,soldNow:null};
const groKey=s=>String(s||'').toLowerCase().replace(/[^a-z]/g,'').slice(0,4);
const GRO_NAMES={core:'Core-Mark',walm:'Walmart',frit:'Frito Lay',peps:'Pepsi',coca:'Coca-Cola',redb:'Red Bull',kris:'Krispy Kernels',grea:'Great Canadian Meat',jack:"Jack Link's",cost:'Costco',sobe:'Sobeys',impe:'BAT (Imperial Tobacco)'};
const groSupName=k=>GRO_NAMES[k]||GRO.names.get(k)||k;
const groMoney=v=>Number(v||0).toLocaleString('en-CA',{style:'currency',currency:'CAD'});
const groQ=n=>Math.round(Number(n||0)*1000)/1000;
const groStore=()=>selectedStoreId&&selectedStoreId!=='ALL'?selectedStoreId:null;
const groStoreName=()=>stores.find(s=>s.id===GRO.store)?.name||'';
const groAddDays=(d,n)=>{const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
const groRound=()=>{try{return Number(localStorage.getItem('storeops_gro_round'))||1}catch(e){return 1}};
// Tobacco and alcohol are ordered on their own pages (Tobacco Stock, Alcohol), so the Core-Mark list leaves them off unless the owner set the item to Core-Mark.
const GRO_OTHER_RE=/cigar|cigs?\b|tobac|vape|vapou?r|heated tob|smokl|nicotine|zonnic|\bcig paper|rolling paper|beer|wine|liquor|spirits|alcohol|lcbo/i;
const groOtherPage=it=>!it.order_from&&GRO_OTHER_RE.test(it.department||'');
const groCmUom=()=>{try{return localStorage.getItem('storeops_cm_uom_gro')||'CS'}catch(e){return 'CS'}};
async function groRpcAll(fn,args){const out=[];for(let n=0;;n+=1000){const {data,error}=await client.rpc(fn,args).range(n,n+999);if(error)throw error;out.push(...(data||[]));if((data||[]).length<1000)return out}}

async function groLoad(){
 GRO.store=groStore();
 const [items,sources,ord,imp]=await Promise.all([alcRowsAll('tab_items',q=>q),groRpcAll('storeops_grocery_sources',{p_days:240}),
  client.from('grocery_orders').select('*').eq('store_id',GRO.store).order('sales_through',{ascending:false}).order('created_at',{ascending:false}).limit(400),
  client.from('grocery_sales_imports').select('*').eq('store_id',GRO.store).order('period_end',{ascending:false})]);
 if(ord.error)throw ord.error;if(imp.error)throw imp.error;
 GRO.items=items;GRO.byBc=new Map(items.map(i=>[i.barcode,i]));GRO.byKey=new Map();
 for(const i of items){if(!i.pos_key)continue;const e=GRO.byKey.get(i.pos_key);if(!e||(!e.from_pricebook&&i.from_pricebook))GRO.byKey.set(i.pos_key,i)}
 GRO.sources=sources.sort((a,b)=>String(b.invoice_date).localeCompare(String(a.invoice_date)));GRO.srcBy=new Map();
 for(const s of GRO.sources){if(!s.barcode)continue;if(!GRO.srcBy.has(s.barcode))GRO.srcBy.set(s.barcode,[]);GRO.srcBy.get(s.barcode).push(s)}
 GRO.names=new Map();for(const i of items){const n=i.pb_supplier||i.supplier;if(n&&!GRO.names.has(groKey(n)))GRO.names.set(groKey(n),n)}for(const s of GRO.sources)if(!GRO.names.has(s.supkey))GRO.names.set(s.supkey,s.supplier);
 GRO.orders=ord.data||[];GRO.imports=imp.data||[];
}
// Where an item is ordered from, its order pack size, cost and supplier item #.
function groInfo(it){
 const src=GRO.srcBy.get(it.barcode)||[],mine=src.filter(s=>s.store_id===GRO.store),last=mine[0]||src[0],pbk=groKey(it.pb_supplier||it.supplier);
 let sk,how;
 if(it.order_from){sk=groKey(it.order_from);how='you chose'}else if(last){sk=last.supkey;how=`last bought ${last.invoice_date}`}else{sk=pbk;how='pricebook'}
 const ls=mine.find(s=>s.supkey===sk)||src.find(s=>s.supkey===sk);
 const mult=Number(it.order_mult)>0?Number(it.order_mult):ls&&Number(ls.units_per_case)>0?Number(ls.units_per_case):sk===pbk&&Number(it.pb_pack)>0?Number(it.pb_pack):1;
 const cost=ls?.unit_cost!=null?Number(ls.unit_cost):it.pb_cost!=null?Number(it.pb_cost):null;
 const code=ls?.product_code||(sk===pbk?it.vendor_code:'')||'';
 return {sk,how,mult,cost,code,desc:ls?.description||''};
}
function groSalesThrough(){return GRO.imports[0]?.period_end||null}

async function renderOrders(){
 const c=$('content');
 if(!groStore()){c.innerHTML=`<div class="page-title"><div><h1>🛒 Ordering</h1><div class="muted">Choose a store</div></div></div><div class="card">Suggested orders are per store. ${stores.map(s=>`<button class="btn" onclick="$('storeSelect').value='${s.id}';$('storeSelect').dispatchEvent(new Event('change'))">${esc(s.name)}</button>`).join(' ')}</div>`;return}
 c.innerHTML=`<div class="page-title"><div><h1>🛒 Ordering</h1><div class="muted">${esc(stores.find(s=>s.id===groStore())?.name||'')} · Core-Mark, Walmart and other suppliers</div></div></div><div id="groBody"><div class="card">Loading…</div></div>`;
 try{await groLoad()}catch(e){$('groBody').innerHTML=`<div class="card error">${esc(e.message)}</div>`;return}
 const thru=groSalesThrough();
 // which suppliers have items selling in the newest report
 let counts=new Map();
 if(GRO.imports.length){const sold=await groRpcAll('storeops_grocery_sold',{p_store:GRO.store,p_since:groAddDays(GRO.imports[0].period_start,-1)}).catch(()=>[]);GRO.soldNow=sold;
  for(const r of sold){const it=GRO.byKey.get(r.pos_key);if(!it||it.order_skip)continue;const k=groInfo(it).sk;if(k==='core'&&groOtherPage(it))continue;counts.set(k,(counts.get(k)||0)+1)}}
 for(const k of ['core','walm'])if(!counts.has(k))counts.set(k,0);
 const pri=k=>k==='core'?0:k==='walm'?1:2;const tabs=[...counts.entries()].sort((a,b)=>pri(a[0])-pri(b[0])||b[1]-a[1]);
 if(!GRO.sup||!counts.has(GRO.sup))GRO.sup='core';
 const unmatched=(GRO.soldNow||[]).filter(r=>!GRO.byKey.get(r.pos_key)).length;
 $('groBody').innerHTML=`<div class="card"><div class="toolbar" style="flex-wrap:wrap;gap:8px"><button class="btn primary" onclick="groSalesStart()">📄 Import weekly sales report</button><button class="btn" onclick="groItemSearch()">⚙ Item settings</button><button class="btn" onclick="groHelp()">How it works</button></div>
  <div class="smalltext" style="margin-top:8px">${thru?`Sales saved through <b>${esc(thru)}</b> (${GRO.imports.length} report${GRO.imports.length>1?'s':''}). Next report should start <b>${esc(groAddDays(thru,1))}</b>.`:'No sales saved yet. Import the weekly Bulloch Sales Mix Report (the same PDF as the alcohol import; importing it there saves it here too).'} ${GRO.items.length?`${GRO.items.length.toLocaleString()} pricebook items.`:'<b>Upload your vendor pricebooks (Payroll → Staff tabs) first.</b>'}${unmatched?` ${unmatched} items in the last report aren't in any pricebook (fuel, lottery, tobacco, alcohol, or vendors without a pricebook).`:''}</div></div>
  <div class="card" style="margin-top:16px"><div class="toolbar" style="gap:6px;flex-wrap:wrap">${tabs.map(([k,n])=>`<button class="btn small ${k===GRO.sup?'primary':''}" onclick="GRO.sup='${k}';groDrawSup()">${esc(groSupName(k))}${n?` · ${n}`:''}</button>`).join('')}</div><div id="groSup" style="margin-top:12px"></div></div>`;
 groDrawSup();
}

async function groDrawSup(){
 document.querySelectorAll('#groBody .toolbar .btn.small').forEach(b=>b.classList.toggle('primary',b.textContent.startsWith(groSupName(GRO.sup))));
 const box=$('groSup'),sk=GRO.sup,name=groSupName(sk);if(!box)return;
 const last=GRO.orders.find(o=>o.supkey===sk);
 if(!last){const def=groSalesThrough()?groAddDays(groSalesThrough(),-7):dateISO();
  box.innerHTML=`<h3>${esc(name)}</h3><p class="smalltext">To start, tell StoreOps when you last placed a ${esc(name)} order. Everything sold after that date counts toward the first suggested order, assuming the shelves were full then.</p>
  <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><label style="font-weight:700">Last ${esc(name)} order covered sales up to</label><input type="date" id="groStart" value="${def}"><button class="btn primary" onclick="groSetStart('${sk}')">Start</button></div>${groLinkHint(sk)}`;return}
 box.innerHTML='<div class="smalltext">Working out the order…</div>';
 let sold;try{sold=await groRpcAll('storeops_grocery_sold',{p_store:GRO.store,p_since:last.sales_through})}catch(e){box.innerHTML=`<div class="error">${esc(e.message)}</div>`;return}
 const carry=new Map((Array.isArray(last.lines)?last.lines:[]).map(l=>[l.barcode,Number(l.carry||0)]));const rows=new Map();const th=groRound();
 let other=0;const add=(it,u)=>{if(!it||it.order_skip)return;const inf=groInfo(it);if(inf.sk!==sk)return;if(sk==='core'&&groOtherPage(it)){other++;return}const r=rows.get(it.barcode)||{it,inf,sold:0,carry:carry.get(it.barcode)||0};r.sold+=u;rows.set(it.barcode,r)};
 for(const s of sold)add(GRO.byKey.get(s.pos_key),Number(s.units)||0);
 for(const [bc,cv] of carry)if(cv&&!rows.has(bc))add(GRO.byBc.get(bc),0);
 const list=[...rows.values()].map(r=>{r.need=groQ(r.sold+r.carry);r.suggested=r.need>0?Math.max(0,Math.floor(r.need/r.inf.mult+(1-th)+1e-9)):0;r.order=r.suggested;return r});
 const thru=sold[0]?.sales_through||last.sales_through;
 GRO.view={sk,last,thru,list,other};groDrawList();
}
function groDrawList(){
 const v=GRO.view,box=$('groSup'),name=groSupName(v.sk);if(!box||!v)return;
 const on=v.list.filter(r=>r.order>0).sort((a,b)=>String(a.it.department||'').localeCompare(String(b.it.department||''))||a.it.name.localeCompare(b.it.name));
 const below=v.list.filter(r=>r.order<=0&&r.need>0).length;
 const units=on.reduce((a,r)=>a+r.order*r.inf.mult,0),cost=on.reduce((a,r)=>a+(r.inf.cost!=null?r.order*r.inf.mult*r.inf.cost:0),0);
 const inv=groInvoicesSince(v.sk,v.last);
 const th=groRound();
 box.innerHTML=`<h3>${esc(name)} · suggested order</h3>
 <p class="smalltext">${v.thru>v.last.sales_through?`What sold from <b>${esc(groAddDays(v.last.sales_through,1))}</b> to <b>${esc(v.thru)}</b>${v.last.kind==='placed'?`, since your last order on ${esc(v.last.placed_on)}`:''}, plus part packs carried from before, in ${esc(name)} pack sizes.`:`No new sales since your last order (sales are saved through ${esc(v.last.sales_through)}). Anything below was sold earlier but not on that order, so it's still owed.`} ${below?`${below} more item${below>1?'s have':' has'} sold less than a pack so far and will be ordered later.`:''}</p>
 <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:6px"><span class="smalltext">Order a pack once</span>${[[1,'a full pack'],[0.75,'¾'],[0.5,'half']].map(([x,l])=>`<button class="btn small ${th===x?'primary':''}" onclick="groSetRound(${x})">${l}</button>`).join('')}<span class="smalltext">has sold</span></div>
 ${inv.length?`<div class="card" style="margin:8px 0;border-left:4px solid #2563eb">${inv.length} ${esc(name)} invoice${inv.length>1?'s':''} since this order started (${inv.map(i=>esc(i.date)).join(', ')}). <button class="btn small primary" onclick="groCompareInvoice()">Compare with what you actually ordered</button></div>`:''}
 <div style="max-height:52vh;overflow:auto"><table class="table"><thead><tr><th>Item</th><th>Sold</th><th>Carried</th><th>Pack</th><th>Order</th><th>Cost</th></tr></thead><tbody>
 ${on.map(r=>{const i=v.list.indexOf(r);return `<tr><td>${esc(r.it.name)}<div class="smalltext">${r.inf.code?'#'+esc(r.inf.code)+' · ':''}${esc(r.it.department||'')} · <span title="where this supplier choice came from">${esc(r.inf.how)}</span> <a href="#" onclick="groItemModal('${esc(r.it.barcode)}');return false">⚙</a></div></td><td>${groQ(r.sold)}</td><td>${groQ(r.carry)||''}</td><td>${r.inf.mult}</td><td><input type="number" min="0" step="1" inputmode="numeric" value="${r.order}" style="width:60px" onchange="groSetQty(${i},this.value)">${r.order!==r.suggested?`<div class="smalltext">suggested ${r.suggested}</div>`:''}</td><td>${r.inf.cost!=null?groMoney(r.order*r.inf.mult*r.inf.cost):'—'}</td></tr>`}).join('')||`<tr><td colspan="6">Nothing to order from ${esc(name)} yet.</td></tr>`}
 </tbody></table></div>
 <div style="margin-top:8px"><b>${on.length} items · ${on.reduce((a,r)=>a+r.order,0)} packs (${groQ(units)} units)</b>${cost?` · est. ${groMoney(cost)} before tax`:''}</div>
 <div class="toolbar" style="gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn" onclick="groAddItem()">+ Add item</button>${v.sk==='core'?`<button class="btn primary" onclick="groCmExport()" ${on.length?'':'disabled'}>⬇ Core-Mark import file</button>`:''}<button class="btn" onclick="groCsv()" ${on.length?'':'disabled'}>⬇ ${v.sk==='walm'?'Shopping list':v.sk==='core'?'Order list':'Order file'} (CSV)</button><button class="btn ${v.sk==='core'?'':'primary'}" onclick="groMarkOrdered()">✓ I placed this order</button><button class="btn" onclick="groHistory()">Past orders</button></div>
 ${v.sk==='core'?`<div class="smalltext" style="margin-top:8px">The import file is for Customer First: upload it there, check the cart, then tap ✓ I placed this order. Unit of measure <input id="groUom" value="${esc(groCmUom())}" maxlength="4" style="width:52px" onchange="groSetUom(this.value)"> (first time: try a 1-item order to check Core-Mark accepts it). ${v.other?`${v.other} tobacco and alcohol item${v.other>1?'s are':' is'} left off: they're ordered on Tobacco Stock and Alcohol.`:''}</div>`:''}
 ${groLinkHint(v.sk)}`;
}
function groSetUom(v){v=String(v||'').trim().toUpperCase();if(!/^[A-Z]{1,4}$/.test(v)){toast('Unit of measure is a short code like CS');$('groUom').value=groCmUom();return}try{localStorage.setItem('storeops_cm_uom_gro',v)}catch(e){}toast('Saved')}
// Core-Mark Customer First import (same layout as the tobacco order, tstCmFile): SKU,UPC,UOM,Quantity,Shelf Tags.
// Uses the Core-Mark item # when known, else the item's UPC. Same item # twice is added together.
function groCmLines(){const v=GRO.view,uom=groCmUom(),by=new Map();
 for(const r of v.list.filter(r=>r.order>0).sort((a,b)=>a.it.name.localeCompare(b.it.name))){const sku=String(r.inf.code||'').trim(),upc=sku?'':String(r.it.barcode||'').trim(),k=(sku||'U'+upc);
  const l=by.get(k)||{sku,upc,uom,qty:0,name:r.it.name};l.qty+=r.order;by.set(k,l)}
 return [...by.values()]}
function groCmFile(lines){const q=x=>/[",\r\n]/.test(String(x))?`"${String(x).replace(/"/g,'""')}"`:String(x);
 return '\ufeff'+['SKU,UPC,UOM,Quantity,Shelf Tags',...lines.map(l=>[q(l.sku),q(l.upc),q(l.uom),String(l.qty),''].join(','))].join('\r\n')+'\r\n'}
function groCmExport(){const lines=groCmLines();if(!lines.length)return;
 const bad=lines.filter(l=>!l.sku&&!l.upc);if(bad.length)return toast(`${bad[0].name} has no Core-Mark item # or UPC`);
 if(lines.some(l=>!(l.qty>=1&&l.qty<=9999)))return toast('Quantities must be 1 to 9,999');
 const text=groCmFile(lines),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/vnd.ms-excel'}));
 a.download=`CoreMark_Import_Store_Items_${groStoreName().replace(/\s+/g,'_')}_${dateISO()}.xls`;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
 const n=lines.filter(l=>!l.sku).length;toast(`Import file downloaded${n?` · ${n} item${n>1?'s':''} by UPC (no Core-Mark # yet)`:''}. Upload it in Customer First, then tap ✓ I placed this order.`)}
function groSetRound(x){try{localStorage.setItem('storeops_gro_round',x)}catch(e){}groDrawSup()}
function groSetQty(i,val){const n=Number(val);if(!Number.isInteger(n)||n<0)return toast('Whole packs only');GRO.view.list[i].order=n;groDrawList()}
function groAddItem(){const q=prompt('Item name or barcode');if(!q)return;const k=q.replace(/[^A-Za-z0-9%]/g,'').toUpperCase();
 const hits=GRO.items.filter(i=>i.barcode===q.trim()||(i.pos_key||'').includes(k)).slice(0,20);if(!hits.length)return toast('No pricebook item matches');
 const it=hits[0],v=GRO.view;let r=v.list.find(x=>x.it.barcode===it.barcode);if(!r){r={it,inf:groInfo(it),sold:0,carry:0,need:0,suggested:0,order:0};v.list.push(r)}
 r.order++;toast(`Added 1 pack of ${it.name}`+(hits.length>1?` (${hits.length} matched; type more for another)`:'')+(r.inf.sk!==v.sk?` · usually from ${groSupName(r.inf.sk)}`:''));groDrawList()}
function groLinkHint(sk){const n=new Set(GRO.sources.filter(s=>s.supkey===sk&&!s.barcode&&s.store_id===GRO.store).map(s=>s.line_key)).size;
 return n?`<div class="smalltext" style="margin-top:10px">${n} ${esc(groSupName(sk))} invoice item${n>1?'s are':' is'} not linked to a pricebook item yet. <button class="btn small" onclick="groLinkModal('${sk}')">Link them</button> so StoreOps learns you buy them from ${esc(groSupName(sk))}.</div>`:''}
async function groSetStart(sk){const d=$('groStart').value;if(!d)return toast('Pick a date');
 const {error}=await client.from('grocery_orders').insert({store_id:GRO.store,supkey:sk,supplier:groSupName(sk),kind:'start',source:'start',placed_on:d,sales_through:d});if(error)return toast(error.message);
 await groLoad();groDrawSup()}
function groOrderLines(useInvoice){const v=GRO.view;
 return v.list.map(r=>{const ordered=useInvoice?(useInvoice.get(r.it.barcode)||0):r.order;return {barcode:r.it.barcode,name:r.it.name,code:r.inf.code,mult:r.inf.mult,sold:groQ(r.sold),carry_in:groQ(r.carry),suggested:r.suggested,ordered:groQ(ordered),carry:groQ(r.need-ordered*r.inf.mult),cost:r.inf.cost}}).filter(l=>l.ordered||l.carry||l.suggested)}
async function groSaveOrder(lines,source,invoiceId){const v=GRO.view;
 const row={store_id:GRO.store,supkey:v.sk,supplier:groSupName(v.sk),kind:'placed',source,placed_on:dateISO(),sales_through:v.thru,lines,total_packs:groQ(lines.reduce((a,l)=>a+l.ordered,0)),est_cost:Math.round(lines.reduce((a,l)=>a+(l.cost!=null?l.ordered*l.mult*l.cost:0),0)*100)/100,invoice_id:invoiceId||null};
 const {error}=await client.from('grocery_orders').insert(row);if(error)throw error}
async function groMarkOrdered(){const v=GRO.view;const lines=groOrderLines();const packs=lines.reduce((a,l)=>a+l.ordered,0);
 if(!confirm(`Record this ${groSupName(v.sk)} order (${packs} packs) as placed?\n\nThe next suggestion will start from sales after ${v.thru}. Anything sold but not ordered carries forward.`))return;
 try{await groSaveOrder(lines,'storeops');toast('Order recorded');await groLoad();groDrawSup()}catch(e){toast(e.message)}}
// Invoices from this supplier at this store, since the order period started and not already used.
function groInvoicesSince(sk,last){const used=new Set(GRO.orders.map(o=>o.invoice_id).filter(Boolean));const by=new Map();
 for(const s of GRO.sources)if(s.supkey===sk&&s.store_id===GRO.store&&s.invoice_date>=last.placed_on&&!used.has(s.invoice_id)){if(!by.has(s.invoice_id))by.set(s.invoice_id,{id:s.invoice_id,date:s.invoice_date,lines:[]});by.get(s.invoice_id).lines.push(s)}
 return [...by.values()]}
function groCompareInvoice(){const v=GRO.view,inv=groInvoicesSince(v.sk,v.last);if(!inv.length)return;
 const got=new Map();const unlinked=[];for(const i of inv)for(const s of i.lines){if(!s.barcode){unlinked.push(s);continue}const it=GRO.byBc.get(s.barcode);const mult=it?groInfo(it).mult:1;
  const units=Number(s.quantity||0)*(Number(s.units_per_case)>0?Number(s.units_per_case):mult);got.set(s.barcode,(got.get(s.barcode)||0)+units/mult)}
 const bcs=new Set([...v.list.filter(r=>r.suggested>0).map(r=>r.it.barcode),...got.keys()]);
 const rows=[...bcs].map(bc=>{const r=v.list.find(x=>x.it.barcode===bc);const it=r?.it||GRO.byBc.get(bc);return {name:it?.name||bc,sug:r?.suggested||0,got:groQ(got.get(bc)||0)}}).sort((a,b)=>Math.abs(b.got-b.sug)-Math.abs(a.got-a.sug)||a.name.localeCompare(b.name));
 const same=rows.filter(r=>r.sug===r.got).length;window._groInv={got,ids:inv.map(i=>i.id)};
 modal(`<h2>${esc(groSupName(v.sk))}: suggestion vs invoice</h2><p class="smalltext">Invoice${inv.length>1?'s':''} ${inv.map(i=>esc(i.date)).join(', ')}. <b>${same} of ${rows.length}</b> items matched the suggestion exactly. In packs. The suggestion uses sales up to ${esc(v.thru)}, which may include days after you ordered.</p>
 <div style="max-height:50vh;overflow:auto"><table class="table"><thead><tr><th>Item</th><th>Suggested</th><th>You ordered</th></tr></thead><tbody>${rows.map(r=>`<tr style="${r.sug!==r.got?'background:#fff7ed':''}"><td>${esc(r.name)}</td><td>${r.sug}</td><td>${r.got}</td></tr>`).join('')}</tbody></table>
 ${unlinked.length?`<div class="smalltext" style="margin-top:6px"><b>${unlinked.length} invoice lines aren't linked to a pricebook item</b> and aren't compared: ${unlinked.slice(0,12).map(s=>esc(s.description)).join('; ')}${unlinked.length>12?'…':''}</div>`:''}</div>
 <p class="smalltext">Use the invoice as what you ordered: the next suggestion starts after ${esc(v.thru)}, and anything sold but not on the invoice carries forward. Items ordered beyond what sold count against the next order.</p>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button><button class="btn primary" onclick="groUseInvoice()">Use invoice as my order</button></div>`)}
async function groUseInvoice(){const x=window._groInv;if(!x)return;try{await groSaveOrder(groOrderLines(x.got),'invoice',x.ids[0]);closeModal();toast('Invoice recorded as this order');await groLoad();groDrawSup()}catch(e){toast(e.message)}}
function groCsv(){const v=GRO.view,on=v.list.filter(r=>r.order>0).sort((a,b)=>String(a.it.department||'').localeCompare(String(b.it.department||''))||a.it.name.localeCompare(b.it.name));
 const cell=x=>{let t=String(x??'');if(/^[=+\-@]/.test(t)&&!/^-?\d/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
 const head=v.sk==='walm'?['Department','Item','Walmart description','Quantity','Units','UPC','Unit cost','Est. cost']:['Item Number','Quantity','Description','UPC','Pack','Units','Department','Unit Cost','Est. Cost'];
 const rows=on.map(r=>{const u=r.order*r.inf.mult,c=r.inf.cost!=null?groQ(u*r.inf.cost):'';return v.sk==='walm'?[r.it.department||'',r.it.name,r.inf.desc,r.order,u,r.it.barcode,r.inf.cost??'',c]:[r.inf.code,r.order,r.it.name,r.it.barcode,r.inf.mult,u,r.it.department||'',r.inf.cost??'',c]});
 const csv='﻿'+[head,...rows].map(r=>r.map(cell).join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 a.download=`${groSupName(v.sk).replace(/\W+/g,'_')}_order_${groStoreName().replace(/\W+/g,'_')}_${dateISO()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}
function groHistory(){const sk=GRO.sup,os=GRO.orders.filter(o=>o.supkey===sk);
 modal(`<h2>${esc(groSupName(sk))} · past orders</h2><table class="table"><thead><tr><th>Placed</th><th>Sales through</th><th>Packs</th><th>Est. cost</th><th>From</th></tr></thead><tbody>${os.map(o=>`<tr><td>${esc(o.placed_on)}</td><td>${esc(o.sales_through)}</td><td>${o.kind==='start'?'—':o.total_packs}</td><td>${o.est_cost?groMoney(o.est_cost):''}</td><td>${o.kind==='start'?'starting point':o.source==='invoice'?'invoice':'StoreOps'}</td></tr>`).join('')}</tbody></table>
 <div class="modal-actions">${os[0]?`<button class="btn" onclick="groUndoLast('${os[0].id}')">Undo the latest</button>`:''}<button class="btn" onclick="closeModal()">Close</button></div>`)}
async function groUndoLast(id){if(!confirm('Remove the latest recorded order? The suggestion goes back to what it was before it.'))return;const {error}=await client.from('grocery_orders').delete().eq('id',id);if(error)return toast(error.message);closeModal();await groLoad();groDrawSup()}

// ---------- item settings ----------
function groItemSearch(){modal(`<h2>Item settings</h2><p class="smalltext">Choose where an item is ordered from, its order pack size, or stop ordering it. By default StoreOps uses the supplier you last bought it from on an invoice, otherwise its pricebook supplier.</p><input id="groIq" placeholder="Item name or barcode" oninput="groItemList()" style="width:100%"><div id="groIl" style="margin-top:8px;max-height:50vh;overflow:auto"></div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);
 const set=GRO.items.filter(i=>i.order_from||i.order_mult||i.order_skip);$('groIl').innerHTML=set.length?'<div class="smalltext"><b>Items you have changed</b></div>'+groItemRows(set):''}
function groItemRows(list){return list.slice(0,40).map(i=>{const inf=groInfo(i);return `<div class="row" style="justify-content:space-between;border-bottom:1px solid var(--line,#eee);padding:6px 0"><div>${esc(i.name)}<div class="smalltext">${esc(i.barcode)} · ${i.order_skip?'not ordered':esc(groSupName(inf.sk))+' · pack '+inf.mult+' · '+esc(inf.how)}</div></div><button class="btn small" onclick="groItemModal('${esc(i.barcode)}')">Change</button></div>`}).join('')}
function groItemList(){const q=$('groIq').value.trim();if(q.length<2)return;const k=q.replace(/[^A-Za-z0-9%]/g,'').toUpperCase();$('groIl').innerHTML=groItemRows(GRO.items.filter(i=>i.barcode===q||(i.pos_key||'').includes(k)))||'<div class="smalltext">No match</div>'}
function groItemModal(bc){const it=GRO.byBc.get(bc);if(!it)return;const auto=groInfo({...it,order_from:null,order_mult:null});
 const sups=[...new Set(['core','walm',...GRO.names.keys()])].filter(Boolean);
 modal(`<h2>${esc(it.name)}</h2><div class="smalltext">${esc(it.barcode)}${it.vendor_code?' · pricebook #'+esc(it.vendor_code):''} · ${esc(it.pb_supplier||it.supplier||'')}</div>
 <div class="field"><label>Order from</label><select id="groIf"><option value="">Automatic (${esc(groSupName(auto.sk))}, ${esc(auto.how)})</option>${sups.map(k=>`<option value="${esc(groSupName(k))}" ${it.order_from&&groKey(it.order_from)===k?'selected':''}>${esc(groSupName(k))}</option>`).join('')}</select></div>
 <div class="field"><label>Order pack size (units per pack you order)</label><input id="groIm" type="number" min="1" step="1" placeholder="Automatic (${auto.mult})" value="${it.order_mult??''}"></div>
 <label class="row" style="gap:8px"><input type="checkbox" id="groIs" style="width:auto" ${it.order_skip?'checked':''}> Don't order this item</label>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="groItemSave('${esc(bc)}')">Save</button></div>`)}
async function groItemSave(bc){const m=$('groIm').value.trim();const {error}=await client.rpc('storeops_grocery_item_set',{p_barcode:bc,p_order_from:$('groIf').value||null,p_mult:m?Number(m):null,p_skip:$('groIs').checked});if(error)return toast(error.message);
 const it=GRO.byBc.get(bc);Object.assign(it,{order_from:$('groIf').value||null,order_mult:m?Number(m):null,order_skip:$('groIs').checked});closeModal();toast('Saved');if(GRO.view)groDrawSup()}

// ---------- link invoice lines (e.g. Walmart receipts) to pricebook items ----------
function groLinkModal(sk){const seen=new Map();for(const s of GRO.sources)if(s.supkey===sk&&!s.barcode&&s.store_id===GRO.store&&!seen.has(s.line_key))seen.set(s.line_key,s);window._groLink={sk,lines:[...seen.values()]};
 modal(`<h2>Link ${esc(groSupName(sk))} items</h2><p class="smalltext">Pick the pricebook item for each invoice line. StoreOps remembers it, so future invoices are linked automatically and the item is ordered from ${esc(groSupName(sk))}.</p><div style="max-height:56vh;overflow:auto">${window._groLink.lines.map((s,i)=>`<div class="card" style="margin:6px 0" id="groL${i}"><b>${esc(s.description)}</b><div class="smalltext">${s.product_code?'#'+esc(s.product_code)+' · ':''}${esc(s.invoice_date)}${s.unit_cost!=null?' · '+groMoney(s.unit_cost)+' each':''}</div><div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><button class="btn small" onclick="groSuggest(${i})">Find matches</button><button class="btn small" onclick="groLinkSearch(${i})">Search</button></div><div id="groLs${i}"></div></div>`).join('')}</div><div class="modal-actions"><button class="btn" onclick="closeModal();groDrawSup()">Done</button></div>`)}
async function groSuggest(i){const s=window._groLink.lines[i];const {data,error}=await client.rpc('storeops_grocery_suggest',{p_desc:s.description});if(error)return toast(error.message);groLinkChoices(i,(data||[]).map(d=>GRO.byBc.get(d.barcode)).filter(Boolean))}
function groLinkSearch(i){const q=prompt('Pricebook item name or barcode');if(!q)return;const k=q.replace(/[^A-Za-z0-9%]/g,'').toUpperCase();groLinkChoices(i,GRO.items.filter(x=>x.barcode===q.trim()||(x.pos_key||'').includes(k)).slice(0,10))}
function groLinkChoices(i,list){$('groLs'+i).innerHTML=list.length?list.map(it=>`<button class="btn small" style="display:block;width:100%;text-align:left;margin-top:4px" onclick="groLink(${i},'${esc(it.barcode)}')">${esc(it.name)} <span class="smalltext">${esc(it.barcode)} · ${esc(it.pb_supplier||it.supplier||'')}</span></button>`).join(''):'<div class="smalltext">No matches; try Search.</div>'}
async function groLink(i,bc){const s=window._groLink.lines[i];const {error}=await client.from('grocery_item_links').upsert({supkey:window._groLink.sk,line_key:s.line_key,barcode:bc},{onConflict:'supkey,line_key'});if(error)return toast(error.message);
 for(const x of GRO.sources)if(x.supkey===window._groLink.sk&&x.line_key===s.line_key){x.barcode=bc;if(!GRO.srcBy.has(bc))GRO.srcBy.set(bc,[]);GRO.srcBy.get(bc).push(x)}
 GRO.srcBy.get(bc)?.sort((a,b)=>String(b.invoice_date).localeCompare(String(a.invoice_date)));
 $('groL'+i).innerHTML=`<b>${esc(s.description)}</b><div class="smalltext">✅ Linked to ${esc(GRO.byBc.get(bc)?.name||bc)}</div>`}

// ---------- weekly sales import ----------
function groSalesStart(){const thru=groSalesThrough();
 modal(`<h2>Import weekly sales</h2><p class="smalltext">Choose the Bulloch Sales Mix Report PDF for <b>${esc(groStoreName())}</b>.${thru?` Run it starting <b>${esc(groAddDays(thru,1))}</b>.`:''} Importing it on the Alcohol page (applied to stock) saves it here too, so you only need one of the two.</p><input type="file" id="groSFile" accept="application/pdf,.pdf"><div id="groSOut" class="smalltext" style="margin-top:8px"></div><div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="groSGo" onclick="groSalesRead()">Import</button></div>`)}
async function groSalesRead(){const f=$('groSFile').files[0];if(!f)return toast('Choose the PDF');$('groSGo').disabled=true;$('groSOut').textContent='Reading…';
 try{const buf=await f.arrayBuffer();const r=await groSaveSales(GRO.store,await alcSha256(buf),f.name,await alcPdfLines(buf),true);
  $('groSOut').innerHTML=r.duplicate?'This report was already saved.':`✓ ${r.lines} items saved for ${esc(r.start)} to ${esc(r.end)}.`;toast('Sales saved');setTimeout(()=>{closeModal();renderOrders()},900)}
 catch(e){$('groSGo').disabled=false;$('groSOut').innerHTML=`<div class="error">${esc(String(e.message||e).replace(/^OVERLAP:\s*/,''))}</div>`}}
// Shared with the alcohol import. checkStore: refuse a report from the other store.
async function groSaveSales(storeId,sha,fileName,lines,checkStore){
 const r=AP().parseSalesAll(lines);const store=stores.find(s=>s.id===storeId)?.name||'';const norm=x=>String(x||'').toLowerCase().replace(/[^a-z]/g,'');
 if(checkStore&&r.storeName&&!norm(r.storeName).includes(norm(store))&&stores.some(x=>x.id!==storeId&&norm(r.storeName).includes(norm(x.name))))throw new Error(`This report is for ${r.storeName}, but ${store} is selected.`);
 if(!r.items.length)throw new Error('No items found in this report.');
 const {data,error}=await client.rpc('storeops_grocery_import',{p_store:storeId,p_sha:sha,p_file:fileName,p_start:r.periodStart,p_end:r.periodEnd,p_lines:r.items.map(i=>({key:i.key,name:i.name,department:i.department,units:i.units,net:i.net}))});
 if(error)throw error;return {...data,start:r.periodStart,end:r.periodEnd}}
function groHelp(){modal(`<h2>How suggested orders work</h2><ul class="smalltext" style="line-height:1.6">
 <li><b>Sales:</b> import the weekly Bulloch Sales Mix Report (or import it on the Alcohol page; it's saved here too). Item names are matched to your vendor pricebooks.</li>
 <li><b>Where each item comes from:</b> the supplier you last bought it from on an invoice (so items you buy at Walmart move to the Walmart list once a Walmart receipt is in StoreOps), otherwise its pricebook supplier. You can override any item under Item settings.</li>
 <li><b>How much:</b> what sold since your last order from that supplier, in that supplier's pack size. Part packs carry forward, and ordering more than sold counts against the next order. It assumes the shelves were full at the starting point.</li>
 <li><b>Shadow mode:</b> keep ordering as usual. When the supplier's invoice comes into StoreOps, compare it with the suggestion, then use the invoice as your order so the next suggestion starts from there.</li>
 <li><b>Core-Mark upload:</b> ⬇ Core-Mark import file makes the Customer First upload sheet from your pricebook's Core-Mark item numbers (UPC when there's none). Tobacco and alcohol are left off; they're ordered on Tobacco Stock and Alcohol.</li>
 <li>Shrink, damage and theft aren't in sales, so check fast sellers now and then.</li></ul><div class="modal-actions"><button class="btn primary" onclick="closeModal()">OK</button></div>`)}
