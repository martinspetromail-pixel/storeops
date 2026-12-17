/* StoreOps v63 – Labour vs Target (owner only).
   Scheduled hours and estimated wage cost per work week (Friday–Thursday, the payroll week), per store or both,
   against a weekly target the owner sets in hours and/or dollars. Bar chart over time + over/under totals.
   Hours come from the same place as Payroll: the final schedule for weeks one was uploaded, else the live schedule,
   with the Payroll page's unpaid-break rule. Cost = hours × rate + vacation pay + overtime premium (after the
   overtime threshold, both stores together) + an optional "employer costs" %. Stat pay is not included.
   Targets are kept in payroll_settings (owner-only) as JSON with a start week, so a changed target doesn't
   rewrite history. */
const LAB={storeId:null,weeks:13,measure:'hours',group:'week',data:null,busy:false};
const LAB_TARGETS='labour_targets',LAB_EXTRA='labour_extra_pct',LAB_AHEAD=2;
const labOwner=()=>profile?.role==='owner';
const labMoney=n=>n==null?'—':'$'+Math.round(n).toLocaleString('en-CA');
const labHrs=n=>n==null?'—':(Math.round(n*10)/10).toLocaleString('en-CA');
const labFmt=(v,m)=>m==='dollars'?labMoney(v):labHrs(v)+' h';
const labDelta=(v,m)=>{if(v==null)return '—';const a=Math.abs(v);if(a<(m==='dollars'?1:0.05))return 'on target';return (v>0?'▲ ':'▼ ')+(m==='dollars'?labMoney(a):labHrs(a)+' h')+(v>0?' over':' under')};
const labDeltaHtml=(v,m)=>v==null?'—':`<span style="color:${v>0.05?'var(--bad)':'var(--good)'};font-weight:800">${labDelta(v,m)}</span>`;
function labPrefs(){try{const p=JSON.parse(localStorage.getItem('storeops_labour')||'{}');if([8,13,26,52].includes(p.weeks))LAB.weeks=p.weeks;if(p.measure==='dollars')LAB.measure='dollars';if(p.group==='period')LAB.group='period'}catch(e){}}
function labSavePrefs(){try{localStorage.setItem('storeops_labour',JSON.stringify({weeks:LAB.weeks,measure:LAB.measure,group:LAB.group}))}catch(e){}}

/* target in force for a store in the week starting ws (latest entry whose start week is on or before ws) */
function labTargetFor(targets,sid,ws){let best=null;for(const t of targets)if(t.store_id===sid&&t.from<=ws&&(!best||t.from>best.from))best=t;return best}

/* ---------- maths (pure; also used by the test) ---------- */
function labCompute({weekStarts,storeIds,shifts,rates,owners,otHours,extraPct,targets,today}){
 const W=new Map(weekStarts.map(ws=>[ws,{ws,stores:Object.fromEntries(storeIds.map(s=>[s,{min:0,cost:0,noRateMin:0,salariedMin:0}]))}]));
 const byPersonWeek=new Map();
 // overtime is worked out on each person's week at both stores, so group every shift first, then keep the chosen stores
 for(const s of shifts){if(owners.has(s.employee_id))continue;const ws=PAY.weekStart(s.work_date);if(!W.has(ws))continue;
  const k=s.employee_id+'|'+ws;if(!byPersonWeek.has(k))byPersonWeek.set(k,[]);byPersonWeek.get(k).push(s)}
 for(const [k,list] of byPersonWeek){const [pid,ws]=k.split('|');const r=rates.get(pid);const w=W.get(ws);
  const total=list.reduce((n,s)=>n+s.minutes,0),otMin=Math.max(0,total-otHours*60);
  for(const s of list){const st=w.stores[s.store_id];if(!st)continue;st.min+=s.minutes;
   if(r?.salaried){st.salariedMin+=s.minutes;continue}
   if(!(r?.rate>0)){st.noRateMin+=s.minutes;continue}
   const share=total?s.minutes/total:0;// overtime premium split across stores by share of the week's hours
   st.cost+=(s.minutes/60)*r.rate*(1+r.vac/100)+(otMin*share/60)*r.rate*0.5*(1+r.vac/100)}}
 const out=[];
 for(const w of W.values()){const row={ws:w.ws,we:PAY.add(w.ws,6),hours:0,cost:0,noRateHours:0,salariedHours:0,tHours:null,tDollars:null};
  for(const sid of storeIds){const st=w.stores[sid];row.hours+=st.min/60;row.cost+=st.cost*(1+extraPct/100);row.noRateHours+=st.noRateMin/60;row.salariedHours+=st.salariedMin/60;
   const t=labTargetFor(targets,sid,w.ws);row._h=(row._h||0)+(t?.hours!=null?1:0);row._d=(row._d||0)+(t?.dollars!=null?1:0);if(t?.hours!=null)row.tHours=(row.tHours||0)+Number(t.hours);if(t?.dollars!=null)row.tDollars=(row.tDollars||0)+Number(t.dollars)}
  // a combined target only makes sense when every store in the view has one
  if(row._h<storeIds.length)row.tHours=null;if(row._d<storeIds.length)row.tDollars=null;delete row._h;delete row._d;
  row.status=row.we<today?'done':row.ws<=today?'current':'ahead';out.push(row)}
 return out.sort((a,b)=>a.ws.localeCompare(b.ws))}
/* two weeks → one pay period (targets add up) */
function labByPeriod(rows){const m=new Map();for(const r of rows){const p=PAY.periodOf(r.ws);let g=m.get(p.start);
  if(!g){g={ws:p.start,we:p.end,hours:0,cost:0,noRateHours:0,salariedHours:0,tHours:null,tDollars:null,weeks:0,statuses:[]};m.set(p.start,g)}
  g.hours+=r.hours;g.cost+=r.cost;g.noRateHours+=r.noRateHours;g.salariedHours+=r.salariedHours;g.weeks++;g.statuses.push(r.status);
  if(r.tHours!=null)g.tHours=(g.tHours||0)+r.tHours;if(r.tDollars!=null)g.tDollars=(g.tDollars||0)+r.tDollars}
 return [...m.values()].map(g=>({...g,status:g.statuses.every(s=>s==='done')?'done':g.statuses.every(s=>s==='ahead')?'ahead':'current'}))}
const labVal=(r,m)=>m==='dollars'?r.cost:r.hours;
const labTgt=(r,m)=>m==='dollars'?r.tDollars:r.tHours;
const labDiff=(r,m)=>labTgt(r,m)==null?null:labVal(r,m)-labTgt(r,m);

/* ---------- loading ---------- */
async function labLoad(){
 const today=dateISO(),cur=PAY.weekStart(today),first=PAY.add(cur,-7*(LAB.weeks-1)),last=PAY.add(cur,7*LAB_AHEAD);const to=PAY.add(last,6);
 const all=q=>payAll(q);
 const [sched,hrs,weeks,emps,sets]=await Promise.all([
  all(()=>client.from('schedules').select('employee_id,store_id,work_date,start_time,end_time').gte('work_date',first).lte('work_date',to).order('work_date')),
  all(()=>client.from('payroll_hours').select('employee_id,store_id,work_date,start_time,end_time,week_start').gte('work_date',first).lte('work_date',to).order('work_date')),
  client.from('payroll_final_weeks').select('store_id,week_start').gte('week_start',first).lte('week_start',last).then(r=>r.data||[]),
  client.from('payroll_employees').select('profile_id,hourly_rate,salaried,vac_pct').then(r=>r.data||[]),
  client.from('payroll_settings').select('*').then(r=>r.data||[])]);
 const S=Object.fromEntries(sets.map(x=>[x.key,x.value]));
 let targets=[];try{targets=JSON.parse(S[LAB_TARGETS]||'[]').filter(t=>t&&t.store_id&&t.from)}catch(e){}
 const finalSet=new Set(weeks.map(w=>w.store_id+'|'+w.week_start)),rule=payBreakRule();
 const shifts=[];
 for(const s of sched){if(finalSet.has(s.store_id+'|'+PAY.weekStart(s.work_date)))continue;shifts.push({employee_id:s.employee_id,store_id:s.store_id,work_date:s.work_date,minutes:PAY.applyBreak(PAY.shiftMinutes(s.start_time,s.end_time),rule)})}
 for(const h of hrs)shifts.push({employee_id:h.employee_id,store_id:h.store_id,work_date:h.work_date,minutes:PAY.applyBreak(PAY.shiftMinutes(h.start_time,h.end_time),rule)});
 const rates=new Map(emps.filter(e=>e.profile_id).map(e=>[e.profile_id,{rate:e.hourly_rate!=null?Number(e.hourly_rate):null,salaried:!!e.salaried,vac:e.vac_pct!=null?Number(e.vac_pct):4}]));
 const weekStarts=[];for(let ws=first;ws<=last;ws=PAY.add(ws,7))weekStarts.push(ws);
 return {today,cur,weekStarts,shifts,rates,finalSet,targets,
  otHours:Number(S.ot_threshold_hours)>0?Number(S.ot_threshold_hours):44,extraPct:Number(S[LAB_EXTRA])>=0?Number(S[LAB_EXTRA]):0,
  owners:new Set(employees.filter(e=>e.role==='owner').map(e=>e.id))}}

/* ---------- page ---------- */
async function renderLabour(){
 const c=$('content');if(!labOwner()){page='dashboard';return render()}
 if(!LAB.storeId){labPrefs();LAB.storeId=selectedStoreId&&selectedStoreId!=='ALL'?selectedStoreId:'BOTH'}
 c.innerHTML=`<div class="page-title"><div><h1>Labour vs Target</h1><div class="muted">Scheduled hours and wage cost each week, against your target</div></div><div class="row"><button class="btn" onclick="labTargetsModal()">🎯 Set targets</button></div></div><div class="card" id="labBody">Loading…</div>`;
 try{LAB.data=await labLoad();labDraw()}catch(e){$('labBody').innerHTML=`<div class="error">Could not load: ${esc(e.message)}</div>`}}
function labPick(k,v){LAB[k]=v;labSavePrefs();if(k==='weeks')return renderLabour();labDraw()}
function labRows(){const D=LAB.data;const sids=LAB.storeId==='BOTH'?stores.map(s=>s.id):[LAB.storeId];
 const rows=labCompute({weekStarts:D.weekStarts,storeIds:sids,shifts:D.shifts,rates:D.rates,owners:D.owners,otHours:D.otHours,extraPct:D.extraPct,targets:D.targets,today:D.today});
 return LAB.group==='period'?labByPeriod(rows):rows}
function labDraw(){
 if(page!=='labour'||!LAB.data)return;const body=$('labBody');if(!body)return;
 const D=LAB.data,m=LAB.measure,rows=labRows(),unit=LAB.group==='period'?'pay period':'week';
 const seg=(k,opts)=>`<div class="row" style="gap:4px;flex-wrap:wrap">${opts.map(([v,l])=>`<button class="btn small ${String(LAB[k])===String(v)?'primary':''}" onclick="labPick('${k}',${typeof v==='number'?v:`'${v}'`})">${l}</button>`).join('')}</div>`;
 const hasT=rows.some(r=>labTgt(r,m)!=null),done=rows.filter(r=>r.status==='done'),cur=rows.find(r=>r.status==='current'),next=rows.find(r=>r.status==='ahead');
 const sumDiff=list=>{const l=list.filter(r=>labTgt(r,m)!=null);return l.length?l.reduce((n,r)=>n+labDiff(r,m),0):null};
 const last4=done.slice(-4),used=done.filter(r=>r.hours>0),avg=used.length?used.reduce((n,r)=>n+labVal(r,m),0)/used.length:null;
 const tile=(val,label,sub)=>`<div class="card"><div class="metric" style="font-size:24px">${val}</div><div class="metric-label">${label}</div>${sub?`<div class="smalltext" style="margin-top:4px">${sub}</div>`:''}</div>`;
 const noRate=rows.reduce((n,r)=>n+r.noRateHours,0),sal=rows.reduce((n,r)=>n+r.salariedHours,0);
 body.innerHTML=`<div class="row between" style="flex-wrap:wrap;gap:10px;margin-bottom:12px">
   <div class="row" style="gap:4px;flex-wrap:wrap">${stores.map(s=>`<button class="btn small ${LAB.storeId===s.id?'primary':''}" onclick="labPick('storeId','${s.id}')">${esc(s.name)}</button>`).join('')}${stores.length>1?`<button class="btn small ${LAB.storeId==='BOTH'?'primary':''}" onclick="labPick('storeId','BOTH')">Both stores</button>`:''}</div>
   ${seg('measure',[['hours','Hours'],['dollars','$ Cost']])}</div>
  <div class="row between" style="flex-wrap:wrap;gap:10px;margin-bottom:14px">${seg('weeks',[[8,'8 wks'],[13,'3 mo'],[26,'6 mo'],[52,'1 yr']])}${seg('group',[['week','By week'],['period','By pay period']])}</div>
  ${hasT?'':`<div class="notice">No ${m==='dollars'?'dollar':'hours'} target set for ${LAB.storeId==='BOTH'?'these stores':'this store'} yet. <a href="#" onclick="labTargetsModal();return false">Set a weekly target</a> to see over / under.</div>`}
  <div class="cards" style="margin-bottom:14px">
   ${tile(cur?labFmt(labVal(cur,m),m):'—',`This ${unit} (scheduled)`,cur?(labTgt(cur,m)!=null?labDeltaHtml(labDiff(cur,m),m)+' · target '+labFmt(labTgt(cur,m),m):'no target'):'')}
   ${tile(next?labFmt(labVal(next,m),m):'—',`Next ${unit} (scheduled so far)`,next&&labTgt(next,m)!=null?labDeltaHtml(labDiff(next,m),m):'')}
   ${tile(last4.length?labDeltaHtml(sumDiff(last4),m):'—',`Last ${last4.length||4} finished ${unit}s, total`,last4.length?labFmt(last4.reduce((n,r)=>n+labVal(r,m),0),m)+' used':'')}
   ${tile(done.length?labDeltaHtml(sumDiff(done),m):'—',`All ${done.length} finished ${unit}s shown`,avg!=null?'average '+labFmt(avg,m)+' a '+unit+(used.length<done.length?` (${used.length} with shifts)`:''):'')}
  </div>
  <div id="labChart" style="position:relative"></div>
  <div class="smalltext" style="margin-top:8px">Hours from the schedule (the final schedule for weeks you uploaded one), ${payBreakRule()==='30over5'?'less a 30 min break on shifts over 5 h':'whole shifts'} — same as Payroll. Cost = hours × each person's rate + vacation pay + overtime after ${D.otHours} h${D.extraPct?` + ${D.extraPct}% employer costs`:''}; stat pay not included.${noRate?` <b style="color:var(--bad)">${labHrs(noRate)} h have no pay rate</b> and aren't in the cost (add rates on Payroll).`:''}${sal?` ${labHrs(sal)} h by salaried staff aren't in the cost.`:''}</div>
  <div class="table-wrap" style="margin-top:14px"><table class="table" id="labTable"><thead><tr><th>${LAB.group==='period'?'Pay period':'Week (Fri–Thu)'}</th><th>Hours</th><th>Target h</th><th>Over / under</th><th>Est. cost</th><th>Target $</th><th>Over / under</th></tr></thead><tbody>
  ${rows.slice().reverse().map(r=>`<tr${r.status==='ahead'?' style="opacity:.7"':''}><td><b>${payFmtShort(r.ws)} – ${payFmtShort(r.we)}</b>${r.status==='current'?' <span class="badge">now</span>':r.status==='ahead'?' <span class="badge">ahead</span>':''}</td>
   <td>${labHrs(r.hours)}</td><td>${r.tHours==null?'—':labHrs(r.tHours)}</td><td>${labDeltaHtml(labDiff(r,'hours'),'hours')}</td>
   <td>${labMoney(r.cost)}${r.noRateHours?` <span class="smalltext" style="color:var(--bad)">+${labHrs(r.noRateHours)} h no rate</span>`:''}</td><td>${r.tDollars==null?'—':labMoney(r.tDollars)}</td><td>${labDeltaHtml(labDiff(r,'dollars'),'dollars')}</td></tr>`).join('')}
  </tbody></table></div>
  <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn small" onclick="labCsv()">⬇ Download CSV</button></div>`;
 const box=$('labChart');LAB._w=box.clientWidth;box.innerHTML=labChartSvg(rows,m,box.clientWidth);labWireChart(rows,m)}

/* ---------- chart: bars = scheduled, dashed step line = target, the part above target in red ---------- */
function labNice(max){if(!(max>0))return {top:10,step:2};const raw=max/4,p=Math.pow(10,Math.floor(Math.log10(raw))),f=raw/p,step=(f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p;return {top:Math.ceil(max/step)*step,step}}
function labChartSvg(rows,m,width){
 if(!rows.length)return '<div class="empty">No weeks.</div>';
 // drawn at the real width of the screen so text stays readable on a phone
 const W=Math.max(300,Math.round(width||760)),narrow=W<500,H=narrow?220:260,L=narrow?46:56,R=10,T=14,B=34,pw=W-L-R,ph=H-T-B,n=rows.length,band=pw/n,bw=Math.max(3,Math.min(34,band-2));
 const max=Math.max(...rows.map(r=>Math.max(labVal(r,m),labTgt(r,m)||0)));const {top,step}=labNice(max*1.05);
 const y=v=>T+ph-(v/top)*ph,x=i=>L+i*band+(band-bw)/2;
 const bar=(x0,y0,y1,w,cls,round)=>{const h=y1-y0;if(h<=0.5)return '';const r=round?Math.min(4,h,w/2):0;
  return `<path class="${cls}" d="M${x0},${y1}V${y0+r}${r?`Q${x0},${y0} ${x0+r},${y0}`:''}H${x0+w-r}${r?`Q${x0+w},${y0} ${x0+w},${y0+r}`:''}V${y1}Z"/>`};
 let g='';for(let v=0;v<=top+1e-9;v+=step){const yy=y(v);g+=`<line x1="${L}" x2="${W-R}" y1="${yy}" y2="${yy}" class="lab-grid"/><text x="${L-6}" y="${yy+4}" text-anchor="end" class="lab-ax">${m==='dollars'?labMoney(v):labHrs(v)}</text>`}
 let bars='',tline='',labels='';const every=Math.max(1,Math.ceil(n/(narrow?4:9)));
 rows.forEach((r,i)=>{const v=labVal(r,m),t=labTgt(r,m),x0=x(i),base=y(0),ahead=r.status==='ahead'?' ahead':'';
  if(t!=null&&v>t){const yt=y(t);bars+=bar(x0,yt+1,base,bw,'lab-bar'+ahead,false)+bar(x0,y(v),yt-1,bw,'lab-over'+ahead,true)}
  else bars+=bar(x0,y(v),base,bw,'lab-bar'+ahead,true);
  if(t!=null){const yt=y(t),a=L+i*band,b=a+band,prev=i>0?labTgt(rows[i-1],m):null;tline+=(prev!=null&&prev!==t?`<line x1="${a}" x2="${a}" y1="${y(prev)}" y2="${yt}" class="lab-target"/>`:'')+`<line x1="${a}" x2="${b}" y1="${yt}" y2="${yt}" class="lab-target"/>`}
  if(i%every===0)labels+=`<text x="${L+i*band+band/2}" y="${H-B+16}" text-anchor="middle" class="lab-ax">${payFmtShort(r.ws)}</text>`});
 const hits=rows.map((r,i)=>`<rect class="lab-hit" data-i="${i}" x="${L+i*band}" y="${T}" width="${band}" height="${ph}" fill="transparent"/>`).join('');
 const hasT=rows.some(r=>labTgt(r,m)!=null),hasOver=rows.some(r=>labTgt(r,m)!=null&&labVal(r,m)>labTgt(r,m)),hasAhead=rows.some(r=>r.status==='ahead');
 const key=(sw,label)=>`<span style="display:inline-flex;align-items:center;gap:6px;margin-right:14px">${sw}${label}</span>`;
 return `<style>.lab-bar{fill:#257de0}.lab-over{fill:#c33b3b}.lab-bar.ahead,.lab-over.ahead{opacity:.45}.lab-target{stroke:#17202a;stroke-width:2;stroke-dasharray:6 4}.lab-grid{stroke:#e5e9f0;stroke-width:1}.lab-ax{font-size:11px;fill:#526176}.lab-hl{fill:rgba(23,32,42,.06)}
  #labTip{position:absolute;pointer-events:none;background:#17202a;color:#fff;border-radius:8px;padding:8px 10px;font-size:12px;line-height:1.45;white-space:nowrap;z-index:3}</style>
  <div class="smalltext" style="margin-bottom:6px">${key('<i style="width:12px;height:12px;border-radius:3px;background:#257de0;display:inline-block"></i>',m==='dollars'?'Estimated cost':'Scheduled hours')}${hasOver?key('<i style="width:12px;height:12px;border-radius:3px;background:#c33b3b;display:inline-block"></i>','Over target'):''}${hasT?key('<svg width="22" height="4"><line x1="0" x2="22" y1="2" y2="2" class="lab-target"/></svg>','Target'):''}${hasAhead?key('<i style="width:12px;height:12px;border-radius:3px;background:#257de0;opacity:.45;display:inline-block"></i>','Scheduled ahead (not worked yet)'):''}</div>
  <svg id="labSvg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${m==='dollars'?'Estimated wage cost':'Scheduled hours'} per ${LAB.group==='period'?'pay period':'week'} against target" style="display:block;touch-action:pan-y">
  ${g}<rect id="labHl" class="lab-hl" x="0" y="${T}" width="${band}" height="${ph}" style="display:none"/>${bars}${tline}<line x1="${L}" x2="${W-R}" y1="${y(0)}" y2="${y(0)}" stroke="#9aa5b4"/>${labels}${hits}</svg>`}
function labWireChart(rows,m){const svg=$('labSvg');if(!svg)return;const box=$('labChart');let tip=$('labTip');
 if(!tip){tip=document.createElement('div');tip.id='labTip';tip.style.display='none';box.appendChild(tip)}
 const hl=$('labHl');
 const show=el=>{const i=+el.dataset.i,r=rows[i];if(!r)return;const t=labTgt(r,m);
  hl.setAttribute('x',el.getAttribute('x'));hl.style.display='';
  tip.innerHTML=`<b>${payFmtShort(r.ws)} – ${payFmtShort(r.we)}</b>${r.status==='ahead'?' · scheduled ahead':r.status==='current'?' · this '+(LAB.group==='period'?'pay period':'week'):''}<br>${labHrs(r.hours)} h${r.tHours!=null?' · target '+labHrs(r.tHours)+' h':''}<br>${labMoney(r.cost)} est.${r.tDollars!=null?' · target '+labMoney(r.tDollars):''}${t!=null?'<br><b>'+labDelta(labDiff(r,m),m)+'</b>':''}`;
  tip.style.display='';const bb=box.getBoundingClientRect(),eb=el.getBoundingClientRect();let left=eb.left-bb.left+eb.width/2-tip.offsetWidth/2;left=Math.max(0,Math.min(bb.width-tip.offsetWidth,left));tip.style.left=left+'px';tip.style.top='28px'};
 const hide=()=>{tip.style.display='none';hl.style.display='none'};
 svg.querySelectorAll('.lab-hit').forEach(el=>{el.addEventListener('mouseenter',()=>show(el));el.addEventListener('click',()=>show(el))});
 svg.addEventListener('mouseleave',hide)}

function labCsv(){const rows=labRows(),name=LAB.storeId==='BOTH'?'both_stores':(stores.find(s=>s.id===LAB.storeId)?.name||'store').toLowerCase().replace(/\W+/g,'_');
 const q=v=>v==null?'':typeof v==='number'?String(Math.round(v*100)/100):`"${String(v).replace(/"/g,'""')}"`;
 const lines=[['start','end','status','hours','target_hours','hours_over_under','est_cost','target_dollars','dollars_over_under','hours_without_rate'].join(',')];
 for(const r of rows)lines.push([r.ws,r.we,r.status,r.hours,r.tHours,labDiff(r,'hours'),r.cost,r.tDollars,labDiff(r,'dollars'),r.noRateHours].map(q).join(','));
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([lines.join('\n')+'\n'],{type:'text/csv'}));a.download=`labour_${name}_${dateISO()}.csv`;document.body.appendChild(a);a.click();a.remove()}

/* ---------- targets ---------- */
function labTargetsModal(){const D=LAB.data;if(!D)return;const cur=D.cur;
 const hist=D.targets.slice().sort((a,b)=>a.store_id.localeCompare(b.store_id)||b.from.localeCompare(a.from));
 modal(`<h2>🎯 Weekly labour targets</h2><div class="smalltext" style="margin-bottom:10px">A target is for one work week (Friday–Thursday) at one store. Fill in hours, dollars or both. It applies from the week you pick until you set a new one, so older weeks keep the target they had.</div>
  ${stores.map(s=>{const t=labTargetFor(D.targets,s.id,cur);return `<div class="card" style="margin-bottom:10px"><b>${esc(s.name)}</b>${t?` <span class="smalltext">now: ${t.hours!=null?labHrs(t.hours)+' h':''}${t.hours!=null&&t.dollars!=null?' · ':''}${t.dollars!=null?labMoney(t.dollars):''} a week</span>`:''}
   <div class="form-grid" style="margin-top:8px"><div class="field"><label>Hours a week</label><input id="labH_${s.id}" type="number" min="0" step="0.5" inputmode="decimal" value="${t?.hours??''}"></div>
   <div class="field"><label>Dollars a week</label><input id="labD_${s.id}" type="number" min="0" step="10" inputmode="decimal" value="${t?.dollars??''}"></div></div></div>`}).join('')}
  <div class="field"><label>Starting the week of</label><select id="labFrom">${[-8,-4,-2,-1,0,1,2].map(k=>{const ws=PAY.add(cur,7*k);return `<option value="${ws}" ${k===0?'selected':''}>${payFmt(ws)}${k===0?' (this week)':''}</option>`}).join('')}</select></div>
  <div class="field"><label>Add for employer costs (CPP, EI, WSIB…), % of wages — optional</label><input id="labExtra" type="number" min="0" max="50" step="0.5" value="${D.extraPct||''}" placeholder="0"></div>
  ${hist.length?`<details style="margin-top:8px"><summary class="smalltext" style="cursor:pointer">Target history (${hist.length})</summary>${hist.map(t=>`<div class="task"><div class="task-main"><b>${esc(payStore(t.store_id))}</b> from ${payFmt(t.from)}<div class="task-meta">${t.hours!=null?labHrs(t.hours)+' h':'— h'} · ${t.dollars!=null?labMoney(t.dollars):'— $'} a week</div></div><button class="btn small danger" onclick="labTargetDelete('${t.store_id}','${t.from}')">Remove</button></div>`).join('')}</details>`:''}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="labSave" onclick="labTargetsSave()">Save</button></div>`)}
async function labPutSetting(key,value){const {error}=await client.from('payroll_settings').upsert({key,value:String(value),updated_at:new Date().toISOString()},{onConflict:'key'});if(error)throw error}
async function labTargetsSave(){const D=LAB.data,from=$('labFrom').value;const num=id=>{const v=$(id).value.trim();if(v==='')return null;const n=Number(v);return n>=0?n:NaN};
 let targets=D.targets.slice(),changed=0;
 for(const s of stores){const h=num('labH_'+s.id),d=num('labD_'+s.id);if(Number.isNaN(h)||Number.isNaN(d))return toast('Targets must be 0 or more');
  const was=labTargetFor(D.targets,s.id,from);if((was?.hours??null)===h&&(was?.dollars??null)===d)continue;
  targets=targets.filter(t=>!(t.store_id===s.id&&t.from===from));targets.push({store_id:s.id,from,hours:h,dollars:d});changed++}
 const ex=$('labExtra').value.trim()===''?0:Number($('labExtra').value);if(!(ex>=0&&ex<=50))return toast('Employer costs must be 0–50%');
 $('labSave').disabled=true;
 try{if(changed)await labPutSetting(LAB_TARGETS,JSON.stringify(targets));if(ex!==D.extraPct)await labPutSetting(LAB_EXTRA,ex);closeModal();toast('Targets saved');renderLabour()}
 catch(e){$('labSave').disabled=false;toast(e.message)}}
async function labTargetDelete(sid,from){if(!confirm('Remove this target?'))return;const targets=LAB.data.targets.filter(t=>!(t.store_id===sid&&t.from===from));
 try{await labPutSetting(LAB_TARGETS,JSON.stringify(targets));closeModal();toast('Removed');renderLabour()}catch(e){toast(e.message)}}

/* ---------- wiring: owner menu after Payroll, route, and a link on the Payroll page ---------- */
if(!ownerNav.some(n=>n[0]==='labour')){const i=ownerNav.findIndex(n=>n[0]==='payroll');ownerNav.splice(i>=0?i+1:ownerNav.length,0,['labour','🎯','Labour vs Target'])}
window.addEventListener('resize',()=>{clearTimeout(window._labRs);window._labRs=setTimeout(()=>{if(page==='labour'&&$('labChart')&&LAB._w!==$('labChart').clientWidth)labDraw()},250)});
{const _labRender=render;render=function(){if(page==='labour'){$('content').classList.remove('is-home');return renderLabour()}return _labRender.apply(this,arguments)}}
{const _labPayDraw=payDraw;payDraw=function(){_labPayDraw.apply(this,arguments);if(!labOwner())return;const t=document.querySelector('#content .page-title');if(t&&!$('labLink')){const d=document.createElement('div');d.id='labLink';d.className='notice';d.innerHTML=`🎯 Scheduled hours and wage cost against your weekly target, over time: <a href="#" onclick="go('labour');return false">Labour vs Target</a>.`;t.after(d)}}}
