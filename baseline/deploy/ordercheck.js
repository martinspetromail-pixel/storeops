// StoreOps — Order check: what was ordered vs what the delivery document billed vs what actually arrived.
// Orders are saved when the order CSV is downloaded; each received delivery records a check (alcohol.js).
const ocCan=()=>alcOwner()||(typeof leadCan==='function'&&leadCan('invoices'));
const OC={orders:[],checks:[],store:null};
const ocSup=s=>s==='lcbo'?'LCBO':'Beer Store';
const ocMoney=v=>Number(v||0).toLocaleString('en-CA',{style:'currency',currency:'CAD'});
function ocQty(packs,ppc){packs=Math.round(Number(packs||0)*1000)/1000;ppc=Number(ppc)||1;if(ppc<=1)return `${packs}`;const c=Math.floor(packs/ppc+1e-9),r=Math.round((packs-c*ppc)*1000)/1000;
 return c&&r?`${c} cs + ${r}`:c?`${c} cs`:`${r}`}
async function ocLoad(){
 const store=alcStoreId(),since=new Date(Date.now()-120*864e5).toISOString();
 const [o,c]=await Promise.all([client.from('alcohol_orders').select('*').eq('store_id',store).gte('created_at',since).order('created_at',{ascending:false}),
  client.from('alcohol_delivery_checks').select('*').eq('store_id',store).gte('created_at',since).order('created_at',{ascending:false})]);
 if(o.error)throw o.error;if(c.error)throw c.error;OC.orders=o.data||[];OC.checks=c.data||[];OC.store=store;
}
// One row per product: ordered (from the saved order), billed (on the document), received (counted in).
function ocRows(chk){
 const order=chk.order_id?OC.orders.find(o=>o.id===chk.order_id):null,m=new Map();
 const get=(pid,l)=>{let x=m.get(pid);if(!x){const p=alcProd(pid);x={pid,name:p?.name||l?.name||'Unknown product',code:p?.supplier_code||l?.code||'',ppc:p?.supplier_packs_per_case||l?.ppc||1,cost:p?.unit_cost??l?.unit_cost??null,ordered:0,billed:null,received:0};m.set(pid,x)}return x};
 for(const l of order?.lines||[]){const x=get(l.product_id,l);x.ordered+=Number(l.packs||0)}
 for(const l of chk.lines||[]){if(!l.product_id)continue;const x=get(l.product_id,l);if(l.billed!=null)x.billed=(x.billed||0)+Number(l.billed);x.received+=Number(l.received||0)}
 const hasDoc=(chk.lines||[]).some(l=>l.product_id&&l.billed!=null);
 const rows=[...m.values()].map(x=>{if(hasDoc&&x.billed==null)x.billed=0;const hb=hasDoc,exp=hb?x.billed:x.received,iss=[];
  x.credit=hb&&x.billed>x.received?Math.round((x.billed-x.received)*1000)/1000:0;
  x.value=x.credit&&x.cost?Math.round(x.credit*x.cost*100)/100:null;
  if(x.credit)iss.push({k:'credit',t:`Billed but not received: ${ocQty(x.credit,x.ppc)}${x.value!=null?` · credit ${ocMoney(x.value)}`:''}`});
  if(hb&&x.received>x.billed)iss.push({k:'over',t:order&&!x.ordered&&!x.billed?`Received ${ocQty(x.received,x.ppc)} that was not ordered or billed`:`Received ${ocQty(x.received-x.billed,x.ppc)} more than billed`});
  if(order&&x.ordered>exp)iss.push({k:'short',t:hb?`Short-shipped ${ocQty(x.ordered-exp,x.ppc)} (not billed; reorder)`:`${ocQty(x.ordered-exp,x.ppc)} fewer than ordered`});
  if(order&&exp>x.ordered)iss.push({k:'extra',t:x.ordered?`${ocQty(exp-x.ordered,x.ppc)} more than ordered`:'Not on the order'});
  x.issues=iss;x.state=chk.credits?.[x.pid]||(x.credit?'chase':'');return x});
 rows.sort((a,b)=>(b.issues.length-a.issues.length)||a.name.localeCompare(b.name));
 return {order,rows,unmatched:(chk.lines||[]).filter(l=>!l.product_id)};
}
function ocCredits(){const out=[];for(const c of OC.checks){for(const r of ocRows(c).rows)if(r.credit&&r.state==='chase')out.push({chk:c,r})}return out}
async function ocOpen(){
 if(!ocCan())return toast('Owner or team lead only');
 modal('<h2>Order check</h2><div class="smalltext">Loading…</div>');
 try{await ocLoad()}catch(e){return modal(`<h2>Order check</h2><div class="error">${esc(e.message)}</div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
 const cr=ocCredits(),crTot=cr.reduce((a,x)=>a+(x.r.value||0),0),noCost=cr.filter(x=>x.r.value==null).length;
 const today=dateISO(),age=o=>Math.round((new Date(today)-new Date(o.order_date))/864e5);
 const open=OC.orders.filter(o=>o.status==='open');
 modal(`<h2>Order check · ${esc(alcStoreName())}</h2>
 <p class="smalltext">Orders are saved when you download the order CSV. Each delivery received in StoreOps is compared with the latest open order for that supplier and with what its document billed.</p>
 <div class="card" style="margin:8px 0;border-left:4px solid ${cr.length?'#dc2626':'#16a34a'}"><b>Credits to chase</b>
  ${cr.length?`<div style="margin-top:4px">${cr.length} item${cr.length>1?'s':''} billed but not received${crTot?` · <b>${ocMoney(crTot)}</b>`:''}${noCost?` (${noCost} without a cost)`:''}</div>
  <table class="table" style="margin-top:6px"><thead><tr><th>Delivery</th><th>Product</th><th>Missing</th><th>Credit</th></tr></thead><tbody>${cr.map(x=>`<tr><td>${esc(String(x.chk.created_at).slice(0,10))}<div class="smalltext">${ocSup(x.chk.supplier)} ${esc(x.chk.doc_ref||'')}</div></td><td>${esc(x.r.name)}</td><td>${ocQty(x.r.credit,x.r.ppc)}</td><td>${x.r.value!=null?ocMoney(x.r.value):'—'}</td></tr>`).join('')}</tbody></table>
  <button class="btn small" onclick="ocClaimCsv()">⬇ Claim list (CSV)</button>`:'<div class="smalltext" style="margin-top:4px">✅ Nothing outstanding.</div>'}</div>
 <h3 style="margin-top:14px">Deliveries</h3>
 ${OC.checks.length?`<div style="max-height:34vh;overflow:auto"><table class="table"><thead><tr><th>Received</th><th>Delivery</th><th>Order</th><th>Result</th><th></th></tr></thead><tbody>${OC.checks.map(c=>{const o=OC.orders.find(x=>x.id===c.order_id);
  return `<tr><td>${esc(String(c.created_at).slice(0,10))}</td><td>${ocSup(c.supplier)}<div class="smalltext">${esc(c.doc_ref||'')}</div></td><td>${o?`${esc(o.order_date)}<div class="smalltext">${o.total_cases} cases</div>`:'<span class="smalltext">no saved order</span>'}</td><td>${c.issues?`⚠ ${c.issues} differ${c.resolved?' · <span class="smalltext">checked</span>':''}`:'✅ Matches'}</td><td><button class="btn small" onclick="ocShowCheck('${c.id}')">View</button></td></tr>`}).join('')}</tbody></table></div>`:'<div class="smalltext">No deliveries received since this was set up.</div>'}
 <h3 style="margin-top:14px">Orders waiting for delivery</h3>
 ${open.length?`<table class="table"><thead><tr><th>Ordered</th><th>Supplier</th><th>Cases</th><th></th></tr></thead><tbody>${open.map(o=>`<tr><td>${esc(o.order_date)}${age(o)>10?`<div class="smalltext" style="color:#b45309">⚠ ${age(o)} days, no delivery received in StoreOps</div>`:''}</td><td>${ocSup(o.supplier)}</td><td>${o.total_cases}${o.est_cost?`<div class="smalltext">${ocMoney(o.est_cost)}</div>`:''}</td><td><button class="btn small" onclick="ocCancelOrder('${o.id}')">Cancel</button></td></tr>`).join('')}</tbody></table>`:'<div class="smalltext">None.</div>'}
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);
}
async function ocShowCheck(id){
 if(!ocCan())return;
 if(!OC.checks.some(c=>c.id===id)||OC.store!==alcStoreId()){try{await ocLoad()}catch(e){return toast(e.message)}}
 const c=OC.checks.find(x=>x.id===id);if(!c)return toast('Delivery check not found');
 const {order,rows,unmatched}=ocRows(c);
 const choices=OC.orders.filter(o=>o.supplier===c.supplier&&o.status!=='cancelled'&&(o.status==='open'||o.id===c.order_id));
 const st={chase:'🔴 To chase',credited:'✅ Credited',written_off:'Written off'};
 modal(`<h2>${ocSup(c.supplier)} delivery ${esc(c.doc_ref||'')}</h2>
 <div class="smalltext">Received ${esc(String(c.created_at).slice(0,10))} · ${esc(alcStoreName())}</div>
 <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0"><label style="font-weight:700">Compared with order</label>
  <select id="ocOrder" onchange="ocRelink('${c.id}',this.value)"><option value="">No order (document only)</option>${choices.map(o=>`<option value="${o.id}" ${o.id===c.order_id?'selected':''}>${esc(o.order_date)} · ${o.total_cases} cases</option>`).join('')}</select></div>
 ${(c.lines||[]).some(l=>l.product_id&&l.billed!=null)?'':'<div class="smalltext" style="color:#b45309">The delivery document wasn\'t read automatically, so only the order and what was received are compared.</div>'}
 <div style="max-height:46vh;overflow:auto"><table class="table"><thead><tr><th>Product</th><th>Ordered</th><th>Billed</th><th>Received</th></tr></thead><tbody>
 ${rows.map(r=>`<tr style="${r.issues.length?'background:#fff7ed':''}"><td>${esc(r.name)}<div class="smalltext">${esc(r.code)} · ${r.ppc}/case</div>${r.issues.map(i=>`<div class="smalltext" style="color:${i.k==='credit'?'#b91c1c':'#b45309'}">⚠ ${esc(i.t)}</div>`).join('')}
  ${r.credit?`<div class="row" style="gap:4px;margin-top:4px;flex-wrap:wrap"><span class="smalltext"><b>${st[r.state]}</b></span>${['chase','credited','written_off'].filter(s=>s!==r.state).map(s=>`<button class="btn small" onclick="ocSetCredit('${c.id}','${r.pid}','${s}')">${s==='chase'?'Still to chase':s==='credited'?'Credit received':'Write off'}</button>`).join('')}</div>`:''}</td>
  <td>${order?ocQty(r.ordered,r.ppc):'—'}</td><td>${r.billed!=null?ocQty(r.billed,r.ppc):'—'}</td><td>${ocQty(r.received,r.ppc)}</td></tr>`).join('')}
 </tbody></table>
 ${unmatched.length?`<div class="smalltext" style="margin-top:6px"><b>Document lines not in the product list</b> (not compared): ${unmatched.map(u=>esc(u.label)).join('; ')}</div>`:''}</div>
 <div class="smalltext" style="margin-top:6px">Quantities are cases + packs. <b>Billed but not received</b> is money to claim back. <b>Short-shipped</b> wasn't charged, so just reorder it.</div>
 <div class="modal-actions"><button class="btn" onclick="ocOpen()">All deliveries</button>${c.issues?`<button class="btn ${c.resolved?'':'primary'}" onclick="ocResolve('${c.id}',${!c.resolved})">${c.resolved?'Mark not checked':'Mark checked'}</button>`:''}<button class="btn" onclick="closeModal()">Close</button></div>`);
}
async function ocSetCredit(id,pid,state){
 const c=OC.checks.find(x=>x.id===id);const credits={...(c.credits||{})};if(state==='chase')delete credits[pid];else credits[pid]=state;
 const {error}=await client.from('alcohol_delivery_checks').update({credits,updated_at:new Date().toISOString()}).eq('id',id);if(error)return toast(error.message);
 c.credits=credits;ocShowCheck(id);
}
async function ocResolve(id,v){const {error}=await client.from('alcohol_delivery_checks').update({resolved:v,updated_at:new Date().toISOString()}).eq('id',id);if(error)return toast(error.message);
 OC.checks.find(x=>x.id===id).resolved=v;toast(v?'Marked checked':'Marked not checked');ocShowCheck(id)}
async function ocRelink(id,orderId){
 const {data,error}=await client.rpc('storeops_alcohol_check_link',{p_check:id,p_order:orderId||null});if(error){toast(error.message);return ocShowCheck(id)}
 await ocLoad();toast(data?`${data} item${data>1?'s':''} differ`:'Everything matches');ocShowCheck(id);
}
async function ocCancelOrder(id){if(!confirm('Cancel this saved order? It will no longer be compared with deliveries.'))return;
 const {error}=await client.from('alcohol_orders').update({status:'cancelled',updated_at:new Date().toISOString()}).eq('id',id);if(error)return toast(error.message);ocOpen()}
function ocClaimCsv(){
 const cr=ocCredits(),cell=v=>{let t=String(v??'');if(/^[=+\-@]/.test(t)&&!/^-?\d/.test(t))t="'"+t;return '"'+t.replace(/"/g,'""')+'"'};
 const head=['Store','Supplier','Delivery #','Received','Product','Code','Billed (packs)','Received (packs)','Missing (packs)','Missing','Unit cost','Credit'];
 const rows=cr.map(({chk,r})=>[alcStoreName(),ocSup(chk.supplier),chk.doc_ref||'',String(chk.created_at).slice(0,10),r.name,r.code,r.billed,r.received,r.credit,ocQty(r.credit,r.ppc),r.cost??'',r.value??'']);
 const csv='﻿'+[head,...rows].map(r=>r.map(cell).join(',')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download=`delivery_credits_${alcStoreName().replace(/\W+/g,'_')}_${dateISO()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
}
