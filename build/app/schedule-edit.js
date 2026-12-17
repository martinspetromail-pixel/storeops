/* StoreOps v44zh – the owner edits the schedule by hand (owner asked 8 Dec 2026, after Catherine's duplicate Dec 4 shift
   needed fixing outside the app).
   Schedule page, owner only: "+ Add shift", "✏️ Edit" on every shift (past ones too: date, times, who), and "Remove" on
   past shifts as well. Before saving, it warns about: the person already working overlapping hours that day, time off /
   availability conflicts, and days whose payroll was already sent or whose final week was uploaded for payroll.
   Database rules already allow only the owner to change schedules. */
function seOwner(){return profile?.role==='owner'}
const seHM=t=>{const [h,m]=String(t).slice(0,5).split(':').map(Number);return {h,m}};
const seFmt=t=>{const {h,m}=seHM(t);return `${h%12||12}${m?':'+String(m).padStart(2,'0'):''}${h>=12?'pm':'am'}`};
function seCategory(storeId,start){const cats=shiftCategories.filter(c=>c.store_id===storeId).slice().sort((a,b)=>String(a.start_from).localeCompare(String(b.start_from)));
 for(const c of cats){const from=String(c.start_from).slice(0,5),to=String(c.start_to).slice(0,5);if(start>=from&&start<to)return c.label}return null}
async function seLockReason(storeId,date){
 const add=(d,n)=>{const x=new Date(d+'T00:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
 const [pp,fw]=await Promise.all([client.from('payroll_periods').select('period_start,submitted_at').lte('period_start',date).gte('period_start',add(date,-13)),
  client.from('payroll_final_weeks').select('week_start').eq('store_id',storeId).lte('week_start',date).gte('week_start',add(date,-6))]);
 if((pp.data||[]).some(p=>p.submitted_at))return 'Payroll for this day was already sent to Ceridian.';
 if((fw.data||[]).length)return "This week's final schedule was already uploaded for payroll.";
 return null}

{const _seSched=renderSchedule;renderSchedule=async function(){const r=await _seSched.apply(this,arguments);seDecorate();return r}}
{const _seRender=render;render=function(){const r=_seRender();if(page==='schedule'&&seOwner())setTimeout(seDecorate,0);return r}}
function seDecorate(){if(page!=='schedule'||!seOwner())return;
 const top=document.querySelector(`#content button[onclick="openOneOffTaskModal()"]`);
 if(top&&!document.querySelector('[data-se-add]'))top.insertAdjacentHTML('beforebegin',`<button class="btn" data-se-add onclick="seOpen()">+ Add shift</button>`);
 const today=dateISO();
 for(const sh of (typeof scheduleMonthRows!=='undefined'?scheduleMonthRows:[])){const row=document.querySelector(`.schedule-detail[data-sid="${sh.id}"]`);if(!row||row.querySelector('[data-se]'))continue;
  if(row.children.length<2)row.insertAdjacentHTML('beforeend','<div class="row"></div>');
  const past=sh.work_date<today;
  row.lastElementChild.insertAdjacentHTML('afterbegin',`<button class="btn small" data-se onclick="seOpen('${sh.id}')">✏️ Edit</button>${past?`<button class="btn small danger" data-se-rm onclick="deleteSchedule('${sh.id}')">Remove</button>`:''}`)}}

function seOpen(id){if(!seOwner())return;const sh=id?(scheduleMonthRows||[]).find(x=>x.id===id):null;if(id&&!sh)return toast('That shift is no longer on this page');
 const storeId=sh?.store_id||(selectedStoreId!=='ALL'?selectedStoreId:(stores[0]?.id||''));
 const staffFor=s=>employees.filter(e=>e.active&&(e.store_id===s||e.id===sh?.employee_id));
 const opts=s=>staffFor(s).map(e=>`<option value="${e.id}" ${e.id===sh?.employee_id?'selected':''}>${esc(e.full_name)}</option>`).join('');
 modal(`<h2>${sh?'Edit shift':'Add a shift'}</h2>
  ${sh?'':`<div class="field"><label>Store</label><select id="seStore" onchange="$('seEmp').innerHTML=seStaffOptions(this.value)">${stores.map(s=>`<option value="${s.id}" ${s.id===storeId?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div>`}
  <div class="field"><label>Who</label><select id="seEmp">${opts(storeId)}</select></div>
  <div class="field"><label>Date</label><input id="seDate" type="date" value="${sh?.work_date||dateISO()}"></div>
  <div class="row" style="gap:12px"><div class="field" style="flex:1"><label>Start</label><input id="seStart" type="time" value="${sh?String(sh.start_time).slice(0,5):'06:00'}"></div>
  <div class="field" style="flex:1"><label>End</label><input id="seEnd" type="time" value="${sh?String(sh.end_time).slice(0,5):'14:00'}"></div></div>
  <div id="seErr" class="smalltext" style="color:#b91c1c;min-height:1em"></div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="seSave" onclick="seSave(${sh?`'${sh.id}'`:'null'})">${sh?'Save changes':'Add shift'}</button></div>`);
 window._seStaffFor=staffFor}
function seStaffOptions(s){return (window._seStaffFor||(()=>[]))(s).map(e=>`<option value="${e.id}">${esc(e.full_name)}</option>`).join('')}

async function seSave(id){const sh=id?(scheduleMonthRows||[]).find(x=>x.id===id):null,err=$('seErr'),btn=$('seSave');err.textContent='';
 const store=sh?.store_id||$('seStore').value,emp=$('seEmp').value,date=$('seDate').value,start=$('seStart').value,end=$('seEnd').value;
 if(!emp)return err.textContent='Pick who works this shift.';if(!date)return err.textContent='Pick a date.';
 if(!start||!end)return err.textContent='Enter the start and end times.';if(end<=start)return err.textContent='The end time must be after the start time.';
 if(sh&&sh.employee_id===emp&&sh.work_date===date&&String(sh.start_time).slice(0,5)===start&&String(sh.end_time).slice(0,5)===end)return closeModal();
 btn.disabled=true;
 try{const name=employees.find(e=>e.id===emp)?.full_name||'They';
  // same person, same day, overlapping hours (the Dec 4 problem)
  const {data:same,error:e1}=await client.from('schedules').select('id,start_time,end_time').eq('employee_id',emp).eq('work_date',date);if(e1)throw e1;
  const clash=(same||[]).filter(r=>r.id!==id&&String(r.start_time).slice(0,5)<end&&start<String(r.end_time).slice(0,5));
  if(clash.length){err.textContent=`${name} already works ${clash.map(r=>seFmt(r.start_time)+'–'+seFmt(r.end_time)).join(', ')} that day. Edit or remove that shift instead.`;btn.disabled=false;return}
  const warn=[];const conflict=scheduleAvailabilityConflict(emp,date,start,end);if(conflict)warn.push(`${name}: ${conflict}`);
  for(const d of new Set([date,sh?.work_date].filter(Boolean))){const lock=await seLockReason(store,d);if(lock)warn.push(`${d}: ${lock} Changing it here won't change what was sent.`)}
  if(warn.length&&!confirm(warn.join('\n\n')+'\n\nSave anyway?')){btn.disabled=false;return}
  const shift_name=seCategory(store,start)||`${seFmt(start)}-${seFmt(end)}`;
  // v63: a new person on the shift gets it right away, with its pending tasks (no accepting needed)
  if(sh&&sh.employee_id!==emp){const {error}=await client.rpc('owner_move_shift',{p_schedule_id:id,p_to_employee_id:emp,p_note:null});if(error)throw error}
  if(sh){const {error}=await client.from('schedules').update({employee_id:emp,work_date:date,start_time:start,end_time:end,shift_name}).eq('id',id);if(error)throw error}
  else{const {error}=await client.from('schedules').insert({store_id:store,employee_id:emp,work_date:date,start_time:start,end_time:end,shift_name});if(error)throw error;
   for(const tr of (tasks||[]).filter(t=>t.store_id===store&&!t.target_schedule_id&&(t.one_off_date?t.one_off_date===date:(!Array.isArray(t.days_of_week)||t.days_of_week.includes(new Date(date+'T12:00:00').getDay())))&&(String(t.shift_name).toLowerCase()==='all'||String(t.shift_name).toLowerCase()===shift_name.toLowerCase())))
    await client.from('task_assignments').upsert({task_id:tr.id,employee_id:emp,work_date:date,status:'pending'},{onConflict:'task_id,employee_id,work_date',ignoreDuplicates:true})}
  closeModal();toast(sh?'Shift updated':'Shift added');scheduleMonth=date.slice(0,7);await refresh();if(page==='schedule')renderSchedule()}
 catch(e){err.textContent=e.message||String(e);btn.disabled=false}}

// Removing a shift on a day already sent to payroll asks first.
{const _seDel=deleteSchedule;deleteSchedule=async function(id){const sh=(scheduleMonthRows||[]).find(x=>x.id===id);
 if(sh&&seOwner()){const lock=await seLockReason(sh.store_id,sh.work_date);if(lock&&!confirm(`${lock} Removing the shift here won't change what was sent.\n\nRemove it anyway?`))return}
 return _seDel.apply(this,arguments)}}
Object.assign(window,{seOpen,seSave,seStaffOptions,deleteSchedule});
