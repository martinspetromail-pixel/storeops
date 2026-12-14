/* StoreOps v44v – Weekly summary for the owner and team leads: both stores on one page.
   Each section only shows what the viewer is allowed to see. */
const _sumRender=render;
render=function(){if(page==='summary'){if(!isMgr()){page='dashboard';return _sumRender()}$('content').classList.remove('is-home');return renderSummary()}return _sumRender()};
const sumMoney=n=>'$'+Number(n||0).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});

async function renderSummary(){const c=$('content');const today=dateISO(),from=PAY.add(today,-7),to=PAY.add(today,7);
 c.innerHTML=`<div class="page-title"><div><h1>📋 Weekly summary</h1><div class="muted">Both stores · ${payFmtShort(from)} – ${payFmtShort(today)}, and the week ahead</div></div><button class="btn" onclick="renderSummary()">Refresh</button></div><div id="sumBody"><div class="card">Putting it together…</div></div>`;
 const parts=[];const sec=async(title,fn)=>{try{const h=await fn();if(h)parts.push(`<div class="card" style="margin-top:16px"><div class="section-title">${title}</div>${h}</div>`)}catch(e){console.warn('summary',title,e);parts.push(`<div class="card" style="margin-top:16px"><div class="section-title">${title}</div><div class="smalltext">Couldn't load this part: ${esc(e.message||String(e))}</div></div>`)}};
 const line=(icon,html,btn)=>`<div class="task"><div class="task-main">${icon} ${html}</div>${btn?`<div>${btn}</div>`:''}</div>`;
 const keepStore=selectedStoreId;selectedStoreId='ALL';
 try{
  // payroll
  if(profile.role==='owner'||leadCan('payroll'))await sec('💵 Payroll',async()=>{
   const {data:pp}=await client.from('payroll_periods').select('period_start,submitted_at');const sent=new Set((pp||[]).filter(x=>x.submitted_at).map(x=>x.period_start));
   const p=PAY.defaultPeriod(today,sent);const D=await payLoad(p);const flagged=D.result.rows.filter(r=>r.flags.length).length;const done=sent.has(p.start);
   const late=!done&&today>p.submit,now=!done&&today===p.submit;
   return line(done?'✅':late?'🔴':'🕒',`<b>${payFmtShort(p.start)} – ${payFmtShort(p.end)}</b> ${done?'sent to Ceridian':late?`<span class="badge bad">overdue — was due ${payFmt(p.submit)}</span>`:now?'<span class="badge bad">due today</span>':`due ${payFmt(p.submit)}`}<div class="task-meta">${D.result.rows.length} people · ${PAY.r2(D.result.rows.reduce((n,r)=>n+r.total,0))} h · payday ${payFmt(p.payday)}${D.result.holidays.length?' · stat: '+D.result.holidays.map(h=>esc(h.name)).join(', '):''}${flagged?` · <b style="color:var(--bad)">${flagged} to check</b>`:''}${D.result.errors.length?' · <b style="color:var(--bad)">totals check failed</b>':''}</div>`,`<button class="btn small primary" onclick="PAYUI.period=PAY.periodStarting('${p.start}');go('payroll')">Open</button>`)});
  // orders & deliveries
  await sec('📅 Orders & deliveries',async()=>{
   const d=await client.from('calendar_event_done').select('*').gte('occurrence_date',from).lte('occurrence_date',to);
   if(!d.error){const keep=(window.calDone||[]).filter(x=>x.occurrence_date<from||x.occurrence_date>to);window.calDone=keep.concat(d.data||[])}
   const missed=[],done=[],ahead=[];
   for(let x=from;x<today;x=PAY.add(x,1))for(const it of calItems(x).filter(i=>i.kind==='event'&&['order','delivery'].includes(i.ev.event_type))){if(it.done)done.push([x,it]);else missed.push([x,it])}
   for(let x=today;x<=to;x=PAY.add(x,1))for(const it of calItems(x).filter(i=>i.kind==='event'&&['order','delivery'].includes(i.ev.event_type)&&!i.done))ahead.push([x,it]);
   const nm=([x,it])=>`${esc(it.ev.title)} <span class="smalltext">${esc(calStoreName(it.store_id))} · ${payFmt(x)}</span>`;
   return `${missed.length?missed.map(m=>line('⚠',nm(m)+' <span class="badge bad">not marked done</span>')).join(''):line('✅',`All ${done.length} orders and deliveries last week were marked done.`)}
    ${ahead.length?`<div class="smalltext" style="margin:10px 0 4px;font-weight:700">Coming up</div>${ahead.slice(0,12).map(a=>line(a[1].ev.event_type==='order'?'📝':'🚚',nm(a))).join('')}`:''}`});
  // deliveries vs orders (alcohol)
  if(profile.role==='owner'||leadCan('invoices'))await sec('🚚 Delivery checks',async()=>{
   const since=new Date(Date.now()-120*864e5).toISOString();
   const [c,p]=await Promise.all([client.from('alcohol_delivery_checks').select('store_id,supplier,doc_ref,lines,credits,issues,resolved,created_at').gte('created_at',since),client.from('alcohol_products').select('id,unit_cost')]);
   if(c.error)throw c.error;const cost=new Map((p.data||[]).map(x=>[x.id,x.unit_cost]));const out=[];
   for(const s of stores){const mine=(c.data||[]).filter(x=>x.store_id===s.id);let n=0,v=0;
    for(const k of mine){const hasDoc=(k.lines||[]).some(l=>l.product_id&&l.billed!=null);if(!hasDoc)continue;const by=new Map();
     for(const l of k.lines||[])if(l.product_id){const a=by.get(l.product_id)||{b:0,r:0};a.b+=Number(l.billed||0);a.r+=Number(l.received||0);by.set(l.product_id,a)}
     for(const [pid,a] of by)if(a.b>a.r&&!(k.credits||{})[pid]){n++;v+=(a.b-a.r)*(cost.get(pid)||0)}}
    const open=mine.filter(k=>k.issues&&!k.resolved).length,week=mine.filter(k=>k.created_at>=from+'T00:00').length;
    if(mine.length)out.push(line(n||open?'⚠':'✅',`<b>${esc(s.name)}</b>: ${week} deliver${week===1?'y':'ies'} checked last week${open?` · <b>${open} with differences to look at</b>`:''}${n?` · <b style="color:var(--bad)">${n} credit${n>1?'s':''} to chase${v?' ('+sumMoney(v)+')':''}</b>`:''}`,open||n?`<button class="btn small" onclick="$('storeSelect').value='${s.id}';$('storeSelect').dispatchEvent(new Event('change'));go('alcohol');setTimeout(ocOpen,900)">Open</button>`:''))}
   return out.join('')||line('ℹ️','No deliveries checked yet. Orders are saved when you download the order CSV; each delivery you receive is compared with it.')});
  // invoices and costs
  if(profile.role==='owner'||leadCan('invoices'))await sec('🧾 Invoices & costs',async()=>{
   const {count}=await client.from('invoice_submissions').select('id',{count:'exact',head:true}).in('status',['review','ready','failed','processing']);
   const {rows}=await loadCostHistory();const ups=rows.filter(r=>r.date>=from&&r.prevUnit!=null&&r.unit>r.prevUnit*1.005).sort((a,b)=>(b.unit/b.prevUnit)-(a.unit/a.prevUnit));
   return `${line(count?'📥':'✅',count?`<b>${count}</b> invoice${count>1?'s':''} waiting for review`:'No invoices waiting',count?`<button class="btn small primary" onclick="go('invoices')">Review</button>`:'')}
    ${ups.length?`<div class="smalltext" style="margin:10px 0 4px;font-weight:700">Cost increases on last week's invoices</div>${ups.slice(0,10).map(r=>line('📈',`<b>${esc(r.desc)}</b> <span class="smalltext">${esc(r.supplier)} · ${esc(r.store)}</span><div class="task-meta">${sumMoney(r.prevUnit)} → <b>${sumMoney(r.unit)}</b> each (+${((r.unit/r.prevUnit-1)*100).toFixed(1)}%)</div>`)).join('')}${ups.length>10?`<div class="smalltext">…and ${ups.length-10} more.</div>`:''}${profile.role==='owner'?`<button class="btn small" style="margin-top:6px" onclick="go('invoices');setTimeout(showMarginCheck,500)">Margin check</button>`:''}`:line('✅','No cost increases on last week\'s invoices.')}`});
  // staff tabs
  if(profile.role==='owner'||leadCan('tabs'))await sec('🧾 Staff tabs',async()=>{
   const {data}=await client.from('staff_tab_entries').select('employee_id,qty,unit_cost').is('deducted_period',null);const by=new Map();let pending=0;
   for(const t of data||[]){if(t.unit_cost==null){pending++;continue}by.set(t.employee_id,(by.get(t.employee_id)||0)+t.qty*t.unit_cost)}
   if(!by.size&&!pending)return line('✅','Nothing on staff tabs.');
   return [...by.entries()].sort((a,b)=>b[1]-a[1]).map(([e,v])=>line('👤',`${esc(employees.find(x=>x.id===e)?.full_name||'')} <b>${sumMoney(v)}</b>`)).join('')+(pending?line('⚠',`${pending} item${pending>1?'s':''} still need a price`,`<button class="btn small" onclick="go('payroll')">Set prices</button>`):'')});
  // alcohol stock
  await sec('🍺 Alcohol stock',async()=>{const out=[];
   for(const s of stores){const sid=s.id;const [p,e,i,sl]=await Promise.all([alcRowsAll('alcohol_products',q=>q.eq('store_id',sid).eq('active',true)),alcRowsAll('alcohol_stock_events',q=>q.eq('store_id',sid)),alcRowsAll('alcohol_imports',q=>q.eq('store_id',sid)),alcRowsAll('alcohol_sales_lines',q=>q.eq('store_id',sid))]);
    if(!p.length)continue;const saved={...ALC};Object.assign(ALC,{products:p,events:e,imports:i,salesLines:sl,loadedFor:null});
    try{const basis=alcSalesBasis();const low=[],out0=[];for(const x of p.filter(x=>!x.parent_product_id)){const pl=alcPlan(x,basis);if(!pl.counted)continue;if(pl.stock<=0)out0.push(x);else if(pl.weekly>0&&pl.stock<pl.weekly)low.push([x,pl])}
     const last=e.filter(x=>x.event_type==='opening'||x.event_type==='adjustment').map(x=>x.created_at).sort().pop();
     out.push(line(out0.length||low.length?'⚠':'✅',`<b>${esc(s.name)}</b>: ${out0.length?`<b style="color:var(--bad)">${out0.length} out of stock</b>`:'nothing out of stock'}${low.length?` · ${low.length} with less than a week left`:''}<div class="task-meta">${[...out0.slice(0,6).map(x=>esc(x.name)),...low.slice(0,6).map(([x,pl])=>`${esc(x.name)} (${pl.stock} left)`)].join(' · ')||'Stock looks fine.'}${last?` · last count ${payFmtShort(calLocalDate(last))}`:''}</div>`))}
    finally{Object.assign(ALC,saved)}}
   return out.join('')||line('ℹ️','No alcohol products yet.')});
  // people
  await sec('👥 Staff',async()=>{
   const [t,f]=await Promise.all([client.from('time_off_requests').select('id',{count:'exact',head:true}).eq('status','pending'),client.from('follow_up_issues').select('id',{count:'exact',head:true}).eq('status','open')]);
   return line(t.count?'🗓️':'✅',t.count?`<b>${t.count}</b> time-off request${t.count>1?'s':''} waiting`:'No time-off requests waiting',t.count?`<button class="btn small" onclick="go('requests')">Review</button>`:'')+line(f.count?'⚑':'✅',f.count?`<b>${f.count}</b> open follow-up${f.count>1?'s':''}`:'No open follow-ups',f.count?`<button class="btn small" onclick="go('followups')">Open</button>`:'')});
  if(profile.role==='owner')await sec('📄 Sales reports',async()=>{const r=await salesReminders();return r.length?r.map(x=>line('📄',`<b>${esc(x.store.name)}</b>: import the Bulloch sales from ${payFmtShort(x.start)} to ${payFmtShort(x.end)} (${x.days} days)`,`<button class="btn small" onclick="dashSalesImport('${x.store.id}')">Import</button>`)).join(''):line('✅','Sales reports are up to date.')});
 }finally{selectedStoreId=keepStore}
 if(page==='summary')$('sumBody').innerHTML=parts.join('')}

/* dashboard: a way in, and a reminder on Mondays */
if(typeof fillDashToday==='function'){const _sumToday=fillDashToday;fillDashToday=async function(){await _sumToday();try{sumDashLink()}catch(e){}}}
function sumDashLink(){if(page!=='dashboard'||!isMgr())return;let host=$('dashTodayCard');if(!host)return;let card=host.querySelector('.card');
 if(!card){host.innerHTML=`<div class="card" style="margin-top:18px"><div class="row between"><div class="section-title" style="margin:0">📅 Today</div><button class="btn small" onclick="go('calendar')">Calendar</button></div></div>`;card=host.querySelector('.card')}
 const hdr=card.querySelector('.row.between');if(hdr&&!hdr.querySelector('.sumBtn')){const b=document.createElement('button');b.className='btn small sumBtn';b.textContent='📋 Weekly summary';b.onclick=()=>go('summary');const right=hdr.lastElementChild;right.insertAdjacentElement('beforebegin',b)}
 if(new Date().getDay()===1&&!card.querySelector('#sumMonday')){const d=document.createElement('div');d.id='sumMonday';d.innerHTML=`<div class="task" style="border-left:4px solid var(--brand)"><div class="task-main"><b>📋 Your weekly summary is ready</b><div class="task-meta">Payroll, orders, costs, staff tabs and stock for both stores</div></div><div><button class="btn small primary" onclick="go('summary')">Open</button></div></div>`;hdr.after(d)}}
