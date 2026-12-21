/* StoreOps v44s – Payroll (owner) and My Pay Stubs (staff).
   Hours come from the finalized schedule uploaded for payroll (or the live schedule if none), with owner fixes.
   Ceridian pay stubs (one PDF for both stores) are split per person, kept 12 months, and shown only to that person. */
const PAYBUCKET='storeops-paystubs';
const PAYUI={period:null,data:null,busy:false};
/* who sees what: the owner sees everything; a team lead with "payroll" prepares hours, and sees pay only with "see_pay" and staff tabs only with "tabs" */
const payOwner=()=>profile?.role==='owner',payCanPay=()=>payOwner()||leadCan('see_pay'),payCanTabs=()=>payOwner()||leadCan('tabs');
const payMoney=n=>n==null?'—':'$'+Number(n).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});
const payH=n=>n?Number(n).toFixed(2).replace(/\.00$/,''):'—';
const payFmt=iso=>{if(!iso)return '';const d=new Date(iso+'T12:00:00Z');return d.toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'})};
const payFmtShort=iso=>{const d=new Date(iso+'T12:00:00Z');return d.toLocaleDateString('en-CA',{month:'short',day:'numeric',timeZone:'UTC'})};
const payStore=id=>stores.find(s=>s.id===id)?.name||'';
function payBreakRule(){try{return localStorage.getItem('storeops_payroll_break')||'none'}catch(e){return 'none'}}
function paySetBreak(v){try{localStorage.setItem('storeops_payroll_break',v)}catch(e){}payReload()}

/* ---------- routing ---------- */
const _payRender=render;
render=function(){
 if(page==='payroll'){if(profile?.role!=='owner'&&!leadCan('payroll')){page='dashboard';return _payRender()}$('content').classList.remove('is-home');return renderPayroll()}
 if(page==='paystubs'){$('content').classList.remove('is-home');return renderMyStubs()}
 return _payRender()};

/* ---------- loading helpers ---------- */
function payScript(src,globalName){return new Promise((res,rej)=>{if(window[globalName])return res(window[globalName]);const s=document.createElement('script');s.src=src;s.onload=()=>res(window[globalName]);s.onerror=()=>rej(new Error('Could not load '+src));document.head.appendChild(s)})}
let payPdfjs=null;
async function payPdf(){if(!payPdfjs){payPdfjs=await import('./vendor/pdf.min.mjs');payPdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.min.mjs',location.href).href}return payPdfjs}
async function payAll(q){const out=[];for(let off=0;;off+=1000){const {data,error}=await q().range(off,off+999);if(error)throw error;out.push(...(data||[]));if(!data||data.length<1000)break}return out}

async function payLoad(period){
 const from=PAY.add(period.start,-35),to=period.end;
 const [sched,hrs,weeks,fixes,emps,stubs,periods,sets,hols,timeChanges,tabs]=await Promise.all([
  payAll(()=>client.from('schedules').select('employee_id,store_id,work_date,start_time,end_time,shift_name').gte('work_date',from).lte('work_date',to).order('work_date')),
  payAll(()=>client.from('payroll_hours').select('*').gte('work_date',from).lte('work_date',to).order('work_date')),
  client.from('payroll_final_weeks').select('*').gte('week_start',PAY.add(from,-7)).lte('week_start',to).then(r=>r.data||[]),
  client.from('payroll_fixes').select('*').gte('work_date',from).lte('work_date',to).then(r=>r.data||[]),
  client.from('payroll_employees').select('*').then(r=>r.data||[]),
  client.from('pay_stubs').select('id,employee_no,profile_id,full_name,period_start,period_end,payday,reg_hours,reg_amount,vac_amount,stat_amount,gross,net,file_path,sequence_no,lines').gte('payday',PAY.add(dateISO(),-400)).order('payday',{ascending:false}).then(r=>r.data||[]),
  client.from('payroll_periods').select('*').then(r=>r.data||[]),
  client.from('payroll_settings').select('*').then(r=>r.data||[]),
  client.from('stat_holidays').select('*').order('holiday_date').then(r=>r.data||[]),
  // v44zo: staff time changes (handover fixes and own start/finish changes) in this pay period, highlighted for the owner
  client.from('schedule_changes').select('*').gte('work_date',period.start).lte('work_date',period.end).is('undone_at',null).order('created_at').then(r=>r.data||[],()=>[]),
  Promise.all([payAll(()=>client.from('staff_tab_entries').select('*').eq('deducted_period',period.start).order('taken_on')),payAll(()=>client.from('staff_tab_entries').select('*').is('deducted_period',null).lte('taken_on',period.end).order('taken_on'))]).then(([x,y])=>[...x,...y])]);
 PAY.setHolidays(hols.map(h=>({date:h.holiday_date,name:h.name})));
 const S=Object.fromEntries(sets.map(x=>[x.key,x.value]));const otHours=Number(S.ot_threshold_hours)>0?Number(S.ot_threshold_hours):44;const includeVacation=S.stat_include_vacation!=='false';
 const finalSet=new Set(weeks.map(w=>w.store_id+'|'+w.week_start));const rule=payBreakRule();
 const shifts=[];const storeWeeks=new Set();
 for(const s of sched){const ws=PAY.weekStart(s.work_date);if(finalSet.has(s.store_id+'|'+ws))continue;const m=PAY.applyBreak(PAY.shiftMinutes(s.start_time,s.end_time),rule);shifts.push({employee_id:s.employee_id,store_id:s.store_id,work_date:s.work_date,minutes:m,label:`${timeShort(s.start_time)}–${timeShort(s.end_time)}`,source:'schedule'});storeWeeks.add(s.store_id+'|'+ws)}
 for(const h of hrs){const m=PAY.applyBreak(PAY.shiftMinutes(h.start_time,h.end_time),rule);shifts.push({employee_id:h.employee_id,store_id:h.store_id,work_date:h.work_date,minutes:m,label:h.label||`${timeShort(h.start_time)}–${timeShort(h.end_time)}`,source:'final'});storeWeeks.add(h.store_id+'|'+h.week_start)}
 for(const w of weeks)storeWeeks.add(w.store_id+'|'+w.week_start);
 const fx={};for(const f of fixes)fx[f.employee_id+'|'+f.work_date]=f;
 const pe=new Map(emps.filter(e=>e.profile_id).map(e=>[e.profile_id,e]));
 const ids=new Set([...shifts.map(s=>s.employee_id),...Object.values(fx).map(f=>f.employee_id)]);
 // the owner is never on payroll here (salary is paid by Ceridian)
 const people=employees.filter(e=>ids.has(e.id)&&e.role!=='owner').map(e=>{const r=pe.get(e.id);return {id:e.id,name:e.full_name,store_id:e.store_id,rate:r?.hourly_rate!=null?Number(r.hourly_rate):null,vac_pct:r?Number(r.vac_pct):4,vac_mode:r?.vac_mode||'paid',salaried:!!r?.salaried,employee_no:r&&!String(r.employee_no).startsWith('manual-')?r.employee_no:null}});
 const result=PAY.compute({period,people,shifts:shifts.filter(s=>s.work_date>=from),fixes:fx,stubs:stubs.filter(s=>s.profile_id).map(s=>({...s,reg_amount:Number(s.reg_amount),vac_amount:Number(s.vac_amount),reg_hours:Number(s.reg_hours)})),storeWeeksWithData:storeWeeks,otHours,includeVacation});
 if(!payCanPay())for(const r of result.rows)r.flags=r.flags.filter(f=>!/No hourly rate/.test(f));
 return {period,result,weeks,finalSet,fixes:fx,emps,stubs,periods,otHours,includeVacation,tabs,timeChanges,submitted:periods.find(p=>p.period_start===period.start&&p.submitted_at)||null,shifts};
}

/* ---------- Owner: Payroll page ---------- */
async function renderPayroll(){
 const c=$('content');c.innerHTML='<div class="card">Loading payroll…</div>';
 try{if(!PAYUI.period){const {data}=await client.from('payroll_periods').select('period_start').not('submitted_at','is',null);PAYUI.period=PAY.defaultPeriod(dateISO(),new Set((data||[]).map(r=>r.period_start)))}
  PAYUI.data=await payLoad(PAYUI.period);payCleanupOld();if(payCanTabs())payPbAutoBg();payDraw()}
 catch(e){c.innerHTML=`<div class="error">Could not load payroll: ${esc(e.message)}</div>`}}
async function payReload(){if(page!=='payroll')return;PAYUI.data=await payLoad(PAYUI.period);payDraw()}
function payGoPeriod(step){PAYUI.period=PAY.periodStarting(PAY.add(PAYUI.period.start,14*step));renderPayroll()}
// Staff time changes this pay period: one entry per change (a handover fix moves two shifts at once).
function payTimeGroups(D){const by=new Map(),owners=new Set(employees.filter(e=>e.role==='owner').map(e=>e.id));for(const c of D.timeChanges||[]){if(owners.has(c.changed_by))continue;const g=by.get(c.batch_id)||{rows:[],date:c.work_date,reason:c.reason,note:c.note,by:c.changed_by,at:c.created_at,store:c.store_id};g.rows.push(c);by.set(c.batch_id,g)}return [...by.entries()].map(([id,g])=>({id,...g}))}
function payTimeBadge(D,pid){const n=payTimeGroups(D).filter(g=>g.rows.some(r=>r.employee_id===pid)).length;return n?`<div class="smalltext"><span class="badge warn">⏱ ${n} time change${n>1?'s':''} by staff</span></div>`:''}
function payTimeChangesHtml(D,rows){const gs=payTimeGroups(D).filter(g=>selectedStoreId==='ALL'||g.store===selectedStoreId);if(!gs.length)return '';
 const nm=id=>employees.find(e=>e.id===id)?.full_name||'Staff',t=v=>timeShort(String(v||'').slice(0,5)),R={late:'came in late',early:'left early / earlier handover',other:'other'};
 return `<div class="card" style="margin-top:18px;border-left:4px solid var(--warn,#e0a100)"><div class="section-title" style="margin:0 0 4px">⏱ Time changes by staff this pay period (${gs.length})</div>
  <div class="smalltext" style="margin-bottom:8px">Staff changed these shift times themselves. Check them before sending; Undo is on the Schedule page.</div>
  ${gs.map(g=>{const fin=D.finalSet.has(g.store+'|'+PAY.weekStart(g.date));return `<div class="task"><div class="task-main"><b>${payFmt(g.date)}</b> · ${g.rows.map(r=>`${esc(nm(r.employee_id))} ${r.field==='start_time'?'started':'finished'} <b>${t(r.new_value)}</b> <span class="smalltext">(scheduled ${t(r.old_value)})</span>`).join(' · ')}
   <div class="task-meta">${esc(R[g.reason]||g.reason||'')}${g.note?' — “'+esc(g.note)+'”':''} · changed by ${esc(nm(g.by))}${fin?' · <span style="color:var(--bad)">this week is paid from the final schedule: make sure it shows this change</span>':''}</div></div></div>`}).join('')}</div>`}
function payDraw(){
 const D=PAYUI.data,p=D.period,today=dateISO();const R=D.result;
 const rows=R.rows.filter(r=>selectedStoreId==='ALL'||r.person.store_id===selectedStoreId);
 const status=D.submitted?`<span class="badge good">Sent to Ceridian ${esc(new Date(D.submitted.submitted_at).toLocaleDateString('en-CA',{month:'short',day:'numeric'}))}</span>`:
  today>p.submit?'<span class="badge bad">Overdue</span>':today===p.submit?'<span class="badge bad">Due today</span>':today>p.end?'<span class="badge">Ready to send</span>':'<span class="badge">In progress</span>';
 const wk=[p.start,PAY.add(p.start,7)];
 const weekLine=ws=>stores.map(s=>{const f=D.finalSet.has(s.id+'|'+ws);const fw=D.weeks.find(w=>w.store_id===s.id&&w.week_start===ws);const ph=fw?.photo_paths?.length;return `<span class="badge ${f?'good':''}" style="margin:2px">${esc(s.name)} ${f?(ph?'✓ from photo':'✓ final schedule'):'· live schedule'}</span>${ph?`<button class="btn small" style="padding:2px 6px" onclick="payPhotoOpen('${s.id}','${ws}')" title="See the photo">📷</button>`:''}`}).join('');
 const flagged=rows.filter(r=>r.flags.length).length;
 const tot=k=>PAY.r2(rows.reduce((n,r)=>n+(r[k]||0),0));
 $('content').innerHTML=`<div class="page-title"><div><h1>Payroll</h1><div class="muted">Hours, overtime and stat pay worked out for Ceridian · pay stubs for staff</div></div></div>
 <div class="card"><div class="row between" style="flex-wrap:wrap;gap:10px"><div class="row" style="gap:8px"><button class="btn small" onclick="payGoPeriod(-1)" aria-label="Previous pay period">‹</button>
  <div><div style="font-weight:800;font-size:18px">${payFmtShort(p.start)} – ${payFmtShort(p.end)}, ${p.end.slice(0,4)}</div><div class="smalltext">Send to Ceridian by <b>${payFmt(p.submit)}</b>${PAY.holidaysBetween(p.submit,p.submit).length?' <span style="color:var(--bad)">(a stat — check if Ceridian needs it a day early)</span>':''} · Payday <b>${payFmt(p.payday)}</b></div></div>
  <button class="btn small" onclick="payGoPeriod(1)" aria-label="Next pay period">›</button> <span style="white-space:nowrap">${status}</span></div>
  <div class="row" style="gap:8px;flex-wrap:wrap">${D.submitted?`<button class="btn small" onclick="payMarkSent(false)">Undo “sent”</button>`:`<button class="btn small" onclick="payMarkSent(true)">Mark as sent</button>`}<button class="btn primary" onclick="payExport()" ${rows.length?'':'disabled'}>Download for Ceridian</button></div></div>
  ${R.holidays.length?`<div class="notice" style="margin-top:12px">🎉 Stat holiday${R.holidays.length>1?'s':''} this period: <b>${R.holidays.map(h=>esc(h.name)+' ('+payFmt(h.date)+')').join(', ')}</b>. Stat pay = the 4 weeks of regular pay + vacation pay before the holiday's week ÷ 20. Anyone who works it gets time and a half (STAT 1.5) on top.</div>`:''}
 </div>
 ${R.errors.length?`<div class="error" style="margin-top:12px">⚠ Totals check failed — don't send until this is fixed:<br>${R.errors.map(esc).join('<br>')}</div>`:''}
 <div class="card" style="margin-top:18px"><div class="row between" style="flex-wrap:wrap;gap:8px"><div class="section-title" style="margin:0">1. Hours</div><div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn small" onclick="payPhotoModal()">📷 Read schedule photo</button><button class="btn small" onclick="payFinalModal()">Upload final schedule</button></div></div>
  <div class="smalltext" style="margin:6px 0">Week 1 · ${payFmtShort(wk[0])}–${payFmtShort(PAY.add(wk[0],6))}: ${weekLine(wk[0])}<br>Week 2 · ${payFmtShort(wk[1])}–${payFmtShort(PAY.add(wk[1],6))}: ${weekLine(wk[1])}</div>
  <div class="smalltext">Unpaid breaks: <select onchange="paySetBreak(this.value)" style="width:auto;display:inline-block;padding:4px"><option value="none" ${payBreakRule()==='none'?'selected':''}>None — pay the whole shift</option><option value="30over5" ${payBreakRule()==='30over5'?'selected':''}>30 min off shifts over 5 hours</option></select>
   · Overtime after <input id="payOt" type="number" min="1" max="80" step="0.5" value="${D.otHours}" style="width:64px;display:inline-block;padding:4px" onchange="paySetSetting('ot_threshold_hours',this.value)"> hours a week (Fri–Thu, both stores together)
   · <label style="display:inline"><input type="checkbox" id="payVacStat" style="width:auto" ${D.includeVacation?'checked':''} onchange="paySetSetting('stat_include_vacation',this.checked?'true':'false')"> Include vacation pay in stat pay</label></div>
  ${payGridHtml(rows,D)}
 </div>
 ${payTimeChangesHtml(D,rows)}
 <div class="card" style="margin-top:18px"><div class="row between" style="flex-wrap:wrap;gap:8px"><div class="section-title" style="margin:0">2. Pay for Ceridian ${flagged?`<span class="badge bad">${flagged} to check</span>`:''}</div>${payCanPay()?`<button class="btn small" id="payRateToggle" onclick="payToggleRates()">${window._payShowRates?'🙈 Hide pay rates':'👁 Show pay rates'}</button>`:''}</div>
  <div class="smalltext" style="margin-bottom:8px">Tap a person to see their days, fix hours or mark a missed shift.</div>
  <div class="table-wrap hours-desktop"><table class="table" id="payTable"><thead><tr><th>Employee</th><th>REG 1.0 h</th><th>OT 1.5 h</th><th>STAT 1.0</th><th>STAT 1.5 h</th>${payCanTabs()?'<th>Staff tab</th>':''}${payCanPay()?'<th>Rate</th>':''}</tr></thead><tbody>
  ${rows.map(r=>`<tr class="pay-row" style="cursor:pointer" onclick="payPersonModal('${r.person.id}')"><td><b>${esc(r.person.name)}</b><div class="smalltext">${esc(payStore(r.person.store_id))}${r.person.employee_no?' · #'+esc(r.person.employee_no):''}</div>${r.flags.map(f=>`<div class="smalltext" style="color:var(--bad)">⚠ ${esc(f)}</div>`).join('')}${payTimeBadge(D,r.person.id)}</td>
   <td>${payH(r.reg)}</td><td>${r.ot?'<b>'+payH(r.ot)+'</b>':'—'}</td><td>${r.stat10Hours?payH(r.stat10Hours)+' h'+(r.stat10&&payCanPay()?`<div class="smalltext">≈ ${payMoney(r.stat10)}</div>`:''):'—'}</td><td>${payH(r.stat15)}</td>${payCanTabs()?payTabCell(r.person.id):''}
   ${payCanPay()?`<td>${r.person.salaried?'Salary':r.person.rate?`<span class="pay-sens">${payMoney(r.person.rate)}</span>`:`<button class="btn small" onclick="event.stopPropagation();payRateModal('${r.person.id}')">Add rate</button>`}</td>`:''}</tr>`).join('')||'<tr><td colspan="${5+(payCanTabs()?1:0)+(payCanPay()?1:0)}">No hours in this pay period yet.</td></tr>'}
  </tbody>${rows.length?`<tfoot><tr><th>Total</th><th>${payH(tot('reg'))}</th><th>${payH(tot('ot'))}</th><th>${payH(tot('stat10Hours'))} h</th><th>${payH(tot('stat15'))}</th>${payCanTabs()?`<th>${payMoney(PAY.r2(rows.reduce((n,r)=>n+payTabFor(r.person.id).total,0)))}</th>`:''}${payCanPay()?'<th></th>':''}</tr></tfoot>`:''}</table></div>
  <div class="hours-mobile">${rows.map(r=>`<div class="task" style="cursor:pointer" onclick="payPersonModal('${r.person.id}')"><div class="task-main"><b>${esc(r.person.name)}</b> <span class="smalltext">${esc(payStore(r.person.store_id))}</span>
   <div class="task-meta">REG ${payH(r.reg)} h · OT ${payH(r.ot)} h${r.stat10Hours?' · STAT 1.0 '+payH(r.stat10Hours)+' h':''}${r.stat15?' · STAT 1.5 '+payH(r.stat15)+' h':''}${payCanPay()?` · ${r.person.salaried?'Salary':r.person.rate?payMoney(r.person.rate)+'/h':'<b>no rate yet</b>'}`:''}</div>
   ${r.flags.length?`<div class="smalltext" style="color:var(--bad)">⚠ ${r.flags.length} thing${r.flags.length>1?'s':''} to check — tap to see</div>`:''}</div></div>`).join('')||'<div class="empty">No hours in this pay period yet.</div>'}</div>
 </div>
 ${payOwner()?payReconHtml(rows):''}
 ${payCanTabs()?`<div class="card" style="margin-top:18px" id="payTabCard">${payTabCardHtml()}</div>`:''}
 ${payOwner()?`<div class="card" style="margin-top:18px" id="payStubCard">${payStubCardHtml()}</div>`:''}`}

function payPersonModal(id){
 const r=PAYUI.data.result.rows.find(x=>x.person.id===id);if(!r)return;const p=r.person;
 modal(`<h2>${esc(p.name)}</h2><div class="smalltext">${esc(payStore(p.store_id))}${p.employee_no?' · Ceridian #'+esc(p.employee_no):''}${p.rate&&payCanPay()?' · <span class="pay-sens">'+payMoney(p.rate)+'/h</span>':''}${p.vac_mode==='banked'?' · vacation pay banked':' · vacation pay '+(p.vac_pct||4)+'% each cheque'}${payCanPay()?` <button class="btn small" onclick="payRateModal('${p.id}')">Change rate</button>`:''}</div>
 <div class="table-wrap" style="margin-top:10px"><table class="table"><thead><tr><th>Day</th><th>Shifts</th><th>Hours</th><th></th></tr></thead><tbody>
 ${r.days.map(d=>`<tr ${d.holiday?'style="background:#fff7e6"':''}><td>${payFmt(d.date)}${d.holiday?`<div class="smalltext"><b>${esc(d.holiday.name)}</b></div>`:''}</td><td class="smalltext">${d.shifts.map(s=>esc(s.label)+(s.source==='final'?'':' <span title="live schedule">*</span>')).join('<br>')||'—'}${d.fix?`<div style="color:var(--warn)">${d.fix.missed?'Missed shift':'Changed to '+payH(d.fix.minutes/60)+' h'}${d.fix.note?' · '+esc(d.fix.note):''}</div>`:''}</td>
  <td><b>${d.minutes?payH(d.minutes/60):'—'}</b></td><td style="white-space:nowrap"><button class="btn small" onclick="payFixModal('${p.id}','${d.date}')">Change</button></td></tr>`).join('')}
 </tbody></table></div>
 <div class="row" style="gap:16px;flex-wrap:wrap;margin-top:10px"><div><div class="smalltext">REG 1.0</div><b>${payH(r.reg)} h</b></div><div><div class="smalltext">OT 1.5</div><b>${payH(r.ot)} h</b></div><div><div class="smalltext">STAT 1.0</div><b>${payH(r.stat10Hours)} h${payCanPay()?` · ${payMoney(r.stat10)}`:""}</b></div><div><div class="smalltext">STAT 1.5</div><b>${payH(r.stat15)} h</b></div>${r.estimate!=null&&!p.salaried&&payCanPay()?`<div><div class="smalltext">Estimated gross (before vacation pay)</div><b>${payMoney(r.estimate)}</b></div>`:''}</div>
 ${r.stats.map(s=>`<div class="notice" style="margin-top:10px"><b>${esc(s.holiday.name)} stat pay: ${payH(s.hours)} h</b>${payCanPay()?` (≈ ${payMoney(s.pay)})`:''}${s.workedMin?` · worked ${payH(s.workedMin/60)} h → STAT 1.5`:''}<div class="smalltext">${s.weeks.map(w=>`Week of ${payFmtShort(w.week)}: ${payH(w.hours)} h${payCanPay()?' · '+payMoney(w.wages):''} <i>(${esc(w.source)})</i>`).join('<br>')}<br>${payH(s.baseHours)} h ÷ 20${s.vacPct?` × ${(1+s.vacPct/100).toFixed(2)} (vacation pay)`:''} = <b>${payH(s.hours)} h</b></div></div>`).join('')}
 ${r.flags.map(f=>`<div class="smalltext" style="color:var(--bad);margin-top:6px">⚠ ${esc(f)}</div>`).join('')}
 <div class="smalltext" style="margin-top:8px">* from the live schedule — upload the final schedule to replace it.</div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}

function payFixModal(emp,date){
 const f=PAYUI.data.fixes[emp+'|'+date];const row=PAYUI.data.result.rows.find(x=>x.person.id===emp);const day=row?.days.find(d=>d.date===date);
 modal(`<h2>${esc(row?.person.name||'')} · ${payFmt(date)}</h2><div class="smalltext">Scheduled: ${day?.shifts.map(s=>esc(s.label)).join(', ')||'nothing'} (${payH((day?.scheduled||0)/60)} h)</div>
 <div class="field"><label>Hours actually worked</label><input id="payFixH" type="number" step="0.25" min="0" max="24" inputmode="decimal" value="${f&&!f.missed?(f.minutes/60):(day?.minutes||0)/60}"></div>
 <label class="row" style="gap:8px"><input type="checkbox" id="payFixMissed" ${f?.missed?'checked':''} style="width:auto"> Missed this shift (no-show)</label>
 <label class="row" style="gap:8px;margin-top:6px"><input type="checkbox" id="payFixUnsure" ${f?.uncertain?'checked':''} style="width:auto"> Not sure — flag this day to check (e.g. hard-to-read sticker)</label>
 <div class="field"><label>Note (optional)</label><input id="payFixNote" value="${esc(f?.note||'')}" placeholder="e.g. stayed late, sick, swapped with…"></div>
 <div class="modal-actions">${f?`<button class="btn" onclick="payClearFix('${emp}','${date}')">Use schedule</button>`:''}<button class="btn" onclick="payPersonModal('${emp}')">Back</button><button class="btn primary" onclick="paySaveFix('${emp}','${date}')">Save</button></div>`)}
async function paySaveFix(emp,date){const missed=$('payFixMissed').checked,h=parseFloat($('payFixH').value);if(!missed&&!(h>=0&&h<=24))return toast('Enter hours between 0 and 24');
 const {error}=await client.from('payroll_fixes').upsert({employee_id:emp,work_date:date,minutes:missed?0:Math.round(h*60),missed,uncertain:$('payFixUnsure').checked,note:$('payFixNote').value.trim()||null,updated_at:new Date().toISOString()},{onConflict:'employee_id,work_date'});
 if(error)return toast(error.message);await payReload();payPersonModal(emp)}
async function payClearFix(emp,date){const {error}=await client.from('payroll_fixes').delete().eq('employee_id',emp).eq('work_date',date);if(error)return toast(error.message);await payReload();payPersonModal(emp)}

function payRateModal(id){const p=employees.find(e=>e.id===id);const r=PAYUI.data.emps.find(e=>e.profile_id===id);
 modal(`<h2>Pay rate · ${esc(p?.full_name||'')}</h2><div class="smalltext">Rates update by themselves from each pay stub upload. Set one here for someone who hasn't had a stub yet.</div>
 <div class="field"><label>Hourly rate</label><input id="payRate" type="number" step="0.01" min="0" inputmode="decimal" value="${r?.hourly_rate??''}"></div>
 <div class="field"><label>Vacation pay</label><select id="payVac"><option value="4" ${(r?.vac_pct??4)==4&&r?.vac_mode!=='banked'?'selected':''}>4% on each cheque</option><option value="6" ${r?.vac_pct==6&&r?.vac_mode!=='banked'?'selected':''}>6% on each cheque (5+ years)</option><option value="banked" ${r?.vac_mode==='banked'?'selected':''}>Banked (VACACC)</option></select></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="paySaveRate('${id}')">Save</button></div>`)}
async function paySaveRate(id){const rate=parseFloat($('payRate').value);if(!(rate>0))return toast('Enter the hourly rate');const v=$('payVac').value;const r=PAYUI.data.emps.find(e=>e.profile_id===id);const p=employees.find(e=>e.id===id);
 const row={hourly_rate:rate,vac_mode:v==='banked'?'banked':'paid',vac_pct:v==='banked'?(r?.vac_pct||4):Number(v),updated_at:new Date().toISOString()};
 const {error}=r?await client.from('payroll_employees').update(row).eq('employee_no',r.employee_no):await client.from('payroll_employees').insert({...row,employee_no:'manual-'+id,full_name:p?.full_name||'',profile_id:id});
 if(error)return toast(error.message);closeModal();toast('Rate saved');payReload()}

async function payMarkSent(on){const D=PAYUI.data,p=D.period;
 if(on&&D.result.rows.some(r=>r.flags.length)&&!confirm('Some people still have ⚠ notes to check. Mark this pay period as sent anyway?'))return;
 const unpriced=payCanTabs()?D.tabs.filter(t=>t.unit_cost==null&&!t.deducted_period).length:0;
 if(on&&unpriced&&!confirm(`${unpriced} staff tab item${unpriced>1?'s have':' has'} no price yet and will stay on the tab for next pay. Continue?`))return;
 const sent={otHours:D.otHours,includeVacation:D.includeVacation,people:Object.fromEntries(D.result.rows.map(r=>[r.person.id,{name:r.person.name,reg:r.reg,ot:r.ot,stat10:r.stat10,stat10Hours:r.stat10Hours,stat15:r.stat15,tab:payTabFor(r.person.id).total}]))};
 let r=on?await client.from('payroll_periods').upsert({period_start:p.start,submitted_at:new Date().toISOString(),sent_summary:sent},{onConflict:'period_start'}):await client.from('payroll_periods').update({submitted_at:null}).eq('period_start',p.start);
 if(r.error)return toast(r.error.message);
 // staff tab items in this pay are marked as taken off (priced items up to the period end); undo puts them back
 if(payCanTabs())r=on?await client.from('staff_tab_entries').update({deducted_period:p.start}).is('deducted_period',null).lte('taken_on',p.end).not('unit_cost','is',null):await client.from('staff_tab_entries').update({deducted_period:null}).eq('deducted_period',p.start);
 if(r.error)return toast(r.error.message);
 toast(on?'Marked as sent to Ceridian':'Marked as not sent');payReload()}

/* Excel in the same layout as the hand-made payroll workbooks, with live formulas. */
function payExport(){const D=PAYUI.data,p=D.period,R=D.result,OT=D.otHours;const rows=R.rows.filter(r=>selectedStoreId==='ALL'||r.person.store_id===selectedStoreId);
 const X=XLSX.utils,wb=X.book_new(),A=(c,r)=>X.encode_cell({c,r});const hasHol=R.holidays.length>0;const short=d=>payFmtShort(d);
 const DAYS=['Fri','Sat','Sun','Mon','Tue','Wed','Thu'];const wkName=k=>`Week ${k+1} ${short(PAY.add(p.start,7*k)).replace(/[\\/?*\[\]:]/g,'')}`;
 const put=(ws,c,r,v,z)=>{const cell=typeof v==='object'&&v&&'f' in v?{t:'n',f:v.f,v:v.v??0}:typeof v==='number'?{t:'n',v}:{t:'s',v:String(v??'')};if(z)cell.z=z;ws[A(c,r)]=cell};
 const notes=[];const where={};
 // week tabs
 [0,1].forEach(k=>{const ws={};const ws0=PAY.add(p.start,7*k);const name=wkName(k);
  put(ws,0,0,`${name}: ${short(ws0)} – ${short(PAY.add(ws0,6))}, ${ws0.slice(0,4)}`);
  const hdr=['Employee',...DAYS.map((d,i)=>{const dt=PAY.add(ws0,i);const h=R.holidays.find(x=>x.date===dt);return `${d} ${short(dt)}${h?' ★ '+h.name:''}`}),'Total',`Over ${OT}`];hdr.forEach((h,c)=>put(ws,c,2,h));
  rows.forEach((r,ri)=>{const row=3+ri;put(ws,0,row,r.person.name);const holCols=[];
   for(let i=0;i<7;i++){const d=r.days[k*7+i];put(ws,1+i,row,PAY.r2(d.minutes/60),'0.00');if(d.holiday)holCols.push(A(1+i,row))}
   put(ws,8,row,{f:`SUM(B${row+1}:H${row+1})`,v:r.weeks[k].total},'0.00');
   put(ws,9,row,{f:`MAX(0,I${row+1}${holCols.map(c=>'-'+c).join('')}-${OT})`,v:r.weeks[k].ot},'0.00');
   (where[r.person.id]=where[r.person.id]||{})[k]={row:row+1,holCols}});
  const tr=3+rows.length;put(ws,0,tr,'Total');for(let c=1;c<=9;c++){const col=X.encode_col(c);put(ws,c,tr,{f:`SUM(${col}4:${col}${tr})`,v:0},'0.00')}
  // shifts as recorded, with (?) on anything uncertain and the change on edited days
  const s0=tr+3;put(ws,0,s0-1,'Shifts as recorded');['Employee',...DAYS.map((d,i)=>`${d} ${short(PAY.add(ws0,i))}`)].forEach((h,c)=>put(ws,c,s0,h));
  rows.forEach((r,ri)=>{put(ws,0,s0+1+ri,r.person.name);for(let i=0;i<7;i++){const d=r.days[k*7+i];let t=d.shifts.map(x=>x.label).join(' + ');
   if(d.fix)t=(t?t+' → ':'')+(d.fix.missed?'missed':payH(d.fix.minutes/60)+' h')+(d.fix.note?' ('+d.fix.note+')':'');if(d.uncertain&&!/\(\?\)/.test(t))t+=' (?)';if(t)put(ws,1+i,s0+1+ri,t)}});
  ws['!ref']=X.encode_range({s:{c:0,r:0},e:{c:9,r:s0+1+rows.length}});ws['!cols']=[{wch:14},...Array(7).fill({wch:15}),{wch:9},{wch:9}];X.book_append_sheet(wb,ws,name)});
 // holiday pay calc
 const HP='Holiday Pay Calc';const hp={};const hpRows=[];
 if(hasHol){put(hp,0,0,`Holiday pay = regular hours in the 4 work weeks before the holiday's week ÷ 20${D.includeVacation?' × (1 + vacation %)':''}`);
  const h=['Employee','Holiday','Week 1','Week 2','Week 3','Week 4','4-week total','÷ 20','Vacation %','Holiday pay hrs','Hourly rate','Holiday pay $','Source'];if(!payCanPay()){h[10]='';h[11]=''}h.forEach((x,c)=>put(hp,c,2,x));
  let r0=3;for(const r of rows)for(const st of r.stats){const rr=r0+1;put(hp,0,r0,r.person.name);put(hp,1,r0,`${st.holiday.name} ${short(st.holiday.date)}`);
   st.weeks.forEach((w,i)=>put(hp,2+i,r0,w.hours,'0.00'));put(hp,6,r0,{f:`SUM(C${rr}:F${rr})`,v:st.baseHours},'0.00');put(hp,7,r0,{f:`G${rr}/20`,v:st.baseHours/20},'0.00');
   put(hp,8,r0,st.vacPct/100,'0%');put(hp,9,r0,{f:`ROUND(H${rr}*(1+I${rr}),2)`,v:st.hours},'0.00');if(payCanPay()){put(hp,10,r0,r.person.rate||0,'"$"0.00');put(hp,11,r0,{f:`ROUND(J${rr}*K${rr},2)`,v:PAY.r2(st.hours*(r.person.rate||0))},'"$"#,##0.00')}
   put(hp,12,r0,st.weeks.map(w=>short(w.week)+': '+w.source).join('; '));hpRows.push(rr);r0++}
  hp['!ref']=X.encode_range({s:{c:0,r:0},e:{c:12,r:Math.max(r0,3)}});hp['!cols']=[{wch:14},{wch:20},{wch:8},{wch:8},{wch:8},{wch:8},{wch:11},{wch:8},{wch:10},{wch:14},{wch:11},{wch:13},{wch:60}]}
 // summary (first tab)
 const S={};const w1=wkName(0),w2=wkName(1);
 put(S,0,0,`Payroll ${short(p.start)} – ${short(p.end)}, ${p.end.slice(0,4)} · send to Ceridian by ${payFmt(p.submit)} · payday ${payFmt(p.payday)}`);
 const head=['Employee',`Week 1 (${short(p.start)}) hours`,`Week 2 (${short(PAY.add(p.start,7))}) hours`,'Pay period total','Overtime hours'];
 if(hasHol)head.push('Holiday pay hrs','Hours worked on holiday','Regular hrs excl. holiday','Holiday premium hrs (x1.5)');if(payCanTabs())head.push('Staff tab $ (deduct)');
 head.forEach((h,c)=>put(S,c,2,h));
 rows.forEach((r,ri)=>{const row=3+ri,rr=row+1,W=where[r.person.id];put(S,0,row,r.person.name);
  put(S,1,row,{f:`'${w1}'!I${W[0].row}`,v:r.weeks[0].total},'0.00');put(S,2,row,{f:`'${w2}'!I${W[1].row}`,v:r.weeks[1].total},'0.00');
  put(S,3,row,{f:`B${rr}+C${rr}`,v:r.total},'0.00');put(S,4,row,{f:`'${w1}'!J${W[0].row}+'${w2}'!J${W[1].row}`,v:r.ot},'0.00');let c=5;
  if(hasHol){const hc=[...W[0].holCols.map(x=>`'${w1}'!${x}`),...W[1].holCols.map(x=>`'${w2}'!${x}`)];
   put(S,c++,row,{f:`SUMIF('${HP}'!A:A,A${rr},'${HP}'!J:J)`,v:r.stat10Hours},'0.00');
   put(S,c++,row,{f:hc.length?hc.join('+'):'0',v:r.stat15},'0.00');put(S,c++,row,{f:`D${rr}-E${rr}-G${rr}`,v:r.reg},'0.00');put(S,c++,row,{f:`G${rr}`,v:r.stat15},'0.00')}
  if(payCanTabs())put(S,c,row,payTabFor(r.person.id).total,'"$"#,##0.00')});
 const tr=3+rows.length;put(S,0,tr,'Total');for(let c=1;c<head.length;c++){const col=X.encode_col(c);put(S,c,tr,{f:`SUM(${col}4:${col}${tr})`,v:0},c===head.length-1&&payCanTabs()?'"$"#,##0.00':'0.00')}
 // notes: everything to confirm
 for(const r of rows){for(const f of r.flags)notes.push(`${r.person.name}: ${f}`);for(const d of r.days)if(d.edited)notes.push(`${r.person.name}: ${d.date} changed from the schedule (${payH(d.scheduled/60)} h → ${payH(d.minutes/60)} h)${d.fix?.note?' — '+d.fix.note:''}`)}
 for(const e of R.errors)notes.push('TOTALS CHECK: '+e);
 const unpriced=payCanTabs()?D.tabs.filter(t=>t.unit_cost==null&&!t.deducted_period):[];if(unpriced.length)notes.push(`${unpriced.length} staff tab item(s) have no price yet and are not in the Staff tab column.`);
 if(hasHol)notes.push(`Stat pay ${D.includeVacation?'includes':'does not include'} vacation pay — confirm with Ceridian how they want STAT 1.0 entered.`);
 const n0=tr+3;put(S,0,n0,'Notes — to confirm before sending');(notes.length?notes:['Nothing flagged.']).forEach((t,i)=>put(S,0,n0+1+i,'• '+t));
 S['!ref']=X.encode_range({s:{c:0,r:0},e:{c:head.length-1,r:n0+1+Math.max(notes.length,1)}});S['!cols']=[{wch:16},...head.slice(1).map(h=>({wch:Math.max(12,Math.min(26,h.length+2))}))];
 wb.SheetNames.unshift('Payroll Summary');wb.Sheets['Payroll Summary']=S;
 if(hasHol)X.book_append_sheet(wb,hp,HP);
 // staff tabs detail
 const tabs=payCanTabs()?payTabsInPeriod().filter(t=>rows.some(r=>r.person.id===t.employee_id)):[];
 if(tabs.length){const T=[['Date','Employee','Item','Qty','Cost each','Total','Cost from']];for(const t of tabs)T.push([t.taken_on,employees.find(e=>e.id===t.employee_id)?.full_name||'',t.item_name,Number(t.qty),t.unit_cost==null?'no price yet':Number(t.unit_cost),t.unit_cost==null?'':PAY.r2(Number(t.qty)*Number(t.unit_cost)),t.cost_source||'']);
  const ts=X.aoa_to_sheet(T);ts['!cols']=[{wch:11},{wch:14},{wch:30},{wch:5},{wch:10},{wch:9},{wch:30}];X.book_append_sheet(wb,ts,'Staff tabs')}
 XLSX.writeFile(wb,`Payroll_${short(p.start).replace(' ','')}-${short(p.end).replace(' ','')}_${p.end.slice(0,4)}.xlsx`)}

/* ---------- pay stub check: what Ceridian paid vs what was sent ---------- */
function payStubFigures(st){const L=(st.lines||[]).filter(l=>l.kind==='earning');const sum=(f,k)=>PAY.r2(L.filter(f).reduce((n,l)=>n+(Number(l[k])||0),0));
 const isOT=l=>/^(OT|O\/T|O\.T\.?|OVERTIME|OVT)\b/i.test(l.type)||(l.type==='REG'&&Number(l.mult)===1.5);
 return {reg:sum(l=>l.type==='REG'&&!isOT(l),'hours'),ot:sum(isOT,'hours'),stat10h:sum(l=>/^STAT/i.test(l.type)&&Number(l.mult||1)===1,'hours'),stat10:sum(l=>/^STAT/i.test(l.type)&&Number(l.mult||1)===1,'amount'),stat15:sum(l=>/^STAT/i.test(l.type)&&Number(l.mult)===1.5,'hours'),salaried:L.some(l=>l.type==='SALARY')}}
function payRecon(rows){const D=PAYUI.data,p=D.period;const stubs=D.stubs.filter(s=>s.period_start===p.start);if(!stubs.length)return null;
 const snap=D.submitted?.sent_summary?.people||null;const out=[];const seen=new Set();
 for(const st of stubs){if(!st.profile_id)continue;seen.add(st.profile_id);const f=payStubFigures(st);if(f.salaried)continue;
  const row=rows.find(r=>r.person.id===st.profile_id);const sent=snap?snap[st.profile_id]:row&&{reg:row.reg,ot:row.ot,stat10:row.stat10,stat10Hours:row.stat10Hours,stat15:row.stat15};
  const name=employees.find(e=>e.id===st.profile_id)?.full_name||st.full_name;const diffs=[];
  if(!sent){if(f.reg||f.ot||f.stat15)diffs.push('paid hours but nothing was sent for them from StoreOps');out.push({name,f,sent:null,diffs});continue}
  const h0=v=>String(PAY.r2(v||0)).replace(/\.0+$/,'');const cmp=(label,a,b,tol,unit='h')=>{if(Math.abs((a||0)-(b||0))>tol)diffs.push(`${label}: sent ${unit==='$'?payMoney(a||0):h0(a)+' h'}, paid ${unit==='$'?payMoney(b||0):h0(b)+' h'}`)};
  cmp('REG',sent.reg,f.reg,0.02);cmp('Overtime',sent.ot,f.ot,0.02);
  if(f.stat10h||!f.stat10)cmp('STAT 1.0',sent.stat10Hours,f.stat10h,0.05);else cmp('STAT 1.0',sent.stat10,f.stat10,1,'$');
  cmp('STAT 1.5',sent.stat15,f.stat15,0.02);out.push({name,f,sent,diffs})}
 for(const r of rows)if(!seen.has(r.person.id)&&!r.person.salaried&&(r.reg||r.ot||r.stat15||r.stat10))out.push({name:r.person.name,f:null,sent:r,diffs:['no pay stub for this period']});
 out.sort((a,b)=>PAY.rosterSort(a.name,b.name));return {out,usedSnapshot:!!snap,payday:stubs[0].payday}}
function payReconHtml(rows){const R=payRecon(rows);if(!R)return '';const bad=R.out.filter(x=>x.diffs.length);
 return `<div class="card" style="margin-top:18px" id="payReconCard"><div class="section-title">Pay stub check ${bad.length?`<span class="badge bad">${bad.length} to look at</span>`:'<span class="badge good">all match</span>'}</div>
 <div class="smalltext" style="margin-bottom:8px">Ceridian's stubs for payday ${payFmt(R.payday)} compared with ${R.usedSnapshot?'what you marked as sent':'the hours on this page (not marked sent yet)'}.</div>
 <div class="table-wrap"><table class="table" id="payReconTable"><thead><tr><th>Employee</th><th>REG h<div class="smalltext">sent / paid</div></th><th>OT h</th><th>STAT 1.0</th><th>STAT 1.5 h</th><th></th></tr></thead><tbody>
 ${R.out.map(x=>{const s=x.sent||{},f=x.f||{};const h0=v=>String(PAY.r2(v||0)).replace(/\.0+$/,'');const c=(a,b)=>`${h0(a)} / ${x.f?h0(b):'—'}`;return `<tr${x.diffs.length?' style="background:#fde2e2"':''}><td><b>${esc(x.name)}</b>${x.diffs.map(d=>`<div class="smalltext" style="color:var(--bad)">⚠ ${esc(d)}</div>`).join('')}</td><td>${c(s.reg,f.reg)}</td><td>${c(s.ot,f.ot)}</td><td>${x.f&&!f.stat10h&&f.stat10?`${payMoney(s.stat10||0)} / ${payMoney(f.stat10)}`:c(s.stat10Hours,f.stat10h)}</td><td>${c(s.stat15,f.stat15)}</td><td>${x.diffs.length?'⚠':'✓'}</td></tr>`}).join('')}
 </tbody></table></div></div>`}

/* ---------- settings, grid ---------- */
async function paySetSetting(key,value){if(key==='ot_threshold_hours'&&!(Number(value)>0))return toast('Enter the overtime hours');
 const {error}=await client.from('payroll_settings').upsert({key,value:String(value),updated_at:new Date().toISOString()},{onConflict:'key'});if(error)return toast(error.message);toast('Saved');payReload()}
function payGridHtml(rows,D){if(!rows.length)return '';const p=D.period;const days=[...Array(14)].map((_,i)=>PAY.add(p.start,i));
 const cell=(r,d)=>{const day=r.days.find(x=>x.date===d);const h=day.minutes/60;const st=day.uncertain?'background:#fde2e2;':day.edited?'background:#fff3c4;':day.holiday?'background:#fff7e6;':'';
  return `<td style="text-align:center;cursor:pointer;${st}" title="${esc(day.shifts.map(x=>x.label).join(' + ')+(day.fix?.note?' · '+day.fix.note:''))}" onclick="payFixModal('${r.person.id}','${d}')">${h?payH(h):'<span class="smalltext">·</span>'}${day.uncertain?' <b>(?)</b>':''}</td>`};
 return `<div class="section-title" style="margin-top:14px">Daily hours <span class="smalltext" style="font-weight:400">— tap a day to change it · <span style="background:#fff3c4;padding:0 4px">changed</span> <span style="background:#fde2e2;padding:0 4px">(?) not sure</span> <span style="background:#fff7e6;padding:0 4px">stat</span></span></div>
 <div class="table-wrap"><table class="table" id="payGrid" style="font-size:13px"><thead><tr><th>Employee</th>${days.map((d,i)=>`<th style="text-align:center${i===7?';border-left:2px solid #ccc':''}">${['Fri','Sat','Sun','Mon','Tue','Wed','Thu'][i%7]}<div class="smalltext">${d.slice(8)}</div></th>`).join('')}<th>Wk 1</th><th>Wk 2</th><th>Total</th><th>OT</th></tr></thead><tbody>
 ${rows.map(r=>`<tr><td><b>${esc(r.person.name)}</b>${r.edited||r.uncertain?`<div class="smalltext">${r.edited?r.edited+' changed':''}${r.edited&&r.uncertain?' · ':''}${r.uncertain?r.uncertain+' not sure':''}</div>`:''}</td>${days.map(d=>cell(r,d)).join('')}<td>${payH(r.weeks[0].total)}</td><td>${payH(r.weeks[1].total)}</td><td><b>${payH(r.total)}</b></td><td>${r.ot?'<b>'+payH(r.ot)+'</b>':'—'}</td></tr>`).join('')}
 </tbody></table></div>`}

/* ---------- staff tabs (owner side) ---------- */
function payTabCell(id){const t=payTabFor(id);return `<td>${t.total||t.pending?`<b>${payMoney(t.total)}</b>${t.pending?`<div class="smalltext" style="color:var(--bad)">${t.pending} unpriced</div>`:''}`:'—'}</td>`}
function payTabsInPeriod(){const D=PAYUI.data;return (D?.tabs||[]).filter(t=>t.deducted_period?t.deducted_period===D.period.start:t.taken_on<=D.period.end)}
function payTabFor(emp){const ts=payTabsInPeriod().filter(t=>t.employee_id===emp);return {total:PAY.r2(ts.reduce((n,t)=>n+(t.unit_cost==null?0:Number(t.qty)*Number(t.unit_cost)),0)),pending:ts.filter(t=>t.unit_cost==null).length,items:ts}}
function payTabCardHtml(){const ts=payTabsInPeriod();const by=new Map();for(const t of ts){if(!by.has(t.employee_id))by.set(t.employee_id,[]);by.get(t.employee_id).push(t)}
 const unpriced=ts.filter(t=>t.unit_cost==null);const codes=[...new Set(unpriced.filter(t=>t.barcode).map(t=>t.barcode))];
 return `<div class="row between" style="flex-wrap:wrap;gap:8px"><div class="section-title" style="margin:0">3. Staff tabs</div><div class="row" style="gap:6px"><label class="btn small" style="cursor:pointer">Upload pricebook<input id="payPbFile" type="file" accept=".pdf,.csv,.xlsx,.xls,.txt" multiple hidden onchange="payPbRead(this.files)"></label><button class="btn small" onclick="payTabItemsModal()">Item prices</button></div></div>
 <div class="smalltext" style="margin:6px 0">What staff scanned under <b>My Tab</b>, at your cost from the newest invoice. Take these totals off their pay in Ceridian. “Mark as sent” moves them off the tab.</div>
 ${unpriced.length?`<div class="notice">${unpriced.length} item${unpriced.length>1?'s':''} still need a price${codes.length?` (${codes.length} barcode${codes.length>1?'s':''} StoreOps doesn't know yet)`:''}. <button class="btn small" onclick="payTabItemsModal()">Set prices</button></div>`:''}
 ${by.size?`<div class="table-wrap"><table class="table" id="payTabTable"><thead><tr><th>Employee</th><th>Items</th><th>Total to deduct</th><th></th></tr></thead><tbody>${[...by.entries()].sort((a,b)=>PAY.rosterSort(employees.find(e=>e.id===a[0])?.full_name,employees.find(e=>e.id===b[0])?.full_name)).map(([emp,its])=>{const t=payTabFor(emp);return `<tr><td><b>${esc(employees.find(e=>e.id===emp)?.full_name||'')}</b></td><td>${its.length}${t.pending?` <span class="smalltext" style="color:var(--bad)">(${t.pending} unpriced)</span>`:''}</td><td><b>${payMoney(t.total)}</b></td><td><button class="btn small" onclick="payTabPerson('${emp}')">View</button></td></tr>`}).join('')}</tbody></table></div>`:'<div class="empty">Nothing on staff tabs this pay period.</div>'}`}
function payTabPerson(emp){const t=payTabFor(emp);const name=employees.find(e=>e.id===emp)?.full_name||'';
 modal(`<h2>${esc(name)}'s tab</h2><div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Item</th><th>Qty</th><th>Each</th><th>Total</th><th></th></tr></thead><tbody>${t.items.map(i=>`<tr><td>${payFmtShort(i.taken_on)}</td><td>${esc(i.item_name)}${i.barcode?`<div class="smalltext">${esc(i.barcode)}</div>`:''}</td><td>${Number(i.qty)}</td><td>${i.unit_cost==null?'<span style="color:var(--bad)">no price</span>':payMoney(Number(i.unit_cost))}</td><td>${i.unit_cost==null?'—':payMoney(PAY.r2(i.qty*i.unit_cost))}</td><td style="white-space:nowrap"><button class="btn small" onclick="payTabEdit('${i.id}')">Edit</button></td></tr>`).join('')}</tbody></table></div>
 <div class="row between" style="margin-top:8px"><b>Total to deduct</b><b>${payMoney(t.total)}</b></div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
function payTabEdit(id){const i=PAYUI.data.tabs.find(x=>x.id===id);if(!i)return;
 modal(`<h2>Edit tab item</h2><div class="field"><label>Item</label><input id="ptName" value="${esc(i.item_name)}"></div><div class="row" style="gap:10px"><div class="field" style="flex:1"><label>Qty</label><input id="ptQty" type="number" min="0.25" step="0.25" value="${Number(i.qty)}"></div><div class="field" style="flex:1"><label>Cost each</label><input id="ptCost" type="number" min="0" step="0.01" value="${i.unit_cost??''}" placeholder="no price yet"></div></div>
 ${i.barcode?`<div class="smalltext">To price every scan of this barcode, use <b>Item prices</b> instead.</div>`:''}
 <div class="modal-actions"><button class="btn danger" onclick="payTabDelete('${id}')">Remove</button><button class="btn" onclick="payTabPerson('${i.employee_id}')">Back</button><button class="btn primary" onclick="payTabSave('${id}')">Save</button></div>`)}
async function payTabSave(id){const i=PAYUI.data.tabs.find(x=>x.id===id);const q=parseFloat($('ptQty').value),c=$('ptCost').value===''?null:parseFloat($('ptCost').value);if(!(q>0))return toast('Enter the quantity');
 const {error}=await client.from('staff_tab_entries').update({item_name:$('ptName').value.trim()||i.item_name,qty:q,unit_cost:c,cost_source:c==null?null:(Number(c)===Number(i.unit_cost)?i.cost_source:'set by owner')}).eq('id',id);if(error)return toast(error.message);await payReload();payTabPerson(i.employee_id)}
async function payTabDelete(id){const i=PAYUI.data.tabs.find(x=>x.id===id);if(!confirm(`Remove ${i.item_name} from the tab?`))return;const {error}=await client.from('staff_tab_entries').delete().eq('id',id);if(error)return toast(error.message);await payReload();payTabPerson(i.employee_id)}
/* where each item's price comes from right now (the database uses the same order when staff scan) */
function payPbSource(i,inv){const sk=x=>String(x||'').toLowerCase().replace(/[^a-z]/g,'').slice(0,4),ck=x=>String(x||'').trim().toUpperCase().replace(/^0+/,'');
 if(i.manual_cost!=null)return {k:'typed',label:'Typed cost',cost:Number(i.manual_cost)};
 const code=ck(i.product_code)||ck(i.vendor_code);
 const hit=code?inv.find(p=>ck(p.product_code)===code&&(!i.supplier||sk(p.supplier)===sk(i.supplier))):i.invoice_desc?inv.find(p=>String(p.description).toLowerCase().trim()===String(i.invoice_desc).toLowerCase().trim()):null;
 if(hit)return {k:['auto','ai'].includes(i.match_status)?'check':'invoice',label:(i.match_status==='ai'?'AI match — check: ':i.match_status==='auto'?'Name match — check: ':'Invoice: ')+hit.description+' ('+hit.last_date+')',cost:Number(hit.unit_cost)};
 if(i.pb_cost!=null)return {k:'pricebook',label:'Pricebook cost (until an invoice comes in)',cost:Number(i.pb_cost)};
 return {k:'none',label:'No price yet',cost:null}}
async function payTabItemsModal(filter){
 window._pti={filter:filter||window._pti?.filter||'check',q:window._pti?.q||''};
 const [items,{data:open},{data:inv},{data:links},{data:ppl}]=await Promise.all([payAll(()=>client.from('tab_items').select('*').order('name')),client.from('staff_tab_entries').select('barcode,item_name').is('unit_cost',null).is('deducted_period',null).not('barcode','is',null),client.rpc('storeops_tab_invoice_products'),client.from('tab_barcode_links').select('*').eq('status','pending').order('suggested_at'),client.from('profiles').select('id,full_name')]);
 const invList=Array.isArray(inv)?inv:[];for(const i of items)i._src=payPbSource(i,invList);window._ptiItems=items;
 const keyOf=b=>String(b||'').replace(/\D/g,'').replace(/^0+/,'');const known=new Set(items.map(i=>i.barcode_key||keyOf(i.barcode)));
 const waiting=[...new Map((open||[]).filter(o=>!known.has(keyOf(o.barcode))&&!known.has(keyOf(o.barcode).slice(0,-1))).map(o=>[o.barcode,o])).values()];
 const cnt=k=>items.filter(i=>i._src.k===k).length;const aiTodo=items.filter(i=>i.match_status==='none'&&!i.vendor_code&&i.manual_cost==null&&i._src.k!=='invoice').length;
 modal(`<h2>Staff tab item prices</h2><div class="smalltext">${items.length} items. Price = your newest invoice for that item (matched by the supplier's item #); until one comes in, the pricebook cost.</div>
 ${(links||[]).length?(()=>{const byB=new Map(items.map(i=>[i.barcode,i])),who=new Map((ppl||[]).map(p=>[p.id,p.full_name]));
  return `<div class="notice" style="margin-top:8px"><b>Barcodes staff matched by name (${links.length}) — check they're right:</b>${links.map(l=>{const it=byB.get(l.item_barcode);
   return `<div class="task" id="ptlk_${l.id}"><div class="task-main">Barcode <b>${esc(l.scanned)}</b> = <b>${esc(it?.name||l.item_name||l.item_barcode)}</b>${l.item_barcode.startsWith('tob:')?' <span class="smalltext">(tobacco — ✓ also adds it to the count list)</span>':''}${it&&it._src.cost!=null?' · '+payMoney(it._src.cost):''}<div class="task-meta">${esc(who.get(l.suggested_by)||'Staff')} · ${new Date(l.suggested_at).toLocaleDateString('en-CA',{month:'short',day:'numeric'})}</div></div>
   <div style="white-space:nowrap"><button class="btn small primary" onclick="payTabLinkDecide('${l.id}',true)">✓ Right</button> <button class="btn small" onclick="payTabLinkDecide('${l.id}',false)">✗ Wrong</button></div></div>`}).join('')}</div>`})():''}
 ${waiting.length?`<div class="notice" style="margin-top:8px"><b>Scanned but not in the pricebook:</b> ${waiting.map(o=>`<button class="btn small" style="margin:2px" onclick="payTabLink('${esc(o.barcode)}','${esc(o.item_name).replace(/'/g,'&#39;')}')">${esc(o.item_name)}</button>`).join('')}</div>`:''}
 <div class="row" style="gap:6px;flex-wrap:wrap;margin:10px 0">${[['check','To check'],['invoice','From invoices'],['pricebook','Pricebook cost'],['none','No price'],['all','All']].map(([k,l])=>`<button class="btn small ${window._pti.filter===k?'primary':''}" onclick="payTabItemsModal('${k}')">${l} (${k==='all'?items.length:cnt(k)})</button>`).join('')}
  ${aiTodo?`<button class="btn small" id="payAiBtn" onclick="payPbAi()">Match ${aiTodo} with AI</button>`:''}</div>
 <input id="ptiQ" placeholder="Search name or barcode" value="${esc(window._pti.q)}" oninput="window._pti.q=this.value;payTabItemsList()">
 <div id="ptiList" style="margin-top:8px"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);payTabItemsList()}
function payTabItemsList(){const f=window._pti.filter,q=window._pti.q.toLowerCase().trim();
 const rows=window._ptiItems.filter(i=>(f==='all'||i._src.k===f||(f==='invoice'&&i._src.k==='typed'))&&(!q||(i.name+' '+i.barcode+' '+(i.vendor_code||'')).toLowerCase().includes(q)));
 $('ptiList').innerHTML=(rows.slice(0,60).map(i=>`<div class="task"><div class="task-main"><b>${esc(i.name)}</b> ${i._src.cost!=null?`<b>${payMoney(i._src.cost)}</b>`:''}
  <div class="task-meta">${esc(i.barcode)}${i.vendor_code?' · '+esc(i.supplier||'')+' #'+esc(i.vendor_code):''}${i.retail_price!=null?' · sells '+payMoney(Number(i.retail_price)):''}<br>${esc(i._src.label)}</div></div>
  <div style="white-space:nowrap">${i._src.k==='check'?`<button class="btn small primary" onclick="payPbConfirm('${esc(i.barcode)}')">✓</button> `:''}<button class="btn small" onclick="payTabLink('${esc(i.barcode)}','${esc(i.name).replace(/'/g,'&#39;')}')">Change</button></div></div>`).join('')||'<div class="empty">Nothing here.</div>')+(rows.length>60?`<div class="smalltext">Showing 60 of ${rows.length} — search to narrow down.</div>`:'')}
async function payTabLinkDecide(id,ok){const {data,error}=await client.rpc('storeops_tab_link_decide',{p_id:id,p_ok:ok});if(error)return toast(error.message);
 toast(ok?'Saved — that barcode now scans as this item':`Marked wrong${data?.unpriced?` · ${data.unpriced} tab line${data.unpriced>1?'s':''} need a price`:''}`);payTabItemsModal()}
async function payPbConfirm(barcode){const {error}=await client.from('tab_items').update({match_status:'confirmed',updated_at:new Date().toISOString()}).eq('barcode',barcode);if(error)return toast(error.message);
 const it=window._ptiItems.find(i=>i.barcode===barcode);if(it){it.match_status='confirmed';it._src={...it._src,k:'invoice',label:it._src.label.replace(/^(AI|Name) match — check: /,'Invoice: ')}}payTabItemsList()}

/* ---------- pricebook import ---------- */
const PB_COLS={barcode:/upc|barcode|bar code|plu|ean|gtin|scan/i,name:/desc|name|item(?! *(#|no|num|code))|product/i,cost:/cost/i,retail:/retail|price|sell/i,vendor:/vendor|supplier|item *(#|no|num|code)|sku|order *code/i,dept:/dept|department|category|group/i};
async function payPbRead(files){files=[...(files||[])];if(!files.length)return;
 if(files.some(f=>/\.pdf$/i.test(f.name)||f.type==='application/pdf'))return payPbReadPdfs(files);
 const file=files[0];let rows;
 try{const wb=XLSX.read(await file.arrayBuffer(),{type:'array',raw:false});const ws=wb.Sheets[wb.SheetNames[0]];rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:''})}catch(e){return toast('Could not read that file')}
 // the header row is the first row (of the first 15) that names a barcode column
 let h=rows.slice(0,15).findIndex(r=>r.some(c=>PB_COLS.barcode.test(String(c))));if(h<0)h=0;
 const head=rows[h].map(c=>String(c).trim());const guess={};
 for(const [k,re] of Object.entries(PB_COLS)){const idx=head.findIndex((c,i)=>re.test(c)&&!Object.values(guess).includes(i)&&!(k==='name'&&PB_COLS.barcode.test(c))&&!(k==='retail'&&/cost/i.test(c))&&!(k==='vendor'&&PB_COLS.barcode.test(c)));if(idx>=0)guess[k]=idx}
 window._pb={file:file.name,rows:rows.slice(h+1),head,map:guess};
 const sel=k=>`<select data-pb="${k}" style="width:auto;padding:4px" onchange="window._pb.map['${k}']=this.value===''?undefined:+this.value;payPbPreview()"><option value="">— none —</option>${head.map((c,i)=>`<option value="${i}" ${guess[k]===i?'selected':''}>${esc(c||'Column '+(i+1))}</option>`).join('')}</select>`;
 modal(`<h2>Upload pricebook</h2><div class="smalltext">${esc(file.name)} · ${window._pb.rows.length} rows. Check the columns, then import. Existing matches you've confirmed are kept.</div>
 <div class="table-wrap"><table class="table"><tbody>
  <tr><td>Barcode / UPC <b>*</b></td><td>${sel('barcode')}</td></tr><tr><td>Item name <b>*</b></td><td>${sel('name')}</td></tr>
  <tr><td>Supplier item # <span class="smalltext">(best for matching)</span></td><td>${sel('vendor')}</td></tr><tr><td>Cost</td><td>${sel('cost')}</td></tr><tr><td>Retail price</td><td>${sel('retail')}</td></tr><tr><td>Department</td><td>${sel('dept')}</td></tr>
 </tbody></table></div><div id="pbPrev" class="smalltext"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="pbGo" onclick="payPbImport()">Import</button></div>`);payPbPreview();$('payPbFile')&&($('payPbFile').value='')}
function payPbParse(){const P=window._pb;if(P.parsed)return {items:P.parsed,bad:0};const m=P.map;if(m.barcode==null||m.name==null)return {items:[],bad:P.rows.length};const num=v=>{const n=parseFloat(String(v??'').replace(/[$,\s]/g,''));return Number.isFinite(n)?n:null};
 const by=new Map();let bad=0;
 for(const r of P.rows){const bc=String(r[m.barcode]??'').replace(/\.0+$/,'').replace(/\D/g,'');const name=String(r[m.name]??'').trim();if(bc.length<6||bc.length>14||!name){if(r.some(c=>String(c).trim()))bad++;continue}
  by.set(bc,{barcode:bc,name:name.slice(0,120),vendor_code:m.vendor!=null?String(r[m.vendor]??'').trim()||null:null,pb_cost:m.cost!=null?num(r[m.cost]):null,retail_price:m.retail!=null?num(r[m.retail]):null,department:m.dept!=null?String(r[m.dept]??'').trim()||null:null})}
 return {items:[...by.values()],bad}}
function payPbPreview(){const {items,bad}=payPbParse();const ex=items.slice(0,4);
 $('pbPrev').innerHTML=items.length?`<b>${items.length}</b> items ready${bad?` · ${bad} rows skipped (no barcode or name)`:''}<br>${ex.map(i=>`${esc(i.barcode)} · ${esc(i.name)}${i.pb_cost!=null?' · cost '+payMoney(i.pb_cost):''}`).join('<br>')}`:'<span style="color:var(--bad)">Choose the barcode and name columns.</span>';$('pbGo').disabled=!items.length}
async function payPbReadPdfs(files){modal(`<h2>Upload pricebook</h2><div id="pbPrev" class="smalltext">Reading ${files.length} report${files.length>1?'s':''}…</div><div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="pbGo" disabled onclick="payPbImport()">Import</button></div>`);
 try{const all=new Map(),per=[];
  for(const f of files){const pages=await payPagesFromPdf(await f.arrayBuffer());const r=PAY.parseRetailItemReport(pages);
   if(!r.items.length){per.push(`${esc(f.name)}: <span style="color:var(--bad)">no items found — is this the POS Retail Item Report?</span>`);continue}
   for(const it of r.items){const {case_cost,pack,...x}=it;all.set(x.barcode,{...x,pb_pack:pack??null,pb_case_cost:case_cost??null,pb_supplier:x.supplier||null})}
   per.push(`${esc(r.supplier||f.name)}: <b>${r.items.length}</b> items${r.business_unit?' (store '+esc(r.business_unit)+')':''}`)}
  window._pb={file:files.map(f=>f.name).join(', '),parsed:[...all.values()]};
  $('pbPrev').innerHTML=per.join('<br>')+(all.size?`<br><br><b>${all.size}</b> items ready. Each is priced from your newest invoice for its supplier item #; until one comes in, the report's cost (case cost ÷ package) is used.`:'');$('pbGo').disabled=!all.size;
  if($('payPbFile'))$('payPbFile').value=''}
 catch(e){$('pbPrev').innerHTML=`<span style="color:var(--bad)">Could not read the report: ${esc(e.message)}</span>`}}
async function payPbImport(){const {items}=payPbParse();if(!items.length)return;const btn=$('pbGo');btn.disabled=true;const say=t=>{$('pbPrev').innerHTML=t};
 try{const now=new Date().toISOString();
  for(let i=0;i<items.length;i+=500){say(`Saving items ${i+1}–${Math.min(i+500,items.length)} of ${items.length}…`);
   const {error}=await client.from('tab_items').upsert(items.slice(i,i+500).map(x=>({...x,from_pricebook:true,updated_at:now})),{onConflict:'barcode'});if(error)throw error}
  const m=await payPbAutoMatch(t=>say(t));const rp=await client.rpc('storeops_tab_reprice_all');
  say(`✓ ${items.length} items imported${m.matched?` · ${m.matched} matched to invoice products by name`:''}${rp.data?` · ${rp.data} waiting tab item${rp.data>1?'s':''} priced`:''}.`);
  toast('Pricebook imported');setTimeout(()=>payTabItemsModal('check'),900)}
 catch(e){btn.disabled=false;say(`<span style="color:var(--bad)">Import stopped: ${esc(e.message)}</span>`)}}
async function payPbAutoMatch(progress){let after='',matched=0,checked=0;
 for(let guard=0;guard<200;guard++){const {data,error}=await client.rpc('storeops_tab_automatch',{p_after:after,p_limit:300});if(error)throw error;matched+=data.matched;checked+=data.checked;progress?.(`Matching to invoices… ${checked} checked, ${matched} matched`);if(!data.more)break;after=data.last}
 return {matched,checked}}
/* keep matches current as invoices are added: re-run quietly once per session when Payroll opens */
let payPbAutoDone=false;
async function payPbAutoBg(){if(payPbAutoDone)return;payPbAutoDone=true;try{const {count}=await client.from('tab_items').select('barcode',{count:'exact',head:true}).in('match_status',['none','auto']);if(!count)return;await payPbAutoMatch();await client.rpc('storeops_tab_reprice_all')}catch(e){console.warn('pricebook match',e)}}
async function payPbAi(){const btn=$('payAiBtn');const todo=window._ptiItems.filter(i=>i.match_status==='none'&&!i.vendor_code&&i.manual_cost==null&&i._src.k!=='invoice');if(!todo.length)return;
 let saved=0;try{for(let i=0;i<todo.length;i+=150){btn.disabled=true;btn.textContent=`Matching with AI… ${i}/${todo.length}`;
   const {data,error}=await client.functions.invoke('match-tab-items',{body:{items:todo.slice(i,i+150).map(t=>({key:t.barcode,name:t.name}))}});if(error)throw new Error(data?.error||error.message);
   for(const m of data.matches||[]){const r=await client.from('tab_items').update({supplier:m.supplier,product_code:m.product_code||null,invoice_desc:m.product_code?null:m.description,match_status:'ai',match_score:m.confidence==='high'?0.9:0.7,updated_at:new Date().toISOString()}).eq('barcode',m.key).neq('match_status','confirmed');if(!r.error)saved++}}
  await client.rpc('storeops_tab_reprice_all');toast(`AI matched ${saved} more item${saved===1?'':'s'} — check them under “To check”`);payTabItemsModal('check')}
 catch(e){btn.disabled=false;btn.textContent='Match the rest with AI';toast('AI matching stopped: '+e.message)}}
let payCostRows=null;
async function payTabLink(barcode,name){
 if(!payCostRows){const keep=selectedStoreId;selectedStoreId='ALL';try{payCostRows=(await loadCostHistory()).latest}finally{selectedStoreId=keep}}
 window._ptl={barcode,pick:null};
 modal(`<h2>Price for ${esc(name)}</h2><div class="smalltext">Barcode ${esc(barcode)}</div>
 <div class="field"><label>Name staff will see</label><input id="ptlName" value="${esc(name)}"></div>
 <div class="field"><label>Find it on your invoices</label><input id="ptlQ" placeholder="e.g. coke 591, red bull" oninput="payTabSearch()"></div><div id="ptlHits"></div>
 <div class="field"><label>…or type the cost each</label><input id="ptlCost" type="number" min="0" step="0.01" placeholder="$"></div>
 <div class="modal-actions"><button class="btn" onclick="payTabItemsModal()">Back</button><button class="btn primary" onclick="payTabLinkSave()">Save</button></div>`);
 $('ptlQ').value=name.replace(/^Item /,'');payTabSearch()}
function payTabSearch(){const q=$('ptlQ').value.toLowerCase().split(/\s+/).filter(Boolean);const out=$('ptlHits');if(!q.length){out.innerHTML='';return}
 const hits=(payCostRows||[]).filter(r=>q.every(w=>(r.desc+' '+r.code+' '+r.supplier).toLowerCase().includes(w))).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8);
 out.innerHTML=hits.length?hits.map((h,i)=>`<label class="task" style="cursor:pointer"><input type="radio" name="ptlPick" style="width:auto" onchange="window._ptl.pick=${JSON.stringify({supplier:h.supplier,code:h.code,desc:h.desc}).replace(/"/g,'&quot;')}"> <div class="task-main"><b>${esc(h.desc)}</b><div class="task-meta">${esc(h.supplier)} · ${esc(h.code)} · ${payMoney(h.unit)} each (invoice ${esc(h.date)})</div></div></label>`).join(''):'<div class="smalltext">No invoice products match. Type the cost instead.</div>'}
async function payTabLinkSave(){const L=window._ptl;const name=$('ptlName').value.trim();const cost=$('ptlCost').value;if(!name)return toast('Enter a name');if(!L.pick&&cost==='')return toast('Pick an invoice product or type a cost');
 const row={barcode:L.barcode,name,supplier:L.pick?.supplier||null,product_code:L.pick?.code||null,invoice_desc:L.pick&&!L.pick.code?L.pick.desc:null,manual_cost:L.pick?null:parseFloat(cost),match_status:'confirmed',match_score:null,updated_at:new Date().toISOString()};
 let r=await client.from('tab_items').upsert(row,{onConflict:'barcode'});if(r.error)return toast(r.error.message);
 r=await client.rpc('storeops_tab_reprice',{p_barcode:L.barcode});if(r.error)return toast(r.error.message);
 toast(r.data?`Saved — ${r.data} waiting item${r.data>1?'s':''} priced`:'Saved');await payReload();payTabItemsModal()}

/* ---------- final schedule for payroll ---------- */
function payFinalModal(){const own=selectedStoreId!=='ALL'?selectedStoreId:'';
 modal(`<h2>Upload final schedule</h2><div class="smalltext">Use the same schedule workbook, with the changes that actually happened. It replaces the hours for those weeks in Payroll only — the staff schedule isn't changed.</div>
 <div class="field"><label>Store</label><select id="payFinStore">${stores.map(s=>`<option value="${s.id}" ${s.id===own?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div>
 <div class="field"><label>Schedule workbook (.xlsx)</label><input id="payFinFile" type="file" accept=".xlsx,.xls"></div><div id="payFinOut"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="payFinBtn" onclick="payFinalRead()">Read schedule</button></div>`)}
async function payFinalRead(){const f=$('payFinFile').files[0],store=$('payFinStore').value;if(!f)return toast('Choose the schedule workbook');
 let wb;try{wb=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:false})}catch(e){return toast('Could not read that file')}
 const grids=findScheduleGrids(wb);if(!grids.length)return toast('No "Weekly Work Schedule" grid found in that file');
 const active=employees.filter(e=>e.active!==false);const local=active.filter(e=>e.store_id===store);
 const byWeek=new Map(),unknown=new Set(),yearNotes=new Set();
 for(const g of grids){const ws=schWeekStart(g.weekStartSerial),week=toISODate(ws.week);if(ws.fixed)yearNotes.add(schYearNote(ws));if(!byWeek.has(week))byWeek.set(week,[]);
  for(const {name,row} of g.employeeRows){const emp=local.find(e=>e.full_name.toLowerCase()===name.toLowerCase())||active.find(e=>e.full_name.toLowerCase()===name.toLowerCase());
   for(let di=0;di<7;di++){const c=g.dayColIdx[SCHEDULE_DAY_COLS[di]];if(c===undefined)continue;const ps=parseShiftText(row[c]);if(!ps)continue;if(!emp){unknown.add(name);continue}
    byWeek.get(week).push({store_id:store,week_start:week,employee_id:emp.id,work_date:PAY.add(week,di),start_time:ps.start,end_time:ps.end,label:ps.label,_name:emp.full_name})}}}
 const bad=[...byWeek.keys()].filter(w=>PAY.dow(w)!==5);
 window._payFinal={store,weeks:byWeek,file:f.name};
 const list=[...byWeek.entries()].map(([w,rs])=>{const h=rs.reduce((n,r)=>n+PAY.shiftMinutes(r.start_time,r.end_time),0)/60;return `<li>Week of <b>${payFmt(w)}</b>: ${rs.length} shifts, ${payH(h)} h, ${(n=>n+(n===1?' person':' people'))(new Set(rs.map(r=>r.employee_id)).size)}${PAYUI.data.finalSet.has(store+'|'+w)?' <span class="badge">replaces the earlier final schedule</span>':''}</li>`}).join('');
 $('payFinOut').innerHTML=`${[...yearNotes].map(n=>`<div class="notice">📅 ${esc(n)}</div>`).join('')}<ul>${list}</ul>${unknown.size?`<div class="notice">Not matched to anyone in StoreOps (their hours are left out): <b>${[...unknown].map(esc).join(', ')}</b>. Check the spelling matches their StoreOps name.</div>`:''}${bad.length?'<div class="notice">A week in this file doesn\'t start on a Friday — check the "Week start" date.</div>':''}`;
 $('payFinBtn').textContent='Use for payroll';$('payFinBtn').onclick=payFinalSave}
async function payFinalSave(){const F=window._payFinal;if(!F)return;$('payFinBtn').disabled=true;
 try{for(const [w,rs] of F.weeks){let r=await client.from('payroll_hours').delete().eq('store_id',F.store).eq('week_start',w);if(r.error)throw r.error;
   if(rs.length){r=await client.from('payroll_hours').insert(rs.map(({_name,...x})=>x));if(r.error)throw r.error}
   r=await client.from('payroll_final_weeks').upsert({store_id:F.store,week_start:w,file_name:F.file,uploaded_at:new Date().toISOString()},{onConflict:'store_id,week_start'});if(r.error)throw r.error}
  closeModal();toast('Final schedule saved for payroll');payReload()}
 catch(e){$('payFinBtn').disabled=false;toast(e.message)}}

/* ---------- pay stubs (owner) ---------- */
function payStubCardHtml(){const D=PAYUI.data;const by=new Map();for(const s of D.stubs){if(!by.has(s.payday))by.set(s.payday,[]);by.get(s.payday).push(s)}
 const unmatched=D.emps.filter(e=>!e.profile_id&&!e.no_login&&!String(e.employee_no).startsWith('manual-'));
 return `<div class="row between" style="flex-wrap:wrap;gap:8px"><div class="section-title" style="margin:0">4. Pay stubs</div><label class="btn primary" style="cursor:pointer">Upload Ceridian stubs<input id="payStubFiles" type="file" accept=".pdf,.zip,application/pdf,application/zip" multiple hidden onchange="payUploadStubs(this.files)"></label></div>
 <div class="smalltext" style="margin:6px 0">Upload the PDF (or the zip from Ceridian's email). Each person sees only their own stub under <b>My Pay Stubs</b> and gets a notification. Stubs older than 12 months are removed — Ceridian keeps 3 years.</div>
 <div id="payStubOut"></div>
 ${unmatched.length?`<div class="notice">${unmatched.length} Ceridian name${unmatched.length>1?'s':''} not matched to a StoreOps person yet. <button class="btn small" onclick="payMatchModal()">Match people</button></div>`:''}
 ${by.size?`<div class="table-wrap"><table class="table"><thead><tr><th>Payday</th><th>Period</th><th>Stubs</th><th></th></tr></thead><tbody>${[...by.entries()].map(([d,ss])=>`<tr><td><b>${payFmt(d)}</b></td><td>${payFmtShort(ss[0].period_start)} – ${payFmtShort(ss[0].period_end)}</td><td>${ss.length}${ss.some(s=>!s.profile_id)?` <span class="smalltext">(${ss.filter(s=>!s.profile_id).length} owner-only)</span>`:''}</td><td><button class="btn small" onclick="payStubList('${d}')">View</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No pay stubs uploaded yet.</div>'}`}
function payStubList(d){const ss=PAYUI.data.stubs.filter(s=>s.payday===d).sort((a,b)=>String(a.full_name).localeCompare(b.full_name));
 modal(`<h2>Pay stubs · payday ${payFmt(d)}</h2><div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>StoreOps</th><th>Gross</th><th>Net</th><th></th></tr></thead><tbody>${ss.map(s=>{const p=employees.find(e=>e.id===s.profile_id);return `<tr><td>${esc(s.full_name)}<div class="smalltext">#${esc(s.employee_no)}</div></td><td>${p?esc(p.full_name):'<span class="smalltext">owner only</span>'}</td><td>${payMoney(s.gross)}</td><td>${payMoney(s.net)}</td><td><button class="btn small" onclick="payOpenStub('${s.id}')">Open</button></td></tr>`}).join('')}</tbody></table></div>
 <div class="modal-actions"><button class="btn danger" onclick="payDeleteRun('${d}')">Delete this payday's stubs</button><button class="btn" onclick="closeModal()">Close</button></div>`)}
async function payOpenStub(id){const s=(PAYUI.data?.stubs||window._myStubs||[]).find(x=>x.id===id);if(!s)return;const w=window.open('','_blank');
 const {data,error}=await client.storage.from(PAYBUCKET).createSignedUrl(s.file_path,300);if(error){w?.close();return toast(error.message)}
 if(w)w.location=data.signedUrl;else location.href=data.signedUrl}
async function payDeleteRun(d){const ss=PAYUI.data.stubs.filter(s=>s.payday===d);if(!confirm(`Delete all ${ss.length} pay stubs for payday ${d}? Staff will no longer see them in StoreOps (Ceridian still has them). This can't be undone.`))return;
 await payRemoveStubs(ss);closeModal();toast('Deleted');payReload()}
async function payRemoveStubs(ss){if(!ss.length)return;const paths=ss.map(s=>s.file_path);for(let i=0;i<paths.length;i+=100)await client.storage.from(PAYBUCKET).remove(paths.slice(i,i+100));
 const {error}=await client.from('pay_stubs').delete().in('id',ss.map(s=>s.id));if(error)toast(error.message)}
let payCleaned=false;
async function payCleanupOld(){if(payCleaned||profile?.role!=='owner')return;payCleaned=true;
 const cutoff=PAY.add(dateISO(),-365);const {data}=await client.from('pay_stubs').select('id,file_path').lt('payday',cutoff).limit(500);if(data?.length)await payRemoveStubs(data)}

async function payPagesFromPdf(buf){const pdfjs=await payPdf();const doc=await pdfjs.getDocument({data:new Uint8Array(buf.slice(0))}).promise;const pages=[];
 for(let p=1;p<=doc.numPages;p++){const pg=await doc.getPage(p);const tc=await pg.getTextContent();const rows=[];
  for(const it of tc.items){if(!it.str||!it.str.trim())continue;const y=it.transform[5];let r=rows.find(r=>Math.abs(r.y-y)<=2.5);if(!r){r={y,a:[]};rows.push(r)}r.a.push({x:it.transform[4],s:it.str.trim()})}
  pages.push(rows.sort((a,b)=>b.y-a.y).map(r=>r.a.sort((p,q)=>p.x-q.x)))}
 return pages}
async function payUploadStubs(fileList){
 const files=[...(fileList||[])];if(!files.length)return;const out=$('payStubOut');out.innerHTML='<div class="notice">Reading pay stubs…</div>';
 try{await payScript('./vendor/pdf-lib.min.js','PDFLib');
  const pdfs=[];for(const f of files){const buf=await f.arrayBuffer();
   if(/\.zip$/i.test(f.name)||f.type.includes('zip')){await payScript('./vendor/fflate.min.js','fflate');const z=fflate.unzipSync(new Uint8Array(buf));for(const [n,b] of Object.entries(z))if(/\.pdf$/i.test(n)&&!n.startsWith('__MACOSX'))pdfs.push({name:n,buf:b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)})}
   else pdfs.push({name:f.name,buf})}
  if(!pdfs.length)throw new Error('No PDF found in what you chose');
  const {data:emps}=await client.from('payroll_employees').select('*');const E=new Map((emps||[]).map(e=>[e.employee_no,e]));
  const people=employees.filter(e=>e.active!==false);let added=0,dup=0,notStub=0;const notify=new Map(),newMatches=[];
  for(const pdf of pdfs){const pages=await payPagesFromPdf(pdf.buf);const src=await PDFLib.PDFDocument.load(pdf.buf,{ignoreEncryption:true});
   for(let i=0;i<pages.length;i++){const st=PAY.parseStubRows(pages[i]);if(!st){if(pages[i].length)notStub++;continue}
    if(!st.sequence_no||!st.payday||!st.period_start)throw new Error(`Page ${i+1} of ${pdf.name} looks like a pay stub but the dates couldn't be read`);
    const ex=await client.from('pay_stubs').select('id').eq('sequence_no',st.sequence_no).maybeSingle();if(ex.data){dup++;continue}
    // who is it?
    let e=E.get(st.employee_no);let pid=e?.profile_id||null;
    if(!e){const m=PAY.matchName(st.full_name,people);const taken=new Set([...E.values()].map(x=>x.profile_id).filter(Boolean));
     if(m.sure&&!taken.has(m.person.id)){pid=m.person.id;newMatches.push(st.full_name+' → '+m.person.full_name)}
     e={employee_no:st.employee_no,full_name:st.full_name,profile_id:pid,no_login:false};
     // a rate typed in by hand for this person is replaced by the Ceridian record
     if(pid){const man=[...E.values()].find(x=>x.profile_id===pid&&String(x.employee_no).startsWith('manual-'));if(man){await client.from('payroll_employees').delete().eq('employee_no',man.employee_no);E.delete(man.employee_no)}}}
    const upd={employee_no:st.employee_no,full_name:st.full_name,profile_id:e.profile_id??pid,salaried:st.salaried,updated_at:new Date().toISOString()};
    const newest=!e.stub_payday||st.payday>=e.stub_payday;
    if(newest){upd.stub_payday=st.payday;if(st.rate)upd.hourly_rate=st.rate;upd.vac_mode=st.vac_mode;if(st.vac_pct)upd.vac_pct=st.vac_pct}
    const ur=await client.from('payroll_employees').upsert(upd,{onConflict:'employee_no'});if(ur.error)throw ur.error;E.set(st.employee_no,{...e,...upd,stub_payday:newest?st.payday:e.stub_payday});
    // split the page out and store it privately
    const one=await PDFLib.PDFDocument.create();const [pg]=await one.copyPages(src,[i]);one.addPage(pg);const bytes=await one.save();
    const path=`stubs/${st.payday}/${st.sequence_no.replace(/[^A-Za-z0-9_-]/g,'')}.pdf`;
    const up=await client.storage.from(PAYBUCKET).upload(path,new Blob([bytes],{type:'application/pdf'}),{upsert:true,contentType:'application/pdf'});if(up.error)throw up.error;
    const row={sequence_no:st.sequence_no,employee_no:st.employee_no,profile_id:upd.profile_id||null,full_name:st.full_name,period_start:st.period_start,period_end:st.period_end,payday:st.payday,
     reg_hours:st.reg_hours,reg_amount:st.reg_amount,vac_amount:st.vac_amount,stat_amount:st.stat_amount,gross:st.gross,net:st.net,lines:st.lines,file_path:path};
    const ins=await client.from('pay_stubs').insert(row);if(ins.error)throw ins.error;added++;
    if(row.profile_id&&employees.find(x=>x.id===row.profile_id)?.role!=='owner')notify.set(row.profile_id,st.payday)}}
  for(const [pid,day] of notify)await client.from('notifications').insert({employee_id:pid,store_id:null,title:'Your pay stub is ready',body:`Your pay stub for payday ${payFmt(day)} is in StoreOps under My Pay Stubs.`,notification_type:'paystub'});
  await payReload();const o=$('payStubOut');
  if(o)o.innerHTML=`<div class="notice">✓ ${added} pay stub${added===1?'':'s'} added${dup?` · ${dup} already uploaded`:''}${notify.size?` · ${notify.size} staff notified`:''}.${newMatches.length?`<div class="smalltext">Matched by name: ${newMatches.map(esc).join(', ')}</div>`:''}${notStub&&!added&&!dup?'<div>No Ceridian pay stubs were found in that file.</div>':''}</div>`;
  if(PAYUI.data.emps.some(e=>!e.profile_id&&!e.no_login&&!String(e.employee_no).startsWith('manual-')))payMatchModal()}
 catch(e){out.innerHTML=`<div class="error">Pay stub upload stopped: ${esc(e.message)}</div>`}}

function payMatchModal(){const un=PAYUI.data.emps.filter(e=>!String(e.employee_no).startsWith('manual-')).sort((a,b)=>(!!a.profile_id||a.no_login)-(!!b.profile_id||b.no_login)||a.full_name.localeCompare(b.full_name));
 const people=employees.filter(e=>e.active!==false).sort((a,b)=>a.full_name.localeCompare(b.full_name));
 modal(`<h2>Match Ceridian names to StoreOps</h2><div class="smalltext">Each person will only see stubs matched to them. Choose “No StoreOps login” for anyone (like you) whose stub should stay owner-only.</div>
 <div class="table-wrap"><table class="table"><thead><tr><th>Ceridian</th><th>StoreOps person</th></tr></thead><tbody>${un.map(e=>{const sug=!e.profile_id&&!e.no_login?PAY.matchName(e.full_name,people).person:null;
  return `<tr><td><b>${esc(e.full_name)}</b><div class="smalltext">#${esc(e.employee_no)}</div></td><td><select data-emp="${esc(e.employee_no)}" class="payMatchSel"><option value="">— not matched yet —</option><option value="none" ${e.no_login?'selected':''}>No StoreOps login (owner only)</option>${people.map(p=>`<option value="${p.id}" ${(e.profile_id||sug?.id)===p.id?'selected':''}>${esc(p.full_name)}${p.role==='owner'?' (owner)':''}</option>`).join('')}</select>${sug?'<div class="smalltext">suggested — please check</div>':''}</td></tr>`}).join('')}</tbody></table></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Later</button><button class="btn primary" onclick="paySaveMatches()">Save</button></div>`)}
async function paySaveMatches(){const sels=[...document.querySelectorAll('.payMatchSel')];const chosen=sels.map(s=>s.value).filter(v=>v&&v!=='none');
 if(new Set(chosen).size!==chosen.length)return toast('The same StoreOps person is picked twice');
 const notify=[];
 try{for(const s of sels){const no=s.dataset.emp,v=s.value;const e=PAYUI.data.emps.find(x=>x.employee_no===no);const pid=v&&v!=='none'?v:null,noLogin=v==='none';
   if((e.profile_id||null)===pid&&!!e.no_login===noLogin)continue;
   if(pid){const other=PAYUI.data.emps.find(x=>x.profile_id===pid&&x.employee_no!==no);if(other){if(String(other.employee_no).startsWith('manual-'))await client.from('payroll_employees').delete().eq('employee_no',other.employee_no);else await client.from('payroll_employees').update({profile_id:null}).eq('employee_no',other.employee_no)}}
   let r=await client.from('payroll_employees').update({profile_id:pid,no_login:noLogin,updated_at:new Date().toISOString()}).eq('employee_no',no);if(r.error)throw r.error;
   r=await client.from('pay_stubs').update({profile_id:pid}).eq('employee_no',no);if(r.error)throw r.error;if(pid)notify.push(pid)}
  for(const pid of notify)await client.from('notifications').insert({employee_id:pid,store_id:null,title:'Your pay stubs are in StoreOps',body:'You can now see your pay stubs under My Pay Stubs.',notification_type:'paystub'});
  closeModal();toast('Saved');payReload()}catch(e){toast(e.message)}}

/* ---------- Staff: My Pay Stubs ---------- */
async function renderMyStubs(){const c=$('content');c.innerHTML='<div class="card">Loading your pay stubs…</div>';
 const {data,error}=await client.from('pay_stubs').select('id,payday,period_start,period_end,gross,net,reg_hours,file_path').eq('profile_id',profile.id).order('payday',{ascending:false});
 if(error){c.innerHTML=`<div class="error">${esc(error.message)}</div>`;return}window._myStubs=data||[];
 c.innerHTML=`<div class="page-title"><div><h1>My Pay Stubs</h1><div class="muted">Your last 12 months. Older stubs are on Ceridian's website.</div></div></div>
 <div class="card">${(data||[]).length?(data||[]).map(s=>`<div class="task"><div class="task-main"><b>Payday ${payFmt(s.payday)}</b><div class="task-meta">${payFmtShort(s.period_start)} – ${payFmtShort(s.period_end)}${s.reg_hours?` · ${payH(s.reg_hours)} h`:''} · Gross ${payMoney(s.gross)} · Net ${payMoney(s.net)}</div></div><div><button class="btn small primary" onclick="payOpenStub('${s.id}')">Open</button></div></div>`).join(''):'<div class="empty">No pay stubs yet. They appear here after each payday.</div>'}</div>`}

/* ---------- Today card: payroll due ---------- */
if(typeof fillDashToday==='function'){const _payToday=fillDashToday;fillDashToday=async function(){await _payToday();try{await payDashReminder()}catch(e){console.warn('payroll reminder',e)}}}
async function payDashReminder(){if(page!=='dashboard'||(profile?.role!=='owner'&&!leadCan('payroll')))return;let host=$('dashTodayCard');if(!host)return;
 const today=dateISO();const {data}=await client.from('payroll_periods').select('period_start,submitted_at');const sent=new Set((data||[]).filter(r=>r.submitted_at).map(r=>r.period_start));
 const due=[PAY.periodOf(today),PAY.periodOf(PAY.add(PAY.periodOf(today).start,-1))].find(x=>!sent.has(x.start)&&today>=PAY.add(x.end,-1)&&today<=x.payday);
 let el=$('dashPayroll');if(!due){el?.remove();return}
 if(!el){el=document.createElement('div');el.id='dashPayroll'}
 const late=today>due.submit,now=today===due.submit;
 el.innerHTML=`<div class="task" style="border-left:4px solid ${late||now?'var(--bad)':'var(--brand)'}"><div class="task-main"><b>💵 Payroll ${late?'overdue':now?'due today':'due '+payFmt(due.submit)}</b> ${late?'<span class="badge bad">Late</span>':''}<div class="task-meta">${payFmtShort(due.start)} – ${payFmtShort(due.end)} · send to Ceridian by ${payFmt(due.submit)} · payday ${payFmt(due.payday)}</div></div><div><button class="btn small primary" onclick="PAYUI.period=PAY.periodStarting('${due.start}');go('payroll')">Open payroll</button></div></div>`;
 let card=host.querySelector('.card');
 if(!card){host.innerHTML=`<div class="card" style="margin-top:18px"><div class="row between"><div class="section-title" style="margin:0">📅 Today</div><button class="btn small" onclick="go('calendar')">Calendar</button></div></div>`;card=host.querySelector('.card')}
 const t=card.querySelector('.row.between');t.after(el);card.querySelectorAll(':scope > .smalltext').forEach(s=>{if(/Nothing due today/.test(s.textContent))s.remove()})}

/* v44zh: pay rates are blurred until the owner asks to see them; leaving Payroll hides them again. */
window._payShowRates=false;
function payToggleRates(){window._payShowRates=!window._payShowRates;document.body.classList.toggle('pay-show',window._payShowRates);const b=$('payRateToggle');if(b)b.textContent=window._payShowRates?'🙈 Hide pay rates':'👁 Show pay rates'}
{const _payGo=go;go=function(p){if(p!=='payroll'&&window._payShowRates){window._payShowRates=false;document.body.classList.remove('pay-show')}return _payGo.apply(this,arguments)}}
Object.assign(window,{payTimeGroups,payTimeChangesHtml,payTimeBadge,payToggleRates,go});
