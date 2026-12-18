/* StoreOps v68 — price comparison math (pure functions, no page code; also loaded by tests/pricecompare/math_test.js).
   Prices are per PACK as the store sells it; units_per_pack = sellable units in that pack.
   unit cost = pack price ÷ sellable units. Multi-buys ("2 for $5") only count when you buy a multiple of 2.
   A limit ("limit 4") caps how many packs get the deal; more come at the regular price if the store has one. */
(function(root){
const r2=v=>Math.round(v*100)/100;
const isNum=v=>v!=null&&v!==''&&isFinite(+v);

// Is a sale / flyer price on today? (dates as 'YYYY-MM-DD')
function pcDealOn(chk,today){if(!chk)return false;
 if(chk.sale_starts&&today<chk.sale_starts)return false;
 if(chk.sale_ends&&today>chk.sale_ends)return false;return true}

// The prices one check gives: regular pack price, deal pack price (sale), multi-buy, limit.
function pcPrices(chk,today){const on=pcDealOn(chk,today);
 const reg=isNum(chk.regular_price)?+chk.regular_price:null;
 const sale=on&&isNum(chk.sale_price)?+chk.sale_price:null;
 const mbq=on&&isNum(chk.multibuy_qty)&&isNum(chk.multibuy_price)?+chk.multibuy_qty:null;
 const mbp=mbq?+chk.multibuy_price:null;
 const lim=on&&(sale!=null||mbq)&&isNum(chk.limit_qty)?+chk.limit_qty:null;
 return {reg,sale,mbq,mbp,lim,dealOn:sale!=null||!!mbq}}

// Cheapest unit cost this check can give (the deal if there is one) and the regular unit cost.
function pcUnitCost(chk,upp,today){const p=pcPrices(chk,today);upp=+upp||1;
 const each=[];if(p.reg!=null)each.push(p.reg);if(p.sale!=null)each.push(p.sale);if(p.mbq)each.push(p.mbp/p.mbq);
 if(!each.length)return null;
 return {unit:Math.min(...each)/upp,pack:Math.min(...each),regUnit:p.reg!=null?p.reg/upp:null,deal:p.dealOn,
  multibuy:p.mbq?{qty:p.mbq,price:p.mbp}:null,limit:p.lim}}

// Price age: fresh up to 7 days, aging up to 14, stale after.
function pcAge(priceDate,today){if(!priceDate)return {days:null,cls:'stale'};
 const d=Math.round((Date.parse(today+'T12:00:00Z')-Date.parse(String(priceDate).slice(0,10)+'T12:00:00Z'))/864e5);
 return {days:d,cls:d<=7?'fresh':d<=14?'aging':'stale'}}

// Can this offer be used for buying? (verified link, price ok, not out of stock, not older than maxAge days)
function pcUsable(o,today,maxAge=21){if(!o||!o.chk||o.status!=='verified')return false;const c=o.chk;
 if(c.status!=='ok'||c.in_stock==='no')return false;const a=pcAge(c.price_date,today);return a.days!=null&&a.days<=maxAge}

// Tranches one offer can sell at: the deal (capped by the limit; multi-buy in steps of qty), then regular price.
function pcTranches(o,today){const p=pcPrices(o.chk,today),upp=+o.upp||1,out=[];
 if(p.mbq){out.push({key:o.key,upp,price:p.mbp/p.mbq,step:p.mbq,cap:p.lim??Infinity,kind:'multibuy'})}
 else if(p.sale!=null){out.push({key:o.key,upp,price:p.sale,step:1,cap:p.lim??Infinity,kind:'sale'})}
 if(p.reg!=null&&(!p.dealOn||p.lim!=null||p.mbq))out.push({key:o.key,upp,price:p.reg,step:1,cap:Infinity,kind:'regular'});
 return out}

/* Split a need (in sellable units) across offers, cheapest per needed unit first.
   offers: [{key, upp, chk}]; opts.extraOk = how many extra units you'd accept from rounding up to a pack
   (from shelf life × weekly sales; default: up to one more week of sales = need).
   Returns {lines:[{key,packs,units,cost,kind}], cost, short, overbuy} — short = units nobody could supply. */
function pcAllocate(need,offers,today,opts={}){need=Math.max(0,Math.ceil(+need||0));
 const extraOk=opts.extraOk!=null?opts.extraOk:need;
 const tr=offers.flatMap(o=>pcTranches(o,today)).map(t=>({...t,used:0}));
 const lines=[];let rem=need,overbuy=false,guard=0;
 const pick=(allowOver)=>{let best=null;
  for(const t of tr){const capLeft=t.cap-t.used;if(capLeft<=0)continue;
   let packs=Math.ceil(rem/t.upp);if(t.step>1)packs=Math.ceil(packs/t.step)*t.step;
   if(packs>capLeft)packs=t.step>1?Math.floor(capLeft/t.step)*t.step:capLeft;
   if(packs<=0)continue;
   let over=packs*t.upp-rem;
   if(over>0&&over>extraOk&&!allowOver){let p2=Math.floor(rem/t.upp);if(t.step>1)p2=Math.floor(p2/t.step)*t.step;p2=Math.min(p2,packs);if(p2<=0)continue;packs=p2;over=packs*t.upp-rem}
   const covered=Math.min(packs*t.upp,rem),cost=packs*t.price,score=cost/covered;
   if(!best||score<best.score-1e-9||(Math.abs(score-best.score)<1e-9&&cost<best.cost))best={t,packs,covered,cost,score,over}}
  return best};
 while(rem>0&&guard++<50){let b=pick(false);if(!b){b=pick(true);if(!b)break;if(b.over>extraOk)overbuy=true}
  b.t.used+=b.packs;rem-=b.covered;
  const same=lines.find(l=>l.key===b.t.key&&l.kind===b.t.kind);
  if(same){same.packs+=b.packs;same.units+=b.packs*b.t.upp;same.cost=r2(same.cost+b.cost)}
  else lines.push({key:b.t.key,packs:b.packs,units:b.packs*b.t.upp,cost:r2(b.cost),kind:b.t.kind})}
 const cost=r2(lines.reduce((a,l)=>a+l.cost,0)),units=lines.reduce((a,l)=>a+l.units,0),got=Math.min(units,need);
 // needCost: what the units you need cost (extra units from pack rounding are stock, not spending) — used for savings
 return {lines,cost,units,needCost:units>0?r2(cost*got/units):0,short:Math.max(0,rem),overbuy}}

/* Whole basket: each item to its cheapest usable stores, then drop extra stores whose basket doesn't save more than
   their trip threshold after fees, and put those items back on the remaining stores. Repeats until nothing changes.
   items: [{barcode, need, extraOk, offers:[{key,upp,chk,status}]}]; sources: [{key,fee_flat,trip_threshold,is_baseline,active}]
   Returns {items:[{barcode, plan, baseline}], stores:{key:{cost,savings,fee,kept,reason}}, total, baselineTotal, dropped:[key]} */
function pcPlan(items,sources,today,opts={}){const srcBy=new Map(sources.map(s=>[s.key,s]));
 const base=sources.find(s=>s.is_baseline)?.key;
 const dropped=new Set(sources.filter(s=>s.active===false).map(s=>s.key)),dropNet={};
 const usable=it=>it.offers.filter(o=>srcBy.has(o.key)&&pcUsable(o,today,opts.maxAge));
 const run=()=>{const res=items.map(it=>{const allowed=usable(it).filter(o=>!dropped.has(o.key));
   const plan=pcAllocate(it.need,allowed,today,{extraOk:it.extraOk});
   const bo=usable(it).filter(o=>o.key===base);
   const baseline=bo.length?pcAllocate(it.need,bo,today,{extraOk:it.extraOk}):null;
   // what the item would cost without each extra store it uses (null = nobody else has it)
   const without={};for(const k of new Set(plan.lines.map(l=>l.key))){if(k===base)continue;
    const alt=pcAllocate(it.need,allowed.filter(o=>o.key!==k),today,{extraOk:it.extraOk});without[k]=alt.short>0?null:alt.needCost}
   return {barcode:it.barcode,plan,baseline,without}});
  const stores={};for(const s of sources)stores[s.key]={cost:0,savings:0,fee:+s.fee_flat||0,items:0};
  for(const r of res)for(const k of new Set(r.plan.lines.map(l=>l.key))){const st=stores[k];st.items++;
   st.cost=r2(st.cost+r.plan.lines.filter(l=>l.key===k).reduce((a,l)=>a+l.cost,0));
   if(k!==base){const alt=r.without[k];if(alt!=null)st.savings=r2(st.savings+alt-r.plan.needCost);else st.only=(st.only||0)+1}}
  for(const s of Object.values(stores))s.net=r2(s.savings-s.fee);
  return {res,stores}};
 let out=run(),guard=0;
 for(;;){let worst=null;
  for(const [k,s] of Object.entries(out.stores)){if(k===base||dropped.has(k)||!s.items||s.only)continue;
   if(s.net<(+srcBy.get(k).trip_threshold||0)&&(!worst||s.net<worst.net))worst={k,net:s.net}}
  if(!worst||guard++>10)break;
  dropped.add(worst.k);dropNet[worst.k]=worst.net;out=run()}
 for(const [k,s] of Object.entries(out.stores)){const src=srcBy.get(k);s.kept=!dropped.has(k)&&s.items>0;
  s.reason=k===base?'baseline':src.active===false?'not active':dropped.has(k)?(dropNet[k]>0?`would save only $${dropNet[k].toFixed(2)} after fees, under the $${(+src.trip_threshold).toFixed(2)} trip threshold`:`fees cost more than it would save`):s.items?(s.only?'only store with some items':'saves enough'):'no items';
  s.under_minimum=k!==base&&s.items>0&&src.order_minimum!=null&&s.cost<+src.order_minimum}
 const withBase=out.res.filter(r=>r.baseline&&!r.baseline.short&&!r.plan.short);
 return {items:out.res,stores:out.stores,dropped:[...dropped],total:r2(out.res.reduce((a,r)=>a+r.plan.cost,0)),
  baselineTotal:r2(withBase.reduce((a,r)=>a+r.baseline.needCost,0)),
  savingsVsBaseline:r2(withBase.reduce((a,r)=>a+r.baseline.needCost-r.plan.needCost,0))}}

const api={pcDealOn,pcPrices,pcUnitCost,pcAge,pcUsable,pcTranches,pcAllocate,pcPlan};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else Object.assign(root,api);
})(typeof window!=='undefined'?window:globalThis);
