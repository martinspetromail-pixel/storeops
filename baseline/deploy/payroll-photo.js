/* StoreOps v44v – read a photo of the marked-up paper schedule into payroll hours.
   Claude reads each cell; the owner checks each reading next to its crop of the photo before anything is saved. */
const PPH={img:null,draft:null,store:null,week:null,path:null};
function payPhotoModal(){const own=selectedStoreId!=='ALL'?selectedStoreId:'';const D=PAYUI.data;
 const weeks=[D.period.start,PAY.add(D.period.start,7)];
 modal(`<h2>Read a schedule photo</h2><div class="smalltext">Take the photo straight on, in good light, with the whole week in the frame. Claude reads each shift — including stickers and handwritten changes — and you check every reading next to the photo before it's used for payroll.</div>
 <div class="field"><label>Store</label><select id="pphStore">${stores.map(s=>`<option value="${s.id}" ${s.id===own?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div>
 <div class="field"><label>Week starting (Friday)</label><select id="pphWeek">${weeks.map(w=>`<option value="${w}">${payFmt(w)}</option>`).join('')}<option value="">Read it from the photo</option></select></div>
 <div class="field"><label>Photo</label><input id="pphFile" type="file" accept="image/*" capture="environment"></div><div id="pphMsg" class="smalltext"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="pphGo" onclick="payPhotoRead()">Read photo</button></div>`)}

async function payPhotoShrink(file){const url=URL.createObjectURL(file);const img=new Image();await new Promise((ok,bad)=>{img.onload=ok;img.onerror=()=>bad(new Error('That file is not a photo this browser can open (iPhone HEIC: set the camera to "Most Compatible").'));img.src=url});
 const k=Math.min(1,2200/Math.max(img.naturalWidth,img.naturalHeight));const c=document.createElement('canvas');c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);
 const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',0.82));URL.revokeObjectURL(url);return {blob,canvas:c}}

async function payPhotoRead(){const f=$('pphFile').files[0];if(!f)return toast('Choose or take the photo');const store=$('pphStore').value,week=$('pphWeek').value;
 const btn=$('pphGo'),msg=t=>{$('pphMsg').textContent=t};btn.disabled=true;
 try{msg('Preparing photo…');const {blob,canvas}=await payPhotoShrink(f);
  const path=`schedules/${store}/${week||'unknown'}/${crypto.randomUUID()}.jpg`;
  msg('Uploading…');const up=await client.storage.from('storeops-payroll').upload(path,blob,{contentType:'image/jpeg',upsert:false});if(up.error)throw up.error;
  msg('Claude is reading the schedule — about 30 seconds…');
  const names=[...new Set([...employees.filter(e=>e.active!==false&&e.store_id===store),...employees.filter(e=>e.active!==false)].filter(e=>e.role!=='owner').map(e=>e.full_name))];
  const {data,error}=await client.functions.invoke('scan-schedule',{body:{path,names}});if(error)throw new Error(data?.error||error.message);
  const wk=week||data.week_start;if(!wk||PAY.dow(wk)!==5)throw new Error(data.week_start?`The photo says the week starts ${data.week_start}, which isn't a Friday — pick the week instead.`:"Couldn't read the week's date — pick the week instead.");
  Object.assign(PPH,{img:canvas,draft:data,store,week:wk,path});
  // match the names Claude read to StoreOps people (this store first)
  const pool=employees.filter(e=>e.active!==false&&e.role!=='owner');const local=pool.filter(e=>e.store_id===store);
  const find=n=>{const k=String(n).toLowerCase().trim();return local.find(e=>e.full_name.toLowerCase()===k)||pool.find(e=>e.full_name.toLowerCase()===k)||local.find(e=>k.split(/\s+/).includes(e.full_name.toLowerCase()))||pool.find(e=>k.split(/\s+/).includes(e.full_name.toLowerCase()))||(c=>c.length===1?c[0]:null)(local.filter(e=>e.full_name.toLowerCase().split(/\s+/)[0]===k.split(/\s+/)[0]))||null};
  for(const r of data.rows){r.emp=find(r.name)?.id||'';r.include=true;r.cells.forEach(c=>{c.read=c.off?'':c.text;c.value=c.read;c.ok=!c.uncertain})}
  payPhotoReview()}
 catch(e){btn.disabled=false;msg('');toast(e.message||String(e))}}

function payPhotoCrop(canvasEl,r,col){const src=PPH.img;if(!src||!col)return;const W=src.width,H=src.height;const pad=0.012;
 const x0=Math.max(0,(col.x0/1000-pad)*W),x1=Math.min(W,(col.x1/1000+pad)*W),y0=Math.max(0,(r.y0/1000-pad)*H),y1=Math.min(H,(r.y1/1000+pad)*H);
 const w=Math.max(1,x1-x0),h=Math.max(1,y1-y0);canvasEl.width=Math.min(220,Math.round(w));canvasEl.height=Math.round(canvasEl.width*h/w);canvasEl.getContext('2d').drawImage(src,x0,y0,w,h,0,0,canvasEl.width,canvasEl.height)}

function payPhotoReview(){const D=PPH.draft;const days=['Fri','Sat','Sun','Mon','Tue','Wed','Thu'];
 const unsure=D.rows.reduce((n,r)=>n+r.cells.filter(c=>!c.ok).length,0);
 const people=employees.filter(e=>e.active!==false&&e.role!=='owner').sort((a,b)=>PAY.rosterSort(a.full_name,b.full_name));
 modal(`<h2>Check the reading · ${esc(payStore(PPH.store))}, week of ${payFmt(PPH.week)}</h2>
 <div class="smalltext">Each box shows that part of your photo and what Claude read. Fix anything that's wrong (e.g. <b>6am-2pm</b>, leave empty for off). <span style="background:#fde2e2;padding:0 4px">Red</span> = Claude wasn't sure: tick ✓ once it's right, or it goes to payroll marked (?).</div>
 ${D.warnings?.length?`<div class="notice">${D.warnings.map(esc).join('<br>')}</div>`:''}
 <div class="table-wrap" style="max-height:60vh;overflow:auto"><table class="table" id="pphTable" style="font-size:12px"><thead><tr><th>Person</th>${days.map(d=>`<th>${d}<div class="smalltext">${PAY.add(PPH.week,days.indexOf(d)).slice(5)}</div></th>`).join('')}</tr></thead><tbody>
 ${D.rows.map((r,ri)=>`<tr><td style="min-width:130px"><div class="smalltext">Read as “${esc(r.name)}”</div><select data-r="${ri}" class="pphEmp" onchange="PPH.draft.rows[${ri}].emp=this.value" style="padding:4px"><option value="">— skip this row —</option>${people.map(p=>`<option value="${p.id}" ${r.emp===p.id?'selected':''}>${esc(p.full_name)}</option>`).join('')}</select></td>
  ${r.cells.map((c,ci)=>`<td style="min-width:120px;vertical-align:top;${c.ok?'':'background:#fde2e2'}" id="pphC${ri}_${ci}"><canvas class="pphCrop" data-r="${ri}" data-c="${ci}" style="width:100%;border-radius:4px;border:1px solid #ddd"></canvas>
   <input value="${esc(c.value)}" data-r="${ri}" data-c="${ci}" oninput="payPhotoEdit(${ri},${ci},this.value)" placeholder="off" style="padding:4px;margin-top:2px">
   ${c.note?`<div class="smalltext" title="${esc(c.note)}">${esc(c.note.slice(0,60))}</div>`:''}${c.uncertain?`<label class="smalltext"><input type="checkbox" style="width:auto" ${c.ok?'checked':''} onchange="payPhotoOk(${ri},${ci},this.checked)"> ✓ right</label>`:''}</td>`).join('')}</tr>`).join('')}
 </tbody></table></div><div id="pphOut" class="smalltext" style="margin-top:6px">${unsure?`${unsure} cell${unsure>1?'s':''} to check.`:'Everything was read clearly — still give it a look.'}</div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="pphSave" onclick="payPhotoSave()">Use for payroll</button></div>`);
 document.querySelectorAll('.pphCrop').forEach(cv=>payPhotoCrop(cv,D.rows[+cv.dataset.r],D.columns[+cv.dataset.c]));
 const m=$('modal')?.querySelector('.modal');if(m)m.style.maxWidth='1100px'}
function payPhotoEdit(ri,ci,v){const c=PPH.draft.rows[ri].cells[ci];c.value=v;if(v.trim()!==c.read.trim()){c.ok=true;const td=$(`pphC${ri}_${ci}`);if(td)td.style.background='#fff3c4'}}
function payPhotoOk(ri,ci,on){const c=PPH.draft.rows[ri].cells[ci];c.ok=on;const td=$(`pphC${ri}_${ci}`);if(td)td.style.background=on?'':'#fde2e2'}

/* turn a cell into a shift: "6am-2pm" style text, or the 24-hour times Claude gave if the text is in another form */
function payPhotoShift(c){const v=String(c.value||'').trim();if(!v||/^(x|off|-)$/i.test(v))return null;
 const ps=parseShiftText(v.replace(/\s+/g,''));if(ps)return {start:ps.start,end:ps.end,label:v};
 if(v===c.read.trim()&&/^\d{1,2}:\d{2}$/.test(c.start)&&/^\d{1,2}:\d{2}$/.test(c.end))return {start:c.start.padStart(5,'0')+':00',end:c.end.padStart(5,'0')+':00',label:v};
 return {error:true}}
async function payPhotoSave(){const D=PPH.draft;const out=[],bad=[];const seen=new Set();
 for(const r of D.rows){if(!r.emp)continue;if(seen.has(r.emp)){bad.push(`${employees.find(e=>e.id===r.emp)?.full_name} is picked on two rows`);continue}seen.add(r.emp);
  r.cells.forEach((c,i)=>{const s=payPhotoShift(c);if(!s)return;if(s.error){bad.push(`${employees.find(e=>e.id===r.emp)?.full_name}, ${['Fri','Sat','Sun','Mon','Tue','Wed','Thu'][i]}: “${c.value}” — write it like 6am-2pm`);return}
   out.push({store_id:PPH.store,week_start:PPH.week,employee_id:r.emp,work_date:PAY.add(PPH.week,i),start_time:s.start,end_time:s.end,label:s.label+(c.ok?'':' (?)')})})}
 const unmatched=D.rows.filter(r=>!r.emp&&r.cells.some(c=>payPhotoShift(c))).map(r=>r.name);
 if(bad.length){$('pphOut').innerHTML=`<span style="color:var(--bad)">${bad.map(esc).join('<br>')}</span>`;return}
 if(unmatched.length&&!confirm(`These rows aren't matched to anyone and will be left out: ${unmatched.join(', ')}. Continue?`))return;
 if(PAYUI.data.finalSet.has(PPH.store+'|'+PPH.week)&&!confirm(`${payStore(PPH.store)} already has final hours for the week of ${payFmt(PPH.week)}. Replace them with this photo's?`))return;
 $('pphSave').disabled=true;
 try{let r=await client.from('payroll_hours').delete().eq('store_id',PPH.store).eq('week_start',PPH.week);if(r.error)throw r.error;
  if(out.length){r=await client.from('payroll_hours').insert(out);if(r.error)throw r.error}
  r=await client.from('payroll_final_weeks').upsert({store_id:PPH.store,week_start:PPH.week,file_name:'Photo '+new Date().toLocaleDateString('en-CA',{month:'short',day:'numeric'}),photo_paths:[PPH.path],uploaded_at:new Date().toISOString()},{onConflict:'store_id,week_start'});if(r.error)throw r.error;
  const q=out.filter(x=>/\(\?\)$/.test(x.label)).length;closeModal();toast(`${out.length} shifts saved for payroll${q?` · ${q} marked (?)`:''}`);payReload()}
 catch(e){$('pphSave').disabled=false;toast(e.message)}}
async function payPhotoOpen(store,week){const f=PAYUI.data.weeks.find(w=>w.store_id===store&&w.week_start===week);const p=f?.photo_paths?.[0];if(!p)return;
 const {data,error}=await client.storage.from('storeops-payroll').createSignedUrl(p,300);if(error)return toast(error.message);window.open(data.signedUrl,'_blank')}
