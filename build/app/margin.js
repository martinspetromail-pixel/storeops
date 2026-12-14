/* StoreOps v44v – margin check: pricebook retail prices against your newest invoice costs (owner only). */
const MG={rows:[],filter:'up',q:'',target:null};
const mgMoney=n=>n==null?'—':'$'+Number(n).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});
const mgPct=n=>n==null?'—':(n*100).toFixed(1)+'%';
function mgTarget(){try{const v=parseFloat(localStorage.getItem('storeops_margin_target'));return v>0&&v<90?v:25}catch(e){return 25}}
/* round a price up to the next ".x9" (3.53 → 3.59, 3.60 → 3.69) */
const mgPrice=x=>x==null?null:Math.max(0.09,Math.ceil((x+0.0001)*10)/10-0.01);
async function showMarginCheck(){if(profile?.role!=='owner')return;
 modal('<h2>Margin check</h2><div class="smalltext">Loading pricebook and invoice costs…</div>');
 const {data,error}=await client.rpc('storeops_margin_report');if(error){modal(`<h2>Margin check</h2><div class="error">${esc(error.message)}</div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);return}
 const t=mgTarget()/100;
 MG.rows=(Array.isArray(data)?data:[]).map(r=>{const retail=r.retail!=null?Number(r.retail):null,pb=r.pb_cost!=null?Number(r.pb_cost):null,inv=r.inv_cost!=null?Number(r.inv_cost):null,prev=r.prev_cost!=null?Number(r.prev_cost):null,man=r.manual_cost!=null?Number(r.manual_cost):null;
  const cost=man??inv??pb;const m0=retail&&pb!=null?(retail-pb)/retail:null,m=retail&&cost!=null?(retail-cost)/retail:null;
  const up=inv!=null&&((prev!=null&&inv>prev*1.005)||(pb!=null&&inv>pb*1.005));
  const keep=m0!=null&&m0>0&&m0<0.9?m0:t;const sug=cost!=null&&m!=null&&m<keep-0.005?mgPrice(cost/(1-keep)):null;
  return {...r,retail,pb,inv,prev,cost,m0,m,up,low:m!=null&&m<t,change:inv!=null?(prev!=null?inv-prev:(pb!=null?inv-pb:null)):null,sug}});
 MG.filter=MG.rows.some(r=>r.up)?'up':'low';MG.q='';mgDraw()}
function mgList(){const q=MG.q.toLowerCase();return MG.rows.filter(r=>(MG.filter==='all'||(MG.filter==='up'&&r.up)||(MG.filter==='low'&&r.low)||(MG.filter==='inv'&&r.inv!=null))&&(!q||(r.name+' '+r.barcode+' '+(r.vendor_code||'')+' '+(r.department||'')).toLowerCase().includes(q)))
 .sort((a,b)=>MG.filter==='low'?(a.m??1)-(b.m??1):((b.change||0)/(b.inv||1))-((a.change||0)/(a.inv||1)))}
function mgDraw(){const n=k=>MG.rows.filter(r=>k==='all'||(k==='up'&&r.up)||(k==='low'&&r.low)||(k==='inv'&&r.inv!=null)).length;
 modal(`<h2>Margin check</h2><div class="smalltext">${MG.rows.length} pricebook items. Cost = your newest invoice for the item (by supplier #), else the pricebook cost. “Suggested” keeps the margin the pricebook was set at (or your target), rounded up to .x9. Retail prices are from the pricebook — re-upload it after changing prices.</div>
 ${!MG.rows.length?'<div class="notice" style="margin-top:8px">No pricebook yet — upload the supplier Retail Item Reports on the Payroll page (Staff tabs → Upload pricebook).</div>':''}
 <div class="row" style="gap:6px;flex-wrap:wrap;margin:10px 0">${[['up','Cost went up'],['low','Below target'],['inv','Has invoice cost'],['all','All']].map(([k,l])=>`<button class="btn small ${MG.filter===k?'primary':''}" onclick="MG.filter='${k}';mgDraw()">${l} (${n(k)})</button>`).join('')}
  <span class="smalltext">Target margin <input id="mgT" type="number" min="1" max="89" step="1" value="${mgTarget()}" style="width:60px;padding:4px;display:inline-block" onchange="try{localStorage.setItem('storeops_margin_target',this.value)}catch(e){};showMarginCheck()">%</span>
  <button class="btn small" onclick="mgExport()">Excel</button></div>
 <input placeholder="Search name, barcode, supplier # or department" value="${esc(MG.q)}" oninput="MG.q=this.value;mgTable()"><div id="mgT2" style="margin-top:8px"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);mgTable();const m=$('modal')?.querySelector('.modal');if(m)m.style.maxWidth='1000px'}
function mgTable(){const L=mgList();
 $('mgT2').innerHTML=`<div class="table-wrap" style="max-height:55vh;overflow:auto"><table class="table" id="mgTable" style="font-size:13px"><thead><tr><th>Item</th><th>Retail</th><th>Cost now</th><th>Change</th><th>Margin<div class="smalltext">was → now</div></th><th>Suggested</th></tr></thead><tbody>
 ${L.slice(0,150).map(r=>`<tr${r.low?' style="background:#fde2e2"':r.up?' style="background:#fff3c4"':''}><td><b>${esc(r.name)}</b><div class="smalltext">${esc(r.department||'')} · ${esc(r.barcode)}${r.vendor_code?' · #'+esc(r.vendor_code):''}</div></td><td>${mgMoney(r.retail)}</td>
  <td>${mgMoney(r.cost)}<div class="smalltext">${r.manual_cost!=null?'typed':r.inv!=null?'invoice '+esc(r.inv_date):'pricebook'}</div></td>
  <td>${r.change?`<b style="color:${r.change>0?'var(--bad)':'var(--good,#15803d)'}">${r.change>0?'+':''}${mgMoney(r.change)}</b><div class="smalltext">${r.prev!=null?'vs invoice '+esc(r.prev_date):'vs pricebook'}</div>`:'—'}</td>
  <td>${mgPct(r.m0)} → <b>${mgPct(r.m)}</b></td><td>${r.sug?`<b>${mgMoney(r.sug)}</b>`:'—'}</td></tr>`).join('')||'<tr><td colspan="6">Nothing here.</td></tr>'}
 </tbody></table></div>${L.length>150?`<div class="smalltext">Showing 150 of ${L.length} — search, or download Excel for all.</div>`:''}`}
function mgExport(){const L=mgList();const X=XLSX.utils;
 const rows=[['Item','Department','Barcode','Supplier','Supplier #','Retail','Pricebook cost','Newest invoice cost','Invoice date','Previous invoice cost','Previous date','Cost used','Pricebook margin','Margin now','Suggested retail']];
 for(const r of L)rows.push([r.name,r.department||'',r.barcode,r.supplier||'',r.vendor_code||'',r.retail,r.pb,r.inv,r.inv_date||'',r.prev,r.prev_date||'',r.cost,r.m0,r.m,r.sug]);
 const ws=X.aoa_to_sheet(rows);ws['!cols']=[{wch:30},{wch:16},{wch:14},{wch:22},{wch:10},{wch:8},{wch:10},{wch:10},{wch:11},{wch:10},{wch:11},{wch:9},{wch:9},{wch:9},{wch:10}];
 for(let i=1;i<rows.length;i++){for(const c of [5,6,7,9,11,14]){const a=X.encode_cell({r:i,c});if(ws[a]&&typeof ws[a].v==='number')ws[a].z='"$"0.00'}for(const c of [12,13]){const a=X.encode_cell({r:i,c});if(ws[a]&&typeof ws[a].v==='number')ws[a].z='0.0%'}}
 ws['!autofilter']={ref:`A1:O${rows.length}`};const wb=X.book_new();X.book_append_sheet(wb,ws,'Margin check');XLSX.writeFile(wb,`Margin_check_${dateISO()}.xlsx`)}
