/* StoreOps v44zh – schedule re-upload replaces changed shifts.
   Before: each shift was matched on person + date + start + end, so a changed time was ADDED next to the old shift
   (Catherine, Kincardine, Fri Dec 4 2026: 5:45am-2pm kept and 10:30am-7pm added) and shifts taken out of the file stayed.
   Now: for every person listed in the uploaded file, that file is the schedule for its week. A preview lists what is
   added, changed and removed before anything is saved. Left alone (and listed): days in a pay period already sent,
   weeks whose final schedule was uploaded for payroll, and days where staff fixed handover times. */
const schFmt=t=>{const [h,m]=String(t).slice(0,5).split(':').map(Number);const ap=h>=12?'pm':'am',h12=h%12||12;return `${h12}${m?':'+String(m).padStart(2,'0'):''}${ap}`};
const schRange=(s,e)=>`${schFmt(s)}–${schFmt(e)}`;
const schDay=d=>new Date(d+'T12:00:00').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric',...(d.slice(0,4)===dateISO().slice(0,4)?{}:{year:'numeric'})});

/* Typing "Jan 1" in December makes Excel save this year's January, so the shifts landed 12 months back (21 Dec 2026).
   Weeks start on Friday, and the same date a year apart is never the same weekday: a week start that isn't a Friday, but is
   one in the next or previous year and close to today, has the wrong year. Returns {week, typed, fixed, bad}. */
function schWeekStart(serial){const typed=excelSerialToDate(serial),fri=d=>d.getUTCDay()===5;
 if(fri(typed))return {week:typed,typed,fixed:false,bad:false};
 const now=new Date(dateISO()+'T00:00:00Z').getTime();
 for(const n of [1,-1]){const d=new Date(Date.UTC(typed.getUTCFullYear()+n,typed.getUTCMonth(),typed.getUTCDate()));
  if(fri(d)&&Math.abs(d.getTime()-now)<=120*86400000)return {week:d,typed,fixed:true,bad:false}}
 return {week:typed,typed,fixed:false,bad:true}}
const schLong=d=>new Date(toISODate(d)+'T12:00:00').toLocaleDateString('en-CA',{weekday:'long',year:'numeric',month:'long',day:'numeric'});
const schYearNote=w=>`The file says the week starts ${schLong(w.typed)}. Weeks start on a Friday, so this was read as ${schLong(w.week)}.`;

async function importSchedule(){
 if(selectedStoreId==='ALL')return toast('Select one store before importing.');
 const f=$('scheduleFile').files[0];if(!f)return toast('Choose a schedule workbook first.');
 let wb;try{wb=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:false})}catch(e){return toast('Could not read that file as a schedule workbook.')}
 const grids=findScheduleGrids(wb);if(!grids.length)return toast('No "Weekly Work Schedule" grid found in that file.');
 const weeks=grids.map(g=>schWeekStart(g.weekStartSerial)),badWeek=weeks.find(w=>w.bad);
 if(badWeek){alert(`Nothing was uploaded. The file says the week starts ${schLong(badWeek.typed)}, but schedule weeks start on a Friday.\n\nFix the "Week Start" date in the workbook (check the year too), save it and upload again.`);return}
 const yearNotes=[...new Set(weeks.filter(w=>w.fixed).map(schYearNote))];
 const sid=selectedStoreId,emps=employees.filter(e=>e.store_id===sid&&e.active);
 // 1. What the file says. A person's row is the truth for all 7 days of its week (blank / x = day off).
 const want=new Map(),covered=new Map(),errors=[],conflicts=[],unreadable=[];let minD=null,maxD=null;
 for(const [gi,grid] of grids.entries()){const week=weeks[gi].week;
  for(const {name,row} of grid.employeeRows){const emp=emps.find(e=>e.full_name.toLowerCase()===name.toLowerCase());
   for(let di=0;di<7;di++){const c=grid.dayColIdx[SCHEDULE_DAY_COLS[di]];const date=toISODate(new Date(week.getTime()+di*86400000));
    if(!minD||date<minD)minD=date;if(!maxD||date>maxD)maxD=date;
    const raw=c===undefined?null:row[c];const parsed=parseShiftText(raw);
    if(!parsed){if(emp&&raw!=null&&String(raw).trim()&&!/^x$/i.test(String(raw).trim()))unreadable.push(`${name} ${schDay(date)}: "${String(raw).trim()}"`);
     if(emp&&!(raw!=null&&String(raw).trim()&&!/^x$/i.test(String(raw).trim())))covered.set(emp.id+'|'+date,{emp,date});
     continue}
    if(!emp){errors.push(`${name} ${date} ${parsed.label} — no matching active employee at this store`);continue}
    const issue=scheduleAvailabilityConflict(emp.id,date,parsed.start,parsed.end);if(issue)conflicts.push(`${name} ${date} ${parsed.label}: ${issue}`);
    const k=emp.id+'|'+date;covered.set(k,{emp,date});(want.get(k)||want.set(k,[]).get(k)).push(parsed)}}}
 if(conflicts.length){alert('Schedule upload paused. Resolve these time-off or availability conflicts first:\n'+conflicts.slice(0,30).join('\n')+(conflicts.length>30?`\n…and ${conflicts.length-30} more`:''));return}
 if(!minD)return toast('No shifts found in that file.');
 // 2. What is saved now, and which days are locked.
 const [ex,pp,fw,ch]=await Promise.all([
  client.from('schedules').select('id,employee_id,work_date,start_time,end_time,shift_name').eq('store_id',sid).gte('work_date',minD).lte('work_date',maxD),
  client.from('payroll_periods').select('period_start,submitted_at'),
  client.from('payroll_final_weeks').select('store_id,week_start').eq('store_id',sid),
  client.from('schedule_changes').select('schedule_id,work_date,employee_id,undone_at').eq('store_id',sid).gte('work_date',minD).lte('work_date',maxD)]);
 if(ex.error)return toast(ex.error.message);
 const addDays=(d,n)=>toISODate(new Date(new Date(d+'T00:00:00Z').getTime()+n*86400000));
 const lockReason=date=>{if((pp.data||[]).some(p=>p.submitted_at&&date>=p.period_start&&date<=addDays(p.period_start,13)))return 'payroll for that day was already sent';
  if((fw.data||[]).some(w=>date>=w.week_start&&date<=addDays(w.week_start,6)))return "that week's final schedule was uploaded for payroll";return null};
 const fixed=new Set((ch.data||[]).filter(c=>!c.undone_at).map(c=>c.employee_id+'|'+c.work_date));
 const have=new Map();(ex.data||[]).forEach(r=>{const k=r.employee_id+'|'+r.work_date;(have.get(k)||have.set(k,[]).get(k)).push(r)});
 // 3. Differences per person-day.
 const plan={adds:[],removes:[],lines:[],skipped:[],sid};const same=(r,p)=>String(r.start_time).slice(0,5)===p.start&&String(r.end_time).slice(0,5)===p.end;
 for(const [k,{emp,date}] of covered){const w=want.get(k)||[],h=have.get(k)||[];
  const adds=w.filter(p=>!h.some(r=>same(r,p))),rems=h.filter(r=>!w.some(p=>same(r,p)));if(!adds.length&&!rems.length)continue;
  const desc=`${emp.full_name} · ${schDay(date)}: `+(rems.length&&adds.length?`${rems.map(r=>schRange(r.start_time,r.end_time)).join(', ')} → ${adds.map(p=>schRange(p.start,p.end)).join(', ')}`:adds.length?`add ${adds.map(p=>schRange(p.start,p.end)).join(', ')}`:`remove ${rems.map(r=>schRange(r.start_time,r.end_time)).join(', ')} (day off in the file)`);
  const lock=lockReason(date);if(lock){plan.skipped.push(`${desc} — not changed: ${lock}`);continue}
  if(fixed.has(k)&&rems.length){plan.skipped.push(`${desc} — not changed: staff fixed the times that day (undo it under ⏱ Time changes by staff first)`);continue}
  plan.lines.push({desc,kind:rems.length&&adds.length?'change':adds.length?'add':'remove'});
  adds.forEach(p=>plan.adds.push({emp,date,p}));rems.forEach(r=>plan.removes.push(r))}
 plan.errors=errors;plan.unreadable=unreadable;plan.firstDate=minD;window._schPlan=plan;
 const ul=a=>`<ul style="margin:4px 0 10px 18px;padding:0">${a.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`;
 const icon={change:'✏️',add:'➕',remove:'➖'};
 modal(`<h2>Schedule upload — check the changes</h2>
  ${yearNotes.map(n=>`<div class="notice" data-sch-year>📅 ${esc(n)}</div>`).join('')}
  ${plan.lines.length?`<div class="smalltext">The file replaces the schedule for each person in it, for ${esc(schDay(minD))} – ${esc(schDay(maxD))}.</div><ul id="schPlan" style="margin:8px 0 10px 18px;padding:0;list-style:none">${plan.lines.map(l=>`<li data-kind="${l.kind}">${icon[l.kind]} ${esc(l.desc)}</li>`).join('')}</ul>`:'<div class="notice">Nothing to change — the saved schedule already matches this file.</div>'}
  ${plan.skipped.length?`<div class="pw-unclear" style="background:#fff7e6;border:1px solid #f5d08a;border-radius:10px;padding:8px 10px;font-size:13px"><b>Left as is</b>${ul(plan.skipped)}</div>`:''}
  ${unreadable.length?`<div class="smalltext"><b>Couldn't read these cells</b> (nothing changed for them):${ul(unreadable)}</div>`:''}
  ${errors.length?`<div class="smalltext"><b>Not imported</b>${ul(errors)}</div>`:''}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>${plan.lines.length?`<button class="btn primary" id="schApply" onclick="applySchedulePlan()">Save ${plan.lines.length} change${plan.lines.length===1?'':'s'}</button>`:''}</div>`)}

async function applySchedulePlan(){const plan=window._schPlan;if(!plan)return;const btn=$('schApply');if(btn){btn.disabled=true;btn.textContent='Saving…'}
 const sid=plan.sid,rules=tasks.filter(t=>t.store_id===sid),errs=[...plan.errors];let added=0,removed=0,uncategorized=0;const newIds=new Map();
 for(const {emp,date,p} of plan.adds){const category=categorizeShift(p.start);if(!category)uncategorized++;const shiftName=category||p.label;
  const {data,error}=await client.from('schedules').upsert({store_id:sid,employee_id:emp.id,work_date:date,shift_name:shiftName,start_time:p.start,end_time:p.end},{onConflict:'employee_id,work_date,start_time,end_time'}).select('id').single();
  if(error){errs.push(`${emp.full_name} ${date} ${p.label} — ${error.message}`);continue}added++;newIds.set(emp.id+'|'+date,data?.id);
  for(const tr of rules.filter(t=>!t.target_schedule_id&&(t.one_off_date?t.one_off_date===date:(!Array.isArray(t.days_of_week)||t.days_of_week.includes(new Date(date+'T12:00:00').getDay())))&&(t.shift_name.toLowerCase()==='all'||t.shift_name.toLowerCase()===shiftName.toLowerCase())))
   await client.from('task_assignments').upsert({task_id:tr.id,employee_id:emp.id,work_date:date,status:'pending'},{onConflict:'task_id,employee_id,work_date',ignoreDuplicates:true});
  await generateCalendarTasksForDate(date)}
 if(plan.removes.length){const ids=plan.removes.map(r=>r.id);
  // A one-off task aimed at a removed shift moves to that person's new shift that day; if there is none, the shift is kept.
  const {data:tied}=await client.from('tasks').select('id,target_schedule_id').in('target_schedule_id',ids);const keep=new Set();
  for(const t of tied||[]){const r=plan.removes.find(x=>x.id===t.target_schedule_id),nid=newIds.get(r.employee_id+'|'+r.work_date);
   if(nid){const {error}=await client.from('tasks').update({target_schedule_id:nid}).eq('id',t.id);if(error)keep.add(r.id)}else keep.add(r.id)}
  for(const r of plan.removes){if(keep.has(r.id)){errs.push(`${schDay(r.work_date)} ${schRange(r.start_time,r.end_time)} kept — a task is attached to it; remove it on the Schedule page`);continue}
   const {error}=await client.from('schedules').delete().eq('id',r.id);if(error){errs.push(`${schDay(r.work_date)} ${schRange(r.start_time,r.end_time)} — ${error.message}`);continue}removed++}
  // Pending checklist items for a day the person no longer works are cleared.
  for(const r of plan.removes){const left=await client.from('schedules').select('id',{count:'exact',head:true}).eq('employee_id',r.employee_id).eq('work_date',r.work_date);
   if(!left.count)await client.from('task_assignments').delete().eq('employee_id',r.employee_id).eq('work_date',r.work_date).eq('status','pending')}}
 closeModal();scheduleMonth=plan.firstDate.slice(0,7);window._schPlan=null;await refresh();
 alert(`Schedule saved: ${added} shift${added===1?'':'s'} added, ${removed} removed.`+(uncategorized?`\n${uncategorized} shift(s) didn't match a shift category and were labeled by their time range instead.`:'')+(errs.length?'\n\nNot done:\n'+errs.join('\n'):''))}
Object.assign(window,{importSchedule,applySchedulePlan});
