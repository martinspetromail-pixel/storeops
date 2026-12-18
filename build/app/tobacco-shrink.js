/* StoreOps v70 — 🕵️ Tobacco shrinkage, on the Tobacco Stock page (owner only).
   Every submitted weekly tobacco count is checked against the count before it, product by product:
     expected = last count + Core-Mark / Imperial invoices dated from the last count day to the day before this count
                − packs sold on those days (the daily sales reports; a day with no report at the product's weekly rate)
     missing  = expected − counted   (a minus number means more was counted than expected)
   Only products counted at both counts are checked. The running total adds up every count since the last reset.
   Reset marks the newest count (smoke_weekly.results.shrink_reset), so the total starts again from the next count.
   No new tables. */
const TSH={counts:{},busy:{},err:{},showOver:false,open:{}};
const tshR=v=>Math.round(v);
// The submitted counts (oldest first), and the sales reports the running total needs parsed.
async function tshLoad(sid){if(TSH.counts[sid]||TSH.busy[sid])return;TSH.busy[sid]=true;delete TSH.err[sid];
 try{const {data,error}=await client.from('smoke_weekly').select('id,count_date,counts,results').eq('store_id',sid).neq('status','draft').order('count_date',{ascending:false}).limit(60);if(error)throw error;
  const list=(data||[]).slice().reverse(),st=TPR.stores[sid],s=tshStart(list);
  if(st&&list.length>1){const from=list[s].count_date,to=list.at(-1).count_date;
   for(const imp of st.imports)if(imp.period_start>=from&&imp.period_end<to&&!st.parsed[imp.id])await tprParseOne(sid,imp)}
  TSH.counts[sid]=list}
 catch(e){TSH.err[sid]=e.message||String(e)}
 TSH.busy[sid]=false;tstPageDraw()}
// Index of the count the running total starts from: the newest reset, else the oldest count loaded.
function tshStart(list){for(let i=list.length-1;i>=0;i--)if(list[i].results?.shrink_reset)return i;return 0}

// One count against the one before it.
function tshPeriod(sid,a,b,weekly){const st=TPR.stores[sid],A=tstCounted(st,a),B=tstCounted(st,b);
 const inn=new Map();
 for(const it of TPR.inv?.items||[]){const inv=it.inv;if(!inv||inv.store_id!==sid||!(inv.invoice_date>=a.count_date&&inv.invoice_date<b.count_date))continue;
  const text=it.description||'',p=swMatch(text,it.product_code,swSizeFrom(text)||swSizeFrom(it.pack_size||''),st.products);if(p)inn.set(p.id,(inn.get(p.id)||0)+tstLinePacks(it,p))}
 // v78: tobacco moved between the stores in the same days (in adds, out takes away).
 tstMovesNet(sid,a.count_date,b.count_date,inn);
 const days=Math.max(0,tstDaysBetween(a.count_date,b.count_date)),real=tstRealSince(st,a,b.count_date),estDays=Math.max(0,days-real.days.size);
 const lines=[];
 for(const p of st.products){if(!A.has(p.id)||!B.has(p.id))continue;
  const w=weekly.get(p.id)||0,got=inn.get(p.id)||0,rs=real.sold.get(p.id)||0;
  // Guessed days can't sell more than was there (a product that ran out isn't "extra found").
  const sold=rs+Math.min(w*estDays/7,Math.max(0,A.get(p.id)+got-rs)),exp=A.get(p.id)+got-sold;
  lines.push({p,last:A.get(p.id),inn:got,sold,exp,counted:B.get(p.id),miss:exp-B.get(p.id)})}
 return {from:a.count_date,to:b.count_date,id:b.id,days,estDays,lines}}

function tshCompute(sid){return swMemo(()=>tshComputeRaw(sid))}
function tshComputeRaw(sid){const list=TSH.counts[sid],st=TPR.stores[sid];if(!list||!st?.ready)return null;
 const x=tstCompute(sid),weekly=new Map(),code=new Map();for(const r of x?.rows||[]){weekly.set(r.p.id,r.weekly);if(r.code)code.set(r.p.id,r.code)}
 const costs=tprCostMap(st),s=tshStart(list),periods=[];
 for(let i=s+1;i<list.length;i++)periods.push(tshPeriod(sid,list[i-1],list[i],weekly));
 const money=(p,packs)=>{const cc=costs.get(p.id)?.carton;return cc?packs*cc/tprPC(p):null};
 const total=new Map();
 for(const per of periods)for(const l of per.lines){const t=total.get(l.p.id)||{p:l.p,miss:0,counts:0};t.miss+=l.miss;t.counts++;total.set(l.p.id,t)}
 const shape=r=>({...r,value:money(r.p,r.miss),sku:r.p.sku||r.p.cm_sku||code.get(r.p.id)||null});
 const sum=rows=>{const short=rows.filter(r=>tshR(r.miss)>0),over=rows.filter(r=>tshR(r.miss)<0);
  return {short:short.sort(tshSort),over:over.sort((a,b)=>tshSort(b,a)),shortPacks:short.reduce((a,r)=>a+tshR(r.miss),0),overPacks:-over.reduce((a,r)=>a+tshR(r.miss),0),
   net:rows.reduce((a,r)=>a+(r.value||0),0),noCost:short.filter(r=>r.value==null).length,checked:rows.length}};
 const last=periods.at(-1);
 return {list,start:list[s],reset:!!list[s]?.results?.shrink_reset,periods,last:last?{...last,...sum(last.lines.map(shape))}:null,run:sum([...total.values()].map(shape)),
  estDays:periods.reduce((a,p)=>a+p.estDays,0)}}
const tshSort=(a,b)=>((b.value??0)-(a.value??0))||(b.miss-a.miss)||a.p.name.localeCompare(b.p.name);

async function tshReset(sid){const list=TSH.counts[sid]||[],last=list.at(-1);if(!last)return;
 if(!confirm(`Start the shrinkage running total again from 0?\n\nIt will add up from the next tobacco count after ${pwDateLabel(last.count_date)}. The counts themselves are not changed.`))return;
 const results={...(last.results||{}),shrink_reset:new Date().toISOString()};
 const {error}=await client.from('smoke_weekly').update({results}).eq('id',last.id);if(error)return toast(error.message);
 last.results=results;toast('Shrinkage running total reset');tstPageDraw()}
function tshToggle(k){TSH.open[k]=!TSH.open[k];tstPageDraw()}

// The card on a store's Tobacco Stock page.
function tshHtml(sid){
 if(TSH.err[sid])return `<div class="card" style="margin-top:14px"><div class="section-title">🕵️ Shrinkage</div><div class="smalltext">Couldn't work it out: ${esc(TSH.err[sid])}</div></div>`;
 if(!TSH.counts[sid]){tshLoad(sid);return `<div class="card" style="margin-top:14px" id="tshCard"><div class="section-title">🕵️ Shrinkage</div><div class="smalltext">⏳ Checking the counts against invoices and sales…</div></div>`}
 const z=tshCompute(sid);if(!z)return '';
 const head=`<div class="section-title">🕵️ Shrinkage: what's missing</div>`;
 if(z.list.length<2)return `<div class="card" style="margin-top:14px" id="tshCard">${head}<div class="smalltext">This needs two weekly tobacco counts. Once the next one is submitted, StoreOps checks it product by product: last count + deliveries − sales = what should be there.</div></div>`;
 const ppk=r=>r.value!=null?aprMoney(r.value):'—';
 const skuOf=r=>`${esc(tstSup[r.p.supplier]||r.p.supplier||'')}${r.sku?` · SKU ${esc(r.sku)}`:''}`;
 const lim=15,cut=(k,a)=>TSH.open[k]?a:a.slice(0,lim),more=(k,a)=>a.length>lim?`<button class="btn small" style="margin-top:6px" onclick="tshToggle('${k}')">${TSH.open[k]?'Show fewer':`Show all ${a.length}`}</button>`:'';
 const sumLine=s=>`<b>${s.shortPacks} pack${s.shortPacks===1?'':'s'} missing</b>${s.overPacks?` · ${s.overPacks} extra pack${s.overPacks===1?'':'s'} found`:''} · <b>${aprMoney(Math.max(0,s.net))}</b> at cost${s.net<0?' (more found than missing)':''}${s.noCost?` · ${s.noCost} with no cost not in the $`:''}`;
 const L=z.last;
 const lastT=L?`<div style="margin-top:10px"><b>Last count: ${pwDateLabel(L.to)}</b> <span class="smalltext">(against ${pwDateLabel(L.from)}, ${L.lines.length} products counted both times)</span></div>
  <div class="smalltext">${sumLine(L)}</div>
  ${L.estDays?`<div class="notice" style="margin-top:6px">⚠ ${L.estDays} of the ${L.days} day${L.days>1?'s':''} had no daily sales report, so those days' sales are guessed from each product's weekly rate. Missing numbers can be off until the reports are in.</div>`:''}
  ${L.short.length?`<div style="overflow-x:auto"><table class="table sw-t" id="tshLast"><thead><tr><th>Product</th><th>Last count</th><th>+ In / moved</th><th>− Sold</th><th>Should have</th><th>Counted</th><th>Missing</th><th>At cost</th></tr></thead><tbody>
   ${cut('last',L.short).map(r=>`<tr class="sw-off"><td>${esc(r.p.name)}${tstSz(r.p)}<div class="task-meta">${skuOf(r)}</div></td><td>${tshR(r.last)}</td><td>${tshR(r.inn)||''}</td><td>${tshR(r.sold)||''}</td><td>${tshR(r.exp)}</td><td>${tshR(r.counted)}</td><td><b>${tshR(r.miss)}</b></td><td>${ppk(r)}</td></tr>`).join('')}</tbody></table></div>${more('last',L.short)}`
   :'<div class="pw-check"><span class="pw-ico">✅</span><div><b>Nothing missing at the last count</b></div></div>'}`:'';
 const R=z.run;
 const runT=`<div style="margin-top:16px;padding-top:10px;border-top:1px solid var(--line,#ddd)"><div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
   <b>Running total since ${pwDateLabel(z.start.count_date)} <span class="smalltext">(${z.periods.length} count${z.periods.length===1?'':'s'}${z.reset?', after your reset':''})</span></b>
   <button class="btn small" onclick="tshReset('${sid}')">↺ Reset running total</button></div>
  ${z.periods.length?`<div class="smalltext">${sumLine(R)}. Each product's shortages and extras over these counts are added together.</div>
  ${R.short.length?`<div style="overflow-x:auto"><table class="table sw-t" id="tshRun"><thead><tr><th>Product</th><th>Missing (packs)</th><th>Cartons</th><th>At cost</th></tr></thead><tbody>
   ${cut('run',R.short).map(r=>`<tr><td>${esc(r.p.name)}${tstSz(r.p)}<div class="task-meta">${skuOf(r)}</div></td><td><b>${tshR(r.miss)}</b></td><td>${tprPC(r.p)>1?tstR1(r.miss/tprPC(r.p)):'—'}</td><td>${ppk(r)}</td></tr>`).join('')}</tbody></table></div>${more('run',R.short)}`:'<div class="smalltext" style="margin-top:6px">Nothing missing overall.</div>'}
  ${R.over.length?`<details style="margin-top:8px" ${TSH.showOver?'open':''} ontoggle="TSH.showOver=this.open"><summary class="smalltext">More counted than expected (${R.over.length})</summary>
   <table class="table sw-t"><tbody>${R.over.map(r=>`<tr><td>${esc(r.p.name)}${tstSz(r.p)}<div class="task-meta">${skuOf(r)}</div></td><td>+${-tshR(r.miss)} packs</td><td>${r.value!=null?aprMoney(-r.value):'—'}</td></tr>`).join('')}</tbody></table>
   <div class="smalltext">Often a product rung up under another brand, or a delivery not on an invoice yet.</div></details>`:''}`
  :'<div class="smalltext">Starts adding up from the next tobacco count.</div>'}</div>`;
 return `<div class="card" style="margin-top:14px" id="tshCard">${head}
  <div class="smalltext">Last count + Core-Mark and Imperial invoices ± moves between stores − sales (daily sales reports) = what should be on the shelf. Missing = should have − counted, in packs.</div>
  ${lastT}${runT}</div>`}
