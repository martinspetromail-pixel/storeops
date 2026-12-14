/* StoreOps v44zj – the owner's private staff file (owner asked 8 Dec 2026).
   Staff page: "📇 File" on every person, with a sick-call count and a 🎂 when their birthday is coming up.
   The file: personal notes (birthday, coffee, hobbies, anything else), sick calls (dates and reasons) and every shift
   they swapped, gave away, picked up or had moved. Schedule page: "🤒 Sick" on each shift logs a sick call for that day.
   Owner only, in the database too (tables staff_notes, staff_sick_calls, staff_shift_moves – migration v44zj). */
const SF={ok:null};
const SF_REASONS=['Sick','Sick child / family','Appointment','Personal / family emergency','No reason given','Other'];
(function(){if(document.getElementById('sfStyle'))return;const s=document.createElement('style');s.id='sfStyle';s.textContent=`
.sf-sec{margin-top:16px}.sf-sec h3{margin:0 0 8px;font-size:16px}
.sf-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}@media(max-width:560px){.sf-grid{grid-template-columns:1fr}}
.sf-list{max-height:260px;overflow:auto;border:1px solid #eef0f4;border-radius:10px}
.sf-item{display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-bottom:1px solid #eef0f4;font-size:14px}.sf-item:last-child{border-bottom:0}
.sf-badges .badge{margin-left:4px}`;document.head.appendChild(s)})();
const sfOwner=()=>profile?.role==='owner';
const sfDay=d=>d?new Date(d+'T12:00:00').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric',year:'numeric'}):'';
const sfT=t=>{if(!t)return'';const [h,m]=String(t).slice(0,5).split(':').map(Number);return `${h%12||12}${m?':'+String(m).padStart(2,'0'):''}${h>=12?'pm':'am'}`};
const sfName=id=>employees.find(e=>e.id===id)?.full_name||'(removed staff)';
async function sfCheck(){if(SF.ok===null){const {error}=await client.from('staff_notes').select('employee_id').limit(1);SF.ok=!error}return SF.ok}
// days until the next birthday (0 = today)
function sfBirthdayIn(b){if(!b)return null;const t=new Date(dateISO()+'T12:00:00'),[,m,d]=b.split('-').map(Number);let n=new Date(t.getFullYear(),m-1,d,12);if(n<t)n=new Date(t.getFullYear()+1,m-1,d,12);return Math.round((n-t)/864e5)}

/* ---------- Staff page: a File button and badges on each person ---------- */
{const _sfEmp=renderEmployees;renderEmployees=function(){const r=_sfEmp.apply(this,arguments);sfDecorateStaff();return r}}
async function sfDecorateStaff(){if(!sfOwner()||page!=='employees'||!(await sfCheck()))return;
 const since=new Date(Date.now()-365*864e5).toISOString().slice(0,10);
 const [sc,nt]=await Promise.all([client.from('staff_sick_calls').select('employee_id').gte('sick_date',since),client.from('staff_notes').select('employee_id,birthday')]);
 const sick={};(sc.data||[]).forEach(r=>sick[r.employee_id]=(sick[r.employee_id]||0)+1);const bday={};(nt.data||[]).forEach(r=>bday[r.employee_id]=r.birthday);
 document.querySelectorAll('#content button[onclick^="openEditEmployeeModal("]').forEach(btn=>{const id=(btn.getAttribute('onclick').match(/'([^']+)'/)||[])[1];if(!id)return;const tr=btn.closest('tr');if(!tr||tr.querySelector('[data-sf]'))return;
  btn.insertAdjacentHTML('beforebegin',`<button class="btn small" data-sf onclick="sfOpen('${id}')">📇 File</button>`);
  const days=sfBirthdayIn(bday[id]),b=[];if(sick[id])b.push(`<span class="badge warn" title="Sick calls in the last 12 months">🤒 ${sick[id]}</span>`);if(days!==null&&days<=14)b.push(`<span class="badge good">🎂 ${days===0?'today':days===1?'tomorrow':'in '+days+' days'}</span>`);
  if(b.length)tr.querySelector('td b')?.insertAdjacentHTML('afterend',`<span class="sf-badges">${b.join('')}</span>`)})}

/* ---------- the file ---------- */
async function sfOpen(id,tab){if(!sfOwner())return;if(!(await sfCheck()))return toast('The staff file needs the latest database update.');
 const e=employees.find(x=>x.id===id);if(!e)return;
 const [n,s,mv,of]=await Promise.all([client.from('staff_notes').select('*').eq('employee_id',id).maybeSingle(),
  client.from('staff_sick_calls').select('*').eq('employee_id',id).order('sick_date',{ascending:false}),
  client.from('staff_shift_moves').select('*').or(`from_employee_id.eq.${id},to_employee_id.eq.${id}`).order('work_date',{ascending:false}).limit(200),
  client.from('shift_offers').select('id,status,from_employee_id,to_employee_id,created_at,schedule:schedules(work_date,start_time,end_time)').or(`from_employee_id.eq.${id},to_employee_id.eq.${id}`).in('status',['pending','declined']).order('created_at',{ascending:false}).limit(50)]);
 const err=[n,s,mv].find(x=>x.error);if(err)return toast(err.error.message);
 const N=n.data||{},sick=s.data||[],moves=mv.data||[],offers=of.data||[];
 const yr=new Date(Date.now()-365*864e5).toISOString().slice(0,10),sick12=sick.filter(x=>x.sick_date>=yr);
 const days=x=>x.until_date&&x.until_date>x.sick_date?Math.round((Date.parse(x.until_date)-Date.parse(x.sick_date))/864e5)+1:1;
 const bd=sfBirthdayIn(N.birthday);
 const moveRow=m=>{const gave=m.from_employee_id===id;return `<div class="sf-item"><div><b>${sfDay(m.work_date)}</b> · ${sfT(m.start_time)}–${sfT(m.end_time)}<div class="smalltext">${m.kind==='swap'?(gave?`Gave to ${esc(sfName(m.to_employee_id))} (they accepted)`:`Picked up from ${esc(sfName(m.from_employee_id))}`):(gave?`Moved by you to ${esc(sfName(m.to_employee_id))}`:`Moved by you from ${esc(sfName(m.from_employee_id))}`)}</div></div><div class="smalltext">${new Date(m.moved_at).toLocaleDateString('en-CA',{month:'short',day:'numeric'})}</div></div>`};
 const gaveN=moves.filter(m=>m.kind==='swap'&&m.from_employee_id===id).length,tookN=moves.filter(m=>m.kind==='swap'&&m.to_employee_id===id).length;
 modal(`<h2>📇 ${esc(e.full_name)}</h2><div class="smalltext">${esc(stores.find(x=>x.id===e.store_id)?.name||'')} · only you can see this file</div>
 <div class="sf-sec"><h3>Notes</h3><div class="sf-grid">
  <div class="field"><label>Birthday${bd!==null?` <span class="smalltext">· ${bd===0?'today 🎂':'in '+bd+' days'}</span>`:''}</label><input id="sfBday" type="date" value="${N.birthday||''}"></div>
  <div class="field"><label>Coffee / drink</label><input id="sfCoffee" value="${esc(N.coffee||'')}" placeholder="e.g. medium double-double"></div></div>
  <div class="field"><label>Hobbies &amp; interests</label><input id="sfHobbies" value="${esc(N.hobbies||'')}" placeholder="e.g. hockey, fishing, plays guitar"></div>
  <div class="field"><label>Other notes</label><textarea id="sfNotes" rows="3" placeholder="Family, school, what they're saving for, anything worth remembering">${esc(N.notes||'')}</textarea></div>
  <button class="btn primary small" onclick="sfSaveNotes('${id}')">Save notes</button></div>
 <div class="sf-sec"><h3>🤒 Sick calls <span class="smalltext">· ${sick12.length} in the last 12 months (${sick12.reduce((a,x)=>a+days(x),0)} days)</span></h3>
  <div class="sf-grid"><div class="field"><label>Date</label><input id="sfSickDate" type="date" value="${dateISO()}"></div><div class="field"><label>Until (if more than one day)</label><input id="sfSickUntil" type="date"></div></div>
  <div class="sf-grid"><div class="field"><label>Reason</label><select id="sfSickReason">${SF_REASONS.map(r=>`<option>${r}</option>`).join('')}</select></div><div class="field"><label>Details (optional)</label><input id="sfSickNote" placeholder="e.g. flu, called at 5am, found cover"></div></div>
  <button class="btn small" onclick="sfAddSick('${id}')">+ Log sick call</button>
  <div class="sf-list" style="margin-top:10px">${sick.map(x=>`<div class="sf-item"><div><b>${sfDay(x.sick_date)}</b>${x.until_date&&x.until_date>x.sick_date?' – '+sfDay(x.until_date)+` (${days(x)} days)`:''}<div class="smalltext">${esc(x.reason)}${x.note?' · '+esc(x.note):''}</div></div><button class="btn small danger" title="Delete" onclick="sfDelSick('${x.id}','${id}')">×</button></div>`).join('')||'<div class="sf-item smalltext">No sick calls logged.</div>'}</div></div>
 <div class="sf-sec"><h3>🔁 Shift swaps <span class="smalltext">· gave away ${gaveN} · picked up ${tookN}</span></h3>
  <div class="sf-list">${moves.map(moveRow).join('')||'<div class="sf-item smalltext">No shifts have changed hands yet.</div>'}</div>
  ${offers.length?`<div class="smalltext" style="margin-top:8px"><b>Offers not taken:</b> ${offers.map(o=>`${o.schedule?sfDay(o.schedule.work_date):'?'} ${o.from_employee_id===id?'offered to '+esc(sfName(o.to_employee_id)):'offered by '+esc(sfName(o.from_employee_id))} (${o.status})`).join(' · ')}</div>`:''}</div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
async function sfSaveNotes(id){const v=k=>($(k).value||'').trim()||null;
 const {error}=await client.from('staff_notes').upsert({employee_id:id,birthday:v('sfBday'),coffee:v('sfCoffee'),hobbies:v('sfHobbies'),notes:v('sfNotes'),updated_at:new Date().toISOString()},{onConflict:'employee_id'});
 if(error)return toast(error.message);toast('Notes saved');if(page==='employees')renderEmployees()}
async function sfAddSick(id,fromSchedule){const date=$('sfSickDate').value,until=$('sfSickUntil')?.value||null;if(!date)return toast('Pick the date.');if(until&&until<date)return toast('“Until” is before the date.');
 const e=employees.find(x=>x.id===id);
 const {data:dup}=await client.from('staff_sick_calls').select('id').eq('employee_id',id).eq('sick_date',date);if(dup?.length&&!confirm('A sick call is already logged for this day. Log another?'))return;
 const {error}=await client.from('staff_sick_calls').insert({employee_id:id,store_id:e?.store_id||null,sick_date:date,until_date:until&&until>date?until:null,reason:$('sfSickReason').value,note:($('sfSickNote').value||'').trim()||null});
 if(error)return toast(error.message);toast(`Sick call logged for ${e?.full_name||'them'}`);
 if(fromSchedule){closeModal();return}sfOpen(id);if(page==='employees')renderEmployees()}
async function sfDelSick(sid,id){if(!confirm('Delete this sick call?'))return;const {error}=await client.from('staff_sick_calls').delete().eq('id',sid);if(error)return toast(error.message);sfOpen(id);if(page==='employees')renderEmployees()}

/* ---------- Schedule page: 🤒 Sick on each shift ---------- */
{const _sfSched=renderSchedule;renderSchedule=async function(){const r=await _sfSched.apply(this,arguments);sfDecorateSchedule();return r}}
async function sfDecorateSchedule(){if(page!=='schedule'||!sfOwner()||!(await sfCheck()))return;
 for(const sh of (typeof scheduleMonthRows!=='undefined'?scheduleMonthRows:[])){const row=document.querySelector(`.schedule-detail[data-sid="${sh.id}"]`);if(!row||row.querySelector('[data-sf-sick]'))continue;
  if(row.children.length<2)row.insertAdjacentHTML('beforeend','<div class="row"></div>');
  row.lastElementChild.insertAdjacentHTML('beforeend',`<button class="btn small" data-sf-sick onclick="sfSickFromShift('${sh.id}')">🤒 Sick</button>`)}}
function sfSickFromShift(sid){const sh=(scheduleMonthRows||[]).find(x=>x.id===sid);if(!sh)return;
 modal(`<h2>🤒 ${esc(sfName(sh.employee_id))} called in sick</h2><div class="smalltext">${sfDay(sh.work_date)} · ${sfT(sh.start_time)}–${sfT(sh.end_time)} · goes in their staff file (only you see it)</div>
  <input id="sfSickDate" type="hidden" value="${sh.work_date}">
  <div class="field" style="margin-top:12px"><label>Reason</label><select id="sfSickReason">${SF_REASONS.map(r=>`<option>${r}</option>`).join('')}</select></div>
  <div class="field"><label>Details (optional)</label><input id="sfSickNote" placeholder="e.g. flu, called at 5am, Jess covered"></div>
  <div class="smalltext">The shift stays on the schedule: use Transfer or ✏️ Edit if someone else covered it.</div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="sfAddSick('${sh.employee_id}',true)">Log sick call</button></div>`)}

Object.assign(window,{sfOpen,sfSaveNotes,sfAddSick,sfDelSick,sfSickFromShift,renderEmployees,renderSchedule});
