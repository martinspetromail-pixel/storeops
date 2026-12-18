/* StoreOps v63 – 💹 Trends (owner only). Graphs over time, by day, week or month, per store or both stores:
   - Stock on hand at cost: beer & wine (saved every night from the stock history, migration v44zx) and tobacco (saved when
     this page or Tobacco Stock works it out). Each point is the stock at the end of that day / week / month.
   - Till sales and profit: from the stored Bulloch Sales Mix reports, worked out the same way as Alcohol Profit and Tobacco
     Profit (beer & wine after royalty, tobacco after Corporate's share and rebates). A report's figures are spread evenly over
     its days; where reports overlap, the shorter (more exact) report is used for that day. Other items have no cost yet,
     so they show in sales only.
   - Invoices (what was bought), by supplier, from approved invoices, before tax.
   - Wages (estimate): shifts from the schedule (or the final hours) × pay rate + vacation pay, same break rule as Payroll.
   - Cash over / short from Daily Paperwork.
   Nothing here changes the stores' data; it only saves the stock figures in trend_snapshots. */
const TRD={storeId:'BOTH',by:'week',busy:{},err:{},data:{},shared:null,sharedBusy:false,saved:{},prog:{}};
try{const b=localStorage.getItem('storeops_trd_by');if(['day','week','month'].includes(b))TRD.by=b}catch(e){}
const TRD_COLORS=['#257de0','#f47230','#00b894','#f2a600','#ee7fac','#008a17'],TRD_OTHER='#9aa3ad';
const TRD_SPAN={day:42,week:26,month:12};
const trdAdd=(iso,n)=>new Date(Date.parse(iso+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
const trdDow=iso=>new Date(iso+'T12:00:00Z').getUTCDay();
const trdMonday=iso=>trdAdd(iso,-((trdDow(iso)+6)%7));
const trdKey=(iso,by)=>by==='day'?iso:by==='week'?trdMonday(iso):iso.slice(0,7);
const trdMoney=v=>v==null||!Number.isFinite(v)?'—':(v<0?'−':'')+'$'+Math.abs(Math.round(v)).toLocaleString('en-CA');
const trdShort=v=>{const a=Math.abs(v),s=v<0?'−':'';if(a>0&&a<10&&Math.round(a)!==a)return s+'$'+a.toFixed(2);return a>=1e6?s+'$'+(a/1e6).toFixed(1)+'M':a>=1e4?s+'$'+Math.round(a/1e3)+'k':a>=1e3?s+'$'+(a/1e3).toFixed(1)+'k':s+'$'+Math.round(a)};
const trdMon=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function trdLabel(key,by,long){if(by==='month'){const [y,m]=key.split('-');return trdMon[+m-1]+(long||m==='01'?' '+y:'')}
 const [,m,d]=key.split('-');const t=trdMon[+m-1]+' '+(+d);return by==='week'&&long?'Week of '+t:t}
// The buckets shown: the last N days / weeks / months up to today.
function trdBuckets(by,today){const n=TRD_SPAN[by],out=[];
 if(by==='day')for(let i=n-1;i>=0;i--){const d=trdAdd(today,-i);out.push({key:d,from:d,to:d})}
 else if(by==='week'){const m=trdMonday(today);for(let i=n-1;i>=0;i--){const f=trdAdd(m,-7*i);out.push({key:f,from:f,to:trdAdd(f,6)})}}
 else{let [y,mo]=today.split('-').map(Number);const ks=[];for(let i=0;i<n;i++){ks.unshift(`${y}-${String(mo).padStart(2,'0')}`);if(--mo<1){mo=12;y--}}
  for(const k of ks){const [yy,mm]=k.split('-').map(Number);const last=new Date(Date.UTC(yy,mm,0)).toISOString().slice(0,10);out.push({key:k,from:k+'-01',to:last})}}
 for(const b of out)b.days=b.to>today?Math.max(0,alcDays(b.from,today)):alcDays(b.from,b.to);
 return out}
function trdStoreList(){const ks=stores.filter(s=>/kincardine|port\s*elgin/i.test(s.name));return ks.length?ks:stores}
const trdWait=(test,ms=180000)=>new Promise((res,rej)=>{const t0=Date.now();(function loop(){let v;try{v=test()}catch(e){return rej(e)}if(v)return res(v);if(Date.now()-t0>ms)return rej(new Error('Timed out opening the sales reports'));setTimeout(loop,200)})()});

/* ---------- loading ---------- */
// Data for every store at once: invoices, paperwork, shifts and pay rates.
async function trdLoadShared(){if(TRD.shared||TRD.sharedBusy)return;TRD.sharedBusy=true;
 try{const from=trdAdd(dateISO(),-400);
  const [inv,paper,sched,hrs,weeks,emps,snaps]=await Promise.all([
   alcRowsAll('purchase_invoices',q=>q.gte('invoice_date',from).order('invoice_date')),
   alcRowsAll('daily_paperwork',q=>q.gte('business_date',from).neq('status','draft')),
   alcRowsAll('schedules',q=>q.gte('work_date',from).lte('work_date',dateISO())),
   alcRowsAll('payroll_hours',q=>q.gte('work_date',from)),
   client.from('payroll_final_weeks').select('*').gte('week_start',trdAdd(from,-7)).then(r=>{if(r.error)throw r.error;return r.data||[]}),
   client.from('payroll_employees').select('*').then(r=>{if(r.error)throw r.error;return r.data||[]}),
   alcRowsAll('trend_snapshots',q=>q.gte('day',from).order('day'))]);
  TRD.shared={inv,paper,sched,hrs,weeks,emps,snaps}}
 catch(e){TRD.err.shared=e.message||String(e)}
 TRD.sharedBusy=false;trdDraw()}
// Sales and profit for one store: every stored Sales Mix report, worked out one at a time.
// v76: each report file is downloaded and read once (beer & wine lines, tobacco lines and the till total together),
// four at a time; costs and product matches are worked out once per store; the screen updates between reports.
async function trdLoadStore(sid){if(TRD.data[sid]||TRD.busy[sid])return;TRD.busy[sid]=true;delete TRD.err[sid];TRD.prog[sid]=null;trdDraw();
 try{aprLoadStore(sid);tprLoadStore(sid);
  await trdWait(()=>{if(APR.err[sid])throw new Error(APR.err[sid]);if(TPR.err[sid])throw new Error(TPR.err[sid]);return APR.stores[sid]?.ready&&TPR.stores[sid]?.ready&&!APR.busy[sid]&&!TPR.busy[sid]});
  const imps=APR.stores[sid].imports.filter(i=>i.file_path&&i.period_start&&i.period_end);
  const totals=new Map();let done=0;TRD.prog[sid]={done,of:imps.length};trdDrawSoon();
  await trdPool(imps,4,async imp=>{totals.set(imp.id,await trdReadReport(sid,imp));TRD.prog[sid]={done:++done,of:imps.length};trdDrawSoon()});
  const aSave=APR.chosen[sid],tSave=TPR.chosen[sid],tst=TPR.stores[sid],reports=[];
  tst._memo={m:new Map()};
  try{for(const imp of imps){const tt=totals.get(imp.id),total=tt.net;let a=null,t=null;
    try{APR.chosen[sid]=[imp.id];TPR.chosen[sid]=[imp.id];a=aprCompute(sid);t=tprCompute(sid)}finally{APR.chosen[sid]=aSave;TPR.chosen[sid]=tSave}
    const alcNet=a&&!a.empty?a.net:0,tobNet=t&&!t.empty?t.net:0;
    reports.push({id:imp.id,from:imp.period_start,to:imp.period_end,days:alcDays(imp.period_start,imp.period_end),
     alcNet,tobNet,fuel:tt.fuel,lotto:tt.lotto,otherNet:Math.max(0,total-alcNet-tobNet-tt.fuel-tt.lotto),total,
     alcKeep:a&&!a.empty?a.gross-a.royalty:0,tobKeep:t&&!t.empty?t.gross-t.royalty:0,
     noCost:(a&&!a.empty?a.uNet:0)+(t&&!t.empty?t.uNet:0)});
    if(reports.length%10===0)await trdYield()}}
  finally{delete tst._memo}
  TRD.data[sid]={reports};trdSaveTobacco(sid)}
 catch(e){TRD.err[sid]=e.message||String(e)}
 TRD.busy[sid]=false;TRD.prog[sid]=null;trdDraw()}
const trdYield=()=>new Promise(r=>setTimeout(r,0));
// Run fn over the list, n at a time.
async function trdPool(list,n,fn){let i=0;await Promise.all(Array.from({length:Math.min(n,list.length)},async()=>{while(i<list.length)await fn(list[i++])}))}
// One report, through the shared reader (one download for all three pages).
async function trdReadReport(sid,imp){const r=await alcReadSalesReport(imp);
 if(!APR.stores[sid].parsed[imp.id])APR.stores[sid].parsed[imp.id]=r.a;if(!TPR.stores[sid].parsed[imp.id])TPR.stores[sid].parsed[imp.id]=r.t;return r.v}
// Redraw at most once per frame while reports come in.
let trdDrawQ=false;function trdDrawSoon(){if(trdDrawQ)return;trdDrawQ=true;requestAnimationFrame(()=>{trdDrawQ=false;trdDraw()})}
// Tobacco on hand at cost today (the Tobacco Stock page's figure), saved once a day per store.
async function trdSaveTobacco(sid){if(profile?.role!=='owner'||!TPR.stores[sid]?.ready||!TPR.stores[sid].count)return;
 const today=dateISO(),k=sid+'|'+today;if(TRD.saved[k])return;TRD.saved[k]=true;
 let x=null;try{x=tstCompute(sid)}catch(e){}if(!x||!x.count)return;
 const {error}=await client.rpc('storeops_trend_set_tobacco',{p_store:sid,p_day:today,p_value:Math.round(x.value*100)/100,p_count_date:x.count.count_date});
 if(error){TRD.saved[k]=false;return}
 if(TRD.shared){const s=TRD.shared.snaps,old=s.find(r=>r.store_id===sid&&r.day===today);if(old){old.tobacco_value=Math.round(x.value*100)/100;old.tobacco_count_date=x.count.count_date}else s.push({store_id:sid,day:today,tobacco_value:Math.round(x.value*100)/100,tobacco_count_date:x.count.count_date})}
 trdDraw()}

/* ---------- the numbers ---------- */
function trdSids(){return TRD.storeId==='BOTH'?trdStoreList().map(s=>s.id):[TRD.storeId]}
// Stock: the newest saved value on or before each bucket's end. Tobacco carries forward up to 14 days between saves.
function trdStock(bs,sids,today){const S=TRD.shared?.snaps||[];
 const series={alc:bs.map(()=>null),tob:bs.map(()=>null)};
 for(const sid of sids){const rows=S.filter(r=>r.store_id===sid).sort((a,b)=>a.day.localeCompare(b.day));
  bs.forEach((b,i)=>{const end=b.to>today?today:b.to;if(b.from>today)return;
   const a=rows.filter(r=>r.day<=end&&r.alcohol_value!=null).at(-1);if(a)series.alc[i]=(series.alc[i]||0)+ +a.alcohol_value;
   const t=rows.filter(r=>r.day<=end&&r.tobacco_value!=null).at(-1);if(t&&alcDays(t.day,end)<=15)series.tob[i]=(series.tob[i]||0)+ +t.tobacco_value})}
 return series}
// Sales and profit spread over each report's days; on a day two reports cover, the shorter report counts.
function trdSales(bs,sids){const out={alc:bs.map(()=>0),tob:bs.map(()=>0),other:bs.map(()=>0),fuel:bs.map(()=>0),lotto:bs.map(()=>0),alcK:bs.map(()=>0),tobK:bs.map(()=>0),noCost:bs.map(()=>0),cover:bs.map(()=>0)};
 const idx=new Map();bs.forEach((b,i)=>idx.set(b.key,i));
 for(const sid of sids){const rs=(TRD.data[sid]?.reports||[]).slice().sort((a,b)=>a.days-b.days),taken=new Set();
  for(const r of rs)for(let d=r.from;d<=r.to;d=trdAdd(d,1)){if(taken.has(d))continue;taken.add(d);const i=idx.get(trdKey(d,TRD.by));if(i==null)continue;const f=1/r.days;
   out.alc[i]+=r.alcNet*f;out.tob[i]+=r.tobNet*f;out.other[i]+=r.otherNet*f;out.fuel[i]+=r.fuel*f;out.lotto[i]+=r.lotto*f;out.alcK[i]+=r.alcKeep*f;out.tobK[i]+=r.tobKeep*f;out.noCost[i]+=r.noCost*f;out.cover[i]+=1/sids.length}}
 return out}
function trdInvoices(bs,sids){const inv=(TRD.shared?.inv||[]).filter(i=>sids.includes(i.store_id)),idx=new Map();bs.forEach((b,i)=>idx.set(b.key,i));
 const amt=i=>+(i.subtotal??i.total)||0,norm=s=>String(s||'Unknown').trim().replace(/\s+/g,' '),k=s=>norm(s).toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,8);
 const tot=new Map(),name=new Map();for(const i of inv){const j=idx.get(trdKey(i.invoice_date,TRD.by));if(j==null)continue;tot.set(k(i.supplier),(tot.get(k(i.supplier))||0)+amt(i));if(!name.has(k(i.supplier)))name.set(k(i.supplier),norm(i.supplier))}
 const top=[...tot.keys()].sort((a,b)=>tot.get(b)-tot.get(a)).slice(0,5);
 const series=top.map((s,n)=>({name:name.get(s),color:TRD_COLORS[n],vals:bs.map(()=>0)}));const other={name:'Other suppliers',color:TRD_OTHER,vals:bs.map(()=>0)};
 for(const i of inv){const j=idx.get(trdKey(i.invoice_date,TRD.by));if(j==null)continue;const n=top.indexOf(k(i.supplier));(n>=0?series[n]:other).vals[j]+=amt(i)}
 if(other.vals.some(v=>v))series.push(other);return series}
function trdWages(bs,sids){const S=TRD.shared;const out={cost:bs.map(()=>0),hours:bs.map(()=>0),noRate:0};if(!S)return out;
 const idx=new Map();bs.forEach((b,i)=>idx.set(b.key,i));const rule=typeof payBreakRule==='function'?payBreakRule():'none',today=dateISO();
 const fin=new Set(S.weeks.map(w=>w.store_id+'|'+w.week_start)),rate=new Map(S.emps.filter(e=>e.profile_id).map(e=>[e.profile_id,e]));
 const owner=new Set((employees||[]).filter(e=>e.role==='owner').map(e=>e.id));if(profile?.role==='owner')owner.add(profile.id);
 const add=(emp,sid,date,st,en)=>{if(!sids.includes(sid)||owner.has(emp)||date>today)return;const i=idx.get(trdKey(date,TRD.by));if(i==null)return;
  const h=PAY.applyBreak(PAY.shiftMinutes(st,en),rule)/60,r=rate.get(emp);out.hours[i]+=h;
  if(r?.salaried)return;if(r?.hourly_rate==null){out.noRate++;return}out.cost[i]+=h*+r.hourly_rate*(1+(+r.vac_pct||0)/100)};
 for(const s of S.sched)if(!fin.has(s.store_id+'|'+PAY.weekStart(s.work_date)))add(s.employee_id,s.store_id,s.work_date,s.start_time,s.end_time);
 for(const h of S.hrs)add(h.employee_id,h.store_id,h.work_date,h.start_time,h.end_time);
 return out}
function trdCash(bs,sids){const vals=bs.map(()=>null),days=bs.map(()=>0),idx=new Map();bs.forEach((b,i)=>idx.set(b.key,i));
 for(const p of TRD.shared?.paper||[]){if(!sids.includes(p.store_id)||p.cash_over_short==null)continue;const i=idx.get(trdKey(p.business_date,TRD.by));if(i==null)continue;vals[i]=(vals[i]||0)+ +p.cash_over_short;days[i]++}
 return {vals,days}}

/* ---------- charts (plain SVG, no library) ---------- */
TRD.charts={};
function trdNice(max){if(!(max>0))return 1;const p=Math.pow(10,Math.floor(Math.log10(max))),f=max/p;return (f<=1?1:f<=2?2:f<=2.5?2.5:f<=5?5:10)*p}
// kind: 'stack' (stacked bars), 'line' (one line per series), 'diverge' (bars above/below 0, blue over, red short)
function trdChart(id,bs,series,kind,note){TRD.charts[id]={bs,series,kind,note};return `<div class="trd-chart" id="${id}"></div>`}
function trdRenderCharts(){for(const [id,c] of Object.entries(TRD.charts)){const el=$(id);if(el)trdDrawChart(el,c)}}
function trdDrawChart(el,{bs,series,kind}){const W=Math.max(280,el.clientWidth||700),H=210,L=50,R=10,T=10,B=26,pw=W-L-R,ph=H-T-B,n=bs.length,bw=pw/n;
 const tot=bs.map((_,i)=>series.reduce((a,s)=>a+(s.vals[i]||0),0)),pos=bs.map((_,i)=>series.reduce((a,s)=>a+(s.vals[i]>0?s.vals[i]:0),0)),neg=bs.map((_,i)=>series.reduce((a,s)=>a+(s.vals[i]<0?s.vals[i]:0),0));
 let max,min=0;if(kind==='stack'){max=Math.max(0,...pos);min=Math.min(0,...neg)}else{const all=series.flatMap(s=>s.vals).filter(v=>v!=null);max=Math.max(0,...all);min=Math.min(0,...all)}
 if(kind==='line'){const lo=Math.min(...series.flatMap(s=>s.vals).filter(v=>v!=null));if(Number.isFinite(lo)&&lo>0)min=0}
 const span=trdNice((max-min)/4||1),top=Math.ceil(max/span)*span||span,bot=Math.floor(min/span)*span,y=v=>T+ph-(v-bot)/(top-bot)*ph;
 let g='';for(let v=bot;v<=top+1e-9;v+=span)g+=`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="${Math.abs(v)<1e-9?'#9aa3ad':'#e5e9f0'}" stroke-width="1"/><text x="${L-6}" y="${y(v)+4}" text-anchor="end" class="trd-ax">${trdShort(v)}</text>`;
 const every=Math.ceil(n/Math.max(2,Math.floor(pw/64)));
 bs.forEach((b,i)=>{if((n-1-i)%every===0)g+=`<text x="${L+bw*i+bw/2}" y="${H-8}" text-anchor="middle" class="trd-ax">${trdLabel(b.key,TRD.by)}</text>`});
 let m='';const gap=Math.min(6,bw*0.25),w=Math.max(1,bw-gap);
 const bar=(x,yb,ye,color,round)=>{const h=Math.abs(ye-yb);if(h<0.5)return '';if(!round)return `<rect x="${x}" y="${Math.min(yb,ye)}" width="${w}" height="${h}" fill="${color}"/>`;
  const r=Math.min(4,w/2,h),dir=ye<yb?1:-1;return `<path d="M${x},${yb} V${ye+dir*r} Q${x},${ye} ${x+r},${ye} H${x+w-r} Q${x+w},${ye} ${x+w},${ye+dir*r} V${yb} Z" fill="${color}"/>`};
 // Stacked: positive values build up from 0, negative ones (a month that lost money) build down; the outer end is rounded.
 if(kind==='stack')bs.forEach((_,i)=>{const x=L+bw*i+gap/2;for(const sign of [1,-1]){let acc=0;const segs=series.map(s=>({s,v:s.vals[i]||0})).filter(q=>q.v*sign>0);
  segs.forEach((q,j)=>{const last=j===segs.length-1,y0=y(acc),y1=y(acc+q.v);m+=bar(x,y0,y1,q.s.color,last);acc+=q.v;if(!last)m+=`<line x1="${x}" x2="${x+w}" y1="${y1}" y2="${y1}" stroke="#fff" stroke-width="2"/>`})}});
 else if(kind==='diverge')bs.forEach((_,i)=>{const v=series[0].vals[i];if(v==null)return;const x=L+bw*i+gap/2;
  m+=bar(x,y(0),y(v),v>=0?'#257de0':'#ec4647',true)});
 else for(const s of series){let d='',pen=false;s.vals.forEach((v,i)=>{if(v==null){pen=false;return}const X=L+bw*i+bw/2;d+=(pen?'L':'M')+X.toFixed(1)+','+y(v).toFixed(1);pen=true});
  m+=`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  s.vals.forEach((v,i)=>{if(v==null)return;const prev=s.vals[i-1],next=s.vals[i+1];if(prev==null&&next==null||i===n-1)m+=`<circle cx="${L+bw*i+bw/2}" cy="${y(v)}" r="4" fill="${s.color}" stroke="#fff" stroke-width="2"/>`})}
 const hits=bs.map((_,i)=>`<rect class="trd-hit" data-i="${i}" x="${L+bw*i}" y="${T}" width="${bw}" height="${ph}" fill="transparent"/>`).join('');
 el.innerHTML=`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">${g}<line class="trd-cross" x1="0" x2="0" y1="${T}" y2="${T+ph}" stroke="#9aa3ad" stroke-width="1" style="display:none"/>${m}${hits}</svg><div class="trd-tip" style="display:none"></div>`;
 const tip=el.querySelector('.trd-tip'),cross=el.querySelector('.trd-cross');
 const show=i=>{const b=bs[i],rows=series.map(s=>({s,v:s.vals[i]})).filter(q=>q.v!=null&&(kind!=='stack'||Math.abs(q.v)>=0.5));
  const total=kind==='stack'&&rows.length>1?`<div class="trd-tt-total">Total ${trdMoney(tot[i])}</div>`:'';
  const extra=TRD.charts[el.id]?.note?.(i)||'';
  tip.innerHTML=`<b>${trdLabel(b.key,TRD.by,true)}</b>${rows.length?rows.map(q=>`<div><span class="trd-sw" style="background:${kind==='diverge'?(q.v<0?'#ec4647':'#257de0'):q.s.color}"></span>${esc(q.s.name)} <b>${trdMoney(q.v)}</b></div>`).join(''):'<div class="smalltext">No figures</div>'}${total}${extra?`<div class="smalltext">${extra}</div>`:''}`;
  tip.style.display='block';const x=L+bw*i+bw/2;tip.style.left=Math.min(W-tip.offsetWidth-4,Math.max(0,x+12))+'px';if(x+12+tip.offsetWidth>W)tip.style.left=Math.max(0,x-12-tip.offsetWidth)+'px';
  if(kind==='line'){cross.setAttribute('x1',x);cross.setAttribute('x2',x);cross.style.display=''}};
 el.querySelectorAll('.trd-hit').forEach(r=>{r.addEventListener('mouseenter',()=>show(+r.dataset.i));r.addEventListener('click',()=>show(+r.dataset.i))});
 el.querySelector('svg').addEventListener('mouseleave',()=>{tip.style.display='none';cross.style.display='none'})}
function trdLegend(series){return series.length<2?'':`<div class="trd-legend">${series.map(s=>`<span><span class="trd-sw" style="background:${s.color}"></span>${esc(s.name)}</span>`).join('')}</div>`}
function trdTable(bs,series,extraCols){const cols=extraCols||[];return `<details class="trd-nums"><summary class="smalltext">Show the numbers</summary><div style="overflow-x:auto"><table class="table"><thead><tr><th>${TRD.by==='day'?'Day':TRD.by==='week'?'Week of':'Month'}</th>${series.map(s=>`<th>${esc(s.name)}</th>`).join('')}${cols.map(c=>`<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>
 ${bs.map((b,i)=>`<tr><td>${trdLabel(b.key,TRD.by,TRD.by==='month')}</td>${series.map(s=>`<td>${trdMoney(s.vals[i])}</td>`).join('')}${cols.map(c=>`<td>${c.cell(i)}</td>`).join('')}</tr>`).reverse().join('')}</tbody></table></div></details>`}
function trdCard(title,sub,body){return `<div class="card trd-card"><div class="section-title">${title}</div>${sub?`<div class="smalltext" style="margin-bottom:6px">${sub}</div>`:''}${body}</div>`}
const trdSum=a=>a.reduce((x,v)=>x+(v||0),0);

/* ---------- the page ---------- */
function renderTrends(){
 if(profile?.role!=='owner'){page='dashboard';return render()}
 const list=trdStoreList();if(TRD.storeId!=='BOTH'&&!list.some(s=>s.id===TRD.storeId))TRD.storeId='BOTH';if(list.length<2&&TRD.storeId==='BOTH')TRD.storeId=list[0]?.id;
 $('content').innerHTML=`<div class="page-title"><div><h1>💹 Trends</h1><div class="muted">Stock value, sales, profit, spending, wages and cash over time · only you see this page</div></div></div>
  <div class="trd-filters"><div class="tabs">${list.length>1?`<button class="btn ${TRD.storeId==='BOTH'?'primary':''}" onclick="trdPick('BOTH')">Both stores</button> `:''}${list.map(s=>`<button class="btn ${s.id===TRD.storeId?'primary':''}" onclick="trdPick('${s.id}')">${esc(s.name)}</button>`).join(' ')}</div>
  <div class="tabs">${[['day','Daily'],['week','Weekly'],['month','Monthly']].map(([k,t])=>`<button class="btn ${TRD.by===k?'primary':''}" onclick="trdBy('${k}')">${t}</button>`).join(' ')}</div></div>
  <div id="trdBody"></div>`;
 trdLoadShared();list.forEach(s=>trdLoadStore(s.id));
 // A fresh beer & wine figure for today (the nightly job saves each finished day).
 if(!TRD.todayDone){TRD.todayDone=true;client.rpc('storeops_trend_snapshot',{p_day:dateISO()}).then(({error})=>{if(error||!TRD.shared)return;alcRowsAll('trend_snapshots',q=>q.gte('day',trdAdd(dateISO(),-400)).order('day')).then(s=>{TRD.shared.snaps=s;trdDraw()},()=>{})})}
 trdDraw()}
function trdPick(id){TRD.storeId=id;renderTrends()}
function trdBy(b){TRD.by=b;try{localStorage.setItem('storeops_trd_by',b)}catch(e){}renderTrends()}
function trdDraw(){if(page!=='trends')return;const body=$('trdBody');if(!body)return;
 if(TRD.err.shared){body.innerHTML=`<div class="card">Couldn't load the figures: ${esc(TRD.err.shared)}</div>`;return}
 if(!TRD.shared){body.innerHTML='<div class="card">⏳ Opening stock, invoices, shifts and paperwork…</div>';return}
 const today=dateISO(),bs=trdBuckets(TRD.by,today),sids=trdSids(),per=TRD.by==='day'?'day':TRD.by==='week'?'week':'month';TRD.charts={};
 const salesBusy=sids.filter(s=>TRD.busy[s]||(!TRD.data[s]&&!TRD.err[s])),salesErr=sids.filter(s=>TRD.err[s]);
 // Stock
 const st=trdStock(bs,sids,today),stockS=[{name:'Beer & wine',color:TRD_COLORS[0],vals:st.alc},{name:'Tobacco',color:TRD_COLORS[1],vals:st.tob}];
 const lastA=st.alc.filter(v=>v!=null).at(-1),lastT=st.tob.filter(v=>v!=null).at(-1);
 const firstSnap=(TRD.shared.snaps||[]).filter(r=>sids.includes(r.store_id)).map(r=>r.day).sort()[0];
 // Sales & profit
 const sa=trdSales(bs,sids),salesS=[{name:'Beer & wine',color:TRD_COLORS[0],vals:sa.alc},{name:'Tobacco',color:TRD_COLORS[1],vals:sa.tob},{name:'Lottery',color:TRD_COLORS[3],vals:sa.lotto},{name:'Everything else',color:TRD_COLORS[2],vals:sa.other}];
 const fuelS=[{name:'Fuel',color:TRD_COLORS[0],vals:sa.fuel}];
 const profitS=[{name:'Beer & wine (after royalty)',color:TRD_COLORS[0],vals:sa.alcK},{name:'Tobacco (after Corporate share)',color:TRD_COLORS[1],vals:sa.tobK}];
 const coverNote=i=>{const c=Math.round(sa.cover[i]),d=bs[i].days;return d&&c<d?`Sales reports cover ${c} of ${d} days`:''};
 // Invoices, wages, cash
 const invS=trdInvoices(bs,sids),wg=trdWages(bs,sids),cash=trdCash(bs,sids);
 const wagesS=[{name:'Wages (estimate)',color:TRD_COLORS[0],vals:wg.cost}];
 const tillTot=bs.map((_,i)=>sa.alc[i]+sa.tob[i]+sa.lotto[i]+sa.other[i]);
 // Headline tiles: last 30 days.
 const b30=trdBuckets('day',today).slice(-30),s30=(()=>{const keep=TRD.by;TRD.by='day';const r=trdSales(b30,sids),w=trdWages(b30,sids),inv=trdInvoices(b30,sids);TRD.by=keep;return {r,w,inv}})();
 const cov30=Math.round(trdSum(s30.r.cover)),sales30=trdSum(s30.r.alc)+trdSum(s30.r.tob)+trdSum(s30.r.lotto)+trdSum(s30.r.other),fuel30=trdSum(s30.r.fuel),keep30=trdSum(s30.r.alcK)+trdSum(s30.r.tobK),inv30=s30.inv.reduce((a,s)=>a+trdSum(s.vals),0),wage30=trdSum(s30.w.cost);
 const tile=(t,v,sub)=>`<div class="card stat" style="flex:1;min-width:150px;margin:0"><div class="smalltext">${t}</div><div style="font-size:1.6em;font-weight:700">${v}</div><div class="smalltext">${sub}</div></div>`;
 const busyTxt=salesBusy.length?(()=>{const p=salesBusy.map(x=>TRD.prog[x]).filter(Boolean),d=p.reduce((a,x)=>a+x.done,0),o=p.reduce((a,x)=>a+x.of,0);return o?`⏳ reading the sales reports… ${d} of ${o}`:'⏳ reading the sales reports…'})():'';
 body.innerHTML=`<div class="row" style="gap:12px;flex-wrap:wrap;margin-bottom:14px">
  ${tile('Stock at cost now',lastA==null&&lastT==null?'—':trdMoney((lastA||0)+(lastT||0)),`beer & wine ${trdMoney(lastA)} · tobacco ${trdMoney(lastT)}`)}
  ${tile('In-store sales, last 30 days',busyTxt&&!cov30?'⏳':trdMoney(sales30),busyTxt||`${fuel30?`+ ${trdMoney(fuel30)} fuel · `:''}${cov30<30?`reports cover ${cov30} of 30 days`:'before HST'}`)}
  ${tile('Profit kept, last 30 days',busyTxt&&!cov30?'⏳':trdMoney(keep30),'beer, wine & tobacco only')}
  ${tile('Invoices, last 30 days',trdMoney(inv30),'bought, before tax')}
  ${tile('Wages, last 30 days',trdMoney(wage30),sales30&&cov30>=25?`about ${Math.round(wage30/sales30*100)}% of in-store sales`:'estimate from shifts')}</div>
 ${salesErr.length?`<div class="notice" style="margin-bottom:12px">Couldn't read the sales reports for ${salesErr.map(s=>esc(aprStoreName(s))).join(', ')}: ${esc(TRD.err[salesErr[0]])}</div>`:''}
 <div class="trd-grid">
 ${trdCard('📦 Stock on hand at cost',`What's on the shelf at the end of each ${per}, at today's cost. Beer &amp; wine from counts, deliveries and sales; tobacco from the Tobacco Stock page's figure, saved each day you open it or this page.${firstSnap?` Saved figures start ${trdLabel(firstSnap,'day')}.`:' No figures saved yet: they start tonight.'}`,
   trdLegend(stockS)+trdChart('trdStock',bs,stockS,'line')+trdTable(bs,stockS,[{name:'Total',cell:i=>st.alc[i]==null&&st.tob[i]==null?'—':trdMoney((st.alc[i]||0)+(st.tob[i]||0))}]))}
 ${trdCard('🧾 In-store sales',`From the Bulloch sales reports, before HST, not counting fuel (below). Each report is spread evenly over its days, so a long report shows the same amount every day. ${busyTxt}`,
   trdLegend(salesS)+trdChart('trdSales',bs,salesS,'stack',coverNote)+trdTable(bs,salesS,[{name:'Total',cell:i=>trdMoney(tillTot[i])},{name:'Days covered',cell:i=>`${Math.round(sa.cover[i])} / ${bs[i].days}`}]))}
 ${trdCard('⛽ Fuel sales','Fuel departments on the same sales reports (regular, mid-grade, premium, diesel), before HST.',
   trdChart('trdFuel',bs,fuelS,'stack',coverNote)+trdTable(bs,fuelS))}
 ${trdCard('💰 Profit kept',`Beer &amp; wine after cost and royalty; tobacco after cost, Corporate's share and rebates (same as Alcohol Profit and Tobacco Profit, at today's costs). Other items have no cost in StoreOps yet, so they aren't counted. ${busyTxt}`,
   trdLegend(profitS)+trdChart('trdProfit',bs,profitS,'stack',i=>[coverNote(i),sa.noCost[i]>1?`${trdMoney(sa.noCost[i])} of sales had no cost`:''].filter(Boolean).join(' · '))+trdTable(bs,profitS,[{name:'Margin',cell:i=>{const n=sa.alc[i]+sa.tob[i];return n>0?Math.round((sa.alcK[i]+sa.tobK[i])/n*100)+'%':'—'}}]))}
 ${trdCard('🚚 Invoices (what you bought)','Approved invoices by invoice date, before tax. Your 5 biggest suppliers in this view, the rest as Other.',
   (invS.length?trdLegend(invS)+trdChart('trdInv',bs,invS,'stack')+trdTable(bs,invS,[{name:'Total',cell:i=>trdMoney(invS.reduce((a,s)=>a+s.vals[i],0))}]):'<div class="smalltext">No approved invoices in this time.</div>'))}
 ${trdCard('👥 Wages (estimate)',`Hours from the schedule (or the final hours you uploaded) × each person's pay rate + vacation pay, same break rule as Payroll. Not counted: overtime, stat pay, CPP/EI.${wg.noRate?` ${wg.noRate} shift${wg.noRate>1?'s have':' has'} no pay rate, so ${wg.noRate>1?"they're":"it's"} left out.`:''}`,
   trdChart('trdWages',bs,wagesS,'stack',i=>`${Math.round(wg.hours[i]*10)/10} hours${tillTot[i]>0&&Math.round(sa.cover[i])>=bs[i].days?` · ${Math.round(wg.cost[i]/tillTot[i]*100)}% of in-store sales`:''}`)+trdTable(bs,wagesS,[{name:'Hours',cell:i=>Math.round(wg.hours[i]*10)/10},{name:'% of in-store sales',cell:i=>tillTot[i]>0&&Math.round(sa.cover[i])>=bs[i].days?Math.round(wg.cost[i]/tillTot[i]*100)+'%':'—'}]))}
 ${trdCard('💵 Cash over / short',`From Daily Paperwork. Blue = over, red = short, added up for each ${per}.`,
   (cash.vals.some(v=>v!=null)?trdChart('trdCash',bs,[{name:'Over / short',color:'#257de0',vals:cash.vals}],'diverge',i=>cash.days[i]?`${cash.days[i]} day${cash.days[i]>1?'s':''} of paperwork`:'')+trdTable(bs,[{name:'Over / short',vals:cash.vals}],[{name:'Days',cell:i=>cash.days[i]||'—'}]):'<div class="smalltext">No submitted Daily Paperwork in this time.</div>'))}
 </div>`;
 requestAnimationFrame(trdRenderCharts)}

{const s=document.createElement('style');s.textContent=`.trd-filters{display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;margin-bottom:12px}.trd-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,460px),1fr));gap:14px}.trd-card{margin:0;min-width:0}.trd-chart{position:relative;width:100%;min-height:210px}.trd-chart svg{display:block;touch-action:pan-y}.trd-ax{font-size:11px;fill:#697586}.trd-tip{position:absolute;top:4px;z-index:5;background:#fff;border:1px solid #d6dfe9;border-radius:8px;box-shadow:0 6px 18px rgba(22,31,46,.14);padding:6px 9px;font-size:12.5px;line-height:1.45;pointer-events:none;max-width:250px}.trd-tt-total{border-top:1px solid #e5e9f0;margin-top:3px;padding-top:3px;font-weight:600}.trd-sw{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}.trd-legend{display:flex;gap:12px;flex-wrap:wrap;font-size:12.5px;margin-bottom:4px}.trd-nums{margin-top:6px}`;document.head.appendChild(s)}
if(!ownerNav.some(n=>n[0]==='trends')){const i=ownerNav.findIndex(n=>n[0]==='dashboard');ownerNav.splice(i+1,0,['trends','💹','Trends'])}
{const _trdRender=render;render=function(){if(page==='trends'){$('content').classList.remove('is-home');return renderTrends()}return _trdRender.apply(this,arguments)}}
// Tobacco Stock and Tobacco Profit: once a store's figures are in, save today's tobacco stock value for the graphs.
{const _trdTprDraw=tprDraw;tprDraw=function(forSid){const r=_trdTprDraw.apply(this,arguments);if(profile?.role==='owner'&&(page==='tobaccostock'||page==='tobaccoprofit'))for(const s of trdStoreList())if(TPR.stores[s.id]?.ready&&!TPR.busy[s.id])trdSaveTobacco(s.id);return r}}
{let t=null;window.addEventListener('resize',()=>{clearTimeout(t);t=setTimeout(()=>{if(page==='trends')trdRenderCharts()},150)})}
Object.assign(window,{TRD,renderTrends,trdPick,trdBy,trdDraw,trdBuckets,trdSales,trdStock,trdWages,trdInvoices,trdCash,trdSaveTobacco,trdKey,trdMonday,tprDraw,render});
