/* StoreOps v44l — Canadian Tire weekly "Retailer Charge Summary" (royalties & commission) import + Excel export.
   Owner only. PDFs are read in the browser (pdf.js text), so there is no AI/scan cost. */
(function(root){
 const num=s=>{const neg=/^\(.*\)$/.test(s)||/^-/.test(s);const v=Number(s.replace(/[(),$\s-]/g,''));return Math.round((neg?-v:v)*100)/100};
 const NUM_RE=/\(?-?\$?[\d,]+\.\d{2}\)?/g;
 const mdy=s=>{const m=/(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s||'');return m?`${m[3]}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`:null};
 // lines: text lines from pdfTextLines (one string per printed row)
 function parseCtSummary(lines){
  const text=lines.join('\n');
  if(!/Retailer\s*Charge\s*Summary/i.test(text))throw new Error('This is not a Canadian Tire Retailer Charge Summary.');
  const loc=/Location\s*\/?\s*Emplacement\s*(\d{3,5})\s*-\s*([A-Za-z][A-Za-z .'-]*?)\s*(?:\n|$|Retailer)/i.exec(text);
  const cust=/Customer\s*#\s*\/?\s*N\S*\s*client\s*(\d+)/i.exec(text);
  const no=/Charge\s*Summary\s*#[^\d\n]*(\d+)/i.exec(text);
  const per=/(\d{1,2}\/\d{1,2}\/\d{4})\s*to\s*(\d{1,2}\/\d{1,2}\/\d{4})\s*\(\s*Wk\s*\/?\s*sem\s*(\d+)\s*\)/i.exec(text);
  const dt=/\bDate\s+(\d{1,2}\/\d{1,2}\/\d{4})/i.exec(text)||/(\d{1,2}\/\d{1,2}\/\d{4})\s*\n\s*Date\s*\n/i.exec(text);
  if(!loc)throw new Error('Could not find the location (e.g. 1053 - KINCARDINE).');
  if(!no)throw new Error('Could not find the charge summary number.');
  if(!per)throw new Error('Could not find the statement period / week number.');
  const r={location_code:loc[1],location_name:loc[2].trim(),customer_no:cust?cust[1]:null,summary_no:Number(no[1]),statement_date:mdy(dt&&dt[1])||mdy(per&&per[2]),
   period_start:mdy(per[1]),period_end:mdy(per[2]),week_no:Number(per[3]),
   allow:{items:[],subtotal:null,hst:0,pst:0,total:null},lic:{items:[],subtotal:null,hst:0,pst:0,total:null},misc:{items:[],pretax:0,hst:0,pst:0,total:0,found:false},warnings:[]};
  let sec=null,lastMisc=null;
  for(const raw of lines){const line=raw.trim();if(!line||line==='\f')continue;
   if(/Commissions\s*and\s*Allowances/i.test(line)&&!/^Total/i.test(line)){sec='allow';continue}
   if(/Licence\s*Fees\s*by\s*Category/i.test(line)&&!/^Total/i.test(line)){sec='lic';continue}
   if(/Miscellaneous\s*Charge/i.test(line)&&!/^Total/i.test(line)){sec='misc';r.misc.found=true;continue}
   if(/This is not an invoice|Ce document/i.test(line)){sec=null;continue}
   const nums=line.match(NUM_RE)||[];
   if(!sec)continue;
   if(!nums.length){if(sec==='misc'&&lastMisc&&!/Pre-Tax|Avant|GST\/HST|TVH|Frais|Total/i.test(line))lastMisc.name+=' '+line;continue}
   const label=line.slice(0,line.search(/\(?-?\$?[\d,]+\.\d{2}\)?/)).trim();const vals=nums.map(num);const last=vals[vals.length-1];
   if(sec==='misc'){
    if(/^Total\s*Misc/i.test(label)){r.misc.pretax=vals[0];r.misc.hst=vals[1]??0;r.misc.pst=vals[2]??0;r.misc.total=last;sec=null;continue}
    lastMisc={name:label||'(no description)',pretax:vals[0],hst:vals.length>=4?vals[1]:0,pst:vals.length>=4?vals[2]:0,total:last};r.misc.items.push(lastMisc);continue}
   const s=r[sec];
   if(/^Subtotal/i.test(label)){s.subtotal=last;continue}
   if(/^GST|HST|TVH/i.test(label)){s.hst=last;continue}
   if(/^PST|QST|TVP/i.test(label)){s.pst=last;continue}
   if(/^Total/i.test(label)){s.total=last;continue}
   s.items.push({name:label||'(no description)',days:vals.length>=8?vals.slice(0,7):null,total:last});
  }
  const close=(a,b)=>Math.abs(a-b)<0.02,sum=a=>Math.round(a.reduce((t,x)=>t+x,0)*100)/100;
  for(const [k,nm] of [['allow','Commissions & allowances'],['lic','Licence fees']]){const s=r[k];
   if(s.subtotal==null){if(s.items.length)s.subtotal=sum(s.items.map(i=>i.total));else s.subtotal=0;if(s.items.length)r.warnings.push(`${nm}: no subtotal line found — added up the items.`)}
   else if(s.items.length&&!close(sum(s.items.map(i=>i.total)),s.subtotal))r.warnings.push(`${nm}: items add to ${sum(s.items.map(i=>i.total)).toFixed(2)} but the subtotal says ${s.subtotal.toFixed(2)}.`);
   if(s.total!=null&&!close(s.subtotal+s.hst+s.pst,s.total))r.warnings.push(`${nm}: subtotal + tax does not equal the total.`)}
  if(r.misc.items.length&&!close(sum(r.misc.items.map(i=>i.pretax)),r.misc.pretax))r.warnings.push('Miscellaneous charges: items do not add up to the total.');
  if(!r.allow.items.length&&!r.lic.items.length)throw new Error('Could not read any amounts from this statement.');
  return r;
 }
 // Statement -> one row (signs as in the owner's spreadsheet: allowances positive, adjustments as printed, royalties positive)
 function toRow(p){return {allowances:-p.allow.subtotal,allowances_hst:-p.allow.hst,allowances_pst:-p.allow.pst,royalties:p.lic.subtotal,royalties_hst:p.lic.hst,royalties_pst:p.lic.pst,
  adjustments:p.misc.pretax,adjustments_hst:p.misc.hst,adjustments_pst:p.misc.pst}}
 // Canadian Tire week year: week 1 can end in early January; a late-December week 1 belongs to the next year.
 function ctYear(row){const y=Number(String(row.period_end).slice(0,4)),m=Number(String(row.period_end).slice(5,7));if(row.week_no>=50&&m===1)return y-1;if(row.week_no<=2&&m===12)return y+1;return y}
 const api={parseCtSummary,toRow,ctYear};
 if(typeof module!=='undefined')module.exports=api;else root.CTS=api;
})(typeof window!=='undefined'?window:globalThis);

// ---------- UI (browser only) ----------
if(typeof window!=='undefined'){
window.ctRows=[];
async function ctLoad(){const {data,error}=await client.from('ct_charge_summaries').select('*').order('period_end',{ascending:false}).order('store_id');if(error)throw error;window.ctRows=data||[];return window.ctRows}
function ctStoreFor(p){const n=(p.location_name||'').toLowerCase();return stores.find(s=>n&&s.name.toLowerCase().includes(n.split(' ')[0]))||stores.find(s=>n.includes(s.name.toLowerCase()))||stores.find(s=>({'1053':'kincardine','1083':'port elgin'})[p.location_code]===s.name.toLowerCase())}
const ctMoney=n=>(Number(n)<0?'-':'')+'$'+Math.abs(Number(n)).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});
function ctNet(r){return Math.round((Number(r.allowances)+Number(r.allowances_hst)+Number(r.allowances_pst)-Number(r.adjustments)-Number(r.adjustments_hst)-Number(r.adjustments_pst)-Number(r.royalties)-Number(r.royalties_hst)-Number(r.royalties_pst))*100)/100}
async function ctRenderCard(){const el=$('ctCard');if(!el)return;
 if(!window._ctInboxBusy){window._ctInboxBusy=true;try{await ctProcessInbox()}catch(e){console.warn('statement inbox',e)}finally{window._ctInboxBusy=false}}
 let rows=[];try{rows=await ctLoad()}catch(e){el.innerHTML=`<div class="card" style="margin-top:16px"><div class="section-title">Canadian Tire royalties &amp; commission</div><div class="error">${esc(e.message)}. The v44l database update may not be installed yet.</div></div>`;return}
 const shown=rows.filter(r=>selectedStoreId==='ALL'||r.store_id===selectedStoreId);const years=[...new Set(rows.map(r=>CTS.ctYear(r)))].sort((a,b)=>b-a);const thisYear=Number(dateISO().slice(0,4));if(!years.includes(thisYear))years.unshift(thisYear);
 const latest=stores.map(s=>[s,rows.filter(r=>r.store_id===s.id)[0]]).filter(x=>x[1]);
 el.innerHTML=`<div class="card" style="margin-top:16px"><div class="row between" style="flex-wrap:wrap;gap:8px"><div><div class="section-title" style="margin:0">Canadian Tire royalties &amp; commission</div><div class="smalltext">Upload the weekly <b>Retailer Charge Summary</b> PDFs — one or many at a time, both stores mixed. The store and week are read from each statement; duplicates are skipped. Statements emailed to your invoice address (e.g. forwarded <b>SHARE…pdf</b> files) are imported here automatically.</div></div></div>
 <div class="toolbar" style="margin-top:10px;flex-wrap:wrap;gap:8px"><input type="file" id="ctFiles" accept="application/pdf,.pdf" multiple><button class="btn primary" id="ctUploadBtn" onclick="ctUpload()">Import statements</button>
  <select id="ctYear">${years.map(y=>`<option value="${y}">${y}</option>`).join('')}<option value="ALL">All years</option></select><button class="btn" onclick="ctExport()">⬇ Royalties &amp; commission (Excel)</button></div>
 <div id="ctStatus" class="smalltext" style="margin-top:8px">${window._ctMsg||''}</div>
 ${latest.length?`<div class="smalltext" style="margin-top:6px">Latest: ${latest.map(([s,r])=>`<b>${esc(s.name)}</b> week ${r.week_no} (ending ${r.period_end})`).join(' · ')}</div>`:''}
 ${shown.length?`<div class="table-wrap" style="margin-top:10px;max-height:340px;overflow:auto"><table class="table"><thead><tr><th>Week ending</th><th>Store</th><th>Wk</th><th>Allowances</th><th>Adjustments</th><th>Royalties</th><th>Net credit / (debit)</th><th></th></tr></thead><tbody>
  ${shown.map(r=>`<tr><td>${r.period_end}</td><td>${esc(stores.find(s=>s.id===r.store_id)?.name||r.location_code)}</td><td>${r.week_no}</td><td>${ctMoney(r.allowances)}</td><td>${ctMoney(r.adjustments)}</td><td>${ctMoney(r.royalties)}</td><td><b>${ctMoney(ctNet(r))}</b>${r.warnings?.length?` <span class="badge warn" title="${esc(r.warnings.join(' '))}">check</span>`:''}</td>
   <td style="white-space:nowrap"><button class="btn small" onclick="ctDetail('${r.id}')">Details</button> <button class="btn small danger" onclick="ctDelete('${r.id}')">Delete</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty" style="margin-top:10px">No statements imported yet.</div>'}</div>`}
// Statements emailed to the invoice address wait in ct_statement_inbox; read them here (in the browser, no AI cost).
async function ctProcessInbox(){
 const {data:inbox,error}=await client.from('ct_statement_inbox').select('*').is('imported_at',null).order('received_at');if(error||!inbox?.length)return;
 await ctLoad();const done=[],dup=[],bad=[];
 for(const it of inbox){try{
   const {data:blob,error:de}=await client.storage.from('storeops-invoices').download(it.file_path);if(de||!blob)throw new Error('file could not be read');
   const p=CTS.parseCtSummary(await ctReadPdf(blob));const store=ctStoreFor(p);if(!store)throw new Error(`location ${p.location_code} does not match a store`);
   const ex=window.ctRows.find(r=>r.store_id===store.id&&(r.summary_no===p.summary_no||r.period_end===p.period_end));
   if(ex){await client.from('ct_statement_inbox').update({imported_at:new Date().toISOString(),ct_summary_id:ex.id,note:'already imported'}).eq('id',it.id);dup.push(`${store.name} wk ${p.week_no}`);continue}
   const row={store_id:store.id,location_code:p.location_code,customer_no:p.customer_no,summary_no:p.summary_no,statement_date:p.statement_date,period_start:p.period_start,period_end:p.period_end,week_no:p.week_no,...CTS.toRow(p),
    lines:[...p.allow.items.map(x=>({section:'Commissions & allowances',...x})),...p.lic.items.map(x=>({section:'Licence fees',...x})),...p.misc.items.map(x=>({section:'Miscellaneous',...x}))],warnings:p.warnings,file_path:it.file_path,file_name:it.file_name};
   const {data,error:ie}=await client.from('ct_charge_summaries').insert(row).select().single();if(ie)throw ie;window.ctRows.push(data);
   await client.from('ct_statement_inbox').update({imported_at:new Date().toISOString(),ct_summary_id:data.id,note:null}).eq('id',it.id);done.push(`${store.name} wk ${p.week_no}`);
  }catch(e){bad.push(`${it.file_name}: ${e.message}`);await client.from('ct_statement_inbox').update({note:e.message.slice(0,300)}).eq('id',it.id)}}
 if(done.length||dup.length||bad.length)window._ctMsg=`📧 From email: <b>${done.length} imported</b>${done.length?` (${esc(done.join(', '))})`:''}${dup.length?` · ${dup.length} already imported`:''}${bad.length?` · <span style="color:var(--bad)">${bad.length} could not be read</span><details open><summary>Problems</summary>${bad.map(esc).join('<br>')} <button class="btn small" onclick="ctClearInboxErrors()">Dismiss</button></details>`:''}`;
}
async function ctClearInboxErrors(){await client.from('ct_statement_inbox').update({imported_at:new Date().toISOString()}).is('imported_at',null).not('note','is',null);window._ctMsg='';ctRenderCard()}
let ctPdf=null;
async function ctReadPdf(f){if(!ctPdf){ctPdf=await import('./vendor/pdf.min.mjs');ctPdf.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',location.href).href}
 const pdf=await ctPdf.getDocument({data:new Uint8Array(await f.arrayBuffer())}).promise;return AlcoholParsers.pdfTextLines(pdf)}
function ctMsg(t){window._ctMsg=t;const el=$('ctStatus');if(el)el.innerHTML=t}
async function ctUpload(){
 const files=[...($('ctFiles').files||[])];if(!files.length)return toast('Choose one or more statement PDFs');
 $('ctUploadBtn').disabled=true;const added=[],dup=[],bad=[],warn=[];
 try{
  await ctLoad();
  for(let i=0;i<files.length;i++){const f=files[i];ctMsg(`Reading ${i+1} of ${files.length}: ${esc(f.name)}…`);
   try{const p=CTS.parseCtSummary(await ctReadPdf(f));const store=ctStoreFor(p);if(!store)throw new Error(`Location ${p.location_code} - ${p.location_name} does not match a store`);
    const ex=window.ctRows.find(r=>r.store_id===store.id&&r.summary_no===p.summary_no)||window.ctRows.find(r=>r.store_id===store.id&&r.period_end===p.period_end);
    if(ex){dup.push(`${f.name} (${store.name} week ${p.week_no} is already imported)`);continue}
    const path=`ct-statements/${store.id}/${p.period_end}_${p.summary_no}.pdf`;
    const up=await client.storage.from('storeops-invoices').upload(path,f,{contentType:'application/pdf',upsert:false});
    const row={store_id:store.id,location_code:p.location_code,customer_no:p.customer_no,summary_no:p.summary_no,statement_date:p.statement_date,period_start:p.period_start,period_end:p.period_end,week_no:p.week_no,...CTS.toRow(p),
     lines:[...p.allow.items.map(x=>({section:'Commissions & allowances',...x})),...p.lic.items.map(x=>({section:'Licence fees',...x})),...p.misc.items.map(x=>({section:'Miscellaneous',...x}))],
     warnings:p.warnings,file_path:up.error?null:path,file_name:f.name};
    const {data,error}=await client.from('ct_charge_summaries').insert(row).select().single();
    if(error){if(/duplicate|unique/i.test(error.message)){dup.push(`${f.name} (already imported)`);continue}throw error}
    window.ctRows.push(data);added.push(`${store.name} wk ${p.week_no}`);if(p.warnings.length)warn.push(`${f.name}: ${p.warnings.join(' ')}`);
   }catch(e){bad.push(`${f.name}: ${e.message}`)}}
  ctMsg(`<b>${added.length} imported</b>${added.length?` (${esc(added.join(', '))})`:''}${dup.length?` · ${dup.length} already imported`:''}${bad.length?` · <span style="color:var(--bad)">${bad.length} could not be read</span>`:''}
   ${dup.length?`<details><summary>Skipped duplicates</summary>${dup.map(esc).join('<br>')}</details>`:''}${bad.length?`<details open><summary>Problems</summary>${bad.map(esc).join('<br>')}</details>`:''}${warn.length?`<details open><summary>Please check</summary>${warn.map(esc).join('<br>')}</details>`:''}`);
 }finally{const b=$('ctUploadBtn');if(b)b.disabled=false}
 ctRenderCard();
}
function ctDetail(id){const r=window.ctRows.find(x=>x.id===id);if(!r)return;const st=stores.find(s=>s.id===r.store_id)?.name||r.location_code;
 const sec=n=>(r.lines||[]).filter(l=>l.section===n);
 const tbl=(n,cols)=>{const ls=sec(n);return ls.length?`<h3 style="margin-top:14px">${n}</h3><table class="table"><tbody>${ls.map(l=>`<tr><td>${esc(l.name)}</td>${cols.map(c=>`<td style="text-align:right">${ctMoney(l[c]??0)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:''};
 modal(`<h2>${esc(st)} · week ${r.week_no}</h2><div class="smalltext">Summary #${r.summary_no} · ${r.period_start} to ${r.period_end}${r.file_name?' · '+esc(r.file_name):''}</div>
 ${r.warnings?.length?`<div class="error" style="margin-top:8px">${r.warnings.map(esc).join('<br>')}</div>`:''}
 <table class="table" style="margin-top:10px"><thead><tr><th></th><th>Pre-tax</th><th>HST</th></tr></thead><tbody>
 <tr><td>Allowances (credit)</td><td>${ctMoney(r.allowances)}</td><td>${ctMoney(r.allowances_hst)}</td></tr><tr><td>Adjustments</td><td>${ctMoney(r.adjustments)}</td><td>${ctMoney(r.adjustments_hst)}</td></tr>
 <tr><td>Royalties</td><td>${ctMoney(r.royalties)}</td><td>${ctMoney(r.royalties_hst)}</td></tr><tr><td><b>Net credit / (debit)</b></td><td colspan="2"><b>${ctMoney(ctNet(r))}</b></td></tr>
 <tr><td>Gross HST (allowance HST − royalty HST − adjustment HST)</td><td colspan="2">${ctMoney(Number(r.allowances_hst)-Number(r.royalties_hst)-Number(r.adjustments_hst))}</td></tr></tbody></table>
 ${tbl('Commissions & allowances',['total'])}${tbl('Licence fees',['total'])}${tbl('Miscellaneous',['pretax','hst','total'])}
 <div class="modal-actions">${r.file_path?`<button class="btn" onclick="ctOpenPdf('${r.id}')">Open PDF</button>`:''}<button class="btn" onclick="closeModal()">Close</button></div>`)}
async function ctOpenPdf(id){const r=window.ctRows.find(x=>x.id===id);const w=window.open('','_blank');const {data,error}=await client.storage.from('storeops-invoices').createSignedUrl(r.file_path,300);if(error){w&&w.close();return toast(error.message)}if(w)w.location=data.signedUrl;else location.href=data.signedUrl}
async function ctDelete(id){const r=window.ctRows.find(x=>x.id===id);if(!r||!confirm(`Delete ${stores.find(s=>s.id===r.store_id)?.name||''} week ${r.week_no} (summary #${r.summary_no})? You can import it again later.`))return;
 const {error}=await client.from('ct_charge_summaries').delete().eq('id',id);if(error)return toast(error.message);if(r.file_path)await client.storage.from('storeops-invoices').remove([r.file_path]);toast('Statement deleted');ctRenderCard()}
// Excel in the same layout as the owner's royalties & commission workbook: one sheet per year, Port Elgin (1083) in A–J, Kincardine (1053) in N–W.
async function ctExport(){
 if(typeof XLSX==='undefined')return toast('Excel export library did not load. Refresh while online.');
 const rows=await ctLoad();if(!rows.length)return toast('No statements imported yet');
 const pick=$('ctYear').value;const years=[...new Set(rows.map(r=>CTS.ctYear(r)))].filter(y=>pick==='ALL'||String(y)===pick).sort();
 if(!years.length)return toast(`No statements for ${pick}`);
 const byName=n=>stores.find(s=>s.name.toLowerCase()===n);const blocks=[{store:byName('port elgin'),code:1083,label:'PORT',col:0},{store:byName('kincardine'),code:1053,label:'KIN',col:13}];
 const wb=XLSX.utils.book_new();const L=c=>XLSX.utils.encode_col(c);
 for(const y of years){const ws={};const set=(c,r,v)=>{if(v===undefined||v===null)return;ws[XLSX.utils.encode_cell({c,r})]=typeof v==='object'?v:(typeof v==='number'?{t:'n',v,z:'#,##0.00'}:{t:'s',v})};
  let maxRow=2;
  for(const b of blocks){const c0=b.col;set(c0,0,{t:'n',v:b.code});set(c0+3,0,b.label);
   ['Week','Date','Allowances','HST','Adjustments','HST','Royalties','HST','Total Debit/Credit','Gross HST'].forEach((h,i)=>set(c0+i,1,h));
   const list=b.store?rows.filter(r=>r.store_id===b.store.id&&CTS.ctYear(r)===y).sort((a,b)=>a.week_no-b.week_no||a.period_end.localeCompare(b.period_end)):[];
   const maxWk=Math.max(52,...list.map(r=>r.week_no));
   for(let wk=1;wk<=maxWk;wk++){const r=list.find(x=>x.week_no===wk),row=wk+1;maxRow=Math.max(maxRow,row+1);const R=row+1;
    set(c0,row,{t:'n',v:wk});
    if(r){set(c0+1,row,{t:'d',v:new Date(r.period_end+'T00:00:00'),z:'yyyy-mm-dd'});
     [r.allowances,r.allowances_hst,r.adjustments,r.adjustments_hst,r.royalties,r.royalties_hst].forEach((v,i)=>set(c0+2+i,row,Number(v)));}
    const [C,D,E,F,G,H]=[2,3,4,5,6,7].map(i=>L(c0+i)+R);
    set(c0+8,row,{t:'n',f:`${C}+${D}-${E}-${F}-${G}-${H}`,z:'#,##0.00'});set(c0+9,row,{t:'n',f:`${D}-${H}-${F}`,z:'#,##0.00'})}
   const first=3,last=maxWk+2,tr=last+1;set(c0,tr,'Total');
   for(let i=2;i<=9;i++)set(c0+i,tr,{t:'n',f:`SUM(${L(c0+i)}${first}:${L(c0+i)}${last})`,z:'#,##0.00'});maxRow=Math.max(maxRow,tr+1)}
  ws['!ref']=`A1:W${maxRow}`;ws['!cols']=Array.from({length:23},(_,i)=>({wch:[0,13].includes(i)?6:[1,14].includes(i)?11:i>=10&&i<=12?3:12}));
  XLSX.utils.book_append_sheet(wb,ws,String(y))}
 // Line-item detail for checking
 const det=[['Store','Week','Week ending','Summary #','Section','Item','Pre-tax','HST','Total']];
 for(const r of rows.filter(r=>years.includes(CTS.ctYear(r))).sort((a,b)=>a.period_end.localeCompare(b.period_end))){const st=stores.find(s=>s.id===r.store_id)?.name||r.location_code;
  for(const l of r.lines||[])det.push([st,r.week_no,r.period_end,r.summary_no,l.section,l.name,l.pretax??l.total,l.hst??'',l.total])}
 const dws=XLSX.utils.aoa_to_sheet(det);dws['!cols']=[16,6,12,10,24,36,12,10,12].map(wch=>({wch}));dws['!autofilter']={ref:`A1:I${det.length}`};XLSX.utils.book_append_sheet(wb,dws,'Line items');
 XLSX.writeFile(wb,`Royalties_and_Commission_${pick==='ALL'?'all_years':pick}.xlsx`);toast('Excel downloaded')}
Object.assign(window,{ctClearInboxErrors,ctProcessInbox,ctRenderCard,ctUpload,ctDetail,ctDelete,ctExport,ctOpenPdf,ctLoad,ctNet});
}
