/* v63: dashboard message when a Core-Mark invoice has a charge that shouldn't be there (tote, delivery, admin, late fee…).
   Rules live in invoices.js (invoiceOddCharges). Owner only; each message stays until he taps "Seen". */
async function caDashCard(){if(page!=='dashboard')return;let el=$('dashChargeAlerts');
 if(profile?.role!=='owner'||typeof invoiceOddCharges!=='function'){el?.remove();return}
 const {data,error}=await client.rpc('storeops_invoice_charge_alerts');if(error){console.warn('charge alerts',error.message);el?.remove();return}
 const rows=(data||[]).filter(s=>selectedStoreId==='ALL'||s.store_id===selectedStoreId).map(s=>({s,odd:invoiceOddCharges(s)})).filter(r=>r.odd.length);
 if(!rows.length){el?.remove();return}
 if(!el){const host=document.querySelector('#content .page-title');if(!host)return;el=document.createElement('div');el.id='dashChargeAlerts';host.parentNode.insertBefore(el,host.nextSibling)}
 const store=id=>stores.find(x=>x.id===id)?.name||'';
 const day=d=>{const t=Date.parse(String(d||'')+'T12:00');return Number.isFinite(t)?new Date(t).toLocaleDateString('en-CA',{month:'short',day:'numeric'}):''};
 el.innerHTML=`<div class="card" style="margin-bottom:18px;border:2px solid #dc2626"><div class="section-title" style="color:#991b1b">⚠ Extra charges on Core-Mark invoices</div>
  ${rows.map(({s,odd})=>{const x=s.extracted_data||{};return `<div class="task" data-charge-alert="${s.id}"><div class="task-main"><b>Core-Mark ${esc(store(s.store_id))} ${esc(day(x.invoice_date))}${x.invoice_number?' · #'+esc(x.invoice_number):''}</b><div class="smalltext">${esc(odd.map(invoiceChargeText).join(', '))}${s.status==='approved'?' · already approved':''}</div></div><div class="row"><button class="btn small" onclick="caOpen('${s.id}')">Open invoice</button><button class="btn small" onclick="caSeen('${s.id}')">Seen</button></div></div>`}).join('')}
  <div class="smalltext">The usual $5 fuel surcharge isn't shown here. Credits are fine.</div></div>`}
async function caSeen(id){const {error}=await client.rpc('storeops_invoice_charges_seen',{p_id:id});if(error)return toast(error.message);
 document.querySelector(`[data-charge-alert="${id}"]`)?.remove();if(!document.querySelector('[data-charge-alert]'))$('dashChargeAlerts')?.remove();toast('Marked seen')}
async function caOpen(id){page='invoices';buildNav();await renderInvoices();
 const s=invoiceSubmissions.find(x=>x.id===id);if(!s)return toast('Invoice not found (check the store picker)');if(s.status==='review')await reviewSavedInvoice(id);else await viewInvoiceOriginal(id)}
if(typeof fillDashToday==='function'){const _caToday=fillDashToday;fillDashToday=async function(){await _caToday();try{await caDashCard()}catch(e){console.warn('charge alerts',e)}}}
Object.assign(window,{caDashCard,caSeen,caOpen,fillDashToday});
