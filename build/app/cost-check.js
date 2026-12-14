/* StoreOps v63 — 💲 Cost check (owner page). Scan a barcode or type a name / barcode to see what a product costs:
   cost each and where it came from (same order as staff tabs: your cost, newest invoice, invoice waiting for review,
   name match, pricebook, tobacco, alcohol), the shelf price and margin, pack / case or carton cost, and the last invoices.
   Search: storeops_tab_search (names and barcodes). Details: storeops_cost_check (migration v44zx, owner only). */
const CC={q:'',list:[],detail:null,busy:false,seq:0};
const ccMoney=v=>v==null||v===''||!isFinite(+v)?'':'$'+(+v).toFixed(Math.abs(+v)<1?3:2);
const ccDigits=v=>String(v||'').replace(/\D/g,'');

function renderCostCheck(){if(profile?.role!=='owner'){page='dashboard';return render()}
 $('content').innerHTML=`<div class="page-title"><div><h1>💲 Cost check</h1><div class="muted">Scan a barcode, or type a name or barcode, to see what it costs.</div></div></div>
 <div class="card"><div class="toolbar" style="gap:8px;flex-wrap:wrap">
  <input id="ccQ" type="search" inputmode="search" autocomplete="off" placeholder="Name or barcode, e.g. Red Bull 473 or 061126" style="flex:1;min-width:220px" value="${esc(CC.q)}" oninput="ccType(this.value)" onkeydown="if(event.key==='Enter')ccEnter()">
  <button class="btn primary" onclick="ccScan()">📷 Scan</button></div>
  <div id="ccList" style="margin-top:10px"></div></div>
 <div id="ccDetail" style="margin-top:16px"></div>`;
 ccDrawList();ccDrawDetail();setTimeout(()=>$('ccQ')?.focus(),50)}

function ccType(v){CC.q=v;clearTimeout(CC.t);CC.t=setTimeout(ccSearch,350)}
function ccEnter(){clearTimeout(CC.t);const q=CC.q.trim(),d=ccDigits(q);if(d.length>=6&&d.length===q.replace(/\s/g,'').length)return ccOpen(d);ccSearch()}
async function ccSearch(){const q=CC.q.trim(),my=++CC.seq;if(q.length<2){CC.list=[];return ccDrawList()}
 CC.busy=true;ccDrawList();
 try{const {data,error}=await client.rpc('storeops_tab_search',{p_q:q});if(error)throw error;if(my!==CC.seq)return;CC.list=data||[];CC.err=null}
 catch(e){if(my!==CC.seq)return;CC.list=[];CC.err=e.message||String(e)}
 CC.busy=false;ccDrawList()}
function ccDrawList(){const el=$('ccList');if(!el)return;const q=CC.q.trim();
 if(CC.busy&&!CC.list.length){el.innerHTML='<div class="smalltext">Searching…</div>';return}
 if(CC.err){el.innerHTML=`<div class="smalltext">Couldn't search: ${esc(CC.err)}</div>`;return}
 if(!q||q.length<2){el.innerHTML='';return}
 const d=ccDigits(q),byCode=d.length>=6&&d.length===q.replace(/\s/g,'').length;
 el.innerHTML=(CC.list.length?`<div class="cc-list">${CC.list.map((x,i)=>`<button class="btn cc-hit" style="display:flex;justify-content:space-between;gap:10px;width:100%;text-align:left;margin:4px 0" onclick="ccPick(${i})"><span>${esc(x.name)}</span><b>${x.unit_cost!=null?ccMoney(x.unit_cost):'<span class="smalltext">no cost yet</span>'}</b></button>`).join('')}</div>`
  :`<div class="smalltext">Nothing found for “${esc(q)}”.${byCode?'':' Try fewer words, or scan the barcode.'}</div>`)
  +(byCode?`<button class="btn small" style="margin-top:6px" onclick="ccOpen('${esc(d)}')">Look up barcode ${esc(d)}</button>`:'')}
function ccPick(i){const x=CC.list[i];if(x)ccOpen(x.barcode)}

function ccScan(){if(typeof alcStartScan!=='function')return toast('Scanner not available here');alcStartScan('count',ccScanned)}
// From the camera (a barcode) or the scanner's "type / search" box (a barcode or a name).
function ccScanned(v){closeModal();v=String(v||'').trim();if(!v)return;const d=ccDigits(v);
 if(d.length>=6&&d.length===v.replace(/\s/g,'').length){CC.q=d;if($('ccQ'))$('ccQ').value=d;CC.list=[];ccDrawList();return ccOpen(d)}
 CC.q=v;if($('ccQ'))$('ccQ').value=v;ccSearch()}

async function ccOpen(code){const my=++CC.seq;CC.detail={loading:true,code};ccDrawDetail();
 try{const {data,error}=await client.rpc('storeops_cost_check',{p_code:code});if(error)throw error;if(my!==CC.seq)return;CC.detail=data||{known:false,code}}
 catch(e){if(my!==CC.seq)return;CC.detail={err:e.message||String(e),code}}
 ccDrawDetail();$('ccDetail')?.scrollIntoView({behavior:'smooth',block:'start'})}

function ccDrawDetail(){const el=$('ccDetail');if(!el)return;const d=CC.detail;if(!d){el.innerHTML='';return}
 if(d.loading){el.innerHTML='<div class="card"><div class="smalltext">Looking it up…</div></div>';return}
 if(d.err){el.innerHTML=`<div class="card"><div class="smalltext">Couldn't look it up: ${esc(d.err)}</div></div>`;return}
 if(!d.known){el.innerHTML=`<div class="card"><div class="section-title">Not found</div><div class="smalltext">No product with barcode ${esc(d.code)} in the pricebook, tobacco list or alcohol list. Type the name in the box above to search instead.</div><div class="modal-actions" style="justify-content:flex-start"><button class="btn primary" onclick="ccScan()">📷 Scan another</button></div></div>`;return}
 const cost=d.unit_cost,retail=d.retail_price!=null?+d.retail_price:null;
 const margin=cost!=null&&retail>0?(retail-cost)/retail:null;
 const fact=(label,val)=>val===''||val==null?'':`<div class="cc-fact"><div class="smalltext">${label}</div><b>${val}</b></div>`;
 const hist=d.history||[];
 el.innerHTML=`<div class="card"><div class="section-title" style="margin-bottom:2px">${esc(d.name)}</div>
  <div class="smalltext">${d.barcode?'Barcode '+esc(d.barcode):d.code.startsWith('tob:')?'Tobacco list':'Barcode '+esc(d.code)}${d.department?' · '+esc(d.department):''}${d.supplier?' · '+esc(d.supplier):''}</div>
  <div class="cc-cost" style="font-size:2rem;font-weight:700;margin:10px 0 2px">${cost!=null?ccMoney(cost):'No cost yet'}${cost!=null?' <span class="smalltext" style="font-weight:400">each</span>':''}</div>
  <div class="smalltext" id="ccSource">${cost!=null?'From: '+esc(d.source||''):'No invoice, pricebook or typed cost found for this product yet.'}</div>
  <div class="row" style="gap:18px;flex-wrap:wrap;margin-top:12px">
   ${fact('Shelf price',retail!=null?ccMoney(retail):'')}
   ${fact('Margin',margin!=null?`<span style="color:${margin<0.2?'var(--bad)':'inherit'}">${Math.round(margin*1000)/10}%</span> (${ccMoney(retail-cost)} each)`:'')}
   ${fact('Pack',d.pack?`${+d.pack} per case`:'')}
   ${fact('Case cost (pricebook)',d.case_cost!=null?ccMoney(d.case_cost):'')}
   ${fact('Carton cost',d.carton_cost!=null?`${ccMoney(d.carton_cost)}${d.per_carton?` (${+d.per_carton} packs)`:''}`:'')}
  </div>
  ${hist.length?`<div class="section-title" style="margin-top:16px">Recent invoices</div><div class="table-wrap"><table class="table cc-hist"><thead><tr><th>Date</th><th>Supplier</th><th>Cost each</th><th>Case</th></tr></thead><tbody>
   ${hist.map(h=>`<tr><td>${esc(pwDateLabel(h.invoice_date))}</td><td>${esc(h.supplier||'')}</td><td>${h.unit_cost!=null?ccMoney(h.unit_cost):''}</td><td>${h.case_cost!=null?ccMoney(h.case_cost)+(h.units_per_case?` / ${+h.units_per_case}`:''):''}</td></tr>`).join('')}</tbody></table></div>`:''}
  <div class="modal-actions" style="justify-content:flex-start"><button class="btn primary" onclick="ccScan()">📷 Scan another</button></div></div>`}

if(!ownerNav.some(n=>n[0]==='costcheck')){const i=ownerNav.findIndex(n=>n[0]==='invoices');ownerNav.splice(i>=0?i+1:ownerNav.length,0,['costcheck','💲','Cost check'])}
{const _ccRender=render;render=function(){if(page==='costcheck'){$('content').classList.remove('is-home');return renderCostCheck()}return _ccRender.apply(this,arguments)}}
Object.assign(window,{CC,renderCostCheck,ccType,ccEnter,ccSearch,ccPick,ccScan,ccScanned,ccOpen,ccDrawDetail,ccDrawList,ccMoney});
