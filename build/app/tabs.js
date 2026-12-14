/* StoreOps v44t – My Tab (staff): scan items you take; they're charged at the store's cost and taken off your pay. */
const _tabRender=render;
render=function(){if(page==='tab'){$('content').classList.remove('is-home');return renderMyTab()}return _tabRender()};
const tabMoney=n=>n==null?'—':'$'+Number(n).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});

async function renderMyTab(){const c=$('content');c.innerHTML='<div class="card">Loading your tab…</div>';
 const {data,error}=await client.from('staff_tab_entries').select('*').eq('employee_id',profile.id).is('deducted_period',null).order('created_at',{ascending:false});
 if(error){c.innerHTML=`<div class="error">${esc(error.message)}</div>`;return}
 const rows=data||[];const total=rows.reduce((n,t)=>n+(t.unit_cost==null?0:Number(t.qty)*Number(t.unit_cost)),0);const pending=rows.filter(t=>t.unit_cost==null).length;const today=dateISO();
 c.innerHTML=`<div class="page-title"><div><h1>My Tab</h1><div class="muted">Scan anything you take from the store. You pay the store's cost, taken off your next pay.</div></div></div>
 <div class="card"><div class="row" style="gap:10px;flex-wrap:wrap"><button class="btn primary" style="flex:1;min-height:56px;font-size:18px" onclick="tabScan()">📷 Scan an item</button><button class="btn" style="min-height:56px" onclick="tabNoBarcode()">No barcode</button></div></div>
 <div class="card" style="margin-top:18px"><div class="row between"><div class="section-title" style="margin:0">On your tab now</div><div style="font-size:20px;font-weight:800" id="tabTotal">${tabMoney(total)}</div></div>
 ${pending?`<div class="smalltext" style="margin:4px 0 8px">${pending} item${pending>1?'s':''} waiting for the owner to set a price.</div>`:''}
 ${rows.length?rows.map(t=>`<div class="task"><div class="task-main"><b>${esc(t.item_name)}</b>${Number(t.qty)!==1?` × ${Number(t.qty)}`:''}<div class="task-meta">${new Date(t.created_at).toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric'})} · ${t.unit_cost==null?'price to be set':tabMoney(Number(t.qty)*Number(t.unit_cost))}</div></div>${t.taken_on===today?`<div><button class="btn small" onclick="tabRemove('${t.id}')">Remove</button></div>`:''}</div>`).join(''):'<div class="empty">Nothing on your tab.</div>'}
 <div class="smalltext" style="margin-top:8px">Made a mistake? You can remove today's items yourself. For older ones, ask the owner.</div></div>`}

/* camera scanner (same approach as the alcohol count) */
let tabScanStop=null;
function tabStopScan(){try{tabScanStop?.()}catch(e){}tabScanStop=null}
async function tabScan(){tabStopScan();
 modal(`<h2>Scan item</h2><div class="smalltext">Point the back camera at the barcode.</div>
 <video id="tabVideo" autoplay playsinline muted style="width:100%;max-height:320px;background:#111;border-radius:10px;margin-top:8px"></video>
 <div class="field" style="margin-top:10px"><label>Or type the barcode</label><input id="tabManual" inputmode="numeric" onfocus="tabStopScan()" onkeydown="if(event.key==='Enter')tabGot(this.value)"></div><div id="tabScanMsg" class="smalltext"></div>
 <div class="modal-actions"><button class="btn" onclick="tabStopScan();closeModal()">Close</button><button class="btn primary" onclick="tabGot($('tabManual').value)">Next</button></div>`);
 const msg=t=>{const m=$('tabScanMsg');if(m)m.textContent=t};
 if(!navigator.mediaDevices?.getUserMedia){msg('Camera not available here. Type the barcode instead.');return}
 const video=$('tabVideo');let done=false;const found=(code,fmt)=>{if(done)return;code=typeof scanCode==='function'?scanCode(code,fmt):code;done=true;try{navigator.vibrate?.(80)}catch(e){}tabStopScan();tabGot(code)};
 try{const formats=['ean_13','upc_a','ean_8','upc_e'];
  if('BarcodeDetector' in window&&(await BarcodeDetector.getSupportedFormats()).some(f=>formats.includes(f))){
   const det=new BarcodeDetector({formats});const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});video.srcObject=stream;await video.play();let timer;
   const tick=async()=>{if(done)return;try{const r=await det.detect(video);if(r.length)return found(r[0].rawValue,r[0].format)}catch(e){}timer=setTimeout(tick,150)};tick();
   tabScanStop=()=>{done=true;clearTimeout(timer);stream.getTracks().forEach(t=>t.stop())};
  }else{await alcLoadScript('./vendor/zxing-browser.min.js?v=44');
   const hints=new Map([[2,[ZXingBrowser.BarcodeFormat?.EAN_13??7,ZXingBrowser.BarcodeFormat?.UPC_A??14,ZXingBrowser.BarcodeFormat?.EAN_8??6,ZXingBrowser.BarcodeFormat?.UPC_E??15]]]);
   const reader=new ZXingBrowser.BrowserMultiFormatReader(hints);const controls=await reader.decodeFromConstraints({video:{facingMode:{ideal:'environment'}}},video,(res)=>{if(res)found(res.getText(),res.getBarcodeFormat?.())});
   tabScanStop=()=>{done=true;controls.stop()}}
 }catch(e){msg('Camera could not start ('+(e.name==='NotAllowedError'?'allow camera access in your browser settings':e.message)+'). Type the barcode instead.')}}

async function tabGot(code){code=String(code||'').replace(/\D/g,'');if(code.length===8&&/^[01]/.test(code)&&typeof upcEtoA==='function')code=upcEtoA(code);if(code.length<6)return toast('Enter the barcode numbers');tabStopScan();
 const {data,error}=await client.rpc('storeops_tab_lookup',{p_barcode:code});if(error)return toast(error.message);
 window._tabCode=code;window._tabPick=null;
 const qty=`<div class="field"><label>How many</label><div class="row" style="gap:8px"><button class="btn" onclick="$('tabQty').value=Math.max(1,(+$('tabQty').value||1)-1)">−</button><input id="tabQty" type="number" min="1" max="100" value="1" inputmode="numeric" style="text-align:center;max-width:90px"><button class="btn" onclick="$('tabQty').value=Math.min(100,(+$('tabQty').value||0)+1)">+</button></div></div>`;
 if(data.known){
  modal(`<h2>${esc(data.name)}</h2><div class="smalltext">Barcode ${esc(code)}</div>
  <div style="font-size:18px;margin:8px 0">${data.unit_cost!=null?tabMoney(data.unit_cost)+' each':'Price to be set by the owner'}</div>${qty}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="tabAddBtn" onclick="tabAdd(true)">Add to my tab</button></div>`);return}
 /* v44zu: not in the price list by barcode → find it by name */
 modal(`<h2>Find this item</h2><div class="smalltext">Barcode ${esc(code)} isn't in the price list yet. Search for it by name and pick it.</div>
 <div class="field"><label>Search</label><input id="tabFind" placeholder="e.g. red bull 250, doritos bbq" autocomplete="off" oninput="tabFindSoon()"></div>
 <div id="tabHits" style="max-height:260px;overflow-y:auto"></div>
 <details id="tabOther" style="margin-top:8px"><summary class="smalltext" style="cursor:pointer">Not in the list?</summary>
  <div class="field"><label>What is it?</label><input id="tabName" placeholder="e.g. Coke 591 ml" maxlength="80" oninput="if(this.value.trim())tabPickClear()"></div><div class="smalltext">The owner will set the price.</div></details>
 ${qty}
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="tabAddBtn" onclick="tabAdd(false)">Add to my tab</button></div>`);
 setTimeout(()=>$('tabFind')?.focus(),50)}
let tabFindTimer=null,tabFindSeq=0;
function tabFindSoon(){clearTimeout(tabFindTimer);tabFindTimer=setTimeout(tabFindRun,300)}
async function tabFindRun(){const q=($('tabFind')?.value||'').trim(),out=$('tabHits');if(!out)return;if(q.length<2){out.innerHTML='';return}
 const seq=++tabFindSeq;out.innerHTML='<div class="smalltext">Searching…</div>';
 const {data,error}=await client.rpc('storeops_tab_search',{p_q:q});if(seq!==tabFindSeq||!$('tabHits'))return;
 if(error){out.innerHTML=`<div class="error">${esc(error.message)}</div>`;return}
 const hits=Array.isArray(data)?data:[];window._tabHits=hits;
 out.innerHTML=hits.length?hits.map((h,i)=>`<button type="button" class="task tab-hit" data-i="${i}" style="width:100%;text-align:left;cursor:pointer;background:none" onclick="tabPick(${i})"><div class="task-main"><b>${esc(h.name)}</b><div class="task-meta">${h.unit_cost!=null?tabMoney(h.unit_cost)+' each':'price to be set'}</div></div></button>`).join('')+(hits.length>=30?'<div class="smalltext">More items match — add a word (size, flavour) to narrow it down.</div>':'')
  :'<div class="smalltext">Nothing found. Try fewer words, or use "Not in the list?" below.</div>'}
function tabPick(i){const h=(window._tabHits||[])[i];if(!h)return;window._tabPick=h;
 document.querySelectorAll('.tab-hit').forEach(b=>{const on=+b.dataset.i===i;b.style.outline=on?'2px solid var(--primary,#b31f2e)':'';b.style.background=on?'rgba(179,31,46,.06)':'none'});
 if($('tabName'))$('tabName').value=''}
function tabPickClear(){window._tabPick=null;document.querySelectorAll('.tab-hit').forEach(b=>{b.style.outline='';b.style.background='none'})}
function tabNoBarcode(){window._tabCode=null;
 modal(`<h2>Item without a barcode</h2><div class="field"><label>What is it?</label><input id="tabName" placeholder="e.g. coffee, hot dog" maxlength="80"></div>
 <div class="field"><label>How many</label><input id="tabQty" type="number" min="1" max="100" value="1" inputmode="numeric"></div><div class="smalltext">The owner will set the price.</div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="tabAddBtn" onclick="tabAdd(false)">Add to my tab</button></div>`)}
async function tabAdd(known){const q=parseInt($('tabQty').value,10);if(!(q>=1&&q<=100))return toast('How many? (1–100)');
 if(!known&&window._tabPick&&window._tabCode){$('tabAddBtn').disabled=true;
  const {data,error}=await client.rpc('storeops_tab_add_linked',{p_scanned:window._tabCode,p_item:window._tabPick.barcode,p_qty:q});
  if(error){$('tabAddBtn').disabled=false;return toast(error.message)}closeModal();toast(`Added ${data.name}${data.unit_cost!=null?' · '+tabMoney(data.unit_cost*q):''}`);renderMyTab();return}const name=known?null:($('tabName')?.value||'').trim();if(!known&&!name)return toast('Pick the item from the search, or say what it is');
 $('tabAddBtn').disabled=true;const {data,error}=await client.rpc('storeops_tab_add',{p_barcode:window._tabCode,p_qty:q,p_name:name});
 if(error){$('tabAddBtn').disabled=false;return toast(error.message)}closeModal();toast(`Added ${data.name}${data.unit_cost!=null?' · '+tabMoney(data.unit_cost*q):''}`);renderMyTab()}
async function tabRemove(id){if(!confirm('Remove this item from your tab?'))return;const {error}=await client.rpc('storeops_tab_remove',{p_id:id});if(error)return toast(error.message);renderMyTab()}
