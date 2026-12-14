/* StoreOps v44zf – Daily Paperwork. A 5-step guided flow for the morning paperwork:
   1 count sheet · 2 OLG lotto sales report + invoices paid from the till · 3 POS cash report (cash on hand, payouts)
   4 POS Item Sales: cigarettes (singles + cartons) · 5 POS Item Sales: lottery. Then a balance check and submit.
   Claude reads each photo once (edge function paperwork-read); staff check the numbers before moving on.
   Table + bucket: migration v44zf (daily_paperwork, storeops-paperwork). */
const PW={rec:null,prev:null,list:[],view:'list',step:1,saveT:null,reading:{},urls:{},storeId:null,date:null};
const PW_BUCKET='storeops-paperwork';
const PW_PRICES=[2,3,4,5,10,20,25,30,50,100];
// v44zl: Kincardine counts lotto only on its daily sheet; cigarettes are counted weekly by brand, so its daily
// cigarette sales photo (step 4) is still required but only kept on file: it is not read (saves Claude usage).
const pwNoDailySmokes=storeId=>/kincardine/i.test(stores.find(s=>s.id===storeId)?.name||'');
const PW_CARTON_20S=10, PW_CARTON_25S=8;   // a carton = 200 cigarettes: 10 packs of 20s or 8 packs of 25s
const PW_GIFT_PACK_PRICE=20;    // gift packs are made of $20 tickets
const PW_CASH_ALERT=5;          // cash over/short of $5 or more is flagged
const PW_STEPS=[
 {n:1,icon:'📝',title:'Count sheet',groups:[['sheet','Count sheet','Take a photo of the whole count sheet, flat and in focus. Take two photos if it doesn\'t fit.']]},
 {n:2,icon:'🎟️',title:'Lotto report & invoices',groups:[['olg','OLG lotto Sales Report','The printout from the lotto terminal for the whole day (open to close).'],['invoices','Invoices','Every invoice that came in. Each one also goes to the Invoices page.']]},
 {n:3,icon:'💵',title:'Cash on hand & payouts',groups:[['cash','POS cash report','The report showing Cash On Hand and the payouts total.']]},
 {n:4,icon:'🚬',title:'Cigarette sales',groups:[['cigs','POS Item Sales – cigarettes','The Item Sales screen for the whole day (open to close) with Cig Sngl (packs) and Cig CTN (cartons).']]},
 {n:5,icon:'🎰',title:'Lotto sales',groups:[['lotto','POS Item Sales – lottery','The Item Sales screen for the Lottery department, whole day (open to close).']]},
 {n:6,icon:'✅',title:'Check & submit',groups:[]}];
(function(){if(document.getElementById('pwStyle'))return;const s=document.createElement('style');s.id='pwStyle';s.textContent=`
.pw-steps{display:flex;gap:6px;margin:0 0 14px;overflow-x:auto}
.pw-steps button{flex:1;min-width:46px;border:1px solid #d6dbe4;background:#fff;border-radius:10px;padding:8px 4px;font-weight:800;cursor:pointer;font-size:13px;white-space:nowrap}
.pw-steps button.on{background:var(--brand);border-color:var(--brand);color:#fff}
.pw-steps button.done{background:#e8f7ef;border-color:#9fd8b8}
.pw-shots{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
.pw-shot{position:relative;width:84px;height:84px;border-radius:10px;overflow:hidden;border:1px solid #d6dbe4;background:#f2f4f7}
.pw-shot img{width:100%;height:100%;object-fit:cover;cursor:zoom-in}
.pw-shot button{position:absolute;top:3px;right:3px;border:0;border-radius:50%;width:24px;height:24px;background:rgba(0,0,0,.6);color:#fff;cursor:pointer;font-weight:900}
.pw-add{display:flex;gap:8px;flex-wrap:wrap}
.pw-add label{cursor:pointer}
.pw-add input{display:none}
.pw-fields{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-top:10px}
.pw-f span{display:block;font-size:12px;font-weight:800;color:var(--muted);margin-bottom:4px}
.pw-f input,.pw-tbl input,.pw-note{width:100%;padding:10px;border:1px solid #d6dce5;border-radius:9px;background:#fff;font-size:16px}
.pw-tbl{width:100%;border-collapse:collapse;margin-top:8px}
.pw-tbl th{font-size:11px;text-transform:uppercase;color:var(--muted);text-align:left;padding:4px}
.pw-tbl td{padding:3px 3px}
.pw-tbl input{min-width:62px;padding:9px 6px}
.pw-tbl td:first-child{font-weight:800;white-space:nowrap;width:1%;padding-right:6px}
.pw-unclear{background:#fff7e6;border:1px solid #f5d08a;border-radius:10px;padding:8px 10px;font-size:13px;margin-top:10px}
.pw-status{font-size:13px;margin-top:8px;color:var(--muted)}
.pw-check{display:flex;gap:10px;padding:10px 0;border-bottom:1px solid #eef0f4;align-items:flex-start}
.pw-check:last-child{border-bottom:0}
.pw-check b{display:block}
.pw-ico{font-size:20px;line-height:1.1}
.pw-nav{display:flex;justify-content:space-between;gap:10px;margin-top:16px}
.pw-day{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:11px 0;border-bottom:1px solid #eef0f4;cursor:pointer}
.pw-day:last-child{border-bottom:0}
.pw-big{position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:60;display:grid;place-items:center;padding:10px}
.pw-big img{max-width:100%;max-height:100%}
@media(max-width:600px){.pw-steps button span{display:none}}
`;document.head.appendChild(s)})();

/* ---------- navigation ---------- */
if(!ownerNav.some(n=>n[0]==='paperwork'))ownerNav.splice(1,0,['paperwork','📋','Daily Paperwork']);
if(!employeeNav.some(n=>n[0]==='paperwork'))employeeNav.splice(1,0,['paperwork','📋','Daily Paperwork']);
{const _pwLeadNav=leadNav;leadNav=function(){const n=_pwLeadNav();if(!n.some(x=>x[0]==='paperwork'))n.splice(1,0,['paperwork','📋','Daily Paperwork']);return n}}
const _pwRender=render;
render=function(){if(page==='paperwork'){$('content').classList.remove('is-home');return renderPaperwork()}const r=_pwRender();if(page==='dashboard'&&!isMgr())pwStaffTile();return r};

/* ---------- small helpers ---------- */
const pwNum=v=>v===null||v===undefined||v===''||isNaN(+v)?null:+v;
const pw$=n=>n==null?'—':(n<0?'−':'')+'$'+Math.abs(n).toFixed(2);
const pwStoreName=id=>stores.find(s=>s.id===id)?.name||'';
function pwGet(o,path){return path.split('.').reduce((a,k)=>a==null?undefined:a[k],o)}
function pwPut(o,path,val){const ks=path.split('.');let a=o;ks.slice(0,-1).forEach((k,i)=>{if(a[k]==null||typeof a[k]!=='object')a[k]=/^\d+$/.test(ks[i+1])&&!ks[i].startsWith('$')?[]:{};a=a[k]});a[ks[ks.length-1]]=val}
function pwDateLabel(d){return new Date(d+'T12:00:00').toLocaleDateString('en-CA',{weekday:'short',month:'short',day:'numeric'})}
function pwCanEdit(){return PW.rec&&(isMgr()||PW.rec.status==='draft')}
async function pwErr(error,data){let m=data?.error||error?.message||'Something went wrong';try{const d=await error.context?.json();m=d?.error||m}catch(e){}return m}

/* ---------- loading ---------- */
// Every day is kept permanently in daily_paperwork; the owner page shows a chosen period and can download it.
async function pwLoadList(){const mgr=isMgr(),days=PW.range||14;
 let q=client.from('daily_paperwork').select(mgr?'*':'id,store_id,business_date,status,issue_count,cash_over_short,submitted_name,submitted_at,step,reviewed_at').order('business_date',{ascending:false});
 if(mgr){q=storeFilter(q);if(days!=='all')q=q.gte('business_date',new Date(Date.now()-days*864e5).toISOString().slice(0,10));q=q.limit(1000)}else q=q.eq('store_id',profile.store_id).limit(30);
 const {data,error}=await q;if(error)throw error;PW.list=data||[]}
async function pwOpen(storeId,date){
 const {data,error}=await client.from('daily_paperwork').select('*').eq('store_id',storeId).eq('business_date',date).maybeSingle();if(error)throw error;
 let rec=data;
 if(!rec){const ins=await client.from('daily_paperwork').insert({store_id:storeId,business_date:date,status:'draft',data:{},photos:{}}).select('*').single();
  if(ins.error){const again=await client.from('daily_paperwork').select('*').eq('store_id',storeId).eq('business_date',date).maybeSingle();if(!again.data)throw ins.error;rec=again.data}else rec=ins.data}
 rec.data=rec.data||{};rec.photos=rec.photos||{};PW.rec=rec;PW.step=Math.min(6,Math.max(1,rec.step||1));
 const p=await client.from('daily_paperwork').select('business_date,data').eq('store_id',storeId).lt('business_date',date).order('business_date',{ascending:false}).limit(1).maybeSingle();
 PW.prev=p.data||null;
 await pwLoadGames();
 await pwSignUrls(Object.values(rec.photos).flat())}
async function pwSignUrls(paths){const need=paths.filter(p=>p&&!PW.urls[p]);if(!need.length)return;
 try{const {data}=await client.storage.from(PW_BUCKET).createSignedUrls(need,3600);(data||[]).forEach(x=>{if(x.signedUrl)PW.urls[x.path]=x.signedUrl})}catch(e){console.warn('sign',e)}}

/* ---------- page ---------- */
async function renderPaperwork(){
 if(PW.view==='wizard'&&PW.rec)return pwDrawWizard();
 if(PW.view==='summary'&&PW.rec)return pwDrawSummary();
 const c=$('content'),mgr=isMgr();const today=dateISO();
 const storePick=mgr?`<select id="pwStore">${stores.map(s=>`<option value="${s.id}" ${s.id===(selectedStoreId!=='ALL'?selectedStoreId:PW.storeId)?'selected':''}>${esc(s.name)}</option>`).join('')}</select>`:'';
 c.innerHTML=`<div class="page-title"><div><h1>📋 Daily Paperwork</h1><div class="muted">${mgr?'Morning counts, lotto, payouts and cash — checked against the POS and OLG reports.':'Five quick photo steps every morning. The app reads the numbers and checks that everything balances.'}</div></div></div>
 <div class="card"><div class="section-title">Do the paperwork</div><div class="toolbar">${storePick}<input type="date" id="pwDate" value="${today}" max="${today}"><button class="btn primary" onclick="pwStart()">Start / continue</button></div>
  <div class="smalltext">Pick the date written on the count sheet.</div></div>
 <div class="card" style="margin-top:16px"><div class="section-title">Recent days</div><div id="pwList">Loading…</div></div>
 ${mgr?pwRangeCard():''}`;
 try{await pwLoadList()}catch(e){$('pwList').innerHTML=`<div class="smalltext">Couldn't load: ${esc(e.message||String(e))}</div>`;return}
 $('pwList').innerHTML=PW.list.length?PW.list.map(r=>`<div class="pw-day" onclick="pwView('${r.store_id}','${r.business_date}')"><div><b>${pwDateLabel(r.business_date)}</b>${mgr&&selectedStoreId==='ALL'?' · '+esc(pwStoreName(r.store_id)):''}<div class="task-meta">${r.status==='draft'?'In progress · step '+(r.step||1)+' of 5':'Submitted by '+esc(r.submitted_name||'staff')}</div></div><div>${pwBadge(r)}</div></div>`).join(''):'<div class="empty">No paperwork yet.</div>';
 if(mgr)pwCashTable()}
function pwBadge(r){if(r.status==='draft')return '<span class="badge warn">In progress</span>';
 const cash=r.cash_over_short==null?'':` <span class="badge ${Math.abs(r.cash_over_short)>=PW_CASH_ALERT?'bad':''}">${r.cash_over_short>0?'Over ':r.cash_over_short<0?'Short ':''}${pw$(Math.abs(r.cash_over_short))}</span>`;
 return (r.issue_count?`<span class="badge bad">${r.issue_count} to check</span>`:'<span class="badge good">Balanced ✓</span>')+cash+(r.status==='reviewed'?' <span class="badge good">Reviewed</span>':'')}
function pwCashTable(){const el=$('pwCash');if(!el)return;
 const rows=PW.list.filter(r=>r.cash_over_short!=null&&r.status!=='draft');
 if(!rows.length){el.innerHTML='<div class="smalltext">Nothing submitted yet.</div>';return}
 const by={};rows.forEach(r=>{(by[r.store_id]=by[r.store_id]||[]).push(r)});
 el.innerHTML=Object.entries(by).map(([sid,rs])=>{const tot=rs.reduce((a,r)=>a+(+r.cash_over_short),0);
  return `<div style="margin-bottom:8px"><b>${esc(pwStoreName(sid))}</b> · total ${tot>=0?'over':'short'} ${pw$(Math.abs(tot))} over ${rs.length} day${rs.length===1?'':'s'}<div class="smalltext">${rs.slice(0,31).map(r=>`${pwDateLabel(r.business_date)}: ${r.cash_over_short>0?'+':''}${(+r.cash_over_short).toFixed(2)}`).join(' · ')}</div></div>`}).join('')}
function pwRangeCard(){return `<div class="card" style="margin-top:16px"><div class="row between"><div class="section-title" style="margin:0">Cash over / short</div><div class="row"><select id="pwRange" onchange="PW.range=this.value==='all'?'all':+this.value;renderPaperwork()">${[[14,'Last 14 days'],[30,'Last 30 days'],[90,'Last 90 days'],[365,'Last 12 months'],['all','All time']].map(([v,l])=>`<option value="${v}" ${String(PW.range||14)===String(v)?'selected':''}>${l}</option>`).join('')}</select><button class="btn small" onclick="pwCsv()">⬇ Download</button></div></div><div id="pwCash" style="margin-top:10px"></div><div class="smalltext" style="margin-top:6px">Every day is kept permanently — pick a longer period or download it for your records.</div></div>`}
function pwCsv(){const d0=r=>r.data||{},n=v=>v==null?'':v;
 const head=['Date','Store','Status','Submitted by','Things to check','Cash over/short','POS payouts','Lotto prizes (OLG)','Cash invoices','Other payouts','Machine lotto (POS)','OLG on-line+sports','Cig packs sold (POS)','Cig packs gone (count)','Staff note','Owner note'];
 const rows=PW.list.map(r=>{const d=d0(r),o=d.olg||{},cg=d.cigs||{},sm=d.sheet?.smokes||{};const sum=a=>a.reduce((x,y)=>x+(+y||0),0);
  const packs=cg.single_qty==null?'':(cg.single_qty||0)+(cg.cartons_20||0)*PW_CARTON_20S+(cg.cartons_25||0)*PW_CARTON_25S;
  return [r.business_date,pwStoreName(r.store_id),r.status,n(r.submitted_name),r.issue_count,n(r.cash_over_short),n(d.cash?.total_payouts),sum([o.online_redemptions,o.sports_redemptions,o.instant_redemptions]),
   sum((d.invoices||[]).filter(i=>i.paid==='cash').map(i=>i.total)),sum((d.other_payouts||[]).map(i=>i.amount)),n(d.lotto?.machine_lotto_amount),o.online_sales==null?'':sum([o.online_sales,o.sports_sales]),packs,
   sm.shift1==null||sm.shift2==null?'':sm.shift1+(sm.added||0)-sm.shift2,n(r.staff_note),n(r.owner_note)]});
 const csv=[head,...rows].map(a=>a.map(v=>{v=String(v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v}).join(',')).join('\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download=`Daily paperwork ${dateISO()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
async function pwStart(){const date=$('pwDate').value||dateISO();if(date>dateISO())return toast("That date hasn't happened yet.");
 const sid=isMgr()?($('pwStore')?.value||stores[0]?.id):profile.store_id;if(!sid)return toast('No store set for your account.');
 PW.storeId=sid;try{await pwOpen(sid,date)}catch(e){return toast(e.message||String(e))}
 PW.view=PW.rec.status==='draft'?'wizard':'summary';renderPaperwork()}
async function pwView(sid,date){try{await pwOpen(sid,date)}catch(e){return toast(e.message||String(e))}PW.view=PW.rec.status==='draft'&&pwCanEdit()?'wizard':'summary';renderPaperwork()}
function pwBack(){pwFlush();PW.view='list';PW.rec=null;renderPaperwork()}

/* ---------- wizard ---------- */
function pwDrawWizard(){const r=PW.rec,st=PW_STEPS[PW.step-1],c=$('content');
 c.innerHTML=`<div class="page-title"><div><h1>${st.icon} ${PW.step<6?`Step ${PW.step} of 5: `:''}${st.title}</h1><div class="muted">${esc(pwStoreName(r.store_id))} · ${pwDateLabel(r.business_date)}</div></div><button class="btn small" onclick="pwBack()">‹ All days</button></div>
 <div class="pw-steps">${PW_STEPS.map(s=>`<button class="${s.n===PW.step?'on':pwStepDone(s.n)?'done':''}" onclick="pwGo(${s.n})">${s.n<6?s.n:'✓'}<span> ${s.title.split(' ')[0]}</span></button>`).join('')}</div>
 <div id="pwBody">${PW.step<6?st.groups.map(g=>g[0]==='invoices'?pwInvoicesHtml():pwGroupHtml(...g)).join('')+pwExtraHtml(PW.step):pwFinalHtml()}</div>
 <div class="pw-nav"><button class="btn" ${PW.step===1?'disabled':''} onclick="pwGo(${PW.step-1})">‹ Back</button>${PW.step<6?`<button class="btn primary" onclick="pwGo(${PW.step+1})">Next ›</button>`:`<button class="btn primary" id="pwSubmit" onclick="pwSubmit()">${r.status==='draft'?'Submit paperwork':'Save changes'}</button>`}</div>`}
function pwStepDone(n){const p=PW.rec.photos||{},d=PW.rec.data||{};
 return {1:!!(p.sheet?.length||d.sheet),2:!!(p.olg?.length||d.olg),3:!!(p.cash?.length||d.cash),4:!!(p.cigs?.length||d.cigs),5:!!(p.lotto?.length||d.lotto),6:PW.rec.status!=='draft'}[n]}
function pwGo(n){if(n<1||n>6)return;pwFlush();PW.step=n;if(pwCanEdit())pwSaveSoon({step:n});pwDrawWizard();window.scrollTo(0,0)}

function pwGroupHtml(g,title,help){const ph=PW.rec.photos[g]||[],busy=PW.reading[g];
 return `<div class="card" style="margin-bottom:14px" data-group="${g}"><div class="section-title">${title}</div><div class="smalltext">${help}</div>
  <div class="pw-shots">${ph.map(p=>`<div class="pw-shot">${PW.urls[p]?`<img src="${PW.urls[p]}" onclick="pwBig('${p}')" alt="">`:''}${pwCanEdit()?`<button title="Remove" onclick="pwRemovePhoto('${g}','${p}')">×</button>`:''}</div>`).join('')}</div>
  ${pwCanEdit()?`<div class="pw-add"><label class="btn small primary">📷 Take photo<input type="file" accept="image/*" capture="environment" onchange="pwAddPhotos('${g}',this)"></label><label class="btn small">🖼 From photos<input type="file" accept="image/*" multiple onchange="pwAddPhotos('${g}',this)"></label>${ph.length?`<button class="btn small" ${busy?'disabled':''} onclick="pwRead('${g}',true)">🔍 Read again</button>`:''}${g==='invoices'?`<label class="row smalltext" style="gap:6px"><input type="checkbox" style="display:inline" ${PW.rec.data.invoices_none?'checked':''} onchange="pwSetRaw('invoices_none',this.checked)"> None today</label>`:''}</div>`:''}
  <div class="pw-status" id="pwStatus_${g}">${busy?'⏳ Reading the photo… (10–30 seconds)':ph.length&&PW.rec.data._read?.[g]?'✓ Read — check the numbers below against the photo.':''}</div>
  ${pwFieldsHtml(g)}${pwUnclearHtml(g)}</div>`}
function pwUnclearHtml(g){const u=PW.rec.data._unclear?.[g]||[];return u.length?`<div class="pw-unclear">⚠ Double-check: ${u.map(esc).join(' · ')}</div>`:''}
function pwIn(path,label,opts=''){const v=pwGet(PW.rec.data,path);return `<label class="pw-f"><span>${label}</span><input type="number" inputmode="decimal" step="any" value="${v??''}" ${pwCanEdit()?'':'disabled'} oninput="pwSetNum('${path}',this.value)" ${opts}></label>`}
function pwCell(path){const v=pwGet(PW.rec.data,path);return `<td><input type="number" inputmode="decimal" step="any" value="${v??''}" ${pwCanEdit()?'':'disabled'} oninput="pwSetNum('${path}',this.value)"></td>`}
function pwText(path,label,ph=''){const v=pwGet(PW.rec.data,path);return `<label class="pw-f"><span>${label}</span><input type="text" value="${esc(v??'')}" placeholder="${ph}" ${pwCanEdit()?'':'disabled'} oninput="pwSetRaw('${path}',this.value)"></label>`}
function pwFieldsHtml(g){const d=PW.rec.data;
 if(g==='sheet'){const sd=d.sheet?.sheet_date;const mism=sd&&sd!==PW.rec.business_date?`<div class="pw-unclear">The sheet says ${esc(sd)} but this paperwork is for ${PW.rec.business_date}. ${isMgr()||PW.rec.status==='draft'?'Go back to All days and pick the right date if needed.':''}</div>`:'';
  return `${mism}<div class="pw-fields">${pwText('sheet.shift1_name','Shift #1 name')}${pwText('sheet.shift2_name','Shift #2 name')}</div>
  <table class="pw-tbl"><tr><th></th><th>Shift #1<br><span class="smalltext">open</span></th><th>Added</th><th>Shift #2<br><span class="smalltext">close</span></th></tr>
  ${pwNoDailySmokes(PW.rec.store_id)?'':`<tr><td>🚬 Packs</td>${pwCell('sheet.smokes.shift1')}${pwCell('sheet.smokes.added')}${pwCell('sheet.smokes.shift2')}</tr>`}
  ${PW_PRICES.map(p=>`<tr><td>🎟 $${p}</td>${pwCell(`sheet.lotto.$${p}.shift1`)}${pwCell(`sheet.lotto.$${p}.added`)}${pwCell(`sheet.lotto.$${p}.shift2`)}</tr>`).join('')}</table>`}
 if(g==='olg')return `<div class="pw-fields">${pwIn('olg.online_sales','On-line sales $')}${pwIn('olg.sports_sales','Sports sales $')}${pwIn('olg.online_redemptions','On-line cashes $')}${pwIn('olg.sports_redemptions','Sports cashes $')}${pwIn('olg.instant_redemptions','Instant cashes $')}${pwIn('olg.net_terminal','Net terminal $')}</div>${pwActivationsHtml()}`;
 if(g==='invoices'){const inv=d.invoices||[];
  return `${inv.map((x,i)=>`<div class="pw-fields">${pwText(`invoices.${i}.vendor`,'Vendor')}${pwIn(`invoices.${i}.total`,'Total paid $')}${pwCanEdit()?`<div style="align-self:end"><button class="btn small danger" onclick="pwDelRow('invoices',${i})">Remove</button></div>`:''}</div>`).join('')}
  ${pwCanEdit()?`<button class="btn small" style="margin-top:8px" onclick="pwAddRow('invoices',{vendor:'',total:null,typed:true})">+ Type one in</button>`:''}`}
 if(g==='cash')return `<div class="pw-fields">${pwIn('cash.cash_on_hand','Cash On Hand (over/short) $')}${pwIn('cash.total_payouts','Total payouts $')}${pwIn('cash.safedrops_amount','Safedrops $')}</div><div class="smalltext" style="margin-top:6px">Cash On Hand is the over/short: a minus means short.</div>`;
 if(g==='cigs'&&pwNoDailySmokes(PW.rec.store_id))return `<div class="smalltext">This photo is kept on file with the day's paperwork.</div>`;
 if(g==='cigs')return `<div class="pw-fields">${pwIn('cigs.single_qty','Cig Sngl — packs sold')}${pwIn('cigs.cartons_20','Cartons of 20s (10 packs)')}${pwIn('cigs.cartons_25','Cartons of 25s (8 packs)')}${(d.cigs?.cartons_unknown||0)>0?pwIn('cigs.cartons_unknown','Cartons — size not known'):''}${pwIn('cigs.single_sales','Cig Sngl $')}${pwIn('cigs.carton_sales','Cig CTN $')}</div>`;
 if(g==='lotto')return `<table class="pw-tbl"><tr><th>Ticket</th><th>Qty sold</th><th>$ sales</th></tr>${PW_PRICES.map(p=>`<tr><td>🎟 $${p}</td>${pwCell(`lotto.byPrice.$${p}.qty`)}${pwCell(`lotto.byPrice.$${p}.amount`)}</tr>`).join('')}</table>
  <div class="pw-fields">${pwIn('lotto.gift_pack_amount','Gift packs $')}${pwIn('lotto.machine_lotto_amount','Machine lotto $')}${pwIn('lotto.lotto_payouts','Lotto payouts $ (if shown)')}</div>`;
 return ''}
function pwExtraHtml(n){if(n!==3)return '';const o=PW.rec.data.other_payouts||[];
 return `<div class="card" style="margin-bottom:14px"><div class="section-title">Other payouts from the till</div><div class="smalltext">Money paid out that isn't a lotto prize and has no invoice in step 2 (e.g. a refund, petty cash). Invoices from step 2 are counted already.</div>
  ${o.map((x,i)=>`<div class="pw-fields">${pwText(`other_payouts.${i}.what`,'What for','e.g. refund to customer')}${pwIn(`other_payouts.${i}.amount`,'Amount $')}${pwCanEdit()?`<div style="align-self:end"><button class="btn small danger" onclick="pwDelRow('other_payouts',${i})">Remove</button></div>`:''}</div>`).join('')}
  ${pwCanEdit()?`<button class="btn small" style="margin-top:8px" onclick="pwAddRow('other_payouts',{what:'',amount:null})">+ Add a payout</button>`:''}</div>`}

/* ---------- step 2 invoices: each one goes to the Invoices page; staff say how it was paid ---------- */
const PW_PAID=[['cash','💵 Cash from the till'],['on_account','On account'],['credit_card','Credit card'],['cheque','Cheque'],['unsure','Not sure']];
PW.invBusy={};
function pwInvoicesHtml(){const d=PW.rec.data,inv=d.invoices||[],ed=pwCanEdit();
 const rows=inv.map((x,i)=>`<div class="pw-inv" style="border-top:1px solid #eef0f4;padding-top:8px;margin-top:8px">
  ${x.photo&&PW.urls[x.photo]?`<div class="pw-shots"><div class="pw-shot"><img src="${PW.urls[x.photo]}" onclick="pwBig('${x.photo}')" alt=""></div></div>`:''}
  <div class="pw-fields">${pwText(`invoices.${i}.vendor`,'Vendor')}${pwIn(`invoices.${i}.total`,'Total $')}
   <label class="pw-f"><span>How was it paid?</span><select class="pw-note" ${ed?'':'disabled'} onchange="pwSetRaw('invoices.${i}.paid',this.value)">${PW_PAID.map(([v,l])=>`<option value="${v}" ${x.paid===v?'selected':''}>${l}</option>`).join('')}</select></label></div>
  <div class="task-meta">${PW.invBusy[i]?'⏳ Saving and reading the invoice… (20–40 seconds)':x.sub_id?'🧾 Also on the Invoices page':x.photo?'📷 Saved with the paperwork (no invoice upload permission)':''}${ed?` · <a href="#" onclick="pwDelRow('invoices',${i});return false">remove from paperwork</a>`:''}</div></div>`).join('');
 const pend=PW.invPending?`<div class="notice" style="margin-top:10px"><b>How was this invoice paid?</b><div class="toolbar" style="margin:8px 0 0">${PW_PAID.map(([v,l])=>`<button class="btn small ${v==='cash'?'primary':''}" onclick="pwInvPaid('${v}')">${l}</button>`).join('')}<button class="btn small" onclick="PW.invPending=null;pwDrawWizard()">Cancel</button></div></div>`:'';
 return `<div class="card" style="margin-bottom:14px" data-group="invoices"><div class="section-title">Invoices</div><div class="smalltext">Take a photo of each invoice that came in — it also goes to the Invoices page. Only invoices paid with <b>cash from the till</b> count toward payouts.</div>
  ${rows}${pend}
  ${ed&&!PW.invPending?`<div class="pw-add" style="margin-top:10px"><label class="btn small primary">📷 Add an invoice<input type="file" accept="image/*" capture="environment" onchange="pwInvPick(this)"></label><label class="btn small">🖼 From photos<input type="file" accept="image/*" onchange="pwInvPick(this)"></label>${inv.length?'':`<label class="row smalltext" style="gap:6px"><input type="checkbox" style="display:inline" ${d.invoices_none?'checked':''} onchange="pwSetRaw('invoices_none',this.checked)"> No invoices today</label>`}</div>`:''}</div>`}
function pwInvPick(input){const f=input.files?.[0];input.value='';if(!f)return;PW.invPending=f;pwDrawWizard()}
async function pwInvPaid(paid){const file=PW.invPending;PW.invPending=null;if(!file)return;const r=PW.rec,recId=r.id;
 const inv=r.data.invoices=r.data.invoices||[];const i=inv.push({vendor:'',total:null,paid})-1;r.data.invoices_none=false;PW.invBusy[i]=true;pwDrawWizard();
 try{const blob=await pwShrink(file);const f=new File([blob],`Paperwork ${r.business_date} ${i+1}.jpg`,{type:'image/jpeg'});
  if(typeof invoiceAllowed!=='undefined'&&invoiceAllowed){
   const {data,error}=await client.rpc('storeops_create_invoice_upload',{p_store_id:r.store_id,p_file_name:f.name,p_mime_type:'image/jpeg',p_payment_method:paid});if(error)throw error;
   const sub=Array.isArray(data)?data[0]:data;await saveInvoiceFile(sub,f);inv[i].sub_id=sub.id;await pwFlush();
   const sc=await scanInvoiceQuiet(sub.id);
   if(sc.ok){const {data:row}=await client.from('invoice_submissions').select('extracted_data').eq('id',sub.id).maybeSingle();const ex=row?.extracted_data||{};
    if(PW.rec?.id===recId){inv[i].vendor=inv[i].vendor||ex.supplier||'';if(inv[i].total==null)inv[i].total=pwNum(ex.total)}}
   else toast('Saved to Invoices, but it could not be read — type the vendor and total.');
  }else{
   const path=`${r.store_id}/${r.business_date}/invoices-${Date.now()}-${Math.random().toString(36).slice(2,7)}.jpg`;
   const {error}=await client.storage.from(PW_BUCKET).upload(path,blob,{contentType:'image/jpeg'});if(error)throw error;
   (r.photos.invoices=r.photos.invoices||[]).push(path);inv[i].photo=path;await pwSignUrls([path]);await pwFlush();
   const {data,error:fe}=await client.functions.invoke('paperwork-read',{body:{step:'invoices',store_id:r.store_id,paths:[path]}});
   const got=(!fe&&data?.read?.invoices?.[0])||null;if(got&&PW.rec?.id===recId){inv[i].vendor=inv[i].vendor||got.vendor||'';if(inv[i].total==null)inv[i].total=pwNum(got.total)}
  }
 }catch(e){toast("Couldn't save the invoice: "+(e.message||e))}
 finally{delete PW.invBusy[i];if(PW.rec?.id===recId){await pwFlush();if(PW.view==='wizard')pwDrawWizard()}}}

/* ---------- editing ---------- */
function pwSetNum(path,v){pwPut(PW.rec.data,path,pwNum(v));pwSaveSoon()}
function pwSetRaw(path,v){pwPut(PW.rec.data,path,v);pwSaveSoon()}
function pwAddRow(key,row){pwFlush();(PW.rec.data[key]=PW.rec.data[key]||[]).push(row);pwSaveSoon();pwDrawWizard()}
function pwDelRow(key,i){(PW.rec.data[key]||[]).splice(i,1);pwSaveSoon();pwDrawWizard()}
function pwSaveSoon(extra){if(!pwCanEdit())return;Object.assign(PW._pending=PW._pending||{},extra||{});clearTimeout(PW.saveT);PW.saveT=setTimeout(pwFlush,700)}
async function pwFlush(){clearTimeout(PW.saveT);if(!PW.rec||!pwCanEdit())return;const extra=PW._pending||{};PW._pending=null;
 const {error}=await client.from('daily_paperwork').update({data:PW.rec.data,photos:PW.rec.photos,...extra}).eq('id',PW.rec.id);if(error)toast('Not saved: '+error.message)}

/* ---------- photos ---------- */
// Shrink on the phone (cheaper to read and store): 1600 px on the long side, JPEG.
async function pwShrink(file){try{const bmp=await createImageBitmap(file);const k=Math.min(1,1600/Math.max(bmp.width,bmp.height));const c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
 const b=await new Promise(r=>c.toBlob(r,'image/jpeg',0.8));if(b)return b}catch(e){}return file}
async function pwAddPhotos(g,input){const files=[...(input.files||[])].slice(0,6);input.value='';if(!files.length)return;
 const r=PW.rec,list=r.photos[g]=r.photos[g]||[];if(list.length+files.length>6)return toast('Up to 6 photos per report.');
 const st=$('pwStatus_'+g);if(st)st.textContent='⏳ Uploading…';
 for(const f of files){const blob=await pwShrink(f);const path=`${r.store_id}/${r.business_date}/${g}-${Date.now()}-${Math.random().toString(36).slice(2,7)}.jpg`;
  const {error}=await client.storage.from(PW_BUCKET).upload(path,blob,{contentType:'image/jpeg'});if(error){toast('Upload failed: '+error.message);continue}list.push(path)}
 if(g==='invoices')r.data.invoices_none=false;
 await pwSignUrls(list);await pwFlush();pwDrawWizard();pwRead(g)}
async function pwRemovePhoto(g,p){const r=PW.rec;r.photos[g]=(r.photos[g]||[]).filter(x=>x!==p);await client.storage.from(PW_BUCKET).remove([p]);
 if(r.data._read)delete r.data._read[g];await pwFlush();pwDrawWizard()}
function pwBig(p){const d=document.createElement('div');d.className='pw-big';d.innerHTML=`<img src="${PW.urls[p]}" alt="">`;d.onclick=()=>d.remove();document.body.appendChild(d)}

/* ---------- Claude reads the photos (once per set of photos) ---------- */
async function pwRead(g,force){const r=PW.rec,paths=r.photos[g]||[];if(!paths.length||PW.reading[g])return;if(g==='cigs'&&pwNoDailySmokes(r.store_id))return;
 const sig=paths.join('|');if(!force&&r.data._read?.[g]===sig)return;
 PW.reading[g]=true;const recId=r.id;if(PW.view==='wizard')pwDrawWizard();
 try{const {data,error}=await client.functions.invoke('paperwork-read',{body:{step:g,store_id:r.store_id,paths}});
  if(error||data?.error)throw new Error(await pwErr(error,data));
  if(PW.rec?.id!==recId)return;pwMerge(g,data.read||{});r.data._read={...(r.data._read||{}),[g]:sig};await pwFlush();toast('Read ✓ — please check the numbers')}
 catch(e){toast("Couldn't read it: "+(e.message||e)+' — type the numbers in.')}
 finally{PW.reading[g]=false;if(PW.view==='wizard'&&PW.rec?.id===recId)pwDrawWizard()}}
function pwMerge(g,x){const d=PW.rec.data;d._unclear={...(d._unclear||{}),[g]:(x.unclear||[]).slice(0,8)};
 const keep=(o,src,keys)=>{keys.forEach(k=>{if(src[k]!==undefined&&src[k]!==null)o[k]=src[k]});return o};
 if(g==='sheet'){const s=d.sheet=d.sheet||{};keep(s,x,['sheet_date','shift1_name','shift2_name']);s.smokes=keep(s.smokes||{},x.smokes||{},['shift1','added','shift2']);s.lotto=s.lotto||{};
  (x.lotto||[]).forEach(l=>{const k='$'+(+l.price);s.lotto[k]=keep(s.lotto[k]||{},l,['shift1','added','shift2'])})}
 else if(g==='olg'){d.olg=keep(d.olg||{},x,['online_sales','sports_sales','instant_sales','online_redemptions','sports_redemptions','instant_redemptions','net_terminal','report_date']);pwMergeActivations(d.olg,x)}
 else if(g==='invoices'){const typed=(d.invoices||[]).filter(i=>i.typed);d.invoices=[...(x.invoices||[]).map(i=>({vendor:i.vendor||'',total:i.total})),...typed]}
 else if(g==='cash')d.cash=keep(d.cash||{},x,['cash_on_hand','total_payouts','safedrops_amount','report_date']);
 else if(g==='cigs'){d.cigs=keep(d.cigs||{},x,['single_qty','single_sales','carton_sales']);d.cigs.cartons_20=x.cartons_of_20s??d.cigs.cartons_20??null;d.cigs.cartons_25=x.cartons_of_25s??d.cigs.cartons_25??null;d.cigs.cartons_unknown=x.cartons_unknown||0}
 else if(g==='lotto'){const l=d.lotto=d.lotto||{};l.byPrice=l.byPrice||{};(x.rows||[]).forEach(row=>{const k='$'+(+row.price);l.byPrice[k]=keep(l.byPrice[k]||{},row,['qty','amount'])});keep(l,x,['gift_pack_amount','machine_lotto_amount','lotto_payouts'])}}

/* ---------- lotto activations (from the yellow OLG daily sales slip) ---------- */
// olg.activated = {'$5':{tickets,value}, …}; olg.activations_total = $ total; olg.activation_lines = what was read (for display).
// Ticket price per game number (table lotto_games, v44zg). The slip prints game number + name, packs and $ — no price.
async function pwLoadGames(){const {data,error}=await client.from('lotto_games').select('game_no,name,price,pack_value');PW.games={};if(!error)(data||[]).forEach(g=>PW.games[g.game_no]=g)}
const pwGameNo=game=>(String(game||'').match(/^\s*(\d{2,6})\b/)||[])[1]||'';
// Suggest a price from the pack $ only when every known game with that pack value has the same price.
function pwPriceFromPack(v){if(!v)return 0;const ps=[...new Set(Object.values(PW.games||{}).filter(g=>+g.pack_value===+v).map(g=>+g.price))];return ps.length===1?ps[0]:0}
function pwMergeActivations(o,x){const lines=Array.isArray(x.activations)?x.activations:[];
 if(!lines.length&&x.activations_total==null)return;
 o.activation_lines=lines.slice(0,30).map(l=>{const no=pwGameNo(l.game),known=(PW.games||{})[no];
  const packV=l.value!=null&&l.packs?+l.value/+l.packs:(l.value!=null?+l.value:null);
  let price=PW_PRICES.includes(+l.price)?+l.price:0,src=price?'slip':'';
  if(!price&&l.tickets&&l.value){const p=Math.round(l.value/l.tickets*100)/100;if(PW_PRICES.includes(p)){price=p;src='slip'}}
  if(!price&&known){price=+known.price;src='known'}
  if(!price){const g=pwPriceFromPack(packV);if(g){price=g;src='guess'}}
  return {game:l.game||'',game_no:no,price:price||null,price_src:src||null,packs:l.packs??null,tickets:l.tickets??null,value:l.value??null}});
 const lineSum=lines.reduce((a,l)=>a+(+l.value||0),0);
 const tot=x.activations_total!=null?+x.activations_total:(lines.length?lineSum:null);if(tot!=null)o.activations_total=Math.round(tot*100)/100;
 pwActRecalc(o)}
// Tickets activated per price, worked out from the slip lines once every line has a price.
function pwActRecalc(o){const ls=o.activation_lines||[];if(!ls.length)return;
 if(ls.every(l=>l.price)){const by={};ls.forEach(l=>{const k='$'+l.price,e=by[k]=by[k]||{tickets:0,value:0};const t=l.tickets!=null?+l.tickets:Math.round((+l.value||0)/l.price);e.tickets+=t;e.value+=+l.value||t*l.price});o.activated=by}
 else delete o.activated}
async function pwSetGamePrice(i,v){const o=PW.rec.data.olg||{},l=(o.activation_lines||[])[i];if(!l)return;const price=+v||null;
 l.price=price;l.price_src=price?'picked':null;pwActRecalc(o);pwSaveSoon();
 if(price&&l.game_no){const known=(PW.games||{})[l.game_no];const name=String(l.game).replace(/^\s*\d+\s*/,'').trim()||null,pv=l.value!=null&&l.packs?+l.value/+l.packs:l.value;
  if(!known){const {error}=await client.from('lotto_games').insert({game_no:l.game_no,name,price,pack_value:pv});if(!error)PW.games[l.game_no]={game_no:l.game_no,name,price,pack_value:pv}}
  else if(+known.price!==price&&isMgr()){const {error}=await client.from('lotto_games').update({price,updated_at:new Date().toISOString()}).eq('game_no',l.game_no);if(!error){known.price=price;toast(`Game ${l.game_no} is now $${price} tickets`)}}}
 pwDrawWizard()}
function pwActivationsHtml(){const o=PW.rec.data.olg||{},ls=o.activation_lines||[],ed=pwCanEdit();
 const head=`<div style="margin-top:12px"><b>🎟 Packs activated</b> <span class="smalltext">from "Today's pack activity" on the yellow OLG slip</span></div>`;
 if(!ls.length)return head+`<div class="smalltext" style="margin:4px 0">None read from the slip. If packs were activated, enter the tickets per price:</div>
  <table class="pw-tbl"><tr><th></th><th>Tickets activated</th></tr>${PW_PRICES.map(p=>`<tr><td>$${p}</td>${pwCell(`olg.activated.$${p}.tickets`)}</tr>`).join('')}</table>
  <div class="pw-fields">${pwIn('olg.activations_total','Activated total $')}</div>`;
 const need=ls.filter(l=>!l.price||l.price_src==='guess').length;
 return head+(need?`<div class="pw-unclear">Pick the ticket price for ${need===1?'the game':'each game'} marked ❔ — StoreOps remembers it next time.</div>`:'')+
 `<table class="pw-tbl pw-act"><tr><th>Game</th><th>Packs</th><th>$</th><th>Ticket price</th><th>Tickets</th></tr>${ls.map((l,i)=>{const t=l.price?(l.tickets??Math.round((+l.value||0)/l.price)):'';
  const mark=!l.price||l.price_src==='guess'?'❔ ':'';const canPick=ed&&(!l.game_no||!(PW.games||{})[l.game_no]||isMgr()||l.price_src!=='known');
  return `<tr data-act="${i}"><td style="text-align:left">${mark}${esc(l.game)}</td><td>${l.packs??''}</td><td>${l.value!=null?pw$(l.value):''}</td>
  <td>${canPick?`<select onchange="pwSetGamePrice(${i},this.value)"><option value="">?</option>${PW_PRICES.map(p=>`<option value="${p}" ${+l.price===p?'selected':''}>$${p}</option>`).join('')}</select>`:`$${l.price}`}</td><td>${t}</td></tr>`}).join('')}</table>
 <div class="smalltext" style="margin-top:4px">Total activated ${pw$(o.activations_total||0)}</div>`}

/* ---------- balancing ---------- */
function pwChecks(d,prev,storeId){storeId=storeId||PW.rec?.store_id;const out=[],sum=a=>a.reduce((x,y)=>x+(y||0),0),r2=n=>Math.round(n*100)/100;
 const add=(label,status,detail)=>out.push({label,status,detail});
 const sm=d.sheet?.smokes||{},cg=d.cigs||{};
 if(pwNoDailySmokes(storeId)){const shot=PW.rec&&PW.rec.store_id===storeId&&(PW.rec.photos?.cigs||[]).length;
  if(!shot)add('🚬 Cigarette sales','missing','Add the POS Item Sales photo for cigarettes in step 4.');
  else add('🚬 Cigarette sales','ok','Photo kept on file.')}
 else{
 // Cigarettes: packs gone by the count vs packs the POS sold (cartons = 10 packs)
 if([sm.shift1,sm.shift2].some(v=>v!=null)||cg.single_qty!=null){
  const unk=(cg.cartons_unknown||0)+(cg.carton_qty||0);
  if(sm.shift1==null||sm.shift2==null||(cg.single_qty==null&&cg.cartons_20==null&&cg.cartons_25==null))add('🚬 Cigarettes','missing','A count or the POS packs sold is missing.');
  else if(unk>0)add('🚬 Cigarettes','missing',`${unk} carton${unk===1?'':'s'} sold but the pack size isn't known. In step 4, enter them as cartons of 20s or 25s.`);
  else{const c20=cg.cartons_20||0,c25=cg.cartons_25||0,counted=sm.shift1+(sm.added||0)-sm.shift2,sold=(cg.single_qty||0)+c20*PW_CARTON_20S+c25*PW_CARTON_25S,diff=counted-sold;
   add('🚬 Cigarettes',diff===0?'ok':'bad',`Count: ${sm.shift1}${sm.added?' + '+sm.added+' added':''} − ${sm.shift2} = ${counted} packs gone · POS sold ${sold} (${cg.single_qty||0} packs${c20?` + ${c20} carton${c20===1?'':'s'} of 20s`:''}${c25?` + ${c25} carton${c25===1?'':'s'} of 25s`:''})`+(diff>0?` · ${diff} pack${diff===1?'':'s'} missing`:diff<0?` · ${-diff} more sold than the count shows — check the count and "Added"`:''))}}
 else add('🚬 Cigarettes','missing','No cigarette numbers entered.');
 // Yesterday's last count should be today's first count
 const ps=prev?.data?.sheet?.smokes?.shift2;
 if(ps!=null&&sm.shift1!=null&&ps!==sm.shift1)add('🚬 Overnight','bad',`Yesterday ended at ${ps} packs but today starts at ${sm.shift1} (${sm.shift1-ps>0?'+':''}${sm.shift1-ps}). Was something added or counted wrong?`);}
 // Lotto tickets by price
 const sl=d.sheet?.lotto||{},pl=d.lotto?.byPrice||{};const gift=d.lotto?.gift_pack_amount?Math.round(d.lotto.gift_pack_amount/PW_GIFT_PACK_PRICE):0;
 PW_PRICES.forEach(p=>{const k='$'+p,s=sl[k]||{},q=pl[k]||{};const posQty=q.qty==null&&!(p===PW_GIFT_PACK_PRICE&&gift)?null:(q.qty||0)+(p===PW_GIFT_PACK_PRICE?gift:0);
  if(s.shift1==null&&s.shift2==null&&posQty==null)return;
  if(s.shift1==null||s.shift2==null)return add(`🎟 $${p} tickets`,'missing','A count is missing on the sheet.');
  const counted=s.shift1+(s.added||0)-s.shift2,sold=posQty||0,diff=counted-sold;
  if(prevLottoMismatch(prev,k,s.shift1))add(`🎟 $${p} overnight`,'bad',`Yesterday ended at ${prev.data.sheet.lotto[k].shift2} but today starts at ${s.shift1}.`);
  add(`🎟 $${p} tickets`,diff===0?'ok':'bad',`Count: ${s.shift1}${s.added?' + '+s.added+' added':''} − ${s.shift2} = ${counted} gone · POS sold ${sold}${p===PW_GIFT_PACK_PRICE&&gift?` (incl. ${gift} in gift packs)`:''}`+(diff>0?` · ${diff} ticket${diff===1?'':'s'} missing (${pw$(diff*p)})`:diff<0?` · ${-diff} more sold than counted`:''))});
 // Activations on the OLG slip should match the "Added" tickets on the count sheet
 {const ao=d.olg||{},act=ao.activated||{};const actP=PW_PRICES.filter(p=>act['$'+p]?.tickets!=null&&act['$'+p].tickets!==0);
  const addP=PW_PRICES.filter(p=>(sl['$'+p]?.added||0)!==0);
  if(actP.length||addP.length||ao.activations_total){
   if(actP.length){const bad=[];PW_PRICES.forEach(p=>{const a=act['$'+p]?.tickets||0,s=sl['$'+p]?.added||0;if(a!==s)bad.push(`$${p}: slip ${a}, sheet ${s}`)});
    add('🎟 Packs activated',bad.length?'bad':'ok',bad.length?`OLG activations don't match "Added" on the count sheet — ${bad.join(' · ')}`:`Activated on the OLG slip = Added on the sheet (${actP.map(p=>`$${p}: ${act['$'+p].tickets}`).join(' · ')})`)}
   else if(ao.activations_total!=null){const addV=r2(sum(PW_PRICES.map(p=>(sl['$'+p]?.added||0)*p))),diff=r2(ao.activations_total-addV);
    const unp=(ao.activation_lines||[]).filter(l=>!l.price).length;
    add('🎟 Packs activated',Math.abs(diff)<0.01?'ok':'bad',`OLG slip activated ${pw$(ao.activations_total)} · sheet "Added" ${pw$(addV)}`+(Math.abs(diff)>=0.01?` · off by ${pw$(Math.abs(diff))}`+(unp?` — pick the ticket price for ${unp} game${unp===1?'':'s'} in step 2 to see which price is off`:''):''))}
   else if(!d.olg||ao.online_sales==null&&ao.net_terminal==null)add('🎟 Packs activated','missing','Tickets were added on the count sheet — add the OLG slip in step 2 to check the activations.');
   else add('🎟 Packs activated','bad',`Tickets were added on the count sheet (${addP.map(p=>`$${p}: ${sl['$'+p].added}`).join(' · ')}) but no activation is on the OLG slip. Check the slip, or enter the activations in step 2.`)}}
 // Machine lotto: OLG on-line + sports sales = POS machine lotto
 const o=d.olg||{},l=d.lotto||{};
 if(o.online_sales!=null||l.machine_lotto_amount!=null){
  if(o.online_sales==null||l.machine_lotto_amount==null)add('🎰 Machine lotto sales','missing','Need the OLG report and the POS machine lotto $.');
  else{const olg=r2((o.online_sales||0)+(o.sports_sales||0)),diff=r2(olg-l.machine_lotto_amount);add('🎰 Machine lotto sales',Math.abs(diff)<0.01?'ok':'bad',`OLG ${pw$(o.online_sales)} on-line + ${pw$(o.sports_sales||0)} sports = ${pw$(olg)} · POS ${pw$(l.machine_lotto_amount)}`+(Math.abs(diff)>=0.01?` · off by ${pw$(Math.abs(diff))}`:''))}}
 // Payouts: POS total payouts = OLG prize cashes + invoices paid from the till + other payouts
 const red=[o.online_redemptions,o.sports_redemptions,o.instant_redemptions];const anyRed=red.some(v=>v!=null);
 const inv=sum((d.invoices||[]).filter(i=>i.paid==='cash').map(i=>pwNum(i.total))),oth=sum((d.other_payouts||[]).map(i=>pwNum(i.amount)));const tp=d.cash?.total_payouts;
 if(tp!=null||anyRed){
  if(tp==null)add('💸 Payouts','missing','Need the total payouts from the POS cash report.');
  else{const exp=r2(sum(red)+inv+oth),diff=r2(tp-exp);
   add('💸 Payouts',Math.abs(diff)<0.01?'ok':'bad',`POS payouts ${pw$(tp)} · lotto prizes ${pw$(sum(red))}${inv?' + cash invoices '+pw$(inv):''}${oth?' + other '+pw$(oth):''} = ${pw$(exp)}`+(Math.abs(diff)>=0.01?` · ${diff>0?pw$(diff)+' paid out with nothing to show for it':pw$(-diff)+' more recorded than the POS paid out'}`:''))}}
 if(l.lotto_payouts!=null&&anyRed){const diff=r2(l.lotto_payouts-sum(red));add('🎟 Lotto prizes paid',Math.abs(diff)<0.01?'ok':'bad',`POS lotto payouts ${pw$(l.lotto_payouts)} · OLG cashes ${pw$(sum(red))}`+(Math.abs(diff)>=0.01?` · off by ${pw$(Math.abs(diff))}`:''))}
 // Cash over / short
 const c=d.cash?.cash_on_hand;
 if(c==null)add('💵 Cash over/short','missing','Cash On Hand not entered.');
 else add('💵 Cash over/short',Math.abs(c)<PW_CASH_ALERT?'ok':'bad',c===0?'Cash is even.':`Cash ${c>0?'over':'short'} by ${pw$(Math.abs(c))}`+(Math.abs(c)>=PW_CASH_ALERT?` (alert at ${pw$(PW_CASH_ALERT)} or more)`:''));
 const invs=d.invoices||[];
 if(invs.some(i=>i.paid==='cash'&&pwNum(i.total)==null))add('🧾 Invoices','missing','A cash invoice has no total.');
 if(invs.some(i=>!i.paid||i.paid==='unsure'))add('🧾 Invoices','missing','For each invoice, say whether it was paid with cash from the till.');
 return out}
function prevLottoMismatch(prev,k,start){const v=prev?.data?.sheet?.lotto?.[k]?.shift2;return v!=null&&start!=null&&v!==start}
function pwChecksHtml(checks){const ico={ok:'✅',bad:'⚠️',missing:'❔'};
 return checks.map(c=>`<div class="pw-check"><span class="pw-ico">${ico[c.status]}</span><div><b>${esc(c.label)}${c.status==='missing'?' — not checked':''}</b><div class="task-meta">${esc(c.detail)}</div></div></div>`).join('')}
function pwFinalHtml(){const checks=pwChecks(PW.rec.data,PW.prev),bad=checks.filter(c=>c.status!=='ok').length;
 return `<div class="card"><div class="section-title">${bad?`${bad} thing${bad===1?'':'s'} to look at`:'Everything balances ✓'}</div>${pwChecksHtml(checks)}
  ${bad?'<div class="smalltext" style="margin-top:8px">Go back and fix any number that was read or typed wrong. If it really doesn\'t balance, say what you know below.</div>':''}
  <label class="pw-f" style="margin-top:12px;display:block"><span>Note for the owner (optional)</span><textarea class="pw-note" rows="3" id="pwNote" placeholder="e.g. recounted $30s, found a pack in the back" oninput="PW.rec.staff_note=this.value">${esc(PW.rec.staff_note||'')}</textarea></label></div>`}
async function pwSubmit(){const r=PW.rec;await pwFlush();const checks=pwChecks(r.data,PW.prev);
 const btn=$('pwSubmit');if(btn)btn.disabled=true;
 const row={results:checks,issue_count:checks.filter(c=>c.status!=='ok').length,cash_over_short:r.data.cash?.cash_on_hand??null,staff_note:(r.staff_note||'').trim()||null,step:6};
 if(r.status==='draft')row.status='submitted';
 const {data,error}=await client.from('daily_paperwork').update(row).eq('id',r.id).select('*').single();
 if(error){if(btn)btn.disabled=false;return toast(error.message)}
 PW.rec=data;PW.view='summary';toast(r.status==='draft'?(row.issue_count?'Submitted — the owner will take a look':'Submitted — all balanced ✓'):'Saved');renderPaperwork()}

/* ---------- summary (after submit) ---------- */
async function pwDrawSummary(){const r=PW.rec,mgr=isMgr(),c=$('content');
 const checks=r.status==='draft'?pwChecks(r.data,PW.prev):(r.results?.length?r.results:pwChecks(r.data,PW.prev));
 const groups=PW_STEPS.flatMap(s=>s.groups).filter(([g])=>(r.photos[g]||[]).length);
 c.innerHTML=`<div class="page-title"><div><h1>📋 ${pwDateLabel(r.business_date)}</h1><div class="muted">${esc(pwStoreName(r.store_id))} · ${r.status==='draft'?'In progress':'Submitted by '+esc(r.submitted_name||'staff')+(r.submitted_at?' · '+new Date(r.submitted_at).toLocaleTimeString('en-CA',{hour:'numeric',minute:'2-digit'}):'')} ${pwBadge(r)}</div></div><button class="btn small" onclick="pwBack()">‹ All days</button></div>
 <div class="grid2"><div class="card"><div class="section-title">Balance check</div>${pwChecksHtml(checks)}
   ${r.staff_note?`<div class="notice" style="margin-top:12px">📝 ${esc(r.staff_note)}</div>`:''}${r.owner_note?`<div class="notice" style="margin-top:8px">👤 Owner: ${esc(r.owner_note)}</div>`:''}</div>
  <div class="card"><div class="section-title">Photos</div>${groups.map(([g,t])=>`<div class="smalltext" style="margin-top:6px"><b>${t}</b></div><div class="pw-shots">${(r.photos[g]||[]).map(p=>`<div class="pw-shot">${PW.urls[p]?`<img src="${PW.urls[p]}" onclick="pwBig('${p}')" alt="">`:''}</div>`).join('')}</div>`).join('')||'<div class="smalltext">No photos.</div>'}</div></div>
 ${mgr?`<div class="card" style="margin-top:16px"><div class="section-title">Owner</div><textarea class="pw-note" id="pwOwnerNote" rows="2" placeholder="Note (optional)">${esc(r.owner_note||'')}</textarea>
  <div class="toolbar" style="margin-top:10px">${r.status!=='reviewed'?`<button class="btn primary" onclick="pwReview('reviewed')">Mark reviewed</button>`:''}<button class="btn" onclick="pwEditNumbers()">Edit numbers</button>${r.status!=='draft'?`<button class="btn" onclick="pwReview('draft')">Send back to staff</button>`:''}${profile.role==='owner'?`<button class="btn danger" onclick="pwDelete()">Delete day</button>`:''}</div></div>`
 :r.status==='draft'?`<div class="pw-nav"><span></span><button class="btn primary" onclick="PW.view='wizard';renderPaperwork()">Continue</button></div>`:'<div class="smalltext" style="margin-top:12px">Submitted. Ask the owner if something needs changing.</div>'}`}
function pwEditNumbers(){PW.view='wizard';PW.step=1;renderPaperwork()}
async function pwReview(status){const note=($('pwOwnerNote')?.value||'').trim()||null;
 const {data,error}=await client.from('daily_paperwork').update({status,owner_note:note}).eq('id',PW.rec.id).select('*').single();if(error)return toast(error.message);
 PW.rec=data;toast(status==='reviewed'?'Marked reviewed':'Sent back — staff can edit it again');pwDrawSummary()}
async function pwDelete(){if(!confirm('Delete this day\'s paperwork and its photos? This cannot be undone.'))return;const r=PW.rec;
 const paths=Object.values(r.photos||{}).flat();if(paths.length)await client.storage.from(PW_BUCKET).remove(paths);
 const {error}=await client.from('daily_paperwork').delete().eq('id',r.id);if(error)return toast(error.message);toast('Deleted');pwBack()}

/* ---------- home: staff tile, owner/lead card ---------- */
function pwStaffTile(){const t=document.querySelector('.home-tiles');if(!t||t.querySelector('[data-pw-tile]'))return;
 t.insertAdjacentHTML('afterbegin',`<button data-pw-tile onclick="go('paperwork')"><span>📋</span><b>Daily paperwork</b><small>Counts, lotto, payouts & cash</small></button>`)}
async function pwDashCard(){if(page!=='dashboard')return;let el=$('dashPaperworkCard');if(!isMgr()){el?.remove();pwStaffTile();return}
 if(!el){const host=$('dashTodayCard');if(!host)return;el=document.createElement('div');el.id='dashPaperworkCard';host.parentNode.insertBefore(el,host.nextSibling)}
 const since=new Date(Date.now()-2*864e5).toISOString().slice(0,10);
 const {data,error}=await storeFilter(client.from('daily_paperwork').select('id,store_id,business_date,status,issue_count,cash_over_short,submitted_name,step,reviewed_at').gte('business_date',since).order('business_date',{ascending:false}));
 if(error){el.innerHTML='';return}
 const show=selectedStoreId==='ALL'?stores:stores.filter(s=>s.id===selectedStoreId);
 el.innerHTML=`<div class="card" style="margin-top:18px"><div class="row between"><div class="section-title" style="margin:0">📋 Daily paperwork</div><button class="btn small" onclick="go('paperwork')">Open</button></div>
  ${show.map(s=>{const r=(data||[]).find(x=>x.store_id===s.id);return `<div class="pw-day" ${r?`onclick="go('paperwork');setTimeout(()=>pwView('${s.id}','${r.business_date}'),50)"`:''}><div><b>${esc(s.name)}</b><div class="task-meta">${r?pwDateLabel(r.business_date)+(r.status==='draft'?' · step '+(r.step||1)+' of 5':' · '+esc(r.submitted_name||'')):'Nothing in the last 2 days'}</div></div><div>${r?pwBadge(r):'<span class="badge">Not started</span>'}</div></div>`}).join('')}</div>`}
if(typeof fillDashToday==='function'){const _pwToday=fillDashToday;fillDashToday=async function(){await _pwToday();try{await pwDashCard()}catch(e){console.warn('paperwork card',e)}}}

Object.assign(window,{pwCsv,pwInvPick,pwInvPaid,PW,renderPaperwork,pwStart,pwView,pwBack,pwGo,pwSetNum,pwSetRaw,pwAddRow,pwDelRow,pwAddPhotos,pwRemovePhoto,pwBig,pwRead,pwSubmit,pwReview,pwEditNumbers,pwDelete,pwDashCard,pwChecks,fillDashToday,leadNav});
