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
 const video=$('tabVideo');let done=false;const found=code=>{if(done)return;done=true;try{navigator.vibrate?.(80)}catch(e){}tabStopScan();tabGot(code)};
 try{const formats=['ean_13','upc_a','ean_8','upc_e'];
  if('BarcodeDetector' in window&&(await BarcodeDetector.getSupportedFormats()).some(f=>formats.includes(f))){
   const det=new BarcodeDetector({formats});const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});video.srcObject=stream;await video.play();let timer;
   const tick=async()=>{if(done)return;try{const r=await det.detect(video);if(r.length)return found(r[0].rawValue)}catch(e){}timer=setTimeout(tick,150)};tick();
   tabScanStop=()=>{done=true;clearTimeout(timer);stream.getTracks().forEach(t=>t.stop())};
  }else{await alcLoadScript('./vendor/zxing-browser.min.js?v=44');
   const hints=new Map([[2,[ZXingBrowser.BarcodeFormat?.EAN_13??7,ZXingBrowser.BarcodeFormat?.UPC_A??14,ZXingBrowser.BarcodeFormat?.EAN_8??6,ZXingBrowser.BarcodeFormat?.UPC_E??15]]]);
   const reader=new ZXingBrowser.BrowserMultiFormatReader(hints);const controls=await reader.decodeFromConstraints({video:{facingMode:{ideal:'environment'}}},video,(res)=>{if(res)found(res.getText())});
   tabScanStop=()=>{done=true;controls.stop()}}
 }catch(e){msg('Camera could not start ('+(e.name==='NotAllowedError'?'allow camera access in your browser settings':e.message)+'). Type the barcode instead.')}}

async function tabGot(code){code=String(code||'').replace(/\D/g,'');if(code.length<6)return toast('Enter the barcode numbers');tabStopScan();
 const {data,error}=await client.rpc('storeops_tab_lookup',{p_barcode:code});if(error)return toast(error.message);
 window._tabCode=code;
 modal(`<h2>${data.known?esc(data.name):'New item'}</h2><div class="smalltext">Barcode ${esc(code)}</div>
 ${data.known?`<div style="font-size:18px;margin:8px 0">${data.unit_cost!=null?tabMoney(data.unit_cost)+' each':'Price to be set by the owner'}</div>`:`<div class="field"><label>What is it?</label><input id="tabName" placeholder="e.g. Coke 591 ml" maxlength="80"></div><div class="smalltext">The owner will set the price.</div>`}
 <div class="field"><label>How many</label><div class="row" style="gap:8px"><button class="btn" onclick="$('tabQty').value=Math.max(1,(+$('tabQty').value||1)-1)">−</button><input id="tabQty" type="number" min="1" max="100" value="1" inputmode="numeric" style="text-align:center;max-width:90px"><button class="btn" onclick="$('tabQty').value=Math.min(100,(+$('tabQty').value||0)+1)">+</button></div></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="tabAddBtn" onclick="tabAdd(${data.known?'true':'false'})">Add to my tab</button></div>`)}
function tabNoBarcode(){window._tabCode=null;
 modal(`<h2>Item without a barcode</h2><div class="field"><label>What is it?</label><input id="tabName" placeholder="e.g. coffee, hot dog" maxlength="80"></div>
 <div class="field"><label>How many</label><input id="tabQty" type="number" min="1" max="100" value="1" inputmode="numeric"></div><div class="smalltext">The owner will set the price.</div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="tabAddBtn" onclick="tabAdd(false)">Add to my tab</button></div>`)}
async function tabAdd(known){const q=parseInt($('tabQty').value,10);if(!(q>=1&&q<=100))return toast('How many? (1–100)');const name=known?null:($('tabName')?.value||'').trim();if(!known&&!name)return toast('Say what the item is');
 $('tabAddBtn').disabled=true;const {data,error}=await client.rpc('storeops_tab_add',{p_barcode:window._tabCode,p_qty:q,p_name:name});
 if(error){$('tabAddBtn').disabled=false;return toast(error.message)}closeModal();toast(`Added ${data.name}${data.unit_cost!=null?' · '+tabMoney(data.unit_cost*q):''}`);renderMyTab()}
async function tabRemove(id){if(!confirm('Remove this item from your tab?'))return;const {error}=await client.rpc('storeops_tab_remove',{p_id:id});if(error)return toast(error.message);renderMyTab()}
