/* StoreOps v44y – My Planner: the owner's own goals, to-do lists and calendar, private to the owner.
   On the owner's first visit each day a pop-up asks what he wants to accomplish; the answers become today's to-dos.
   Tables (migration v44y): planner_goals, planner_todos, planner_events, planner_days. */
const PL={goals:[],todos:[],events:[],loaded:false};
const PL_DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const PL_MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function plLoadState(){let s={};try{s=JSON.parse(localStorage.getItem('storeops_planner')||'{}')}catch(e){}
 return {area:['work','personal','both'].includes(s.area)?s.area:'both',tab:s.tab||'today',calView:s.calView||(innerWidth<700?'week':'month'),month:s.month||dateISO().slice(0,7),week:s.week||null,store:!!s.store}}
window.plState=window.plState||plLoadState();
function plSave(){try{localStorage.setItem('storeops_planner',JSON.stringify(plState))}catch(e){}}
function plIsOwner(){return profile?.role==='owner'}
function plAdd(d,n){const x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)}
function plDow(d){return new Date(d+'T12:00:00Z').getUTCDay()}
function plFmt(d){if(!d)return '';const x=new Date(d+'T12:00:00Z');return `${PL_DOW[x.getUTCDay()]} ${PL_MON[x.getUTCMonth()]} ${x.getUTCDate()}`}
function plFmtLong(d){if(!d)return '';const x=new Date(d+'T12:00:00Z');return `${plFmt(d)}${d.slice(0,4)!==dateISO().slice(0,4)?', '+d.slice(0,4):''}`}
function plWhen(d){const t=dateISO();if(!d)return '';if(d===t)return 'Today';if(d===plAdd(t,1))return 'Tomorrow';if(d===plAdd(t,-1))return 'Yesterday';return plFmtLong(d)}
function plDaysTo(d){return Math.round((new Date(d+'T12:00:00Z')-new Date(dateISO()+'T12:00:00Z'))/864e5)}
function plFirstName(){return String(profile?.full_name||'').split(/\s+/)[0]||''}
function plGoal(id){return PL.goals.find(g=>g.id===id)}
/* Work / Personal / Both */
const PL_AREAS={work:{icon:'💼',label:'Work'},personal:{icon:'🏠',label:'Personal'}};
function plArea(x){return x?.area==='personal'?'personal':'work'}
function plAreaOk(x){return plState.area==='both'||plArea(x)===plState.area}
function plNewArea(){return plState.area==='both'?'work':plState.area}
function plAreaTag(x){if(plState.area!=='both')return '';const a=PL_AREAS[plArea(x)];return `<span class="pl-area pl-area-${plArea(x)}" title="${a.label}">${a.icon}</span> `}
function plAreaSwitch(){return `<div class="pl-areas" role="group" aria-label="Show">${[['work','💼 Work'],['personal','🏠 Personal'],['both','Both']].map(([k,l])=>`<button class="pl-areabtn ${plState.area===k?'on':''}" data-area="${k}" onclick="plSetArea('${k}')">${l}</button>`).join('')}</div>`}
function plSetArea(a){plState.area=a;plSave();document.querySelectorAll('.pl-areabtn').forEach(b=>b.classList.toggle('on',b.dataset.area===a));if(page==='planner')plDraw();if(page==='dashboard')plDashCard()}
function plAreaPick(name,val){return `<div class="row" style="gap:14px;margin:4px 0 10px">${Object.entries(PL_AREAS).map(([k,a])=>`<label class="row" style="gap:6px;font-weight:600"><input type="radio" name="${name}" value="${k}" style="width:auto" ${val===k?'checked':''}> ${a.icon} ${a.label}</label>`).join('')}</div>`}
function plPickedArea(name){return document.querySelector(`input[name=${name}]:checked`)?.value||plNewArea()}

async function plLoad(){
 const since=new Date(Date.now()-90*864e5).toISOString(),evFrom=plAdd(dateISO(),-400);
 const [g,o,d,e]=await Promise.all([
  client.from('planner_goals').select('*').order('created_at'),
  client.from('planner_todos').select('*').eq('status','open').order('created_at'),
  client.from('planner_todos').select('*').neq('status','open').gte('done_at',since).order('done_at',{ascending:false}),
  client.from('planner_events').select('*').gte('event_date',evFrom).order('event_date')]);
 const err=[g,o,d,e].find(r=>r.error);if(err)throw err.error;
 PL.goals=g.data||[];PL.todos=[...(o.data||[]),...(d.data||[])];PL.events=e.data||[];PL.loaded=true}

/* ---------- styles ---------- */
(function(){if(document.getElementById('plStyle'))return;const s=document.createElement('style');s.id='plStyle';s.textContent=`
.pl-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 14px}
.pl-tab{border:1px solid #d6dbe4;background:#fff;border-radius:999px;padding:7px 14px;font-weight:700;cursor:pointer}
.pl-tab.on{background:#1d4ed8;color:#fff;border-color:#1d4ed8}
.pl-todo{display:flex;align-items:flex-start;gap:10px;padding:9px 0;border-bottom:1px solid #eef0f4}
.pl-todo:last-child{border-bottom:0}
.pl-check{width:22px!important;height:22px;flex:0 0 22px;margin-top:1px;cursor:pointer}
.pl-todo .pl-t{flex:1;min-width:0;cursor:pointer}
.pl-todo.done .pl-title{text-decoration:line-through;opacity:.55}
.pl-meta{font-size:12px;color:#64748b;margin-top:2px}
.pl-late{color:#b91c1c;font-weight:700}
.pl-add{display:flex;gap:6px;margin-top:10px}
.pl-add input{flex:1}
.pl-goal{border:1px solid #e5e7eb;border-radius:12px;padding:12px;margin:10px 0;background:#fff;cursor:pointer}
.pl-goal:hover{border-color:#94a3b8}
.pl-bar{height:8px;border-radius:99px;background:#e5e7eb;overflow:hidden;margin-top:8px}
.pl-bar i{display:block;height:100%;background:#16a34a;border-radius:99px}
.pl-chip-ev{border-left-color:#7c3aed!important}
.pl-chip-todo{border-left-color:#0891b2!important}
.pl-chip-goal{border-left-color:#16a34a!important}
.pl-chip-store{border-left-color:#94a3b8!important;opacity:.85}
.pl-section{font-size:13px;font-weight:800;text-transform:uppercase;letter-spacing:.03em;color:#475569;margin:14px 0 4px}
.pl-checkin-row{display:flex;gap:8px;align-items:center;margin:6px 0}
.pl-checkin-row input[type=text]{flex:1}
.pl-left{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #eef0f4}
.pl-left select{width:auto}
.pl-areas{display:inline-flex;border:1px solid #d6dbe4;border-radius:12px;overflow:hidden;background:#fff;margin:0 0 10px}
.pl-areabtn{border:0;background:#fff;padding:8px 14px;font-weight:700;cursor:pointer;border-right:1px solid #e5e7eb}
.pl-areabtn:last-child{border-right:0}
.pl-areabtn.on{background:#0f172a;color:#fff}
.pl-area{font-size:13px}
#dashPlannerCard .pl-areas{margin:0}
#dashPlannerCard .pl-areabtn{padding:5px 9px;font-size:12px}
.pl-ci-area{border:1px solid #d6dbe4;background:#fff;border-radius:8px;padding:6px 8px;cursor:pointer;font-size:15px;line-height:1}
`;document.head.appendChild(s)})();

/* ---------- routing and navigation (owner only) ---------- */
if(!ownerNav.some(n=>n[0]==='planner'))ownerNav.splice(1,0,['planner','🎯','My Planner']);
const _plRender=render;
render=function(){if(page==='planner'){if(!plIsOwner()){page='dashboard';return _plRender()}$('content').classList.remove('is-home');return renderPlanner()}return _plRender()};

async function renderPlanner(){
 const c=$('content');
 c.innerHTML=`<div class="page-title"><div><h1>🎯 My Planner</h1><div class="muted">Your own goals, to-dos and calendar · only you can see this</div></div>
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn" onclick="plCheckinOpen(true)">☀️ Plan today</button><button class="btn" onclick="plEditGoal()">+ Goal</button><button class="btn" onclick="plEditTodo()">+ To-do</button><button class="btn primary" onclick="plEditEvent()">+ Event</button></div></div>
  ${plAreaSwitch()}
  <div class="pl-tabs">${[['today','Today'],['goals','Goals'],['todos','To-dos'],['calendar','Calendar']].map(([k,l])=>`<button class="pl-tab ${plState.tab===k?'on':''}" onclick="plTab('${k}')">${l}</button>`).join('')}</div>
  <div id="plBody"><div class="card">Loading…</div></div>`;
 try{await plLoad()}catch(e){$('plBody').innerHTML=`<div class="card"><b>Couldn't load your planner.</b><div class="smalltext">${esc(e.message||String(e))}</div></div>`;return}
 plDraw()}
function plTab(t){plState.tab=t;plSave();document.querySelectorAll('.pl-tab').forEach(b=>b.classList.toggle('on',b.getAttribute('onclick')===`plTab('${t}')`));plDraw()}
function plDraw(){const b=$('plBody');if(!b||page!=='planner')return;
 b.innerHTML=plState.tab==='goals'?plGoalsHtml():plState.tab==='todos'?plTodosHtml():plState.tab==='calendar'?plCalendarHtml():plTodayHtml()}
async function plRefresh(){try{await plLoad()}catch(e){return toast(e.message||String(e))}if(page==='planner')plDraw();if(page==='dashboard')plDashCard()}

/* ---------- to-do rows ---------- */
function plTodoRow(t){const today=dateISO(),late=t.status==='open'&&t.due_date&&t.due_date<today,g=t.goal_id&&plGoal(t.goal_id);
 const meta=[t.due_date?`<span class="${late?'pl-late':''}">${late?'⚠ ':''}${plWhen(t.due_date)}</span>`:'',g?`🎯 ${esc(g.title)}`:'',t.status==='dropped'?'Dropped':'',t.notes?esc(t.notes):''].filter(Boolean).join(' · ');
 return `<div class="pl-todo ${t.status!=='open'?'done':''}" data-todo="${t.id}"><input type="checkbox" class="pl-check" ${t.status==='done'?'checked':''} ${t.status==='dropped'?'disabled':''} onchange="plToggle('${t.id}',this.checked)" aria-label="Done">
  <div class="pl-t" onclick="plEditTodo('${t.id}')"><div class="pl-title">${plAreaTag(t)}${esc(t.title)}</div>${meta?`<div class="pl-meta">${meta}</div>`:''}</div></div>`}
function plQuickAdd(horizon,due,id){return `<form class="pl-add" onsubmit="return plQuickSave(event,'${horizon}','${due||''}','${id}')"><input id="${id}" type="text" placeholder="Add a ${plState.area==='personal'?'personal ':plState.area==='work'?'work ':''}to-do…" autocomplete="off"><button class="btn small primary">Add</button></form>`}
async function plQuickSave(e,horizon,due,id){e.preventDefault();const el=$(id),title=(el?.value||'').trim();if(!title)return false;
 const {error}=await client.from('planner_todos').insert({owner_id:profile.id,title,horizon,due_date:due||null,area:plNewArea()});if(error){toast(error.message);return false}
 el.value='';await plRefresh();setTimeout(()=>$(id)?.focus(),50);return false}
async function plToggle(id,done){const {error}=await client.from('planner_todos').update({status:done?'done':'open',done_at:done?new Date().toISOString():null}).eq('id',id);
 if(error){toast(error.message);return plRefresh()}const t=PL.todos.find(x=>x.id===id);if(t){t.status=done?'done':'open';t.done_at=done?new Date().toISOString():null}
 if(done)toast('Nice — done ✓');if(page==='planner')plDraw();if(page==='dashboard')plDashCard()}

/* ---------- Today tab ---------- */
function plTodayHtml(){const today=dateISO(),wk=plAdd(today,7),todos=PL.todos.filter(plAreaOk);
 const open=todos.filter(t=>t.status==='open');
 const late=open.filter(t=>t.due_date&&t.due_date<today).sort((a,b)=>a.due_date.localeCompare(b.due_date));
 const tod=todos.filter(t=>t.due_date===today&&(t.status==='open'||(t.status==='done'&&String(t.done_at||'').slice(0,10)>=plAdd(today,-1))));
 const soon=open.filter(t=>t.due_date&&t.due_date>today&&t.due_date<=wk).sort((a,b)=>a.due_date.localeCompare(b.due_date));
 const evs=PL.events.filter(e=>e.event_date===today&&plAreaOk(e)).sort((a,b)=>String(a.start_time||'99').localeCompare(String(b.start_time||'99')));
 const goals=PL.goals.filter(g=>plAreaOk(g)&&g.status==='active'&&g.target_date&&g.target_date<=plAdd(today,14)).sort((a,b)=>a.target_date.localeCompare(b.target_date));
 const doneN=tod.filter(t=>t.status==='done').length;
 return `<div class="grid2"><div class="card"><div class="row between"><div class="section-title" style="margin:0">☀️ ${plFmt(today)}</div>${tod.length?`<span class="badge ${doneN===tod.length?'good':''}">${doneN}/${tod.length} done</span>`:''}</div>
   ${late.length?`<div class="pl-section" style="color:#b91c1c">Overdue</div>${late.map(plTodoRow).join('')}`:''}
   <div class="pl-section">Today</div>${tod.length?tod.map(plTodoRow).join(''):'<div class="smalltext">Nothing planned for today yet.</div>'}
   ${plQuickAdd('short',today,'plAddToday')}
   ${evs.length?`<div class="pl-section">Events</div>${evs.map(plEventRow).join('')}`:''}</div>
  <div class="card"><div class="section-title">🎯 Goals coming up</div>${goals.length?goals.map(plGoalCard).join(''):'<div class="smalltext">No goal deadlines in the next 2 weeks.</div>'}
   <div class="pl-section">This week</div>${soon.length?soon.map(plTodoRow).join(''):'<div class="smalltext">Nothing else due this week.</div>'}</div></div>`}
function plEventRow(e){return `<div class="pl-todo" onclick="plEditEvent('${e.id}')" style="cursor:pointer"><div style="font-size:18px">📌</div><div class="pl-t"><div class="pl-title">${plAreaTag(e)}<b>${e.start_time?timeShort(e.start_time)+(e.end_time?'–'+timeShort(e.end_time):'')+' · ':''}</b>${esc(e.title)}</div>${e.notes?`<div class="pl-meta">${esc(e.notes)}</div>`:''}</div></div>`}

/* ---------- Goals tab ---------- */
function plGoalStats(g){const ts=PL.todos.filter(t=>t.goal_id===g.id&&t.status!=='dropped');return {n:ts.length,done:ts.filter(t=>t.status==='done').length}}
function plGoalCard(g){const s=plGoalStats(g),d=g.target_date?plDaysTo(g.target_date):null,late=g.status==='active'&&d!==null&&d<0;
 return `<div class="pl-goal" data-goal="${g.id}" onclick="plEditGoal('${g.id}')"><div class="row between" style="align-items:flex-start;gap:8px"><div><b>${plAreaTag(g)}${g.status==='done'?'✅ ':''}${esc(g.title)}</b>
  <div class="pl-meta">${g.horizon==='long'?'Long term':'Short term'}${g.target_date?` · <span class="${late?'pl-late':''}">${late?'⚠ was due ':'by '}${plFmtLong(g.target_date)}${!late&&d!==null&&d<=60&&g.status==='active'?` (${d===0?'today':d+' day'+(d===1?'':'s')})`:''}</span>`:''}${s.n?` · ${s.done}/${s.n} to-dos done`:''}</div>
  ${g.notes?`<div class="pl-meta">${esc(g.notes)}</div>`:''}</div><b style="font-size:15px">${g.progress}%</b></div><div class="pl-bar"><i style="width:${g.progress}%"></i></div></div>`}
function plGoalsHtml(){const act=h=>PL.goals.filter(g=>plAreaOk(g)&&g.status==='active'&&g.horizon===h).sort((a,b)=>String(a.target_date||'9999').localeCompare(String(b.target_date||'9999')));
 const done=PL.goals.filter(g=>plAreaOk(g)&&g.status!=='active');
 const col=(h,title,sub)=>`<div class="card"><div class="row between"><div><div class="section-title" style="margin:0">${title}</div><div class="smalltext">${sub}</div></div><button class="btn small" onclick="plEditGoal(null,'${h}')">+ Add</button></div>
  ${act(h).length?act(h).map(plGoalCard).join(''):`<div class="empty">No ${h==='long'?'long':'short'}-term goals yet.</div>`}</div>`;
 return `<div class="grid2">${col('long','🏔️ Long term','The big things — months or years away')}${col('short','🏃 Short term','The next few weeks')}</div>
  ${done.length?`<details class="card" style="margin-top:16px"><summary class="section-title" style="cursor:pointer">Finished or dropped (${done.length})</summary>${done.map(plGoalCard).join('')}</details>`:''}`}

/* ---------- To-dos tab ---------- */
function plTodosHtml(){const sorter=(a,b)=>String(a.due_date||'9999').localeCompare(String(b.due_date||'9999'))||String(a.created_at).localeCompare(String(b.created_at));
 const list=h=>{const mine=PL.todos.filter(t=>t.horizon===h&&plAreaOk(t)),open=mine.filter(t=>t.status==='open').sort(sorter),recent=mine.filter(t=>t.status!=='open').slice(0,8);
  return `${open.length?open.map(plTodoRow).join(''):'<div class="smalltext">All clear.</div>'}${plQuickAdd(h,'','plAdd_'+h)}${recent.length?`<details style="margin-top:10px"><summary class="smalltext" style="cursor:pointer;font-weight:700">Recently finished (${recent.length})</summary>${recent.map(plTodoRow).join('')}</details>`:''}`};
 return `<div class="grid2"><div class="card" id="plShort"><div class="section-title">🏃 Short term</div><div class="smalltext" style="margin-bottom:6px">This week and the next few</div>${list('short')}</div>
  <div class="card" id="plLong"><div class="section-title">🏔️ Long term</div><div class="smalltext" style="margin-bottom:6px">Bigger jobs with no rush</div>${list('long')}</div></div>`}

/* ---------- Calendar tab ---------- */
function plItems(date){const out=[];
 for(const e of PL.events)if(e.event_date===date&&plAreaOk(e))out.push({k:'ev',time:e.start_time,area:plArea(e),title:e.title,id:e.id,cls:'pl-chip-ev',icon:'📌'});
 for(const t of PL.todos)if(t.due_date===date&&t.status!=='dropped'&&plAreaOk(t))out.push({k:'todo',area:plArea(t),title:t.title,id:t.id,cls:'pl-chip-todo'+(t.status==='done'?' cal-done':t.due_date<dateISO()?' cal-overdue':''),icon:t.status==='done'?'☑':'☐'});
 for(const g of PL.goals)if(g.target_date===date&&g.status!=='dropped'&&plAreaOk(g))out.push({k:'goal',area:plArea(g),title:g.title,id:g.id,cls:'pl-chip-goal'+(g.status==='done'?' cal-done':''),icon:'🎯'});
 if(plState.store&&typeof calItems==='function'){try{for(const it of calItems(date).filter(i=>i.kind==='event'))out.push({k:'store',time:it.time,title:`${calStoreShort(it.store_id)} · ${it.title}`,cls:'pl-chip-store'+(it.done?' cal-done':''),icon:(CAL_TYPES[it.type]||{}).icon||'📌'})}catch(e){}}
 return out.sort((a,b)=>String(a.time||'99').localeCompare(String(b.time||'99')))}
function plChip(it){return `<div class="cal-chip ${it.cls}" title="${esc(it.title)}">${it.icon} ${it.area?plAreaTag({area:it.area}):''}${it.time?`<span class="cal-time">${timeShort(it.time)}</span> `:''}${esc(it.title)}</div>`}
function plCalendarHtml(){const today=dateISO(),v=plState.calView;
 const head=`<div class="row between" style="flex-wrap:wrap;gap:8px;margin-bottom:10px"><div class="row" style="gap:6px"><button class="btn small" onclick="plCalMove(-1)">‹</button><b id="plCalTitle" style="min-width:150px;text-align:center">${v==='month'?plMonthTitle():plWeekTitle()}</b><button class="btn small" onclick="plCalMove(1)">›</button><button class="btn small" onclick="plCalToday()">Today</button></div>
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="cal-filter ${v==='month'?'on':''}" onclick="plCalView('month')">Month</button><button class="cal-filter ${v==='week'?'on':''}" onclick="plCalView('week')">Week</button><button class="cal-filter ${plState.store?'on':''}" onclick="plCalStore()">🏪 Store events</button></div></div>
  <div class="smalltext" style="margin-bottom:8px"><span class="cal-legend"><i style="background:#7c3aed"></i>Events</span><span class="cal-legend"><i style="background:#0891b2"></i>To-dos</span><span class="cal-legend"><i style="background:#16a34a"></i>Goal deadlines</span>${plState.store?'<span class="cal-legend"><i style="background:#94a3b8"></i>Store calendar</span>':''}</div>`;
 if(v==='week'){const ws=plWeekStart();let h='';for(let i=0;i<7;i++){const d=plAdd(ws,i),its=plItems(d);
   h+=`<div class="cal-day" data-day="${d}" onclick="plDayOpen('${d}')" style="cursor:pointer;padding:10px 0;border-bottom:1px solid #eef0f4"><div class="cal-day-title" ${d===today?'style="color:#2563eb"':''}>${plFmt(d)}${d===today?' · Today':''}</div>${calIsPayday(d)?CAL_PAYBAR:''}${its.length||calIsPayday(d)?its.map(plChip).join(''):'<div class="smalltext">—</div>'}</div>`}
  return `<div class="card">${head}${h}</div>`}
 const [y,m]=plState.month.split('-').map(Number),first=`${plState.month}-01`,start=plAdd(first,-plDow(first)),last=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
 let cells='';for(let d=start;d<=last||plDow(d)!==0;d=plAdd(d,1)){const its=plItems(d);
  cells+=`<div class="cal-cell ${d.slice(0,7)!==plState.month?'cal-out':''} ${d===today?'cal-today':''} ${calIsPayday(d)?'cal-payday':''}" data-day="${d}" onclick="plDayOpen('${d}')">${calPayNum(d)}${its.slice(0,3).map(plChip).join('')}${its.length>3?`<div class="cal-more">+${its.length-3} more</div>`:''}</div>`}
 return `<div class="card">${head}<div class="cal-grid">${PL_DOW.map(d=>`<div class="cal-head">${d}</div>`).join('')}${cells}</div></div>`}
function plMonthTitle(){const [y,m]=plState.month.split('-').map(Number);return `${['January','February','March','April','May','June','July','August','September','October','November','December'][m-1]} ${y}`}
function plWeekStart(){if(!plState.week)plState.week=plAdd(dateISO(),-plDow(dateISO()));return plState.week}
function plWeekTitle(){const ws=plWeekStart();return `${plFmt(ws)} – ${plFmt(plAdd(ws,6))}`}
function plCalMove(n){if(plState.calView==='month'){const [y,m]=plState.month.split('-').map(Number);const d=new Date(Date.UTC(y,m-1+n,1));plState.month=d.toISOString().slice(0,7)}else plState.week=plAdd(plWeekStart(),7*n);plSave();plDraw()}
function plCalToday(){plState.month=dateISO().slice(0,7);plState.week=plAdd(dateISO(),-plDow(dateISO()));plSave();plDraw()}
function plCalView(v){plState.calView=v;if(v==='week'&&plState.month!==dateISO().slice(0,7))plState.week=plAdd(`${plState.month}-01`,-plDow(`${plState.month}-01`));plSave();plDraw()}
function plCalStore(){plState.store=!plState.store;plSave();plDraw()}
function plDayOpen(d){const its=plItems(d);
 modal(`<h2>${plFmtLong(d)}</h2>${calIsPayday(d)?CAL_PAYBAR:''}${its.length?its.map(it=>`<div class="pl-todo" style="cursor:${it.k==='store'?'default':'pointer'}" ${it.k==='ev'?`onclick="plEditEvent('${it.id}')"`:it.k==='todo'?`onclick="plEditTodo('${it.id}')"`:it.k==='goal'?`onclick="plEditGoal('${it.id}')"`:it.k==='note'?`onclick="closeModal();nbGoTo('${it.id}')"`:''}><div>${it.icon}</div><div class="pl-t"><div class="pl-title">${it.time?`<b>${timeShort(it.time)}</b> `:''}${esc(it.title)}</div><div class="pl-meta">${{ev:'Event',todo:'To-do',goal:'Goal deadline',store:'Store calendar',note:'Note'}[it.k]}</div></div></div>`).join(''):'<div class="smalltext">Nothing on this day.</div>'}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button><button class="btn" onclick="plEditTodo(null,'${d}')">+ To-do</button><button class="btn primary" onclick="plEditEvent(null,'${d}')">+ Event</button></div>`)}

/* ---------- edit pop-ups ---------- */
function plHorizonPick(name,val){return `<div class="row" style="gap:14px;margin:4px 0 10px">${[['short','Short term'],['long','Long term']].map(([k,l])=>`<label class="row" style="gap:6px;font-weight:600"><input type="radio" name="${name}" value="${k}" style="width:auto" ${val===k?'checked':''}> ${l}</label>`).join('')}</div>`}
function plEditGoal(id,horizon){const g=id?plGoal(id):null;if(id&&!g)return;
 modal(`<h2>${g?'Edit goal':'New goal'}</h2>
  <label>Goal</label><input id="plgTitle" type="text" value="${esc(g?.title||'')}" placeholder="e.g. Hire a manager for both stores">
  <label style="margin-top:10px;display:block">Work or personal</label>${plAreaPick('plgA',g?plArea(g):plNewArea())}
  <label>Type</label>${plHorizonPick('plgH',g?.horizon||horizon||'short')}
  <label>Target date (optional)</label><input id="plgDate" type="date" value="${g?.target_date||''}">
  <label style="margin-top:10px;display:block">Progress: <b id="plgPctV">${g?.progress||0}%</b></label><input id="plgPct" type="range" min="0" max="100" step="5" value="${g?.progress||0}" oninput="$('plgPctV').textContent=this.value+'%'">
  <label style="margin-top:10px;display:block">Notes (optional)</label><textarea id="plgNotes" rows="3">${esc(g?.notes||'')}</textarea>
  ${g?`<div class="smalltext" style="margin-top:8px">${(()=>{const s=plGoalStats(g);return s.n?`${s.done} of ${s.n} linked to-dos done.`:'Link to-dos to this goal from a to-do\'s edit screen.'})()}</div>`:''}
  <div class="modal-actions">${g?`<button class="btn danger" onclick="plDeleteGoal('${g.id}')">Delete</button>`:''}<button class="btn" onclick="closeModal()">Cancel</button>
   ${g&&g.status==='active'?`<button class="btn" onclick="plSaveGoal('${g.id}','dropped')">Drop</button><button class="btn" onclick="plSaveGoal('${g.id}','done')">✅ Achieved</button>`:g?`<button class="btn" onclick="plSaveGoal('${g.id}','active')">Reopen</button>`:''}
   <button class="btn primary" onclick="plSaveGoal(${g?`'${g.id}'`:'null'})">Save</button></div>`);setTimeout(()=>$('plgTitle')?.focus(),50)}
async function plSaveGoal(id,status){const title=$('plgTitle').value.trim();if(!title)return toast('Give the goal a name.');
 const row={title,area:plPickedArea('plgA'),horizon:document.querySelector('input[name=plgH]:checked')?.value||'short',target_date:$('plgDate').value||null,progress:Number($('plgPct').value)||0,notes:$('plgNotes').value.trim()||null};
 if(status){row.status=status;row.done_at=status==='active'?null:new Date().toISOString();if(status==='done')row.progress=100}
 const r=id?await client.from('planner_goals').update(row).eq('id',id):await client.from('planner_goals').insert({...row,owner_id:profile.id});
 if(r.error)return toast(r.error.message);closeModal();toast(status==='done'?'Goal achieved 🎉':status==='dropped'?'Goal dropped':'Goal saved');plRefresh()}
async function plDeleteGoal(id){if(!confirm('Delete this goal? Its to-dos stay, unlinked.'))return;const {error}=await client.from('planner_goals').delete().eq('id',id);if(error)return toast(error.message);closeModal();toast('Goal deleted');plRefresh()}
function plEditTodo(id,date){const t=id?PL.todos.find(x=>x.id===id):null;if(id&&!t)return;const goals=PL.goals.filter(g=>g.status==='active'||g.id===t?.goal_id);
 modal(`<h2>${t?'Edit to-do':'New to-do'}</h2>
  <label>To-do</label><input id="pltTitle" type="text" value="${esc(t?.title||'')}" placeholder="e.g. Call the bank">
  <label style="margin-top:10px;display:block">Work or personal</label>${plAreaPick('pltA',t?plArea(t):plNewArea())}
  <label>List</label>${plHorizonPick('pltH',t?.horizon||'short')}
  <label>Due date (optional)</label><input id="pltDate" type="date" value="${t?.due_date||date||''}">
  <label style="margin-top:10px;display:block">Goal (optional)</label><select id="pltGoal"><option value="">— none —</option>${goals.map(g=>`<option value="${g.id}" ${t?.goal_id===g.id?'selected':''}>${PL_AREAS[plArea(g)].icon} ${esc(g.title)}</option>`).join('')}</select>
  <label style="margin-top:10px;display:block">Notes (optional)</label><textarea id="pltNotes" rows="2">${esc(t?.notes||'')}</textarea>
  <div class="modal-actions">${t?`<button class="btn danger" onclick="plDeleteTodo('${t.id}')">Delete</button>`:''}<button class="btn" onclick="closeModal()">Cancel</button>${t&&t.status==='open'?`<button class="btn" onclick="plSaveTodo('${t.id}','dropped')">Drop</button>`:t?`<button class="btn" onclick="plSaveTodo('${t.id}','open')">Reopen</button>`:''}<button class="btn primary" onclick="plSaveTodo(${t?`'${t.id}'`:'null'})">Save</button></div>`);setTimeout(()=>$('pltTitle')?.focus(),50)}
async function plSaveTodo(id,status){const title=$('pltTitle').value.trim();if(!title)return toast('Write the to-do first.');
 const row={title,area:plPickedArea('pltA'),horizon:document.querySelector('input[name=pltH]:checked')?.value||'short',due_date:$('pltDate').value||null,goal_id:$('pltGoal').value||null,notes:$('pltNotes').value.trim()||null};
 if(status){row.status=status;row.done_at=status==='open'?null:new Date().toISOString()}
 const r=id?await client.from('planner_todos').update(row).eq('id',id):await client.from('planner_todos').insert({...row,owner_id:profile.id});
 if(r.error)return toast(r.error.message);closeModal();toast(status==='dropped'?'To-do dropped':'To-do saved');plRefresh()}
async function plDeleteTodo(id){if(!confirm('Delete this to-do?'))return;const {error}=await client.from('planner_todos').delete().eq('id',id);if(error)return toast(error.message);closeModal();toast('To-do deleted');plRefresh()}
function plEditEvent(id,date){const e=id?PL.events.find(x=>x.id===id):null;if(id&&!e)return;
 modal(`<h2>${e?'Edit event':'New event'}</h2>
  <label>What</label><input id="pleTitle" type="text" value="${esc(e?.title||'')}" placeholder="e.g. Accountant meeting">
  <label style="margin-top:10px;display:block">Work or personal</label>${plAreaPick('pleA',e?plArea(e):plNewArea())}
  <label>Date</label><input id="pleDate" type="date" value="${e?.event_date||date||dateISO()}">
  <div class="grid2" style="gap:10px;margin-top:10px"><div><label>Start (optional)</label><input id="pleStart" type="time" value="${e?.start_time?.slice(0,5)||''}"></div><div><label>End (optional)</label><input id="pleEnd" type="time" value="${e?.end_time?.slice(0,5)||''}"></div></div>
  <label style="margin-top:10px;display:block">Notes (optional)</label><textarea id="pleNotes" rows="2">${esc(e?.notes||'')}</textarea>
  <div class="modal-actions">${e?`<button class="btn danger" onclick="plDeleteEvent('${e.id}')">Delete</button>`:''}<button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="plSaveEvent(${e?`'${e.id}'`:'null'})">Save</button></div>`);setTimeout(()=>$('pleTitle')?.focus(),50)}
async function plSaveEvent(id){const title=$('pleTitle').value.trim(),date=$('pleDate').value;if(!title)return toast('Give the event a name.');if(!date)return toast('Pick a date.');
 const row={title,area:plPickedArea('pleA'),event_date:date,start_time:$('pleStart').value||null,end_time:$('pleEnd').value||null,notes:$('pleNotes').value.trim()||null};
 const r=id?await client.from('planner_events').update(row).eq('id',id):await client.from('planner_events').insert({...row,owner_id:profile.id});
 if(r.error)return toast(r.error.message);closeModal();toast('Event saved');plRefresh()}
async function plDeleteEvent(id){if(!confirm('Delete this event?'))return;const {error}=await client.from('planner_events').delete().eq('id',id);if(error)return toast(error.message);closeModal();toast('Event deleted');plRefresh()}

/* ---------- daily "What do you want to accomplish today?" ---------- */
function plDayKey(){return `storeops_planner_day_${profile?.id}`}
async function plDailyCheck(){
 if(!plIsOwner()||!client||$('app')?.classList.contains('hidden'))return;
 const today=dateISO();if(localStorage.getItem(plDayKey())===today)return;
 if(window._plChecking)return;window._plChecking=true;
 try{const {data,error}=await client.from('planner_days').select('day').eq('owner_id',profile.id).eq('day',today).maybeSingle();
  if(error){console.warn('planner day check',error);return}
  if(data){localStorage.setItem(plDayKey(),today);return}
  // Don't cover a pop-up the owner is already using; try again shortly.
  if(!$('modalBack').classList.contains('hidden')){setTimeout(plDailyCheck,15000);return}
  await plCheckinOpen(false)}
 finally{window._plChecking=false}}
async function plCheckinOpen(manual){
 try{await plLoad()}catch(e){if(manual)toast(e.message||String(e));return}
 const today=dateISO(),hr=Number(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',hour:'numeric',hour12:false}).format(new Date()));
 const hello=hr<12?'Good morning':hr<17?'Good afternoon':'Good evening';
 const left=PL.todos.filter(t=>t.status==='open'&&t.due_date&&t.due_date<today).sort((a,b)=>a.due_date.localeCompare(b.due_date));
 const already=PL.todos.filter(t=>t.status==='open'&&t.due_date===today);
 const goals=PL.goals.filter(g=>g.status==='active'&&g.target_date&&g.target_date<=plAdd(today,7)).sort((a,b)=>a.target_date.localeCompare(b.target_date));
 modal(`<div id="plCheckin"><h2>☀️ ${hello}${plFirstName()?', '+esc(plFirstName()):''}</h2>
  <div style="font-size:17px;font-weight:700;margin:4px 0 4px">What do you want to accomplish today?</div>
  <div class="smalltext" style="margin-bottom:8px">Tap 💼 / 🏠 to mark each one work or personal.</div>
  ${already.length?`<div class="smalltext" style="margin-bottom:6px">Already on today's list: ${already.map(t=>esc(t.title)).join(', ')}</div>`:''}
  <div id="plciRows">${[0,1,2].map(i=>plCiRow(i)).join('')}</div>
  <button class="btn small" type="button" onclick="plCiMore()">+ Add another</button>
  ${left.length?`<div class="pl-section">Left over from before</div><div class="smalltext" style="margin-bottom:4px">Choose what happens to each one.</div>
   ${left.map(t=>`<div class="pl-left" data-left="${t.id}"><div style="flex:1;min-width:0"><div>${PL_AREAS[plArea(t)].icon} ${esc(t.title)}</div><div class="pl-meta">was due ${plWhen(t.due_date)}</div></div><select class="plciLeft" data-id="${t.id}"><option value="today">Do today</option><option value="keep">Leave it</option><option value="done">Already done</option><option value="dropped">Drop it</option></select></div>`).join('')}`:''}
  ${goals.length?`<div class="pl-section">Goal deadlines this week</div>${goals.map(g=>`<div class="pl-meta" style="font-size:13px;margin:4px 0">🎯 <b>${esc(g.title)}</b> — ${g.target_date<today?'<span class="pl-late">overdue, was '+plFmt(g.target_date)+'</span>':plWhen(g.target_date)} · ${g.progress}%</div>`).join('')}`:''}
  <div class="modal-actions"><button class="btn" onclick="plCheckinSave(true)">Skip today</button><button class="btn primary" onclick="plCheckinSave(false)">Save my day</button></div></div>`);
 setTimeout(()=>document.querySelector('.plciIn')?.focus(),80)}
function plCiRow(i){const a=plNewArea();return `<div class="pl-checkin-row"><span style="font-weight:700;color:#64748b;width:18px">${i+1}.</span><button type="button" class="pl-ci-area" data-area="${a}" title="${PL_AREAS[a].label} — tap to switch" onclick="plCiArea(this)">${PL_AREAS[a].icon}</button><input type="text" class="plciIn" placeholder="${['e.g. Approve this week\'s invoices','e.g. Call the bank about the loan','Something else'][i]||''}" onkeydown="if(event.key==='Enter'){event.preventDefault();plCiNext(this)}"></div>`}
function plCiArea(b){const a=b.dataset.area==='work'?'personal':'work';b.dataset.area=a;b.textContent=PL_AREAS[a].icon;b.title=PL_AREAS[a].label+' — tap to switch'}
function plCiMore(){const box=$('plciRows');box.insertAdjacentHTML('beforeend',plCiRow(box.children.length));box.lastElementChild.querySelector('input').focus()}
function plCiNext(el){const ins=[...document.querySelectorAll('.plciIn')],i=ins.indexOf(el);if(i===ins.length-1)plCiMore();else ins[i+1].focus()}
async function plCheckinSave(skip){const today=dateISO(),now=new Date().toISOString();
 const items=skip?[]:[...document.querySelectorAll('.plciIn')].map(x=>({title:x.value.trim(),area:x.parentNode.querySelector('.pl-ci-area')?.dataset.area||'work'})).filter(x=>x.title);
 const choices=skip?[]:[...document.querySelectorAll('.plciLeft')].map(s=>[s.dataset.id,s.value]);
 if(items.length){const {error}=await client.from('planner_todos').insert(items.map(({title,area})=>({owner_id:profile.id,title,area,horizon:'short',due_date:today,from_checkin:today})));if(error)return toast(error.message)}
 for(const [id,v] of choices){if(v==='keep')continue;
  const row=v==='today'?{due_date:today}:{status:v,done_at:now};const {error}=await client.from('planner_todos').update(row).eq('id',id);if(error)return toast(error.message)}
 const {error}=await client.from('planner_days').upsert({owner_id:profile.id,day:today,skipped:!!skip,answered_at:now},{onConflict:'owner_id,day'});if(error)return toast(error.message);
 localStorage.setItem(plDayKey(),today);closeModal();
 toast(skip?'Skipped for today':items.length?`${items.length} thing${items.length>1?'s':''} on today's list — go get 'em`:'Saved');
 if(page==='planner'){await plLoad().catch(()=>{});plDraw()}if(page==='dashboard')plDashCard()}

/* Ask once StoreOps has finished signing in, and again whenever the app comes back to the screen on a new day. */
(function(){let n=0;const wait=setInterval(()=>{n++;if(profile&&$('app')&&!$('app').classList.contains('hidden')){clearInterval(wait);setTimeout(plDailyCheck,1200)}else if(n>300)clearInterval(wait)},1000);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&profile)plDailyCheck()});})();

/* ---------- Dashboard card: today's to-dos ---------- */
async function plDashCard(){
 if(page!=='dashboard')return;let el=$('dashPlannerCard');if(!plIsOwner()){el?.remove();return}
 if(!el){const host=$('dashTodayCard')||$('dashCostCard')||document.querySelector('.home-tiles');if(!host)return;el=document.createElement('div');el.id='dashPlannerCard';host.parentNode.insertBefore(el,host)}
 try{if(!PL.loaded||!el.dataset.loaded){await plLoad();el.dataset.loaded='1'}}catch(e){console.warn('planner card',e);el.innerHTML='';return}
 const today=dateISO(),todos=PL.todos.filter(plAreaOk),open=todos.filter(t=>t.status==='open');
 const late=open.filter(t=>t.due_date&&t.due_date<today),tod=todos.filter(t=>t.due_date===today&&t.status!=='dropped');
 const evs=PL.events.filter(e=>e.event_date===today&&plAreaOk(e));const doneN=tod.filter(t=>t.status==='done').length;
 el.innerHTML=`<div class="card" style="margin-top:18px"><div class="row between"><div class="section-title" style="margin:0">🎯 My day</div><div class="row" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${plAreaSwitch()}${tod.length?`<span class="badge ${doneN===tod.length?'good':''}">${doneN}/${tod.length}</span>`:''}<button class="btn small" onclick="go('planner')">Planner</button></div></div>
  ${evs.map(plEventRow).join('')}${late.slice(0,5).map(plTodoRow).join('')}${tod.map(plTodoRow).join('')}
  ${!tod.length&&!late.length&&!evs.length?`<div class="smalltext" style="margin:6px 0">Nothing planned yet. <a href="#" onclick="plCheckinOpen(true);return false">Plan today</a></div>`:''}
  ${plQuickAdd('short',today,'plDashAdd')}</div>`}
if(typeof fillDashToday==='function'){const _plToday=fillDashToday;fillDashToday=async function(){await _plToday();try{await plDashCard()}catch(e){console.warn('planner card',e)}}}

Object.assign(window,{plSetArea,plCiArea,renderPlanner,plTab,plQuickSave,plToggle,plEditGoal,plSaveGoal,plDeleteGoal,plEditTodo,plSaveTodo,plDeleteTodo,plEditEvent,plSaveEvent,plDeleteEvent,
 plCalMove,plCalToday,plCalView,plCalStore,plDayOpen,plDailyCheck,plCheckinOpen,plCheckinSave,plCiMore,plCiNext,plDashCard,fillDashToday});
