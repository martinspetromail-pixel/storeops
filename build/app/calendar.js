/* StoreOps v44k — Store Calendar: month + agenda views of orders to send, deliveries, staff tasks,
   inventory and other events, colour-coded by store. Replaces the older table view (same calendar_events table). */
const CAL_TYPES={
 order:{icon:'📝',label:'Order to send'},delivery:{icon:'🚚',label:'Delivery'},inventory:{icon:'📋',label:'Inventory count'},
 maintenance:{icon:'🔧',label:'Maintenance'},other:{icon:'📌',label:'Other'},
 task:{icon:'✓',label:'Staff tasks'},received:{icon:'🍺',label:'Alcohol received / reports'}};
const CAL_SUPPLIERS=['Beer Store','LCBO','Core-Mark','Canadian Tire'];
const CAL_STORE_COLORS=['#2563eb','#ea580c','#059669','#9333ea'];
const CAL_DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function calLoadState(){let s={};try{s=JSON.parse(localStorage.getItem('storeops_cal')||'{}')}catch(e){}
 return {month:s.month||dateISO().slice(0,7),view:s.view||(innerWidth<700?'agenda':'month'),show:Object.assign(Object.fromEntries(Object.keys(CAL_TYPES).map(k=>[k,true])),s.show||{})}}
window.calState=window.calState||calLoadState();
function calSave(){try{localStorage.setItem('storeops_cal',JSON.stringify(calState))}catch(e){}}
function calStoreColor(id){const i=[...stores].sort((a,b)=>a.name.localeCompare(b.name)).findIndex(s=>s.id===id);return CAL_STORE_COLORS[(i<0?0:i)%CAL_STORE_COLORS.length]}
function calStoreName(id){return stores.find(s=>s.id===id)?.name||''}
function calStoreShort(id){const n=calStoreName(id);return n==='Port Elgin'?'PE':n==='Kincardine'?'KC':n.slice(0,2).toUpperCase()}
function calAddDays(d,n){const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
function calDow(d){return new Date(d+'T12:00:00Z').getUTCDay()}
function calWeekStart(d){return calAddDays(d,-calDow(d))}
function calStoreOk(id){return selectedStoreId==='ALL'||id===selectedStoreId}
/* v63: paydays shown on the calendars as a green box with 💲 */
function calIsPayday(d){return typeof PAY!=='undefined'&&!!PAY.isPayday&&PAY.isPayday(d)}
function calPayNum(d){return `<div class="cal-num">${Number(d.slice(8))}${calIsPayday(d)?' <span class="cal-pay" title="Payday">💲<span class="cal-pay-lbl"> Payday</span></span>':''}</div>`}
const CAL_PAYBAR='<div class="cal-paybar">💲 Payday</div>';
function calLocalDate(ts){return ts?dateISO(new Date(ts)):''}
// Does a calendar event happen on this date?
function calOccurs(ev,date){
 if(!ev||ev.active===false)return false;
 if(!ev.recurring)return ev.event_date===date;
 const days=Array.isArray(ev.recurring_days)?ev.recurring_days:[];if(!days.includes(calDow(date)))return false;
 const anchor=ev.starts_on||ev.event_date||calLocalDate(ev.created_at)||date;
 if(date<anchor)return false;if(ev.ends_on&&date>ev.ends_on)return false;
 const n=Math.max(1,Number(ev.repeat_weeks)||1);if(n===1)return true;
 const weeks=Math.round((new Date(calWeekStart(date)+'T12:00:00Z')-new Date(calWeekStart(anchor)+'T12:00:00Z'))/(7*86400000));
 return weeks%n===0;
}
function calTasksOn(date,storeId){
 return tasks.filter(t=>t.active!==false&&t.store_id===storeId&&t.source!=='calendar'&&(
  t.target_schedule_id?schedules.some(s=>s.id===t.target_schedule_id&&s.work_date===date):
  t.one_off_date?t.one_off_date===date:(Array.isArray(t.days_of_week)&&t.days_of_week.includes(calDow(date)))))}
// Everything shown for one date (filtered by the store selector and the type chips)
function calItems(date){
 const out=[],today=dateISO(),show=calState.show;
 for(const ev of events){if(!calStoreOk(ev.store_id)||!calOccurs(ev,date))continue;const type=CAL_TYPES[ev.event_type]&&!['task','received'].includes(ev.event_type)?ev.event_type:'other';if(!show[type])continue;
  const done=(window.calDone||[]).find(d=>d.event_id===ev.id&&d.occurrence_date===date);
  out.push({kind:'event',type,ev,store_id:ev.store_id,time:ev.event_time,title:ev.title,done,overdue:!done&&date<today&&type!=='other'&&(!ev.recurring||date>=calLocalDate(ev.created_at))})}
 if(show.task)for(const s of stores){if(!calStoreOk(s.id))continue;const list=calTasksOn(date,s.id);const asg=assignments.filter(a=>a.work_date===date&&a.task?.store_id===s.id);
  if(!list.length&&!asg.length)continue;const doneN=asg.filter(a=>a.status==='completed').length;
  out.push({kind:'tasks',type:'task',store_id:s.id,time:null,title:`${Math.max(list.length,asg.length)} staff task${Math.max(list.length,asg.length)===1?'':'s'}`,list,asg,doneN,overdue:date<today&&asg.some(a=>a.status==='pending'||a.status==='not_completed')})}
 if(show.received)for(const im of (window.calImports||[])){if(!calStoreOk(im.store_id)||calLocalDate(im.created_at)!==date)continue;
  out.push({kind:'import',type:'received',store_id:im.store_id,time:null,im,title:im.kind==='sales_mix'?'Sales report imported':`${im.kind==='lcbo'?'LCBO':'Beer Store'} delivery received${im.doc_ref?' · '+im.doc_ref:''}`,done:true})}
 return out.sort((a,b)=>String(a.time||'99').localeCompare(String(b.time||'99'))||a.type.localeCompare(b.type))
}
async function calLoadExtras(){
 const [y,m]=calState.month.split('-').map(Number);const from=calAddDays(`${calState.month}-01`,-14),to=calAddDays(new Date(Date.UTC(y,m,0)).toISOString().slice(0,10),42);
 const d=await client.from('calendar_event_done').select('*').gte('occurrence_date',from).lte('occurrence_date',to);window.calDone=d.error?[]:(d.data||[]);
 const im=await client.from('alcohol_imports').select('id,store_id,kind,doc_ref,created_at').gte('created_at',from).lte('created_at',to+'T23:59:59');window.calImports=im.error?[]:(im.data||[]);
}
function calChip(it,compact){const t=CAL_TYPES[it.type],c=calStoreColor(it.store_id);
 const state=it.done?'cal-done':it.overdue?'cal-overdue':'';
 return `<div class="cal-chip ${state}" style="border-left-color:${c}" title="${esc(calStoreName(it.store_id)+' · '+it.title)}">${t.icon} ${selectedStoreId==='ALL'?`<b style="color:${c}">${calStoreShort(it.store_id)}</b> `:''}${compact?'':(it.time?`<span class="cal-time">${timeShort(it.time)}</span> `:'')}${esc(it.title)}${it.done&&it.kind!=='import'?' ✓':''}</div>`}
async function renderCalendar(){
 const canEdit=isMgr();
 $('content').innerHTML=`<div class="page-title"><div><h1>Store Calendar</h1><div class="muted">Orders to send, deliveries, staff tasks and store events${selectedStoreId==='ALL'?' for both stores':' · '+esc(calStoreName(selectedStoreId))}.</div></div>${canEdit?'<button class="btn primary" onclick="calEventModal()">+ Add</button>':''}</div><div class="card"><div class="empty">Loading calendar…</div></div>`;
 await calLoadExtras();if(page!=='calendar')return;calDraw();
}
function calDraw(){
 const st=calState,[y,m]=st.month.split('-').map(Number),monthName=new Date(Date.UTC(y,m-1,1)).toLocaleString('en-CA',{month:'long',year:'numeric',timeZone:'UTC'});
 const legend=selectedStoreId==='ALL'?stores.map(s=>`<span class="cal-legend"><i style="background:${calStoreColor(s.id)}"></i>${esc(s.name)}</span>`).join(''):'';
 const chips=Object.entries(CAL_TYPES).map(([k,t])=>`<button class="cal-filter ${st.show[k]?'on':''}" onclick="calToggle('${k}')">${t.icon} ${t.label}</button>`).join('');
 const nav=st.view==='month'?`<div class="row" style="gap:6px;align-items:center"><button class="btn small" onclick="calMove(-1)">‹</button><b style="min-width:140px;text-align:center">${monthName}</b><button class="btn small" onclick="calMove(1)">›</button><button class="btn small" onclick="calToday()">Today</button></div>`:'<b>Next 3 weeks</b>';
 $('content').innerHTML=`<div class="page-title"><div><h1>Store Calendar</h1><div class="muted">Orders to send, deliveries, staff tasks and store events${selectedStoreId==='ALL'?' for both stores — use the store picker at the top to see one store':' · '+esc(calStoreName(selectedStoreId))}.</div></div>${profile.role==='owner'?'<button class="btn primary" onclick="calEventModal()">+ Add</button>':''}</div>
 <div class="card"><div class="row between" style="flex-wrap:wrap;gap:10px">${nav}<div class="row" style="gap:6px">${legend}<button class="btn small ${st.view==='month'?'primary':''}" onclick="calView('month')">Month</button><button class="btn small ${st.view==='agenda'?'primary':''}" onclick="calView('agenda')">List</button></div></div>
 <div class="cal-filters">${chips}</div>${st.view==='month'?calMonthHtml(y,m):calAgendaHtml()}
 <div class="smalltext" style="margin-top:10px">Tap a day to see everything on it, tick orders and deliveries off as done, or add something. <span class="cal-chip cal-overdue" style="display:inline-block">red</span> = past and not done.</div></div>`;
}
function calMonthHtml(y,m){
 const first=`${calState.month}-01`,start=calWeekStart(first),today=dateISO();let cells='';
 const lastDay=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10),end=calAddDays(calWeekStart(lastDay),6);
 for(let d=start;d<=end;d=calAddDays(d,1)){const items=calItems(d),inMonth=d.slice(0,7)===calState.month;
  cells+=`<div class="cal-cell ${inMonth?'':'cal-out'} ${d===today?'cal-today':''} ${calIsPayday(d)?'cal-payday':''}" onclick="calDayModal('${d}')">${calPayNum(d)}${items.slice(0,3).map(i=>calChip(i,true)).join('')}${items.length>3?`<div class="cal-more">+${items.length-3} more</div>`:''}</div>`}
 return `<div class="cal-grid">${CAL_DOW.map(d=>`<div class="cal-head">${d}</div>`).join('')}${cells}</div>`}
function calAgendaHtml(){
 const today=dateISO();let html='';
 const overdue=[];for(let d=calAddDays(today,-14);d<today;d=calAddDays(d,1))for(const it of calItems(d))if(it.overdue&&it.kind==='event')overdue.push([d,it]);
 if(overdue.length)html+=`<div class="cal-day"><div class="cal-day-title" style="color:var(--bad)">⚠ Not done yet</div>${overdue.map(([d,it])=>`<div onclick="calDayModal('${d}')" style="cursor:pointer">${calChip({...it,title:`${it.title} (${calFmt(d)})`})}</div>`).join('')}</div>`;
 for(let i=0;i<21;i++){const d=calAddDays(today,i),items=calItems(d),pay=calIsPayday(d);if(!items.length&&!pay&&i>0)continue;
  html+=`<div class="cal-day" onclick="calDayModal('${d}')"><div class="cal-day-title">${i===0?'Today · ':i===1?'Tomorrow · ':''}${calFmt(d)}</div>${pay?CAL_PAYBAR:''}${items.length||pay?items.map(it=>calChip(it)).join(''):'<div class="smalltext">Nothing scheduled</div>'}</div>`}
 return `<div class="cal-agenda">${html}</div>`}
function calFmt(d){return new Date(d+'T12:00:00Z').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})}
function calMove(n){let [y,m]=calState.month.split('-').map(Number);m+=n;if(m<1){m=12;y--}if(m>12){m=1;y++}calState.month=`${y}-${String(m).padStart(2,'0')}`;calSave();renderCalendar()}
function calToday(){calState.month=dateISO().slice(0,7);calSave();renderCalendar()}
function calView(v){calState.view=v;calSave();if(v==='agenda'&&calState.month!==dateISO().slice(0,7)){calState.month=dateISO().slice(0,7);return renderCalendar()}calDraw()}
function calToggle(k){calState.show[k]=!calState.show[k];calSave();calDraw()}
function calDayModal(date){
 const items=calItems(date);const owner=isMgr();
 const byStore=stores.filter(s=>calStoreOk(s.id)).map(s=>[s,items.filter(i=>i.store_id===s.id)]);
 modal(`<h2>${calFmt(date)}</h2>${calIsPayday(date)?CAL_PAYBAR:''}${byStore.map(([s,list])=>`<div class="cal-store-block" style="border-left-color:${calStoreColor(s.id)}"><div class="section-title" style="margin:0 0 6px">${esc(s.name)}</div>
  ${list.length?list.map(it=>calDetail(it,date,owner)).join(''):'<div class="smalltext">Nothing scheduled.</div>'}</div>`).join('')}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button>${owner?`<button class="btn primary" onclick="calEventModal(null,'${date}')">+ Add on this day</button>`:''}</div>`)}
function calDetail(it,date,owner){const t=CAL_TYPES[it.type];
 if(it.kind==='event'){const ev=it.ev;const rep=ev.recurring?`Repeats ${Number(ev.repeat_weeks)>1?`every ${ev.repeat_weeks} weeks`:'weekly'} on ${(ev.recurring_days||[]).map(d=>CAL_DOW[d]).join(', ')}`:'One time';
  return `<div class="task ${it.overdue?'cal-overdue-row':''}"><div class="task-main"><b>${t.icon} ${esc(ev.title)}</b>${it.done?(it.done.note==='Skipped'?' <span class="badge">Skipped</span>':' <span class="badge good">Done</span>'):it.overdue?' <span class="badge bad">Not done</span>':''}
   <div class="task-meta">${t.label}${ev.supplier?' · '+esc(ev.supplier):''}${ev.event_time?' · '+timeShort(ev.event_time):''} · ${rep}${ev.staff_task!==false&&ev.assignment_rule&&ev.assignment_rule!=='none'?` · staff task: ${esc({next:'next employee working',first:'first shift',last:'last shift',shift:ev.assignment_shift||'shift'}[ev.assignment_rule]||ev.assignment_rule)}`:''}</div>
   ${ev.description?`<div class="smalltext">${esc(ev.description)}</div>`:''}${it.done?`<div class="smalltext">${it.done.note==='Skipped'?'Skipped':'Done'} ${esc(calLocalDate(it.done.done_at))}${it.done.note?' · '+esc(it.done.note):''}</div>`:''}</div>
   <div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${it.done?`<button class="btn small" onclick="calUndo('${ev.id}','${date}')">Undo</button>`:`<button class="btn small primary" onclick="calMarkDone('${ev.id}','${date}')">✓ ${ev.event_type==='order'?'Sent':ev.event_type==='delivery'?'Received':'Done'}</button>${ev.event_type==='order'?`<button class="btn small" onclick="calSkip('${ev.id}','${date}')">Skip</button>`:''}`}
   ${owner?`<button class="btn small" onclick="calEventModal('${ev.id}')">Edit</button><button class="btn small danger" onclick="calDelete('${ev.id}')">Delete</button>`:''}</div></div>`}
 if(it.kind==='tasks'){const names=it.asg.length?it.asg.map(a=>`${a.status==='completed'?'✅':a.status==='not_completed'?'❌':'⬜'} ${esc(a.task?.name||'Task')} <span class="smalltext">· ${esc(a.employee?.full_name||'')}</span>`):it.list.map(x=>`⬜ ${esc(x.name)} <span class="smalltext">· ${esc(x.shift_name||'All')} shift</span>`);
  return `<div class="task"><div class="task-main"><b>✓ ${esc(it.title)}</b>${it.asg.length?` <span class="badge ${it.doneN===it.asg.length?'good':it.overdue?'bad':'warn'}">${it.doneN}/${it.asg.length} done</span>`:' <span class="smalltext">(assigned when the schedule is uploaded)</span>'}<div class="smalltext" style="margin-top:4px;line-height:1.7">${names.join('<br>')}</div></div></div>`}
 return `<div class="task"><div class="task-main"><b>${t.icon} ${esc(it.title)}</b><div class="task-meta">Recorded in Alcohol ${esc(calLocalDate(it.im.created_at))}</div></div></div>`}
async function calMarkDone(id,date){const ev=events.find(e=>e.id===id);const note=ev?.event_type==='order'?prompt('Order sent. Add a note? (optional — e.g. order number or cases)',''):'';if(note===null)return;
 const {error}=await client.from('calendar_event_done').upsert({event_id:id,occurrence_date:date,store_id:ev.store_id,note:note||null},{onConflict:'event_id,occurrence_date'});
 if(error)return toast(error.message);toast('Marked done');await calLoadExtras();calDraw();calDayModal(date)}
async function calUndo(id,date){const {error}=await client.from('calendar_event_done').delete().eq('event_id',id).eq('occurrence_date',date);if(error)return toast(error.message);await calLoadExtras();calDraw();calDayModal(date)}
async function calDelete(id){const ev=events.find(e=>e.id===id);if(!confirm(`Delete "${ev?.title}"${ev?.recurring?' and all its repeats':''} for ${calStoreName(ev?.store_id)}?`))return;
 const {error}=await client.from('calendar_events').update({active:false}).eq('id',id);if(error)return toast(error.message);closeModal();await refresh();toast('Event deleted')}
function calEventModal(id,date){
 if(!isMgr())return;
 const ev=id?events.find(e=>e.id===id):null;const d=ev?.starts_on||ev?.event_date||date||dateISO();
 const storesSel=ev?[ev.store_id]:(selectedStoreId==='ALL'?stores.map(s=>s.id):[selectedStoreId]);
 const type=ev?.event_type&&CAL_TYPES[ev.event_type]?ev.event_type:'order';const rep=ev?(ev.recurring?String(ev.repeat_weeks||1):'0'):'0';
 const days=ev?.recurring?ev.recurring_days||[]:[calDow(d)];
 modal(`<h2>${ev?'Edit calendar item':'New calendar item'}</h2>
 <div class="field"><label>What is it?</label><div class="row" style="gap:6px;flex-wrap:wrap">${['order','delivery','inventory','maintenance','other'].map(k=>`<button type="button" class="btn small cal-type ${k===type?'primary':''}" data-type="${k}" onclick="calPickType('${k}')">${CAL_TYPES[k].icon} ${CAL_TYPES[k].label}</button>`).join('')}</div></div>
 <div class="form-grid"><div class="field" id="evSupWrap"><label>Supplier</label><select id="evSup" onchange="calAutoTitle()"><option value="">—</option>${CAL_SUPPLIERS.map(s=>`<option ${ev?.supplier===s?'selected':''}>${s}</option>`).join('')}${ev?.supplier&&!CAL_SUPPLIERS.includes(ev.supplier)?`<option selected>${esc(ev.supplier)}</option>`:''}</select></div>
 <div class="field"><label>Name</label><input id="evTitle" value="${esc(ev?.title||'')}" placeholder="e.g. Beer Store order" oninput="this.dataset.touched=1"></div></div>
 <div class="field"><label>Store${ev?'':'s'}</label><div class="row" style="gap:14px;flex-wrap:wrap">${stores.map(s=>`<label class="row" style="gap:6px;font-weight:600"><input type="checkbox" class="evStore" value="${s.id}" ${storesSel.includes(s.id)?'checked':''} ${ev?'disabled':''} style="width:auto"><span style="color:${calStoreColor(s.id)}">●</span> ${esc(s.name)}</label>`).join('')}</div></div>
 <div class="form-grid"><div class="field"><label id="evDateLbl">Date</label><input id="evDate" type="date" value="${d}" onchange="calDateChanged()" oninput="calDateChanged()"></div><div class="field"><label>Time (optional)</label><input id="evTime" type="time" value="${ev?.event_time?ev.event_time.slice(0,5):''}"></div>
 <div class="field"><label>Repeat</label><select id="evRepeat" onchange="calRepeatChanged()"><option value="0" ${rep==='0'?'selected':''}>Does not repeat</option><option value="1" ${rep==='1'?'selected':''}>Every week</option><option value="2" ${rep==='2'?'selected':''}>Every 2 weeks</option><option value="3" ${rep==='3'?'selected':''}>Every 3 weeks</option><option value="4" ${rep==='4'?'selected':''}>Every 4 weeks</option></select></div>
 <div class="field" id="evEndWrap"><label>Ends (optional)</label><input id="evEnd" type="date" value="${ev?.ends_on||''}"></div></div>
 <div class="field" id="evDaysWrap"><label>On these days</label><div class="row" style="gap:6px;flex-wrap:wrap">${CAL_DOW.map((n,i)=>`<label class="cal-daypick"><input type="checkbox" class="evDay" value="${i}" ${days.includes(i)?'checked':''}> ${n}</label>`).join('')}</div></div>
 <div class="field"><label>Notes (optional)</label><input id="evDesc" value="${esc(ev?.description||'')}" placeholder="e.g. order by 2 pm, rep's phone number"></div>
 <div class="field"><label>Staff task</label><select id="evRule" onchange="$('evShiftWrap').style.display=this.value==='shift'?'':'none'"><option value="none">No staff task (just for me)</option><option value="next">Give it to the first person working</option><option value="first">First shift</option><option value="last">Last shift</option><option value="shift">A specific shift</option></select></div>
 <div class="form-grid"><div class="field" id="evShiftWrap" style="display:none"><label>Shift</label><select id="evShift"><option>Morning</option><option>Floater</option><option>Night</option></select></div>
 <div class="field"><label><input id="evPhoto" type="checkbox" ${ev?.photo_required?'checked':''} style="width:auto"> Staff must add a photo</label></div></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="calSaveEvent(${ev?`'${ev.id}'`:'null'})">${ev?'Save changes':'Add to calendar'}</button></div>`);
 window._calType=type;$('evRule').value=ev?(ev.staff_task===false?'none':ev.assignment_rule||'next'):(type==='delivery'?'next':'none');if(ev?.assignment_shift)$('evShift').value=ev.assignment_shift;$('evShiftWrap').style.display=$('evRule').value==='shift'?'':'none';
 if(ev)$('evTitle').dataset.touched=1;calRepeatChanged();calPickType(type,true);
}
function calPickType(k,keepRule){window._calType=k;document.querySelectorAll('.cal-type').forEach(b=>b.classList.toggle('primary',b.dataset.type===k));
 $('evSupWrap').style.display=['order','delivery'].includes(k)?'':'none';if(!keepRule)$('evRule').value=k==='delivery'?'next':k==='inventory'?'next':'none';$('evShiftWrap').style.display=$('evRule').value==='shift'?'':'none';calAutoTitle()}
function calAutoTitle(){const el=$('evTitle');if(!el||el.dataset.touched)return;const k=window._calType,s=$('evSup')?.value;
 el.value=k==='order'?`${s?s+' ':''}order`:k==='delivery'?`${s?s+' ':''}delivery`:k==='inventory'?'Inventory count':''}
function calRepeatChanged(){const r=$('evRepeat').value!=='0';if(r&&document.querySelectorAll('.evDay:checked').length<=1&&$('evDate').value){const dow=calDow($('evDate').value);document.querySelectorAll('.evDay').forEach(c=>c.checked=Number(c.value)===dow)}$('evDaysWrap').style.display=r?'':'none';$('evEndWrap').style.display=r?'':'none';$('evDateLbl').textContent=r?'Starting':'Date'}
function calDateChanged(){if($('evRepeat').value==='0'||document.querySelectorAll('.evDay:checked').length>1)return;const dow=calDow($('evDate').value);document.querySelectorAll('.evDay').forEach(c=>c.checked=Number(c.value)===dow)}
async function calSaveEvent(id){
 const title=$('evTitle').value.trim(),date=$('evDate').value,rep=Number($('evRepeat').value),days=[...document.querySelectorAll('.evDay:checked')].map(c=>Number(c.value));
 const storeIds=[...document.querySelectorAll('.evStore:checked')].map(c=>c.value);
 if(!title)return toast('Give it a name');if(!date)return toast('Choose a date');if(!id&&!storeIds.length)return toast('Choose at least one store');if(rep&&!days.length)return toast('Pick the day(s) it repeats on');
 const k=window._calType||'other';
 const row={title,event_type:k,supplier:['order','delivery'].includes(k)?($('evSup').value||null):null,description:$('evDesc').value.trim()||null,event_time:$('evTime').value||null,
  recurring:rep>0,repeat_weeks:rep||1,recurring_days:rep?days:[],event_date:rep?null:date,starts_on:rep?date:null,ends_on:rep?($('evEnd').value||null):null,
  assignment_rule:$('evRule').value==='none'?'next':$('evRule').value,staff_task:$('evRule').value!=='none',assignment_shift:$('evRule').value==='shift'?$('evShift').value:null,photo_required:$('evPhoto').checked,active:true};
 let error;
 if(id)({error}=await client.from('calendar_events').update(row).eq('id',id));
 else{const group=storeIds.length>1?crypto.randomUUID():null;({error}=await client.from('calendar_events').insert(storeIds.map(s=>({...row,store_id:s,group_id:group}))))}
 if(error)return toast(error.message);closeModal();await refresh();toast(id?'Saved':`Added${storeIds.length>1?' for '+storeIds.length+' stores':''}`)}
// Back-compat names used elsewhere in the app
function openEventModal(){calEventModal()}
async function deleteEvent(id){return calDelete(id)}
// Staff tasks created from calendar events when a schedule is uploaded: now understands every-N-weeks and "no staff task".
async function generateCalendarTasksForDate(date){
 // v44zn: a week marked "Skipped" (e.g. no LCBO delivery on Christmas Day) makes no staff task that day.
 let skip=new Set();try{const {data}=await client.from('calendar_event_done').select('event_id').eq('occurrence_date',date).eq('note','Skipped');skip=new Set((data||[]).map(x=>x.event_id))}catch(e){}
 for(const ev of events.filter(e=>calOccurs(e,date)&&e.staff_task!==false&&e.assignment_rule!=='none'&&!skip.has(e.id))){const sh=schedules.filter(s=>s.work_date===date&&s.store_id===ev.store_id);let emp=null;
 if(ev.assignment_rule==='last')emp=[...sh].sort((a,b)=>b.end_time.localeCompare(a.end_time))[0]?.employee_id;else if(ev.assignment_rule==='shift')emp=sh.find(s=>s.shift_name===ev.assignment_shift)?.employee_id;else emp=[...sh].sort((a,b)=>a.start_time.localeCompare(b.start_time))[0]?.employee_id;
 if(!emp)continue;let task=tasks.find(t=>t.calendar_event_id===ev.id);
 if(!task){const ins=await client.from('tasks').insert({store_id:ev.store_id,name:ev.title,shift_name:ev.assignment_shift||'All',due_time:ev.event_time,photo_required:ev.photo_required,active:true,source:'calendar',calendar_event_id:ev.id,days_of_week:[]}).select().single();task=ins.data;if(task)tasks.push(task)}
 if(task)await client.from('task_assignments').upsert({task_id:task.id,employee_id:emp,work_date:date,status:'pending'},{onConflict:'task_id,employee_id,work_date',ignoreDuplicates:true})}}

// ---------------------------------------------------------------- Orders: "Skip this week"
async function calSkip(id,date){const ev=events.find(e=>e.id===id);const {error}=await client.from('calendar_event_done').upsert({event_id:id,occurrence_date:date,store_id:ev.store_id,note:'Skipped'},{onConflict:'event_id,occurrence_date'});
 if(error)return toast(error.message);toast('Marked as skipped');await calLoadExtras();if(page==='calendar'){calDraw();calDayModal(date)}else{closeModal();fillDashToday()}}
window.calSkip=calSkip;

// ---------------------------------------------------------------- Dashboard "Today" card (+ weekly Bulloch report reminder)
const _calOrigDash=window.renderDashboard;
if(typeof _calOrigDash==='function')window.renderDashboard=function(...a){const r=_calOrigDash.apply(this,a);Promise.resolve(r).then(()=>{if(page==='dashboard')fillDashToday()}).catch(()=>{});return r};
async function dashLoadWindow(){const today=dateISO(),from=calAddDays(today,-14),to=calAddDays(today,2);
 const d=await client.from('calendar_event_done').select('*').gte('occurrence_date',from).lte('occurrence_date',to);
 if(!d.error){const keep=(window.calDone||[]).filter(x=>x.occurrence_date<from||x.occurrence_date>to);window.calDone=keep.concat(d.data||[])}}
async function salesReminders(){if(profile.role!=='owner')return [];const out=[],today=dateISO();
 const {data:imps}=await client.from('alcohol_imports').select('store_id,period_end,affects_stock,kind').eq('kind','sales_mix').eq('affects_stock',true).order('period_end',{ascending:false});
 for(const s of stores){if(!calStoreOk(s.id))continue;let start=null;const last=(imps||[]).find(i=>i.store_id===s.id);
  if(last)start=calAddDays(last.period_end,1);
  else{const {data:c}=await client.from('alcohol_stock_events').select('created_at').eq('store_id',s.id).eq('event_type','opening').order('created_at').limit(1);if(c?.length)start=calAddDays(calLocalDate(c[0].created_at),1)}
  if(!start)continue;const days=Math.round((new Date(today+'T12:00:00Z')-new Date(start+'T12:00:00Z'))/86400000);
  if(days>=7)out.push({store:s,start,end:calAddDays(today,-1),days,overdue:days>=10})}
 return out}
async function fillDashToday(){
 if(page!=='dashboard')return;let el=$('dashTodayCard');if(!isMgr()){el?.remove();return}
 if(!el){const host=$('dashCostCard')||document.querySelector('.home-tiles');if(!host)return;el=document.createElement('div');el.id='dashTodayCard';host.parentNode.insertBefore(el,host)}
 try{await dashLoadWindow();const today=dateISO(),tomorrow=calAddDays(today,1);
  const evs=d=>calItems(d).filter(i=>i.kind==='event');
  const missed=new Map();for(let d=calAddDays(today,-14);d<today;d=calAddDays(d,1))for(const it of evs(d))if(it.overdue){const m=missed.get(it.ev.id);missed.set(it.ev.id,{d,it,n:(m?.n||0)+1})}
  const overdue=[...missed.values()].map(m=>[m.d,m.it,m.n]);
  const tod=evs(today).map(it=>[today,it]),tom=evs(tomorrow).map(it=>[tomorrow,it]);const rem=await salesReminders();
  if(!overdue.length&&!tod.length&&!tom.length&&!rem.length){el.innerHTML='';return}
  const owner=isMgr();
  const row=([d,it],when)=>{const ev=it.ev,t=CAL_TYPES[it.type],c=calStoreColor(it.store_id);const skipped=it.done&&it.done.note==='Skipped';
   return `<div class="task" style="border-left:4px solid ${c}"><div class="task-main"><b>${t.icon} ${esc(ev.title)}</b>${selectedStoreId==='ALL'||owner?` <span class="smalltext" style="color:${c};font-weight:700">${esc(calStoreName(it.store_id))}</span>`:''}
    ${it.done?` <span class="badge ${skipped?'':'good'}">${skipped?'Skipped':'Done'}</span>`:it.overdue?' <span class="badge bad">Not done</span>':''}
    <div class="task-meta">${when}${ev.event_time?' · '+timeShort(ev.event_time):''}${ev.description?' · '+esc(ev.description):''}</div></div>
    ${it.done?'':`<div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${owner&&ev.event_type==='order'&&ev.supplier?`<button class="btn small" onclick="dashBuildOrder('${ev.store_id}','${esc(ev.supplier)}')">Build order</button>`:''}<button class="btn small primary" onclick="dashDone('${ev.id}','${d}')">✓ ${ev.event_type==='order'?'Sent':ev.event_type==='delivery'?'Received':'Done'}</button>${ev.event_type==='order'?`<button class="btn small" onclick="calSkip('${ev.id}','${d}')">Skip</button>`:''}</div>`}</div>`};
  el.innerHTML=`<div class="card" style="margin-top:18px"><div class="row between"><div class="section-title" style="margin:0">📅 Today</div><button class="btn small" onclick="go('calendar')">Calendar</button></div>
   ${rem.map(r=>`<div class="task" style="border-left:4px solid ${calStoreColor(r.store.id)}"><div class="task-main"><b>📄 Bulloch sales report due — ${esc(r.store.name)}</b> ${r.overdue?'<span class="badge bad">'+r.days+' days</span>':''}<div class="task-meta">Run the Sales Mix from <b>${calFmt(r.start)}</b> to <b>${calFmt(r.end)}</b> and import it so stock stays right.</div></div><div><button class="btn small primary" onclick="dashSalesImport('${r.store.id}')">Import</button></div></div>`).join('')}
   ${overdue.map(x=>row(x,'⚠ '+calFmt(x[0])+(x[2]>1?` (and ${x[2]-1} earlier)`:''))).join('')}${tod.map(x=>row(x,'Today')).join('')}${tom.length?`<div class="smalltext" style="margin:10px 0 2px;font-weight:700">Tomorrow</div>${tom.map(x=>row(x,'Tomorrow')).join('')}`:''}
   ${!overdue.length&&!tod.length&&!rem.length?'<div class="smalltext">Nothing due today.</div>':''}</div>`;
 }catch(e){console.warn('today card',e);el.innerHTML=''}}
async function dashDone(id,date){const ev=events.find(e=>e.id===id);const note=ev?.event_type==='order'?prompt('Order sent. Add a note? (optional — e.g. order number or cases)',''):'';if(note===null)return;
 const {error}=await client.from('calendar_event_done').upsert({event_id:id,occurrence_date:date,store_id:ev.store_id,note:note||null},{onConflict:'event_id,occurrence_date'});if(error)return toast(error.message);toast('Marked done');fillDashToday()}
async function dashSwitchStore(id){if(isMgr()&&selectedStoreId!==id){selectedStoreId=id;const s=$('storeSelect');if(s)s.value=id;await refresh()}}
async function dashBuildOrder(storeId,supplier){const sup=/lcbo/i.test(supplier)?'lcbo':/beer/i.test(supplier)?'beer_store':null;await dashSwitchStore(storeId);go('alcohol');
 for(let i=0;i<60&&!(typeof ALC!=='undefined'&&ALC.loadedFor===storeId);i++)await new Promise(r=>setTimeout(r,200));
 window.alcOrd={sup};alcExportOrder()}
async function dashSalesImport(storeId){await dashSwitchStore(storeId);go('alcohol');for(let i=0;i<60&&!(typeof ALC!=='undefined'&&ALC.loadedFor===storeId);i++)await new Promise(r=>setTimeout(r,200));alcSalesImportStart()}
Object.assign(window,{fillDashToday,dashDone,dashBuildOrder,dashSalesImport});
