/* StoreOps v82 — "Check LCBO stores" on the Invoices page (owner only).
   LCBO emails its invoices without saying which store they are for, so until v81 they were all filed under Kincardine.
   This opens each saved LCBO PDF on this device (no AI), reads its SHIP TO section, and lists the invoices that are filed under
   the other store. Nothing moves until the owner ticks them and presses Move (storeops_move_invoices_store). */
const LCB={rows:null,busy:false,done:0,total:0,read:new Map(),msg:''};
const LCB_LABEL=/\b(?:ship(?:ped)?|deliver(?:ed|y)?)[\s-]*to\b(?:\s+(?:party|address))?\s*[:#]?/i;
const LCB_OTHER=/\b(?:sold|bill(?:ed)?|invoiced?|remit|pay(?:er)?)[\s-]*to\b|\bpayer\b/i;
// One page's text as rows (top to bottom) of segments: words close together, so side-by-side columns stay apart.
function lcbRows(items){const rows=[];
 for(const it of items){if(!it.str||!it.str.trim())continue;const x=it.transform[4],y=it.transform[5];let r=rows.find(r=>Math.abs(r.y-y)<2.5);if(!r)rows.push(r={y,it:[]});r.it.push({x,e:x+(it.width||0),s:it.str})}
 rows.sort((a,b)=>b.y-a.y);
 return rows.map(r=>{r.it.sort((a,b)=>a.x-b.x);const seg=[];for(const i of r.it){const p=seg[seg.length-1];if(p&&i.x-p.e<9){p.s+=(i.x-p.e>1?' ':'')+i.s;p.e=Math.max(p.e,i.e)}else seg.push({...i})}
  // "Sold To: … Ship To: …" printed as one piece of text: cut it before the ship-to label
  const out=[];for(const g of seg){const m=g.s.match(LCB_LABEL);if(m&&m.index>0&&LCB_OTHER.test(g.s.slice(0,m.index))){const cut=g.x+(g.e-g.x)*m.index/g.s.length;out.push({x:g.x,e:cut,s:g.s.slice(0,m.index)},{x:cut,e:g.e,s:g.s.slice(m.index)})}else out.push(g)}
  return {y:r.y,seg:out}})}
// The words in each ship-to section found: beside the label and in its column below it, until another address label or ~110 points down.
function lcbShipTo(pages){const all=[];
 for(const items of pages){const rows=lcbRows(items);
  for(let i=0;i<rows.length;i++){const k=rows[i].seg.findIndex(g=>LCB_LABEL.test(g.s));if(k<0)continue;
   const lab=rows[i].seg[k],nextLab=rows[i].seg.slice(k+1).find(g=>LCB_OTHER.test(g.s)),left=k>0?rows[i].seg[k-1]:null,right=nextLab?nextLab.x-4:Infinity,min=left?Math.max(left.x+20,lab.x-25):lab.x-25;
   const out=[lab.s.slice(lab.s.match(LCB_LABEL).index).replace(LCB_LABEL,'')];
   for(const g of rows[i].seg.slice(k+1)){if(g.x>=right)break;out.push(g.s)}
   for(let j=i+1;j<rows.length&&rows[i].y-rows[j].y<=110;j++){const col=rows[j].seg.filter(g=>g.x>=min&&g.x<right);if(col.some(g=>LCB_OTHER.test(g.s)))break;out.push(...col.map(g=>g.s))}
   const t=out.map(s=>s.trim()).filter(Boolean).join(', ');if(t)all.push(t)}}
 return all}
const LCB_STREET=[[/\b5124\s+h(?:igh)?wa?y/i,'portelgin'],[/\b792\s+broadway/i,'kincardine']];
// The one store a piece of text names (town, else Canadian Tire number, else street); null when none or more than one.
function lcbStoreIn(text,list){const L=s=>String(s||'').toLowerCase().replace(/[^a-z]/g,''),t=L(text);const one=a=>a.length===1?a[0]:null;
 let h=list.filter(s=>L(s.name)&&t.includes(L(s.name)));if(h.length)return one(h);
 h=list.filter(s=>s.business_unit&&new RegExp('(?<!\\d)0*'+s.business_unit+'(?!\\d)').test(text||''));if(h.length)return one(h);
 return one(list.filter(s=>LCB_STREET.some(([re,n])=>n===L(s.name)&&re.test(text||''))))}
async function lcbReadPdf(path){const {data,error}=await client.storage.from('storeops-invoices').download(path);if(error)throw error;
 const lib=await alcPdfLib(),pdf=await lib.getDocument({data:new Uint8Array(await data.arrayBuffer())}).promise,pages=[];
 for(let p=1;p<=Math.min(pdf.numPages,3);p++)pages.push((await (await pdf.getPage(p)).getTextContent()).items);
 pdf.destroy?.();return pages}
async function lcbLook(s){
 if(LCB.read.has(s.id))return LCB.read.get(s.id);let r;
 const pages=await lcbReadPdf(s.storage_path),secs=lcbShipTo(pages),hits=secs.map(x=>({x,st:lcbStoreIn(x,stores)})).filter(h=>h.st),ids=new Set(hits.map(h=>h.st.id));
 if(ids.size===1)r={text:hits[0].x,store:hits[0].st.id,how:''};
 else if(secs.length)r={text:secs[0],store:null,how:ids.size>1?'names both stores':'does not name either store'};
 else r={text:'',store:null,how:pages.some(p=>p.length)?'no ship-to section found':'no readable text in this PDF'};
 LCB.read.set(s.id,r);return r}
function lcboCheckCard(){return `<div class="card" id="lcbCard" style="margin-top:16px"></div>`}
async function lcboCheckRun(){if(LCB.busy)return;LCB.busy=true;LCB.msg='';LCB.rows=null;LCB.done=0;LCB.total=0;lcboCheckDraw();
 try{const all=(await invoiceRowsAll('invoice_submissions',q=>q.in('status',['review','approved']))).filter(s=>/\blcbo\b/i.test(s.extracted_data?.supplier||'')||/lcbo/i.test(s.file_name||''));
  const pdfs=all.filter(s=>s.mime_type==='application/pdf');LCB.photos=all.length-pdfs.length;LCB.total=pdfs.length;lcboCheckDraw();const out=[],q=pdfs.slice();
  await Promise.all([0,1,2,3].map(async()=>{let s;while((s=q.shift())){let r;try{r=await lcbLook(s)}catch(e){r={text:'',store:null,how:'could not open: '+(e.message||e)}}out.push({s,r});LCB.done++;const el=$('lcbProg');if(el)el.textContent=`Reading ${LCB.done} of ${LCB.total}…`}}));
  LCB.rows=out.sort((a,b)=>String(b.s.extracted_data?.invoice_date||'').localeCompare(String(a.s.extracted_data?.invoice_date||'')))}
 catch(e){LCB.msg=`<div class="error">${esc(e.message||String(e))}</div>`}
 LCB.busy=false;lcboCheckDraw()}
function lcboCheckDraw(){const el=$('lcbCard');if(!el)return;const rows=LCB.rows,x=s=>s.extracted_data||{};
 const line=(o,to)=>`<tr><td>${to?`<input type="checkbox" class="lcbTick" data-id="${esc(o.s.id)}" data-to="${esc(to)}" checked aria-label="Move ${esc(x(o.s).invoice_number||'')}">`:''}</td><td>${esc(x(o.s).invoice_date||'')}<div class="smalltext">${esc(x(o.s).invoice_number||o.s.file_name)}${o.s.status==='approved'?'':' · waiting for review'}</div></td><td>${invoiceMoney(x(o.s).total)}</td><td>${esc(o.r.text||'—')}<div class="smalltext">${esc(o.r.how)}</div></td><td>${esc(invoiceStoreName(o.s.store_id))}${to?` → <b>${esc(invoiceStoreName(to))}</b>`:''}</td><td><button class="btn small" onclick="lcboCheckOpen('${o.s.id}')">Original</button>${to?'':stores.filter(t=>t.id!==o.s.store_id).map(t=>` <button class="btn small" onclick="lcboCheckMove(['${o.s.id}'],'${t.id}')">Move to ${esc(t.name)}</button>`).join('')}</td></tr>`;
 const table=(list,mv)=>`<div class="table-wrap"><table class="table"><thead><tr><th></th><th>Invoice</th><th>Total</th><th>Ship to</th><th>Filed under</th><th></th></tr></thead><tbody>${list.map(o=>line(o,mv?o.r.store:null)).join('')}</tbody></table></div>`;
 let h=`<div class="row between"><div class="section-title">🍷 Check LCBO stores</div><button class="btn small" id="lcbGo" onclick="lcboCheckRun()" ${LCB.busy?'disabled':''}>${rows?'Check again':'Check now'}</button></div><div class="smalltext">Reads the ship-to section on every saved LCBO PDF and lists the ones filed under the wrong store. Nothing moves until you say so. No AI cost.</div>${LCB.msg}`;
 if(LCB.busy)h+=`<div id="lcbProg" class="notice" style="margin-top:10px">Reading ${LCB.done} of ${LCB.total||'…'}</div>`;
 if(rows){const wrong=rows.filter(o=>o.r.store&&o.r.store!==o.s.store_id),right=rows.filter(o=>o.r.store===o.s.store_id),un=rows.filter(o=>!o.r.store);
  h+=`<div id="lcbSum" style="margin:10px 0"><b>${rows.length} checked:</b> ${right.length} right, <b>${wrong.length} under the wrong store</b>${un.length?`, ${un.length} not sure`:''}.${LCB.photos?` <span class="smalltext">${LCB.photos} photo${LCB.photos>1?'s':''} not checked: the store was picked when they were uploaded.</span>`:''}</div>`;
  if(wrong.length)h+=table(wrong,true)+`<div class="toolbar" style="margin-top:10px"><button class="btn primary" id="lcbMove" onclick="lcboCheckMoveTicked()">Move the ticked invoices</button><span class="smalltext">${invoiceMoney(wrong.reduce((a,o)=>a+(Number(x(o.s).total)||0),0))} in all</span></div>`;
  if(un.length)h+=`<div class="section-title" style="margin-top:14px">Not sure — open these to check</div>`+table(un,false)}
 el.innerHTML=h}
async function lcboCheckOpen(id){const s=LCB.rows?.find(o=>o.s.id===id)?.s;if(!s)return;const {data,error}=await client.storage.from('storeops-invoices').createSignedUrl(s.storage_path,900);if(error)return toast(error.message);
 modal(`<h2>${esc(s.file_name)}</h2><a class="btn small" href="${esc(data.signedUrl)}" target="_blank" rel="noopener">Open original</a>${`<iframe title="Original invoice" src="${esc(data.signedUrl)}" style="width:100%;height:430px;border:1px solid #ddd;margin-top:8px"></iframe>`}<div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
async function lcboCheckMoveTicked(){const by=new Map();document.querySelectorAll('.lcbTick:checked').forEach(c=>by.set(c.dataset.to,[...(by.get(c.dataset.to)||[]),c.dataset.id]));
 if(!by.size)return toast('Tick the invoices to move');
 if(!confirm([...by].map(([to,ids])=>`Move ${ids.length} LCBO invoice${ids.length>1?'s':''} to ${invoiceStoreName(to)}?`).join('\n')))return;
 await lcbMove([...by])}
async function lcboCheckMove(ids,to){if(!confirm(`Move this invoice to ${invoiceStoreName(to)}?`))return;await lcbMove([[to,ids]])}
async function lcbMove(sets){if(LCB.moving)return;LCB.moving=true;const b=$('lcbMove');if(b)b.disabled=true;let n=0;const left=[];
 try{for(const [to,ids] of sets){const {data,error}=await client.rpc('storeops_move_invoices_store',{p_ids:ids,p_store:to});if(error){left.push(error.message);continue}
   n+=data.moved.length;for(const id of data.moved){const o=LCB.rows?.find(o=>o.s.id===id);if(o){o.s.store_id=to;if(!o.r.store)o.r.store=to}}
   for(const k of data.skipped)left.push(`${LCB.rows?.find(o=>o.s.id===k.id)?.s.extracted_data?.invoice_number||'Invoice'}: ${k.reason}`)}
  LCB.msg=`<div class="${left.length?'error':'notice'}" id="lcbMsg" style="margin-top:10px">${n} moved.${left.length?' Not moved: '+left.map(esc).join('; '):''}</div>`;toast(`${n} moved`);await renderInvoices()}
 finally{LCB.moving=false;lcboCheckDraw()}}
