/* StoreOps v58 — 📦 Tobacco Stock (owner page), like the Alcohol page for tobacco.
   For each store: on hand now for every tobacco product, sells a week, weeks left, runs out, value, on order;
   what's out (and the sales it costs a week), money sitting in slow stock, Core-Mark order builder with the
   Core-Mark Customer First import file, and order history (an exported order counts as "on order" until a
   Core-Mark invoice for that store comes in).
   On hand now = latest submitted weekly tobacco count + Core-Mark / Imperial invoices dated on or after the count day − sales since
   (the real packs sold on days with a sales report, e.g. the daily ones from the work PC; sells a week × the other days).
   Sells a week = the sales reports ticked on Tobacco Profit. */
const TST={storeId:null,filter:'all',open:{},ord:null,orders:{},ordBusy:{},moves:null,mv:null,
 weeks:(()=>{try{return +localStorage.getItem('storeops_tob_order_weeks')||2}catch(e){return 2}})(),
 cigUom:(()=>{try{return localStorage.getItem('storeops_cm_uom_cig')||'CT'}catch(e){return 'CT'}})()};
const tstSup={coremark:'Core-Mark',imperial:'Imperial'};
const tstR1=v=>Math.round(v*10)/10;
const tstSz=p=>p.size&&!/\dx(20|25)\b/.test(p.name)?' '+p.size+'s':'';
function tstDaysBetween(a,b){return Math.round((Date.parse(b+'T12:00:00')-Date.parse(a+'T12:00:00'))/864e5)}
// Packs delivered on one invoice line (cases × units a case: 8/10 packs a carton, 1 = single packs, else cartons).
function tstLinePacks(it,p){const q=+it.quantity_cases||0,u=+it.units_per_case||0;return u===8||u===10?q*u:u===1?q:q*tprPC(p)}
const tstLocalDate=ts=>{const d=new Date(ts);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};

/* ---------- orders (history / on order) ---------- */
async function tstLoadOrders(sid){if(TST.ordBusy[sid])return;TST.ordBusy[sid]=true;
 try{const {data,error}=await client.from('smoke_orders').select('*').eq('store_id',sid).order('created_at',{ascending:false}).limit(30);if(error)throw error;
  TST.orders[sid]=data||[];await tstAutoReceive(sid)}
 catch(e){TST.orders[sid]=TST.orders[sid]||[];console.warn('tobacco orders',e)}
 TST.ordBusy[sid]=false;tstPageDraw()}
// An exported Core-Mark order is received once a Core-Mark invoice for that store is dated on or after the order day.
async function tstAutoReceive(sid){const inv=TPR.inv?.items||[];if(!inv.length)return;
 const cmDates=[...new Set(inv.filter(it=>it.inv&&it.inv.store_id===sid&&/core[\s-]*mark/i.test(it.inv.supplier||'')).map(it=>it.inv.invoice_date))];
 for(const o of TST.orders[sid]||[]){if(o.status!=='exported')continue;const d=tstLocalDate(o.created_at);
  if(cmDates.some(x=>x>=d)){const {error}=await client.from('smoke_orders').update({status:'received',received_at:new Date().toISOString()}).eq('id',o.id);if(!error){o.status='received';o.received_at=new Date().toISOString()}}}}
async function tstOrderStatus(id,status,sid){sid=sid||TST.storeId;const o=(TST.orders[sid]||[]).find(x=>x.id===id);if(!o)return;
 if(status==='cancelled'&&!confirm('Mark this order as not placed? It stops counting as on order.'))return;
 const {error}=await client.from('smoke_orders').update({status,received_at:status==='received'?new Date().toISOString():null}).eq('id',id);if(error)return toast(error.message);
 o.status=status;toast(status==='received'?'Marked received':'Marked not placed');tstPageDraw()}

/* ---------- the numbers ---------- */
// Real packs sold per product on the days from the count day to yesterday, from reports wholly inside those days (one per day).
function tstRealSince(st,count,today){const sold=new Map(),days=new Set();if(!count)return {sold,days};
 const list=st.imports.filter(i=>i.period_start>=count.count_date&&i.period_end<today&&st.parsed[i.id]).sort((a,b)=>a.period_start.localeCompare(b.period_start)||(a.bucket?1:0)-(b.bucket?1:0));
 for(const imp of list){const ds=[];for(let d=imp.period_start;d<=imp.period_end;d=aprAddDays(d,1))ds.push(d);if(ds.some(d=>days.has(d)))continue;ds.forEach(d=>days.add(d));
  for(const it of st.parsed[imp.id]){const {clean,carton}=tprClean(it.name);const p=swMatch(clean,null,swSizeFrom(clean),st.products);if(p)sold.set(p.id,(sold.get(p.id)||0)+it.units*(carton||1))}}
 return {sold,days}}
// Packs counted per product on one weekly tobacco count.
function tstCounted(st,count){const m=new Map();
 for(const l of count?.counts||[]){if(!(l.cartons!=null||l.packs!=null))continue;const p=(l.pid&&st.products.find(x=>x.id===l.pid))||swMatch(l.name,l.sku,l.size,st.products);if(p)m.set(p.id,(m.get(p.id)||0)+(+l.cartons||0)*tprPC(p)+(+l.packs||0))}
 return m}
function tstCompute(sid){return swMemo(()=>tstComputeRaw(sid))}
function tstComputeRaw(sid){const st=TPR.stores[sid];if(!st?.ready)return null;
 const c=tprCompute(sid),today=dateISO(),count=st.count,costs=tprCostMap(st);
 const weekly=new Map(),price=new Map(),kpp=new Map();
 // Sales come from every till line matched to a product, costed or not; profit per pack only where there's a cost.
 if(c&&!c.empty){for(const [id,packs] of c.soldP){weekly.set(id,packs*c.perWeek);if(packs>0)price.set(id,(c.netP.get(id)||0)/packs)}
  for(const r of c.rows)if(r.packs>0)kpp.set(r.p.id,r.keep/r.packs)}
 const counted=tstCounted(st,count);
 // Deliveries after the count, and the newest Core-Mark SKU for each product.
 const inn=new Map(),code=new Map();
 for(const it of TPR.inv?.items||[]){const inv=it.inv;if(!inv)continue;const text=it.description||'',size=swSizeFrom(text)||swSizeFrom(it.pack_size||'');
  const p=swMatch(text,it.product_code,size,st.products);if(!p)continue;
  if(/core[\s-]*mark/i.test(inv.supplier||'')&&it.product_code){const was=code.get(p.id);if(!was||was.date<inv.invoice_date)code.set(p.id,{code:String(it.product_code).trim(),date:inv.invoice_date})}
  if(count&&inv.store_id===sid&&inv.invoice_date>=count.count_date&&inv.invoice_date<=today)inn.set(p.id,(inn.get(p.id)||0)+tstLinePacks(it,p))}
 // v78: moved from / to the other store on or after the count day.
 const mv=count?tstMovesNet(sid,count.count_date,aprAddDays(today,1),new Map()):new Map();
 const onOrd=new Map();for(const o of TST.orders[sid]||[])if(o.status==='exported')for(const l of o.lines||[])if(l.pid)onOrd.set(l.pid,(onOrd.get(l.pid)||0)+(+l.packs||0));
 const days=count?Math.max(0,tstDaysBetween(count.count_date,today)):0;
 // v64: days since the count that have a sales report (daily from the work PC, or any report inside those days) use the real
 // packs sold; only the other days are estimated at the weekly rate.
 const real=tstRealSince(st,count,today),estDays=Math.max(0,days-real.days.size);
 const rows=st.products.filter(p=>p.active!==false).map(p=>{const pc=tprPC(p),w=weekly.get(p.id)||0,cnt=counted.has(p.id)?counted.get(p.id):null,got=inn.get(p.id)||0,moved=mv.get(p.id)||0;
  const now=cnt==null?null:Math.max(0,cnt+got+moved-(real.sold.get(p.id)||0)-w*estDays/7),cc=costs.get(p.id)?.carton,wl=now==null?null:w>0?now/w:null;
  return {p,pc,weekly:w,counted:cnt,delivered:got,moved,now,weeksLeft:wl,runOut:wl==null?null:aprAddDays(today,Math.floor(wl*7)),value:now!=null&&cc?now*cc/pc:null,cost:cc??null,
   code:code.get(p.id)?.code||null,onOrder:onOrd.get(p.id)||0,price:price.get(p.id)??null,keepPP:kpp.get(p.id)??null,keep:tstKeep(p),sid}});
 const cnt1=rows.filter(r=>r.now!=null),out=cnt1.filter(r=>r.weekly>0&&r.now<=0),slow=cnt1.filter(r=>r.now>0&&(r.weekly===0||r.weeksLeft>8));
 return {c,count,days,realDays:real.days.size,today,rows,costs,out,slow,
  value:cnt1.reduce((a,r)=>a+(r.value||0),0),noValue:cnt1.filter(r=>r.value==null&&r.now>0).length,
  cartons:cnt1.filter(r=>(r.p.kind||'cigarettes')==='cigarettes').reduce((a,r)=>a+r.now/r.pc,0),
  week:cnt1.filter(r=>r.weekly>0&&r.now>0&&r.weeksLeft<1).length,
  lostWeek:out.filter(r=>r.onOrder<=0).reduce((a,r)=>a+(r.price?r.weekly*r.price:0),0),
  lostProfit:out.filter(r=>r.onOrder<=0).reduce((a,r)=>a+(r.keepPP!=null?r.weekly*r.keepPP:0),0),
  slowValue:slow.reduce((a,r)=>a+(r.value||0),0),
  onOrderCtn:rows.reduce((a,r)=>a+r.onOrder/r.pc,0),
  delivered:[...inn.values()].reduce((a,v)=>a+v,0),moved:[...mv.values()].reduce((a,v)=>a+v,0),movedAny:mv.size>0}}

// 📌 Keep on hand: the product's Ideal (cartons, may be part cartons) — the same number the ExtraHub / Imperial order uses.
function tstKeep(p){return p.ideal_cartons!=null&&p.ideal_cartons!==''&&+p.ideal_cartons>0?+p.ideal_cartons:null}
function tstKeepText(r){const k=tstKeep(r.p);if(k==null)return '';const packs=Math.round(k*r.pc);return tstQty(r,packs)}
function tstKeepModal(sid,pid,fromOrder){const st=TPR.stores[sid],p=st?.products.find(x=>x.id===pid);if(!p)return;const pc=tprPC(p),k=tstKeep(p);
 const whole=k!=null&&Math.abs(k-Math.round(k))<1e-9,unit=k==null||whole||pc<=1?'ctn':'packs',val=k==null?'':unit==='ctn'?Math.round(k):Math.round(k*pc);TST._keepBack=fromOrder;
 modal(`<h2>📌 Keep on hand · ${esc(p.name+tstSz(p))}</h2><div class="smalltext">${esc(aprStoreName(sid))} · ${pc} packs per carton · now: ${k!=null?'keep '+esc(tstQty({pc},Math.round(k*pc))):TST.weeks+' weeks of sales'}</div>
  <div class="row" style="gap:6px;margin-top:12px"><input id="tkQty" type="number" min="0" step="1" inputmode="numeric" style="width:90px" value="${val}" placeholder="e.g. 3">${pc>1?`<select id="tkUnit" style="width:auto"><option value="ctn" ${unit==='ctn'?'selected':''}>cartons</option><option value="packs" ${unit==='packs'?'selected':''}>packs</option></select>`:'<span>units</span>'}</div>
  <div class="smalltext" style="margin-top:6px">The Core-Mark order fills up to this. If ${TST.weeks} weeks of sales call for more, it's flagged ⬆ so you can raise it. It's also the Ideal on the weekly count's order forms. Leave blank to go back to weeks of sales.</div>
  <div class="modal-actions"><button class="btn" onclick="${fromOrder?'tstOrderDraw()':'closeModal()'}">Cancel</button><button class="btn primary" onclick="tstKeepSave('${sid}','${pid}')">Save</button></div>`)}
async function tstKeepSave(sid,pid){const p=TPR.stores[sid]?.products.find(x=>x.id===pid);if(!p)return;const pc=tprPC(p),raw=$('tkQty').value.trim(),unit=$('tkUnit')?.value||'ctn';
 let v=null;if(raw!==''){const n=Number(raw);if(!(n>0)||!Number.isInteger(n))return toast('Whole number above 0, or leave blank');v=unit==='packs'?Math.round(n/pc*10000)/10000:n}
 const {error}=await client.from('smoke_products').update({ideal_cartons:v}).eq('id',pid);if(error)return toast(error.message);p.ideal_cartons=v;
 toast(v!=null?`Keeping ${tstQty({pc},Math.round(v*pc))} of ${p.name} on hand`:`${p.name} back to weeks of sales`);
 if(TST._keepBack&&TST.ord&&TST.ord.sid===sid){const l=TST.ord.lines.find(l=>l.r.p.id===pid);if(l){l.ideal=v;l.r.keep=v}tstOrderCalc(false);tstOrderDraw()}else{closeModal();tstPageDraw()}}
async function tstRaiseKeep(i){const l=TST.ord.lines[i],r=l.r,need=Math.ceil(TST.weeks*r.weekly/r.pc);const {error}=await client.from('smoke_products').update({ideal_cartons:need}).eq('id',r.p.id);if(error)return toast(error.message);
 r.p.ideal_cartons=need;l.ideal=need;r.keep=need;toast(`Keep on hand raised to ${need} ctn`);tstOrderCalc(false);tstOrderDraw()}
function tstLeft(r){if(r.now==null)return '<span class="smalltext">not counted</span>';if(!r.weekly)return r.now>0?'<span class="smalltext">no sales</span>':'—';
 if(r.now<=0)return '<span class="badge bad">Out</span>';const d=Math.round(r.weeksLeft*7);
 return r.weeksLeft<1?`<span class="badge bad">${d} day${d===1?'':'s'}</span>`:r.weeksLeft<2?`<span class="badge warn">${tstR1(r.weeksLeft)} wk</span>`:`${tstR1(r.weeksLeft)} wk`}
function tstQty(r,packs){const v=packs??r.now;if(v==null)return '—';const ct=Math.floor(v/r.pc+1e-9),pk=Math.round(v-ct*r.pc);return r.pc>1?`${ct} ctn${pk?` + ${pk}`:''}`:String(Math.round(v))}
function tstSetFilter(f){TST.filter=f;tstPageDraw()}
function tstToggle(k){TST.open[k]=!TST.open[k];tstPageDraw()}
const tstMore=(k,n,lim)=>n>lim?`<button class="btn small" style="margin-top:6px" onclick="tstToggle('${k}')">${TST.open[k]?'Show fewer':`Show all ${n}`}</button>`:'';

/* ---------- the page ---------- */
function renderTobaccoStock(){
 if(profile?.role!=='owner'){page='dashboard';return render()}
 const list=tprStoreList();
 if(!TST.storeId||!(TST.storeId==='BOTH'&&list.length>1)&&!list.some(s=>s.id===TST.storeId))TST.storeId=(selectedStoreId&&selectedStoreId!=='ALL'&&list.some(s=>s.id===selectedStoreId))?selectedStoreId:list[0]?.id;
 $('content').innerHTML=`<div class="page-title"><div><h1>📦 Tobacco Stock</h1><div class="muted">On hand, weeks left, what's out, and the Core-Mark order · from the weekly tobacco count, invoices and Bulloch sales reports · only you see this page</div></div></div>
  <div class="tabs" style="margin-bottom:12px">${list.map(s=>`<button class="btn ${s.id===TST.storeId?'primary':''}" onclick="tstPick('${s.id}')">${esc(s.name)}</button>`).join(' ')}${list.length>1?` <button class="btn ${TST.storeId==='BOTH'?'primary':''}" onclick="tstPick('BOTH')">Both stores</button>`:''}</div>
  <div id="tstBody"><div class="card">⏳ Opening the count, invoices and sales reports…</div></div>`;
 list.forEach(s=>{tprLoadStore(s.id);if(TST.storeId==='BOTH'||s.id===TST.storeId)tstLoadOrders(s.id)});tstPageDraw()}
function tstPick(id){TST.storeId=id;renderTobaccoStock()}
// v77: many reports arrive one after another; draw once per frame, with one product-matching memo for the whole draw.
let tstDrawQ=false;function tstPageDraw(){if(tstDrawQ)return;tstDrawQ=true;requestAnimationFrame(()=>{tstDrawQ=false;swMemo(tstPageDrawNow)})}
function tstPageDrawNow(){if(page!=='tobaccostock')return;const body=$('tstBody');if(!body)return;if(TST.storeId==='BOTH')return tstBothDraw(body);const sid=TST.storeId,st=TPR.stores[sid],name=aprStoreName(sid);
 if(TPR.err[sid]){body.innerHTML=`<div class="card">Couldn't load: ${esc(TPR.err[sid])}</div>`;return}
 if(!st?.ready||!TST.orders[sid]){body.innerHTML='<div class="card">⏳ Opening the count, invoices and sales reports… (the first time takes a little while)</div>';return}
 const x=tstCompute(sid);
 if(!x.count){body.innerHTML=`<div class="card"><div class="section-title">No weekly tobacco count yet</div><div class="smalltext">No weekly tobacco count has been submitted for ${esc(name)} yet. Once one is submitted (Daily Paperwork → Weekly tobacco count), stock on hand, weeks left and the Core-Mark order show here.</div></div>${tstHistoryHtml(sid)}`;return}
 const noSales=!x.c||x.c.empty;
 const chip=(t,v,sub,bad)=>`<div class="card stat" style="flex:1;min-width:140px;margin:0${bad?';border-left:4px solid var(--danger,#b91c1c)':''}"><div class="smalltext">${t}</div><div style="font-size:1.4em;font-weight:700">${v}</div><div class="smalltext">${sub}</div></div>`;
 const f=TST.filter;let list=x.rows.filter(r=>f==='all'?true:f==='low'?(r.weekly>0&&r.now!=null&&r.weeksLeft<2):f==='over'?(r.now>0&&(r.weekly===0||r.weeksLeft>8)):f==='onorder'?r.onOrder>0:(r.p.supplier||'other')===f);
 const rank=r=>r.now==null?1e6+(r.weekly?0:1):r.weekly?r.weeksLeft:5e5-r.now;
 list.sort((a,b)=>rank(a)-rank(b)||b.weekly-a.weekly||a.p.name.localeCompare(b.p.name));
 const btn=(k,l)=>`<button class="btn small ${f===k?'primary':''}" onclick="tstSetFilter('${k}')">${l}</button>`;
 const outs=x.out.slice().sort(tstLossSort);
 const slow=x.slow.slice().sort((a,b)=>(b.value||0)-(a.value||0));
 body.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
   <div class="smalltext">${esc(name)} · counted ${pwDateLabel(x.count.count_date)}${x.days?` (${x.days} day${x.days>1?'s':''} ago)`:' (today)'}${x.delivered?` · + ${Math.round(x.delivered)} packs delivered since`:''}${x.movedAny?` · ⇄ ${x.moved>=0?'+':'−'} ${Math.abs(Math.round(x.moved))} packs moved ${x.moved>=0?'in from':'out to'} the other store`:''}${x.days?(x.realDays>=x.days?` · − sales since, from the daily sales reports`:x.realDays?` · − sales since: ${x.realDays} of ${x.days} day${x.days>1?'s':''} from the daily sales reports, the rest at each product's weekly rate`:!noSales?' · − sales since, at each product\'s weekly rate':''):''}</div>
   <div class="row" style="gap:6px">${tprStoreList().length>1?`<button class="btn" onclick="tstMoveOpen('${sid}')">⇄ Move to other store</button>`:''}<button class="btn primary" onclick="tstOrderOpen('${sid}')">🛒 Build Core-Mark order</button></div></div>
  ${noSales?`<div class="notice" style="margin-bottom:10px">No sales reports ticked for ${esc(name)}, so weekly sales, weeks left and the order can't be worked out. Tick reports on Tobacco Profit (Sales reports used), or import a Bulloch Sales Mix report on the Alcohol page.</div>`:''}
  <div class="row" style="gap:10px;flex-wrap:wrap">
   ${chip('Stock value at cost',aprMoney(x.value),x.noValue?`${x.noValue} with no cost not included`:'on hand now')}
   ${chip('Cigarette cartons on hand',tstR1(x.cartons),'loose packs as part cartons')}
   ${chip('Out or under a week',x.out.length+x.week,`${x.out.length} out · ${x.week} under 7 days`,x.out.length+x.week>0)}
   ${chip('Profit lost a week',aprMoney(x.lostProfit),`${aprMoney(x.lostWeek)} in sales · items out, not on order`,x.lostWeek>0)}
   ${chip('Slow stock',aprMoney(x.slowValue),`${x.slow.length} item${x.slow.length===1?'':'s'}: over 8 weeks or not selling`)}
   ${chip('On order',tstR1(x.onOrderCtn)+' ctn','sent to Core-Mark, not invoiced yet')}</div>
  ${outs.length?`<div class="card" style="margin-top:14px;border-left:4px solid var(--danger,#b91c1c)"><div class="section-title">⛔ Out of stock (${outs.length})</div><div class="smalltext">Selling items with nothing left${x.lostWeek?`, costing about <b>${aprMoney(x.lostProfit)} a week in profit</b> (${aprMoney(x.lostWeek)} in sales)`:''}. Biggest first.</div>
   ${tstOutTable(outs,false)}${tstMore('out',outs.length,10)}</div>`:''}
  <div class="card" style="margin-top:14px"><div class="section-title">All products</div>
   <div class="toolbar" style="gap:6px;flex-wrap:wrap">${btn('all','All')}${btn('coremark','Core-Mark')}${btn('imperial','Imperial')}${btn('low','Under 2 weeks')}${btn('over','Slow / overstocked')}${x.onOrderCtn?btn('onorder','On order'):''}</div>
   <div style="overflow-x:auto"><table class="table sw-t"><thead><tr><th>Product</th><th>On hand now</th><th>Sells /wk</th><th>Weeks left</th><th>Runs out</th><th>On order</th><th>Value</th><th>📌 Keep</th></tr></thead><tbody>
   ${(TST.open.all?list:list.slice(0,20)).map(r=>`<tr><td>${esc(r.p.name)}${tstSz(r.p)}<div class="task-meta">${esc(tstSup[r.p.supplier]||r.p.supplier||'')}${r.delivered?` · +${Math.round(r.delivered)} delivered`:''}${r.moved?` · ⇄ ${r.moved>0?'+':'−'}${Math.abs(Math.round(r.moved))} moved`:''}</div></td>
    <td>${tstQty(r)}</td><td>${r.weekly?tstR1(r.weekly):'—'}</td><td>${tstLeft(r)}</td><td>${r.runOut&&r.weekly&&r.now>0?pwDateLabel(r.runOut):'—'}</td><td>${r.onOrder?tstQty(r,r.onOrder):'—'}</td><td>${r.value!=null?aprMoney(r.value):'—'}</td>
    <td style="white-space:nowrap"><button class="btn small" title="Keep on hand" onclick="tstKeepModal('${sid}','${r.p.id}')">${r.keep!=null?'📌 '+esc(tstKeepText(r)):'📌'}</button>${tprStoreList().length>1?` <button class="btn small" title="Move to the other store" onclick="tstMoveOpen('${sid}','${r.p.id}')">⇄</button>`:''}</td></tr>`).join('')||'<tr><td colspan="8" class="smalltext">Nothing here.</td></tr>'}
   </tbody></table></div>${tstMore('all',list.length,20)}
   <div class="smalltext" style="margin-top:6px">Sells /wk in packs. A new weekly count resets on hand to what was counted. 📌 Keep on hand: the Core-Mark order fills up to it instead of weeks of sales. ⇄ moves packs to the other store.</div></div>
  ${slow.length&&x.slowValue>0?`<div class="card" style="margin-top:14px"><div class="section-title">💤 Money sitting on the shelf: ${aprMoney(x.slowValue)}</div><div class="smalltext">Over 8 weeks of stock, or not selling at all in the sales reports. Order less of these, or move them to the other store.</div>
   <table class="table sw-t"><thead><tr><th>Product</th><th>On hand</th><th>Sells /wk</th><th>Weeks of stock</th><th>Value</th></tr></thead><tbody>
   ${(TST.open.slow?slow:slow.slice(0,10)).map(r=>`<tr><td>${esc(r.p.name)}${tstSz(r.p)}<div class="task-meta">${esc(tstSup[r.p.supplier]||r.p.supplier||'')}</div></td><td>${tstQty(r)}</td><td>${r.weekly?tstR1(r.weekly):'none'}</td><td>${r.weekly?Math.round(r.weeksLeft)+' wk':'—'}</td><td>${r.value!=null?aprMoney(r.value):'—'}</td></tr>`).join('')}</tbody></table>${tstMore('slow',slow.length,10)}</div>`:''}
  ${tshHtml(sid)}
  ${tstMovesHtml(sid)}
  ${tstHistoryHtml(sid)}
  <div class="smalltext" style="margin-top:10px">Sales lost a week = weekly packs × the average price per pack in the sales reports. Imperial products are ordered on ExtraHub from the weekly count (Daily Paperwork); Core-Mark is ordered here.</div>`}
const tstLossSort=(a,b)=>((b.keepPP??0)*b.weekly-(a.keepPP??0)*a.weekly)||((b.price||0)*b.weekly-(a.price||0)*a.weekly);
function tstOutTable(outs,both){return `<table class="table sw-t"><thead><tr><th>Product</th>${both?'<th>Store</th>':''}<th>Sells /wk</th><th>Profit lost /wk</th><th>Sales lost /wk</th><th>On order</th></tr></thead><tbody>
 ${(TST.open.out?outs:outs.slice(0,10)).map(r=>`<tr><td>${esc(r.p.name)}${tstSz(r.p)}<div class="task-meta">${esc(tstSup[r.p.supplier]||r.p.supplier||'')}</div></td>${both?`<td class="smalltext">${esc(aprStoreName(r.sid))}</td>`:''}<td>${tstR1(r.weekly)} packs</td><td><b>${r.keepPP!=null?aprMoney(r.weekly*r.keepPP):'—'}</b></td><td>${r.price?aprMoney(r.weekly*r.price):'—'}</td><td>${r.onOrder?tstQty(r,r.onOrder):'—'}</td></tr>`).join('')}</tbody></table>`}
// Both stores: the two stores added together, product by product (same SKU, or same name and size).
function tstBothDraw(body){const list=tprStoreList();
 if(list.some(s=>TPR.err[s.id])){const e=list.find(s=>TPR.err[s.id]);body.innerHTML=`<div class="card">Couldn't load: ${esc(TPR.err[e.id])}</div>`;return}
 if(list.some(s=>!TPR.stores[s.id]?.ready||!TST.orders[s.id])){body.innerHTML='<div class="card">⏳ Opening both stores…</div>';return}
 const xs=list.map(s=>[s,tstCompute(s.id)]),have=xs.filter(([,x])=>x.count);
 const chip=(t,v,sub,bad)=>`<div class="card stat" style="flex:1;min-width:140px;margin:0${bad?';border-left:4px solid var(--danger,#b91c1c)':''}"><div class="smalltext">${t}</div><div style="font-size:1.4em;font-weight:700">${v}</div><div class="smalltext">${sub}</div></div>`;
 const sum=k=>have.reduce((a,[,x])=>a+(x[k]||0),0);
 const rows=new Map();
 for(const [s,x] of have)for(const r of x.rows){const k=tprKeyOf(r.p),m=rows.get(k)||{p:r.p,pc:r.pc,now:null,weekly:0,value:0,onOrder:0,per:[]};
  if(r.now!=null)m.now=(m.now||0)+r.now;m.weekly+=r.weekly;m.value+=r.value||0;m.onOrder+=r.onOrder;m.per.push({s,r});rows.set(k,m)}
 let all=[...rows.values()].map(m=>({...m,weeksLeft:m.now!=null&&m.weekly>0?m.now/m.weekly:null}));
 const f=TST.filter;all=all.filter(r=>f==='all'?true:f==='low'?(r.weekly>0&&r.now!=null&&r.weeksLeft<2):f==='over'?(r.now>0&&(r.weekly===0||r.weeksLeft>8)):f==='onorder'?r.onOrder>0:(r.p.supplier||'other')===f);
 const rank=r=>r.now==null?1e6+(r.weekly?0:1):r.weekly?r.weeksLeft:5e5-r.now;all.sort((a,b)=>rank(a)-rank(b)||b.weekly-a.weekly||a.p.name.localeCompare(b.p.name));
 const outs=have.flatMap(([,x])=>x.out).sort(tstLossSort),slow=have.flatMap(([,x])=>x.slow).sort((a,b)=>(b.value||0)-(a.value||0));
 const btn=(k,l)=>`<button class="btn small ${f===k?'primary':''}" onclick="tstSetFilter('${k}')">${l}</button>`;
 const missing=xs.filter(([,x])=>!x.count).map(([s])=>s.name);
 body.innerHTML=`<div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
   <div class="smalltext">Both stores added together · ${xs.map(([s,x])=>`${esc(s.name)}: ${x.count?'counted '+pwDateLabel(x.count.count_date):'no count yet'}`).join(' · ')}</div>
   <div class="row" style="gap:6px">${have.map(([s])=>`<button class="btn primary" onclick="tstOrderOpen('${s.id}')">🛒 Core-Mark order · ${esc(s.name)}</button>`).join('')}</div></div>
  ${missing.length?`<div class="notice" style="margin-bottom:10px">${esc(missing.join(' and '))} ${missing.length>1?'have':'has'} no submitted weekly tobacco count yet, so ${missing.length>1?'they are':'it is'} left out of these numbers.</div>`:''}
  <div class="row" style="gap:10px;flex-wrap:wrap">
   ${chip('Stock value at cost',aprMoney(sum('value')),'both stores, on hand now')}
   ${chip('Cigarette cartons on hand',tstR1(sum('cartons')),'loose packs as part cartons')}
   ${chip('Out or under a week',outs.length+sum('week'),`${outs.length} out · ${sum('week')} under 7 days`,outs.length+sum('week')>0)}
   ${chip('Profit lost a week',aprMoney(sum('lostProfit')),`${aprMoney(sum('lostWeek'))} in sales · items out, not on order`,sum('lostWeek')>0)}
   ${chip('Slow stock',aprMoney(sum('slowValue')),`${slow.length} item${slow.length===1?'':'s'} over 8 weeks or not selling`)}
   ${chip('On order',tstR1(sum('onOrderCtn'))+' ctn','sent to Core-Mark, not invoiced yet')}</div>
  ${outs.length?`<div class="card" style="margin-top:14px;border-left:4px solid var(--danger,#b91c1c)"><div class="section-title">⛔ Out of stock (${outs.length})</div><div class="smalltext">Each store's selling items with nothing left — about <b>${aprMoney(sum('lostProfit'))} a week in profit</b>. If one store is out and the other has plenty, move some over.</div>${tstOutTable(outs,true)}${tstMore('out',outs.length,10)}</div>`:''}
  <div class="card" style="margin-top:14px"><div class="section-title">All products · both stores</div>
   <div class="toolbar" style="gap:6px;flex-wrap:wrap">${btn('all','All')}${btn('coremark','Core-Mark')}${btn('imperial','Imperial')}${btn('low','Under 2 weeks')}${btn('over','Slow / overstocked')}${sum('onOrderCtn')?btn('onorder','On order'):''}</div>
   <div style="overflow-x:auto"><table class="table sw-t"><thead><tr><th>Product</th><th>On hand now</th><th>Sells /wk</th><th>Weeks left</th><th>On order</th><th>Value</th></tr></thead><tbody>
   ${(TST.open.all?all:all.slice(0,20)).map(r=>`<tr><td>${esc(r.p.name)}${tstSz(r.p)}<div class="task-meta">${esc(tstSup[r.p.supplier]||r.p.supplier||'')} · ${r.per.map(({s,r:x})=>`${esc(s.name)} ${x.now==null?'not counted':tstQty(x)}`).join(' · ')}</div></td>
    <td>${tstQty(r)}</td><td>${r.weekly?tstR1(r.weekly):'—'}</td><td>${tstLeft(r)}</td><td>${r.onOrder?tstQty(r,r.onOrder):'—'}</td><td>${r.value?aprMoney(r.value):'—'}</td></tr>`).join('')||'<tr><td colspan="6" class="smalltext">Nothing here.</td></tr>'}
   </tbody></table></div>${tstMore('all',all.length,20)}<div class="smalltext" style="margin-top:6px">📌 Keep on hand is set per store: open a store's tab.</div></div>
  ${slow.length&&sum('slowValue')>0?`<div class="card" style="margin-top:14px"><div class="section-title">💤 Money sitting on the shelf: ${aprMoney(sum('slowValue'))}</div>
   <table class="table sw-t"><thead><tr><th>Product</th><th>Store</th><th>On hand</th><th>Sells /wk</th><th>Value</th></tr></thead><tbody>
   ${(TST.open.slow?slow:slow.slice(0,10)).map(r=>`<tr><td>${esc(r.p.name)}${tstSz(r.p)}</td><td class="smalltext">${esc(aprStoreName(r.sid))}</td><td>${tstQty(r)}</td><td>${r.weekly?tstR1(r.weekly):'none'}</td><td>${r.value!=null?aprMoney(r.value):'—'}</td></tr>`).join('')}</tbody></table>${tstMore('slow',slow.length,10)}</div>`:''}
  ${list.map(s=>tstHistoryHtml(s.id,true)).join('')}`}
function tstHistoryHtml(sid,both){const os=TST.orders[sid]||[];if(!os.length)return '';
 const lab={exported:'<span class="badge warn">On order</span>',received:'<span class="badge good">Received</span>',cancelled:'<span class="badge">Not placed</span>'};
 return `<div class="card" style="margin-top:14px"><div class="section-title">🧾 Core-Mark orders${both?' · '+esc(aprStoreName(sid)):''}</div><div class="smalltext">Each import file you download is kept here. It counts as on order until a Core-Mark invoice for this store is dated on or after the order day.</div>
  <table class="table"><thead><tr><th>Made</th><th>Cartons</th><th>Est. cost</th><th>Status</th><th></th></tr></thead><tbody>
  ${(TST.open.hist?os:os.slice(0,8)).map(o=>`<tr><td>${new Date(o.created_at).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}<div class="task-meta">${(o.lines||[]).length} line${(o.lines||[]).length===1?'':'s'}${o.weeks?` · ${o.weeks} wk`:''}</div></td><td>${o.cartons}</td><td>${o.est_cost?aprMoney(+o.est_cost):'—'}</td><td>${lab[o.status]||esc(o.status)}</td>
   <td style="white-space:nowrap"><button class="btn small" onclick="tstOrderFileAgain('${o.id}','${sid}')">⬇ File</button>${o.status==='exported'?` <button class="btn small" onclick="tstOrderStatus('${o.id}','received','${sid}')">Received</button> <button class="btn small" onclick="tstOrderStatus('${o.id}','cancelled','${sid}')">Not placed</button>`:''}</td></tr>`).join('')}</tbody></table>${tstMore('hist',os.length,8)}</div>`}

/* ---------- v78: moving tobacco between the stores (smoke_transfers, owner only) ---------- */
// Every move, loaded once with the store data (Tobacco Profit loads it); a missing table just means no moves.
async function tstLoadMoves(force){if(TST.moves&&!force)return;if(TST._mvP)return TST._mvP;
 TST._mvP=(async()=>{try{const {data,error}=await client.from('smoke_transfers').select('*').order('move_date',{ascending:false}).order('created_at',{ascending:false}).limit(2000);if(error)throw error;TST.moves=data||[]}
  catch(e){console.warn('tobacco moves',e);TST.moves=TST.moves||[]}})();
 try{await TST._mvP}finally{TST._mvP=null}}
// The product a move is for at one store: the one picked when it was saved, else the same name / SKU / size.
function tstMoveProd(m,sid,st){const pid=m.from_store===sid?m.from_product:m.to_product;return (pid&&st.products.find(p=>p.id===pid))||swMatch(m.product_name,m.sku,m.size,st.products)}
// Adds into map the packs moved at this store dated from `from` up to the day before `to`: + received, − sent.
function tstMovesNet(sid,from,to,map){const st=TPR.stores[sid];if(!st)return map;
 for(const m of TST.moves||[]){if(m.from_store!==sid&&m.to_store!==sid)continue;if(m.move_date<from||(to&&m.move_date>=to))continue;
  const p=tstMoveProd(m,sid,st);if(!p)continue;map.set(p.id,(map.get(p.id)||0)+(m.to_store===sid?1:-1)*(+m.packs||0))}
 return map}
function tstMoveOpen(sid,pid){const st=TPR.stores[sid];if(!st?.ready)return toast('Still loading…');
 const others=tprStoreList().filter(s=>s.id!==sid);if(!others.length)return toast('There is only one store');others.forEach(s=>tprLoadStore(s.id));
 const x=tstCompute(sid),rows=(x?.rows||[]).slice().sort((a,b)=>a.p.name.localeCompare(b.p.name)||(a.p.size||0)-(b.p.size||0));if(!rows.length)return toast('No tobacco products for this store');
 TST.mv={sid,rows};
 modal(`<h2>⇄ Move tobacco to the other store</h2><div class="smalltext">From <b>${esc(aprStoreName(sid))}</b>. The packs come off this store's stock and are added to the other store's (from its last weekly count on).</div>
  <div class="field" style="margin-top:10px"><label>Product</label><select id="tmvP" onchange="tstMoveHint()">${rows.map(r=>`<option value="${r.p.id}" ${r.p.id===pid?'selected':''}>${esc(r.p.name+tstSz(r.p))}</option>`).join('')}</select></div>
  <div class="row" style="gap:8px"><div class="field" id="tmvCW" style="flex:1"><label>Cartons</label><input id="tmvC" type="number" min="0" step="1" inputmode="numeric" placeholder="0" oninput="tstMoveHint()"></div>
   <div class="field" style="flex:1"><label id="tmvKL">Packs</label><input id="tmvK" type="number" min="0" step="1" inputmode="numeric" placeholder="0" oninput="tstMoveHint()"></div></div>
  <div class="field"><label>Send to</label><select id="tmvTo">${others.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
  <div class="field"><label>Day moved</label><input id="tmvD" type="date" value="${dateISO()}" max="${dateISO()}"></div>
  <div class="field"><label>Note (optional)</label><input id="tmvN" placeholder="e.g. Port Elgin ran out"></div>
  <div id="tmvHint" class="smalltext"></div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="tmvSave" onclick="tstMoveSave()">⇄ Move</button></div>`);tstMoveHint()}
function tstMovePacks(r){const c=$('tmvC')?.value.trim()||'',k=$('tmvK')?.value.trim()||'',nc=c===''?0:Number(c),nk=k===''?0:Number(k);
 if(!Number.isInteger(nc)||!Number.isInteger(nk)||nc<0||nk<0)return null;return (r.pc>1?nc*r.pc:0)+nk}
function tstMoveHint(){const o=TST.mv,el=$('tmvHint');if(!o||!el)return;const r=o.rows.find(r=>r.p.id===$('tmvP').value);if(!r)return;
 $('tmvCW').style.display=r.pc>1?'':'none';$('tmvKL').textContent=r.pc>1?`Packs (${r.pc} a carton)`:'Units';
 const n=tstMovePacks(r);
 el.innerHTML=r.now==null?'On hand here: not counted yet.':`On hand here now: <b>${esc(tstQty(r))}</b>${n>0?` → after the move: ${n>r.now?'<span style="color:var(--danger,#b91c1c)">more than on hand</span>':esc(tstQty(r,r.now-n))}`:''}`}
async function tstMoveSave(){const o=TST.mv;if(!o)return;const r=o.rows.find(r=>r.p.id===$('tmvP').value);if(!r)return;
 const packs=tstMovePacks(r);if(packs==null)return toast('Whole cartons and packs only');if(!(packs>0))return toast('Enter how many to move');
 const to=$('tmvTo').value,d=$('tmvD').value||dateISO();if(d>dateISO())return toast("The day can't be in the future");
 const tst=TPR.stores[to],tp=tst?.ready?swMatch(r.p.name,r.p.sku||r.p.cm_sku,r.p.size,tst.products):null;
 const b=$('tmvSave');if(b)b.disabled=true;
 const {data,error}=await client.from('smoke_transfers').insert({from_store:o.sid,to_store:to,move_date:d,from_product:r.p.id,to_product:tp?.id||null,product_name:r.p.name,size:r.p.size??null,
  sku:r.p.sku||r.p.cm_sku||null,packs,note:$('tmvN').value.trim()||null}).select('*').single();
 if(error){if(b)b.disabled=false;return toast(error.message)}
 TST.moves=[data,...(TST.moves||[])];TST.mv=null;closeModal();
 toast(`Moved ${tstQty(r,packs)} of ${r.p.name} to ${aprStoreName(to)}${tst?.ready&&!tp?" — it isn't on that store's product list, so it won't show there":''}`);tstPageDraw()}
async function tstMoveUndo(id){const m=(TST.moves||[]).find(m=>m.id===id);if(!m)return;
 if(!confirm(`Undo this move of ${m.product_name}? It goes back to ${aprStoreName(m.from_store)}'s stock.`))return;
 const {error}=await client.from('smoke_transfers').delete().eq('id',id);if(error)return toast(error.message);
 TST.moves=TST.moves.filter(x=>x.id!==id);toast('Move undone');tstPageDraw()}
function tstMovesHtml(sid){const ms=(TST.moves||[]).filter(m=>m.from_store===sid||m.to_store===sid);if(!ms.length)return '';const st=TPR.stores[sid];
 const qty=m=>{const p=st&&tstMoveProd(m,sid,st);return p?tstQty({pc:tprPC(p)},+m.packs):`${+m.packs} packs`};
 return `<div class="card" style="margin-top:14px"><div class="section-title">⇄ Moved between stores</div><div class="smalltext">Moves dated on or after a store's last weekly count change its on hand above. Older moves are already in the counts.</div>
  <table class="table"><thead><tr><th>Day</th><th>Product</th><th>Qty</th><th>From → To</th><th></th></tr></thead><tbody>
  ${(TST.open.moves?ms:ms.slice(0,8)).map(m=>`<tr><td>${pwDateLabel(m.move_date)}</td><td>${esc(m.product_name)}${m.size&&!/\dx(20|25)\b/.test(m.product_name)?' '+m.size+'s':''}${m.note?`<div class="task-meta">${esc(m.note)}</div>`:''}</td>
   <td>${m.to_store===sid?'+':'−'}${esc(qty(m))}</td><td class="smalltext">${esc(aprStoreName(m.from_store))} → ${esc(aprStoreName(m.to_store))}</td>
   <td><button class="btn small" title="Undo this move" onclick="tstMoveUndo('${m.id}')">Undo</button></td></tr>`).join('')}</tbody></table>${tstMore('moves',ms.length,8)}</div>`}

/* ---------- Core-Mark order ---------- */
function tstUomFor(p){return (p.cm_uom||'').trim()||((p.kind||'cigarettes')==='cigarettes'?TST.cigUom:'')}
function tstOrderOpen(sid){const x=tstCompute(sid);if(!x?.count)return toast('Submit a weekly tobacco count first');
 const lines=x.rows.filter(r=>r.p.supplier==='coremark').map(r=>{const ideal=tstKeep(r.p);
  return {r,ideal,qty:0,sug:0,sku:(r.p.cm_sku||'').trim()||r.code||'',uom:tstUomFor(r.p)}});
 TST.ord={sid,x,lines,added:new Set()};tstOrderCalc(true);tstOrderDraw()}
function tstOrderCalc(reset){const o=TST.ord;if(!o)return;
 for(const l of o.lines){const r=l.r;let s=0;l.raise=l.ideal!=null&&TST.weeks*r.weekly>l.ideal*r.pc+1e-9;if(r.now!=null){const target=l.ideal!=null?l.ideal*r.pc:TST.weeks*r.weekly;s=Math.max(0,Math.ceil((target-r.now-r.onOrder)/r.pc-1e-9))}
  l.sug=s;if(reset||l.qty===l.prevSug)l.qty=s;l.prevSug=s}}
function tstSetWeeks(w){w=Math.round(+w);if(!(w>=1&&w<=8))return toast('1 to 8 weeks');TST.weeks=w;try{localStorage.setItem('storeops_tob_order_weeks',String(w))}catch(e){}tstOrderCalc(false);tstOrderDraw()}
function tstOrdSet(i,v){const n=v===''?0:Number(v);if(!Number.isInteger(n)||n<0||n>9999)return toast('Whole cartons, 0 to 9,999');TST.ord.lines[i].qty=n;tstOrderDraw()}
function tstOrdAdd(i){i=+i;if(!(i>=0))return;TST.ord.added.add(i);tstOrderDraw()}
// SKU / UOM typed on a line is kept on the product (both stores: same name and size), so it's there next time.
async function tstOrdSetId(i,field,v){const l=TST.ord.lines[i];v=String(v||'').trim().toUpperCase();
 if(field==='sku'&&v&&!/^\d{3,10}$/.test(v))return toast('Core-Mark SKU is the item number: digits only');
 if(field==='uom'&&v&&!/^[A-Z]{1,4}$/.test(v))return toast('UOM is a short code like CT, PK, BX or EA');
 l[field]=v;const col=field==='sku'?'cm_sku':'cm_uom';let q=client.from('smoke_products').update({[col]:v||null}).eq('name',l.r.p.name).eq('supplier','coremark');q=l.r.p.size==null?q.is('size',null):q.eq('size',l.r.p.size);
 const {error}=await q;if(error){toast(error.message);return}
 for(const s of Object.values(TPR.stores))for(const p of s.products||[])if(p.name===l.r.p.name&&p.size===l.r.p.size)p[col]=v||null;
 tstOrderDraw()}
function tstSetCigUom(v){v=String(v||'').trim().toUpperCase();if(!/^[A-Z]{1,4}$/.test(v))return toast('UOM is a short code like CT');TST.cigUom=v;try{localStorage.setItem('storeops_cm_uom_cig',v)}catch(e){}
 for(const l of TST.ord?.lines||[])if(!(l.r.p.cm_uom||'').trim()&&(l.r.p.kind||'cigarettes')==='cigarettes')l.uom=v;tstOrderDraw()}
function tstOrderLines(){const o=TST.ord;return o.lines.map((l,i)=>({...l,i})).filter(l=>l.qty>0||l.sug>0||o.added.has(l.i))}
function tstOrderProblems(){return tstOrderLines().filter(l=>l.qty>0&&(!l.sku||!l.uom))}
function tstOrderDraw(){const o=TST.ord;if(!o)return;const name=aprStoreName(o.sid);
 const shown=tstOrderLines().sort((a,b)=>(b.sug>0)-(a.sug>0)||a.r.p.name.localeCompare(b.r.p.name));
 const uncounted=o.lines.filter(l=>l.r.now==null&&l.r.weekly>0).length,bad=tstOrderProblems();
 const total=shown.reduce((a,l)=>a+l.qty,0),cost=shown.reduce((a,l)=>a+(l.r.cost?l.qty*l.r.cost:0),0),noCost=shown.filter(l=>l.qty>0&&!l.r.cost).length;
 modal(`<h2>Core-Mark order · ${esc(name)}</h2>
 <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0"><b>Order enough for</b>${[1,2,3,4].map(w=>`<button class="btn small ${TST.weeks===w?'primary':''}" onclick="tstSetWeeks(${w})">${w} wk</button>`).join('')}
  <span class="smalltext" style="margin-left:auto">Cigarette UOM <input value="${esc(TST.cigUom)}" maxlength="4" style="width:56px;text-transform:uppercase" onchange="tstSetCigUom(this.value)"></span></div>
 <p class="smalltext">Each product is topped up to ${TST.weeks} week${TST.weeks>1?'s':''} of its sales — or to its 📌 keep on hand, where you've set one — minus on hand now and what's already on order. Counted ${pwDateLabel(o.x.count.count_date)}.${uncounted?` <b>${uncounted} selling product${uncounted>1?'s were':' was'} not counted</b> and ${uncounted>1?'are':'is'} left out.`:''}</p>
 <div style="max-height:46vh;overflow:auto"><table class="table"><thead><tr><th>Product</th><th>On hand</th><th>Sells /wk</th><th>Sugg.</th><th>Order</th><th>SKU</th><th>UOM</th></tr></thead><tbody>
 ${shown.map(l=>`<tr><td>${esc(l.r.p.name)}${tstSz(l.r.p)}<div class="smalltext">${l.r.pc}/ctn${l.r.onOrder?` · ${tstQty(l.r,l.r.onOrder)} on order`:''} <button class="btn small" title="Keep on hand" onclick="tstKeepModal('${o.sid}','${l.r.p.id}',true)">${l.ideal!=null?'📌 keep '+esc(tstQty(l.r,Math.round(l.ideal*l.r.pc))):'📌'}</button></div>${l.raise?`<div class="alc-raise">⬆ ${TST.weeks} wk of sales needs ${Math.ceil(TST.weeks*l.r.weekly/l.r.pc)} ctn <button class="btn small" onclick="tstRaiseKeep(${l.i})">Raise keep to ${Math.ceil(TST.weeks*l.r.weekly/l.r.pc)}</button></div>`:''}</td>
  <td>${tstQty(l.r)}</td><td>${l.r.weekly?tstR1(l.r.weekly):'—'}</td><td>${l.sug}</td>
  <td><input type="number" min="0" max="9999" step="1" inputmode="numeric" value="${l.qty}" style="width:60px" onchange="tstOrdSet(${l.i},this.value)"></td>
  <td><input value="${esc(l.sku)}" inputmode="numeric" placeholder="SKU" style="width:78px${l.qty>0&&!l.sku?';border-color:var(--danger,#b91c1c)':''}" onchange="tstOrdSetId(${l.i},'sku',this.value)"></td>
  <td><input value="${esc(l.uom)}" maxlength="4" placeholder="UOM" style="width:50px;text-transform:uppercase${l.qty>0&&!l.uom?';border-color:var(--danger,#b91c1c)':''}" onchange="tstOrdSetId(${l.i},'uom',this.value)"></td></tr>`).join('')||'<tr><td colspan="7" class="smalltext">Nothing needs ordering for this many weeks.</td></tr>'}
 </tbody></table></div>
 
 <div style="margin-top:8px"><b>${total} carton${total===1?'':'s'}</b>${cost?` · about ${aprMoney(cost)} before tax`:''}${noCost?` <span class="smalltext">(${noCost} with no cost)</span>`:''}</div>
 ${bad.length?`<div class="notice" style="margin-top:6px">${bad.length} line${bad.length>1?'s need':' needs'} a Core-Mark SKU or UOM before the import file can be made: ${bad.slice(0,4).map(l=>esc(l.r.p.name+tstSz(l.r.p))).join(', ')}${bad.length>4?'…':''}. The SKU is on the Core-Mark invoice or the product page in Customer First.</div>`:''}
 <div class="smalltext" style="margin-top:6px">In Core-Mark Customer First: Orders → Import Items → Choose File, pick the downloaded file, check the order there, then submit it yourself.</div>
 <div class="modal-actions"><button class="btn" onclick="tstOrdFind()">+ Add product</button><button class="btn" onclick="closeModal()">Close</button><button class="btn" onclick="tstOrderCopy()" ${total?'':'disabled'}>Copy list</button><button class="btn primary" onclick="tstOrderExport()" ${total&&!bad.length?'':'disabled'}>⬇ Core-Mark import file</button></div>`)}
/* v78 + Add product: search as you type (name, size or SKU), see stock and sales, tap to add a carton — like the alcohol order. */
function tstOrdFind(){if(!TST.ord)return;TST.ordHits=[];
 modal(`<h2>Add to the Core-Mark order</h2>
 <div class="field"><label>Search</label><input id="tofQ" placeholder="Name, size or SKU — e.g. belmont 25, du maurier" autocomplete="off" oninput="tstOrdFindSoon()"></div>
 <div id="tofHits" style="max-height:52vh;overflow-y:auto"><div class="smalltext">Type at least 2 letters, or a SKU.</div></div>
 <div class="modal-actions"><button class="btn" onclick="tstOrderDraw()">Back to the order</button></div>`);
 setTimeout(()=>$('tofQ')?.focus(),50)}
let _tofT=null;function tstOrdFindSoon(){clearTimeout(_tofT);_tofT=setTimeout(tstOrdFindRun,200)}
function tstOrdSearch(q){const o=TST.ord,t=String(q||'').trim().toLowerCase();if(!t)return [];const digits=/^\d+$/.test(t);if(t.length<2&&!digits)return [];
 const words=t.split(/\s+/).filter(Boolean);
 const hay=l=>{const p=l.r.p;return [p.name,p.size?p.size+'s':'',p.size||'',l.sku,p.sku,p.cm_sku,l.r.code].filter(Boolean).join(' ').toLowerCase()};
 return o.lines.map((l,i)=>({l,i})).filter(({l})=>{const h=hay(l);return words.every(w=>h.includes(w))})
  .sort((a,b)=>(b.l.r.p.name.toLowerCase().startsWith(words[0])-a.l.r.p.name.toLowerCase().startsWith(words[0]))||(b.l.r.weekly-a.l.r.weekly)||a.l.r.p.name.localeCompare(b.l.r.p.name)).slice(0,40)}
function tstOrdFindRun(){const box=$('tofHits');if(!box)return;const q=$('tofQ').value,hits=tstOrdSearch(q);TST.ordHits=hits;
 const t=String(q).trim();if(!t||(t.length<2&&!/^\d+$/.test(t))){box.innerHTML='<div class="smalltext">Type at least 2 letters, or a SKU.</div>';return}
 if(!hits.length){box.innerHTML=`<div class="smalltext">No Core-Mark product matches "${esc(q)}". Try fewer or shorter words.</div>`;return}
 box.innerHTML=hits.map(({l},k)=>`<button type="button" class="task" style="width:100%;text-align:left;cursor:pointer;background:none" onclick="tstOrdFindPick(${k})"><div class="task-main"><b>${esc(l.r.p.name)}${tstSz(l.r.p)}</b>
  <div class="task-meta">${l.sku?'SKU '+esc(l.sku)+' · ':''}${l.r.pc}/ctn · on hand ${esc(tstQty(l.r))} · sells ${l.r.weekly?tstR1(l.r.weekly):0} packs/wk${l.qty>0?` · <b>on this order: ${l.qty} ctn</b>`:''}</div></div><span class="btn small primary" style="pointer-events:none">+1 ctn</span></button>`).join('')
  +(hits.length>=40?'<div class="smalltext">Showing the first 40 — add a word to narrow it down.</div>':'')}
function tstOrdFindPick(k){const h=(TST.ordHits||[])[k];if(!h)return;const l=TST.ord.lines[h.i];l.qty=(l.qty||0)+1;TST.ord.added.add(h.i);
 toast(`Added 1 carton of ${l.r.p.name} (${l.qty} on the order)`);tstOrdFindRun()}
function tstOrderRows(){return tstOrderLines().filter(l=>l.qty>0).sort((a,b)=>a.r.p.name.localeCompare(b.r.p.name))}
async function tstOrderCopy(){const o=TST.ord,rows=tstOrderRows();const txt=`Core-Mark order · ${aprStoreName(o.sid)} · ${pwDateLabel(dateISO())}\n`+rows.map(l=>`${l.qty} ${l.uom||'ctn'}  ${l.r.p.name}${tstSz(l.r.p)}${l.sku?'  (SKU '+l.sku+')':''}`).join('\n')+`\nTotal: ${rows.reduce((a,l)=>a+l.qty,0)} cartons`;
 try{await navigator.clipboard.writeText(txt);toast('Copied')}catch(e){toast('Copy did not work on this device: use the import file')}}
// Core-Mark Customer First import: their template is UTF-8 (with BOM) comma-separated text named .xls,
// header "SKU,UPC,UOM,Quantity,Shelf Tags", one row per item, Windows line endings. SKU rows leave UPC and Shelf Tags blank.
function tstCmFile(lines){const q=v=>/[",\r\n]/.test(String(v))?`"${String(v).replace(/"/g,'""')}"`:String(v);
 return '﻿'+['SKU,UPC,UOM,Quantity,Shelf Tags',...lines.map(l=>[q(l.sku),'',q(l.uom),String(l.qty),''].join(','))].join('\r\n')+'\r\n'}
function tstDownload(text,name){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type:'application/vnd.ms-excel'}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
const tstFileName=(sid,d)=>`CoreMark_Import_${aprStoreName(sid).replace(/\s+/g,'_')}_${d}.xls`;
async function tstOrderExport(){const o=TST.ord,rows=tstOrderRows();if(!rows.length)return;if(tstOrderProblems().length)return toast('Fill in the SKU and UOM first');
 if(rows.some(l=>!(Number.isInteger(l.qty)&&l.qty>=1&&l.qty<=9999)))return toast('Quantities must be 1 to 9,999');
 const dup=rows.map(l=>l.sku+'|'+l.uom).find((k,i,a)=>a.indexOf(k)!==i);if(dup)return toast(`SKU ${dup.split('|')[0]} is on two lines: fix one`);
 const lines=rows.map(l=>({pid:l.r.p.id,name:l.r.p.name+tstSz(l.r.p),sku:l.sku,uom:l.uom,qty:l.qty,packs:l.qty*l.r.pc,cost:l.r.cost?Math.round(l.qty*l.r.cost*100)/100:null}));
 const cartons=lines.reduce((a,l)=>a+l.qty,0),est=lines.reduce((a,l)=>a+(l.cost||0),0);
 const {data,error}=await client.from('smoke_orders').insert({store_id:o.sid,supplier:'coremark',status:'exported',weeks:TST.weeks,lines,cartons,est_cost:est||null}).select('*').single();
 if(error)return toast(error.message);
 tstDownload(tstCmFile(lines),tstFileName(o.sid,dateISO()));
 (TST.orders[o.sid]=TST.orders[o.sid]||[]).unshift(data);closeModal();toast('Import file downloaded · order saved as on order');tstPageDraw()}
function tstOrderFileAgain(id,sid){sid=sid||TST.storeId;const o=(TST.orders[sid]||[]).find(x=>x.id===id);if(!o)return;tstDownload(tstCmFile(o.lines||[]),tstFileName(sid,tstLocalDate(o.created_at)))}

/* ---------- hooks ---------- */
if(!ownerNav.some(n=>n[0]==='tobaccostock')){const i=ownerNav.findIndex(n=>n[0]==='tobaccoprofit');ownerNav.splice(i>=0?i+1:ownerNav.length,0,['tobaccostock','📦','Tobacco Stock'])}
{const _tstRender=render;render=function(){if(page==='tobaccostock'){$('content').classList.remove('is-home');return renderTobaccoStock()}return _tstRender.apply(this,arguments)}}
// Tobacco Profit loads the stores (counts, invoices, sales reports); redraw this page as they arrive. On Tobacco Profit, point here.
{const _tstDraw=tprDraw;tprDraw=function(forSid){if(page==='tobaccostock'){if(TST.storeId==='BOTH'){tstPageDraw();return}if(!forSid||forSid===TST.storeId){if(TPR.stores[TST.storeId]?.ready&&TST.orders[TST.storeId])tstAutoReceive(TST.storeId).then(tstPageDraw);else tstPageDraw()}return}
 _tstDraw.apply(this,arguments);if(page!=='tobaccoprofit'||$('tstLink'))return;const body=$('tprBody');if(!body)return;
 const d=document.createElement('div');d.id='tstLink';d.className='notice';d.style.marginBottom='12px';d.innerHTML=`📦 Stock on hand, what's out, and the Core-Mark order are on the <a href="#" onclick="go('tobaccostock');return false">Tobacco Stock</a> page.`;body.prepend(d)}}
Object.assign(window,{tstKeepModal,tstKeepSave,tstRaiseKeep,tstBothDraw,TST,tstCompute,renderTobaccoStock,tstPick,tstPageDraw,tstSetFilter,tstToggle,tstOrderOpen,tstSetWeeks,tstOrdSet,tstOrdAdd,tstOrdFind,tstOrdFindSoon,tstOrdFindPick,tstOrdSetId,tstSetCigUom,tstOrderDraw,tstOrderCopy,tstOrderExport,tstOrderFileAgain,tstOrderStatus,tstCmFile,tstLoadOrders,tprDraw});
