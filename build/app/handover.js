/* StoreOps v44ze – staff fix handover times, like editing the printed schedule.
   If the next person came in late, the person who stayed moves the handover: their end time and the late person's start time
   both become the actual time. It applies right away; the store chat, the other person and the owner are told, and the owner
   (or a team lead) can undo it. Payroll uses the live schedule, so the hours follow.
   Clock in / clock out is hidden for staff and team leads (hours come from the schedule). RPCs (migration v44ze):
   storeops_adjust_handover, storeops_undo_schedule_change; log table schedule_changes. */
const STAFF_CLOCK_ON=false;
(function(){if(document.getElementById('hoStyle'))return;const s=document.createElement('style');s.id='hoStyle';s.textContent=`
.ho-pick{display:grid;gap:8px;margin:6px 0 12px}
.ho-pick label{display:flex;gap:10px;align-items:center;border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px;cursor:pointer;font-weight:600;background:#fff}
.ho-pick label:has(input:checked){border-color:#2563eb;background:#eff6ff}
.ho-pick input{width:auto}
.ho-prev{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;font-size:14px;line-height:1.6;margin:10px 0}
.ho-prev b{font-variant-numeric:tabular-nums}
.ho-log .task{align-items:flex-start}
.ho-undone{opacity:.5;text-decoration:line-through}`;document.head.appendChild(s)})();

const hoT=t=>typeof timeShort==='function'?timeShort(t):String(t||'').slice(0,5);
const hoMin=t=>{const [h,m]=String(t||'0:0').split(':').map(Number);return h*60+(m||0)};
const hoToday=()=>dateISO();
const hoDays=(a,b)=>Math.round((new Date(a+'T12:00:00Z')-new Date(b+'T12:00:00Z'))/864e5);
function hoCanChange(sh){if(!sh||sh.end_time<=sh.start_time)return false;const d=hoDays(hoToday(),sh.work_date);return d>=0&&(isMgr()||d<=14)&&(isMgr()||sh.employee_id===profile.id)}

/* ---------- the pop-up ---------- */
async function openHandoverModal(shiftId){
 let mine=null;
 if(shiftId){const {data}=await client.from('schedules').select('*, employee:profiles(full_name)').eq('id',shiftId).maybeSingle();mine=data}
 if(!mine){ // pick one of my shifts from today and the last two weeks
  const from=hoursAddDays(hoToday(),-14);const {data}=await client.from('schedules').select('*').eq('employee_id',profile.id).gte('work_date',from).lte('work_date',hoToday()).order('work_date',{ascending:false}).order('start_time',{ascending:false});
  const list=(data||[]).filter(hoCanChange);
  if(!list.length)return toast('No shifts of yours from the last 2 weeks to change.');
  if(list.length>1){window._hoList=list;return modal(`<h2>⏱ Which of your shifts?</h2><div class="ho-pick">${list.slice(0,14).map((s,i)=>`<label><input type="radio" name="hoMine" value="${s.id}" ${i===0?'checked':''}> ${esc(plFmtSafe(s.work_date))} · ${hoT(s.start_time)}–${hoT(s.end_time)} ${esc(s.shift_name||'')}</label>`).join('')}</div>
   <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="openHandoverModal(document.querySelector('input[name=hoMine]:checked').value)">Next</button></div>`)}
  mine=list[0]}
 if(!hoCanChange(mine))return toast(mine.end_time<=mine.start_time?'Overnight shifts can’t be changed here — ask the owner.':'Only today’s and recent shifts can be changed.');
 const {data:day}=await client.from('schedules').select('*, employee:profiles(full_name)').eq('store_id',mine.store_id).eq('work_date',mine.work_date);
 const near=(day||[]).filter(s=>s.id!==mine.id&&s.employee_id!==mine.employee_id&&s.end_time>s.start_time&&(Math.abs(hoMin(s.start_time)-hoMin(mine.end_time))<=60||Math.abs(hoMin(mine.start_time)-hoMin(s.end_time))<=60));
 window._hoMine=mine;window._hoNear=near;
 const whoMine=mine.employee_id===profile.id?'Your':esc((mine.employee?.full_name||'Their').split(' ')[0]+'’s');
 if(!near.length)return hoOwnModal();
 modal(`<h2>⏱ Change times</h2><div class="smalltext" style="margin-bottom:6px">${whoMine} shift: <b>${esc(plFmtSafe(mine.work_date))} · ${hoT(mine.start_time)}–${hoT(mine.end_time)}</b></div>
  <label>Handover with</label><div class="ho-pick">${near.map((s,i)=>{const after=hoMin(s.start_time)>=hoMin(mine.start_time);return `<label><input type="radio" name="hoOther" value="${s.id}" ${i===0?'checked':''} onchange="hoPreview()"> ${esc(s.employee?.full_name||'Staff')} · ${hoT(s.start_time)}–${hoT(s.end_time)} <span class="smalltext">(${after?'after':'before'})</span></label>`}).join('')}</div>
  <label>What happened?</label><select id="hoReason" onchange="hoPreview()"><option value="late">They came in late, so the first person stayed</option><option value="early">They came in early / handover was earlier</option><option value="other">Something else</option></select>
  <label style="margin-top:10px;display:block">Actual handover time</label><input id="hoTime" type="time" step="300" oninput="hoPreview()">
  <label style="margin-top:10px;display:block">Note (optional)</label><input id="hoNote" type="text" maxlength="200" placeholder="e.g. car wouldn’t start">
  <div class="ho-prev" id="hoPrev"></div><div class="smalltext">This changes both shifts right away. The store chat, the other person and the owner will see it.</div>
  <div class="smalltext" style="margin-top:6px">Nobody stayed for you or took over? <a href="#" onclick="event.preventDefault();hoOwnModal()">Change only ${whoMine.toLowerCase()==='your'?'your':'this'} start or end time</a></div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="hoSave" onclick="hoSave()">Save change</button></div>`);
 const o=near[0];const first=hoMin(o.start_time)>=hoMin(mine.start_time)?mine:o,second=first===mine?o:mine;
 $('hoTime').value=String(second.start_time).slice(0,5);hoPreview()}
// v44zn: no handover partner (e.g. the opener came in late): change one shift's own start or end time.
// Staff can move their own start or end either way; the owner is notified and can Undo (RPC storeops_adjust_own_shift).
function hoOwnModal(){const mine=window._hoMine;if(!mine)return;const me=mine.employee_id===profile.id,boss=isMgr();
 modal(`<h2>⏱ Change ${me?'my':'shift'} time</h2><div class="smalltext" style="margin-bottom:6px">${me?'Your':esc((mine.employee?.full_name||'Their').split(' ')[0]+'’s')} shift: <b>${esc(plFmtSafe(mine.work_date))} · ${hoT(mine.start_time)}–${hoT(mine.end_time)}</b></div>
  <label>What happened?</label><div class="ho-pick">
   <label><input type="radio" name="hoOwn" value="start_time|late" checked onchange="hoOwnPick()"> ${me?'I':'They'} started late</label>
   <label><input type="radio" name="hoOwn" value="end_time|early" onchange="hoOwnPick()"> ${me?'I':'They'} left early</label>
   <label><input type="radio" name="hoOwn" value="start_time|other" onchange="hoOwnPick()"> ${me?'I':'They'} started early</label><label><input type="radio" name="hoOwn" value="end_time|other" onchange="hoOwnPick()"> ${me?'I':'They'} stayed late</label></div>
  <label id="hoOwnLbl" style="display:block">Actual start time</label><input id="hoOwnTime" type="time" step="300" oninput="hoOwnPreview()">
  <label style="margin-top:10px;display:block">Note (optional)</label><input id="hoOwnNote" type="text" maxlength="200" placeholder="e.g. car wouldn’t start">
  <div class="ho-prev" id="hoOwnPrev"></div><div class="smalltext">The store chat and the owner will see it.</div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="hoOwnSave" onclick="hoOwnSave()">Save change</button></div>`);
 hoOwnPick()}
function hoOwnSel(){const v=document.querySelector('input[name=hoOwn]:checked')?.value||'start_time|late';const [field,reason]=v.split('|');return {field,reason}}
function hoOwnPick(){const {field}=hoOwnSel(),mine=window._hoMine;$('hoOwnLbl').textContent=field==='start_time'?'Actual start time':'Actual finish time';
 $('hoOwnTime').value=String(field==='start_time'?mine.start_time:mine.end_time).slice(0,5);hoOwnPreview()}
function hoOwnPreview(){const el=$('hoOwnPrev'),t=$('hoOwnTime')?.value,mine=window._hoMine;if(!el)return;if(!t){el.innerHTML='';return}
 const {field}=hoOwnSel(),s=field==='start_time'?t:String(mine.start_time).slice(0,5),e=field==='end_time'?t:String(mine.end_time).slice(0,5);
 const mins=(hoMin(e)-hoMin(s))-(hoMin(mine.end_time)-hoMin(mine.start_time));
 el.innerHTML=`<s>${hoT(mine.start_time)}–${hoT(mine.end_time)}</s> → <b>${hoT(s)}–${hoT(e)}</b> ${mins?`<span class="smalltext">(${mins>0?'+':''}${mins} min)</span>`:''}`}
async function hoOwnSave(){const t=$('hoOwnTime').value;if(!t)return toast('Enter the actual time.');const {field,reason}=hoOwnSel();
 const btn=$('hoOwnSave');if(btn)btn.disabled=true;
 const {error}=await client.rpc('storeops_adjust_own_shift',{p_shift:window._hoMine.id,p_field:field,p_time:t,p_reason:reason,p_note:$('hoOwnNote').value.trim()||null});
 if(btn)btn.disabled=false;if(error)return toast(/function .*does not exist|Could not find the function/i.test(error.message)?'This needs a quick update from the owner first.':error.message);
 closeModal();toast('Shift time updated');if(typeof refresh==='function')await refresh();if(page==='schedule')renderSchedule()}
function plFmtSafe(d){return typeof plFmt==='function'?plFmt(d):d}
function hoPair(){const mine=window._hoMine,id=document.querySelector('input[name=hoOther]:checked')?.value,o=(window._hoNear||[]).find(s=>s.id===id);if(!o)return null;
 const first=hoMin(o.start_time)>=hoMin(mine.start_time)?mine:o;return {first,second:first===mine?o:mine,other:o}}
function hoPreview(){const p=hoPair(),t=$('hoTime')?.value,el=$('hoPrev');if(!el)return;if(!p||!t){el.innerHTML='';return}
 const n=s=>esc(s.employee_id===profile.id?'You':(s.employee?.full_name||'Staff')),diff=hoMin(t)-hoMin(p.first.end_time);
 el.innerHTML=`<div>${n(p.first)}: ${hoT(p.first.start_time)}–<s>${hoT(p.first.end_time)}</s> → <b>${hoT(p.first.start_time)}–${hoT(t)}</b> ${diff?`<span class="smalltext">(${diff>0?'+':''}${diff} min)</span>`:''}</div>
  <div>${n(p.second)}: <s>${hoT(p.second.start_time)}</s>–${hoT(p.second.end_time)} → <b>${hoT(t)}–${hoT(p.second.end_time)}</b> ${hoMin(t)-hoMin(p.second.start_time)?`<span class="smalltext">(${hoMin(p.second.start_time)-hoMin(t)>0?'+':''}${hoMin(p.second.start_time)-hoMin(t)} min)</span>`:''}</div>`}
async function hoSave(){const p=hoPair(),t=$('hoTime').value;if(!p)return toast('Pick who you handed over with.');if(!t)return toast('Enter the actual handover time.');
 const btn=$('hoSave');if(btn)btn.disabled=true;
 const {error}=await client.rpc('storeops_adjust_handover',{p_shift:window._hoMine.id,p_other:p.other.id,p_time:t,p_reason:$('hoReason').value,p_note:$('hoNote').value.trim()||null});
 if(btn)btn.disabled=false;if(error)return toast(error.message);closeModal();toast('Shift times updated');
 if(typeof refresh==='function')await refresh();if(page==='schedule')renderSchedule()}

/* ---------- My Schedule: buttons; owner / lead: change log with Undo ---------- */
{const _hoRender=render;render=function(){const r=_hoRender();if(page==='schedule'&&profile)setTimeout(hoDecorateSchedule,0);return r}}
{const _hoSched=renderSchedule;renderSchedule=async function(){const r=await _hoSched.apply(this,arguments);hoDecorateSchedule();return r}}
function hoDecorateSchedule(){if(page!=='schedule')return;
 const top=document.querySelector(`#content button[onclick="go('requests')"]`);
 if(top&&!document.querySelector('[data-ho-top]'))top.insertAdjacentHTML('beforebegin',`<button class="btn" data-ho-top onclick="openHandoverModal()">⏱ Someone late? Fix times</button>`);
 for(const sh of (typeof scheduleMonthRows!=='undefined'?scheduleMonthRows:[])){if(!hoCanChange(sh))continue;
  const row=document.querySelector(`.schedule-detail[data-sid="${sh.id}"]`);if(!row||row.querySelector('[data-ho]'))continue;
  if(row.children.length<2)row.insertAdjacentHTML('beforeend','<div></div>');
  row.lastElementChild.insertAdjacentHTML('afterbegin',`<button class="btn small" data-ho onclick="openHandoverModal('${sh.id}')">⏱ Change times</button>`)}
 if(isMgr())hoLog()}
async function hoLog(){let box=$('hoLog');const host=$('scheduleMonthBody');if(!host)return;
 if(!box){box=document.createElement('div');box.id='hoLog';host.insertAdjacentElement('afterend',box)}
 let q=client.from('schedule_changes').select('*').order('created_at',{ascending:false}).limit(60);if(selectedStoreId&&selectedStoreId!=='ALL')q=q.eq('store_id',selectedStoreId);
 const {data,error}=await q;if(error){box.innerHTML='';return}
 const batches=[];for(const r of data||[]){let b=batches.find(x=>x.id===r.batch_id);if(!b){b={id:r.batch_id,rows:[],at:r.created_at,by:r.changed_by,reason:r.reason,note:r.note,undone:!!r.undone_at,date:r.work_date,store:r.store_id};batches.push(b)}b.rows.push(r)}
 const name=id=>employees.find(e=>e.id===id)?.full_name||'Staff';
 box.innerHTML=`<div class="card ho-log" style="margin-top:18px"><div class="section-title">⏱ Time changes by staff</div>${batches.slice(0,20).map(b=>{const e=b.rows.find(r=>r.field==='end_time'),s=b.rows.find(r=>r.field==='start_time');
  return `<div class="task ${b.undone?'ho-undone':''}" data-ho-batch="${b.id}"><div class="task-main"><b>${esc(plFmtSafe(b.date))}: ${b.rows.length===1?(s?`${esc(name(s.employee_id))} started at ${hoT(s.new_value)} (was ${hoT(s.old_value)})`:`${esc(name(e?.employee_id))} finished at ${hoT(e?.new_value)} (was ${hoT(e?.old_value)})`):`${esc(name(e?.employee_id))} until ${hoT(e?.new_value)} (was ${hoT(e?.old_value)}) · ${esc(name(s?.employee_id))} from ${hoT(s?.new_value)} (was ${hoT(s?.old_value)})`}</b>
   <div class="task-meta">${(b.rows.length===1?{late:'Started late',early:'Left early',other:'Owner change'}:{late:'Came in late',early:'Earlier handover',other:'Other'})[b.reason]||''}${b.note?' · “'+esc(b.note)+'”':''} · by ${esc(name(b.by))} · ${new Date(b.at).toLocaleString('en-CA',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}${selectedStoreId==='ALL'&&typeof invoiceStoreName==='function'?' · '+esc(invoiceStoreName(b.store)):''}${b.undone?' · undone':''}</div></div>
   ${b.undone?'':`<button class="btn small" onclick="hoUndo('${b.id}')">Undo</button>`}</div>`}).join('')||'<div class="empty">No changes yet.</div>'}</div>`}
async function hoUndo(id){if(!confirm('Put the shift times back to what was scheduled?'))return;const {data,error}=await client.rpc('storeops_undo_schedule_change',{p_batch:id});if(error)return toast(error.message);
 toast(data?'Change undone':'Shifts were edited since — nothing to put back');if(typeof refresh==='function')await refresh();renderSchedule()}

/* ---------- clock in / out hidden for staff and team leads ---------- */
if(typeof renderClockSection==='function'){const _hoClock=renderClockSection;renderClockSection=function(){if(!STAFF_CLOCK_ON&&profile?.role!=='owner')return '';return _hoClock.apply(this,arguments)}}

Object.assign(window,{hoOwnModal,hoOwnPick,hoOwnPreview,hoOwnSave,openHandoverModal,hoPreview,hoSave,hoUndo,renderSchedule,renderClockSection,STAFF_CLOCK_ON});
