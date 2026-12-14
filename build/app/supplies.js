/* StoreOps v44z – Supplies running low: staff report things that need ordering (bags, cups, cleaning supplies,
   anything), the owner and team leads get a notification and mark each one ordered, restocked or not needed.
   Table (migration v44z): supply_reports. */
const SUP={open:[],closed:[],urgency:'low',kind:'supply'};
// v44zi: three kinds of report. Before the v44zi database change every report is a supply (no kind column).
const SUP_KIND={supply:['🧻','Store supplies','What\'s running low?','e.g. Large bags, coffee cups, receipt paper','e.g. about 2 days left, back room is empty'],
 product:['🥤','Product running low','Which product?','e.g. Red Bull 473ml, Doritos Cool Ranch','e.g. last 2 on the shelf, none in the back'],
 request:['🙋','Customer request','What did the customer ask for?','e.g. Oat milk, Zyn 6mg, a lottery game we don\'t carry','e.g. asked twice this week, regular customer']};
const SUP_STATUS={open:['Reported','bad'],ordered:['Ordered',''],done:['Restocked','good'],dismissed:['Not needed','']};
(function(){if(document.getElementById('supStyle'))return;const s=document.createElement('style');s.id='supStyle';s.textContent=`
.sup-urg{display:flex;gap:6px;margin:6px 0 10px}
.sup-urg button{flex:1;border:1px solid #d6dbe4;background:#fff;border-radius:10px;padding:10px;font-weight:700;cursor:pointer}
.sup-urg button.on{background:#fef3c7;border-color:#f59e0b}
.sup-urg button.on.out{background:#fee2e2;border-color:#ef4444}
.sup-row{display:flex;gap:10px;align-items:flex-start;justify-content:space-between;padding:10px 0;border-bottom:1px solid #eef0f4;flex-wrap:wrap}
.sup-row:last-child{border-bottom:0}
.sup-acts{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.sup-kind{display:flex;gap:6px;margin:0 0 12px;flex-wrap:wrap}
.sup-kind button{flex:1;min-width:120px;border:1px solid #d6dbe4;background:#fff;border-radius:10px;padding:10px 8px;font-weight:700;cursor:pointer}
.sup-kind button.on{background:#e0ecff;border-color:#2563eb}
.badge.sup-k{background:#eef2ff;color:#3730a3}
`;document.head.appendChild(s)})();

/* ---------- navigation for everyone ---------- */
if(!ownerNav.some(n=>n[0]==='supplies'))ownerNav.splice(ownerNav.findIndex(n=>n[0]==='orders')+1,0,['supplies','📦','Supplies']);
if(!employeeNav.some(n=>n[0]==='supplies'))employeeNav.splice(employeeNav.findIndex(n=>n[0]==='alcohol')+1,0,['supplies','📦','Running Low']);
{const _supLeadNav=leadNav;leadNav=function(){const n=_supLeadNav();const i=n.findIndex(x=>x[0]==='alcohol');n.splice(i<0?1:i+1,0,['supplies','📦','Supplies']);return n}}
const _supRender=render;
render=function(){if(page==='supplies'){$('content').classList.remove('is-home');return renderSupplies()}const r=_supRender();if(page==='dashboard'&&!isMgr())supStaffTile();return r};

async function supProbe(){if(SUP.kinds===undefined){const {error}=await client.from('supply_reports').select('kind').limit(1);SUP.kinds=!error}}
async function supLoad(){await supProbe();
 const since=new Date(Date.now()-30*864e5).toISOString();
 let a=client.from('supply_reports').select('*').in('status',['open','ordered']).order('created_at',{ascending:false});
 let b=client.from('supply_reports').select('*').in('status',['done','dismissed']).gte('closed_at',since).order('closed_at',{ascending:false}).limit(40);
 if(isMgr()){a=storeFilter(a);b=storeFilter(b)}
 const [x,y]=await Promise.all([a,b]);if(x.error)throw x.error;if(y.error)throw y.error;SUP.open=x.data||[];SUP.closed=y.data||[]}
function supAgo(ts){const m=Math.round((Date.now()-new Date(ts))/60000);if(m<60)return m<=1?'just now':m+' min ago';const h=Math.round(m/60);if(h<24)return h+' h ago';const d=Math.round(h/24);return d===1?'yesterday':d+' days ago'}
function supStoreName(id){return stores.find(s=>s.id===id)?.name||''}

async function renderSupplies(){const mgr=isMgr(),c=$('content');await supProbe();if(page!=='supplies')return;
 const storePick=mgr&&selectedStoreId==='ALL'?`<label>Store</label><select id="supStore">${stores.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select>`:'';
 c.innerHTML=`<div class="page-title"><div><h1>📦 ${mgr?'Running low & requests':'Running low?'}</h1><div class="muted">${mgr?'Supplies, products and customer requests staff have reported'+(selectedStoreId==='ALL'?' · both stores':' · '+esc(supStoreName(selectedStoreId))):'Tell the owner when supplies or products are running low, or what a customer asked for.'}</div></div></div>
 <div class="grid2"><div class="card" id="supForm"><div class="section-title">Report something</div>
   ${SUP.kinds?`<div class="sup-kind">${Object.entries(SUP_KIND).map(([k,v])=>`<button type="button" data-k="${k}" onclick="supSetKind('${k}')">${v[0]} ${v[1]}</button>`).join('')}</div>`:''}
   ${storePick}<label id="supItemLabel" ${storePick?'style="margin-top:10px;display:block"':''}>What's running low?</label><input id="supItem" type="text" list="supList" placeholder="e.g. Large bags, coffee cups, receipt paper" autocomplete="off"><datalist id="supList"></datalist>
   <div class="sup-urg" id="supUrg"><button type="button" id="supLow" class="on" onclick="supSetUrg('low')">Running low</button><button type="button" id="supOut" class="out" onclick="supSetUrg('out')">Out completely</button></div>
   <label>Note (optional)</label><input id="supNote" type="text" placeholder="e.g. about 2 days left, back room is empty">
   <div class="modal-actions" style="margin-top:12px"><button class="btn primary" onclick="supReport()">Report it</button></div></div>
  <div class="card"><div class="section-title">${mgr?'To order':'Already reported'}</div><div id="supOpen">Loading…</div></div></div>
 <div id="supClosed"></div>`;
 SUP.urgency='low';
 try{await supLoad()}catch(e){$('supOpen').innerHTML=`<div class="smalltext">Couldn't load: ${esc(e.message||String(e))}</div>`;return}
 supSetKind(SUP.kind||'supply');supDraw()}
function supSetKind(k){SUP.kind=k;const v=SUP_KIND[k];document.querySelectorAll('.sup-kind button').forEach(b=>b.classList.toggle('on',b.dataset.k===k));
 const l=$('supItemLabel');if(l)l.textContent=v[2];const i=$('supItem');if(i)i.placeholder=v[3];const n=$('supNote');if(n)n.placeholder=v[4];
 const u=$('supUrg');if(u)u.style.display=k==='request'?'none':'';if(k==='request')supSetUrg('low')}
function supSetUrg(u){SUP.urgency=u;$('supLow')?.classList.toggle('on',u==='low');$('supOut')?.classList.toggle('on',u==='out')}
function supRowHtml(r){const mgr=isMgr(),[lab,cls]=SUP_STATUS[r.status]||['',''];
 const acts=!mgr?'':r.status==='open'?`<button class="btn small primary" onclick="supSet('${r.id}','ordered')">Ordered</button><button class="btn small" onclick="supSet('${r.id}','done')">Restocked</button><button class="btn small" onclick="supSet('${r.id}','dismissed')">Not needed</button>${profile.role==='owner'&&typeof plIsOwner==='function'?`<button class="btn small" onclick="supToTodo('${r.id}')">→ My to-do</button>`:''}`
  :r.status==='ordered'?`<button class="btn small primary" onclick="supSet('${r.id}','done')">Restocked</button><button class="btn small" onclick="supSet('${r.id}','open')">Not ordered yet</button>`:`<button class="btn small" onclick="supSet('${r.id}','open')">Reopen</button>`;
 return `<div class="sup-row" data-sup="${r.id}"><div style="flex:1;min-width:180px"><b>${esc(r.item)}</b> ${r.kind&&r.kind!=='supply'?`<span class="badge sup-k">${SUP_KIND[r.kind]?.[0]||''} ${r.kind==='request'?'Customer request':'Product'}</span>`:''}${r.kind==='request'?'':r.urgency==='out'?'<span class="badge bad">Out</span>':'<span class="badge">Low</span>'} <span class="badge ${cls}">${lab}</span>
  <div class="task-meta">${mgr&&selectedStoreId==='ALL'?esc(supStoreName(r.store_id))+' · ':''}${esc(r.reporter_name||'')} · ${supAgo(r.created_at)}${r.status==='ordered'&&r.ordered_at?' · ordered '+supAgo(r.ordered_at):''}</div>${r.note?`<div class="task-meta">“${esc(r.note)}”</div>`:''}</div>${acts?`<div class="sup-acts">${acts}</div>`:''}</div>`}
function supDraw(){const o=$('supOpen');if(!o)return;
 const order={open:0,ordered:1},list=[...SUP.open].sort((a,b)=>order[a.status]-order[b.status]||(a.urgency==='out'?-1:0)-(b.urgency==='out'?-1:0)||String(b.created_at).localeCompare(String(a.created_at)));
 o.innerHTML=list.length?list.map(supRowHtml).join(''):`<div class="empty">${isMgr()?'Nothing reported. 👍':'Nothing reported yet.'}</div>`;
 const names=[...new Set([...SUP.open,...SUP.closed].map(r=>r.item))].sort();const dl=$('supList');if(dl)dl.innerHTML=names.map(n=>`<option value="${esc(n)}">`).join('');
 const cl=$('supClosed');if(cl)cl.innerHTML=SUP.closed.length?`<details class="card" style="margin-top:16px"><summary class="section-title" style="cursor:pointer">Done in the last 30 days (${SUP.closed.length})</summary>${SUP.closed.map(supRowHtml).join('')}</details>`:''}
async function supReport(){const item=($('supItem').value||'').trim().replace(/\s+/g,' ');if(!item)return toast("Type what's running low.");
 const store_id=isMgr()?($('supStore')?.value||(selectedStoreId!=='ALL'?selectedStoreId:stores[0]?.id)):profile.store_id;if(!store_id)return toast('Pick a store.');
 const kind=SUP.kinds?SUP.kind:'supply';const dup=SUP.open.find(r=>r.store_id===store_id&&(r.kind||'supply')===kind&&r.item.toLowerCase()===item.toLowerCase());
 if(dup&&!(dup.urgency==='low'&&SUP.urgency==='out'))return toast(`Already reported ${supAgo(dup.created_at)} — ${dup.status==='ordered'?'it has been ordered':'the owner knows'}.`);
 const {error}=await client.from('supply_reports').insert({store_id,item,...(SUP.kinds?{kind}:{}),urgency:kind==='request'?'low':SUP.urgency,note:($('supNote').value||'').trim()||null,reported_by:profile.id,reporter_name:profile.full_name});
 if(error)return toast(error.message);
 $('supItem').value='';$('supNote').value='';supSetUrg('low');supSetKind(SUP.kind);toast(isMgr()?'Added to the list':'Thanks — the owner has been told');await supLoad();supDraw()}
async function supSet(id,status){const now=new Date().toISOString();
 const row={status,handled_by:profile.id,ordered_at:status==='ordered'?now:status==='open'?null:undefined,closed_at:['done','dismissed'].includes(status)?now:null};
 if(row.ordered_at===undefined)delete row.ordered_at;
 const {error}=await client.from('supply_reports').update(row).eq('id',id);if(error)return toast(error.message);
 toast({ordered:'Marked ordered',done:'Marked restocked',dismissed:'Marked not needed',open:'Back on the list'}[status]);
 if(page==='supplies'){await supLoad();supDraw()}else if(page==='dashboard')supDashCard()}
async function supToTodo(id){const r=[...SUP.open,...SUP.closed].find(x=>x.id===id);if(!r)return;
 const {error}=await client.from('planner_todos').insert({owner_id:profile.id,title:`Order ${r.item} (${supStoreName(r.store_id)})`,area:'work',horizon:'short',due_date:dateISO()});
 if(error)return toast(error.message);toast("Added to today's to-dos")}

/* ---------- staff home: a tile to report ---------- */
function supStaffTile(){const t=document.querySelector('.home-tiles');if(!t||t.querySelector('[data-sup-tile]'))return;
 t.insertAdjacentHTML('beforeend',`<button data-sup-tile onclick="go('supplies')"><span>📦</span><b>Running low?</b><small>Tell the owner what to order</small></button>`)}

/* ---------- owner / lead dashboard card ---------- */
async function supDashCard(){if(page!=='dashboard')return;let el=$('dashSupplyCard');if(!isMgr()){el?.remove();supStaffTile();return}
 if(!el){const host=$('dashTodayCard');if(!host)return;el=document.createElement('div');el.id='dashSupplyCard';host.parentNode.insertBefore(el,host.nextSibling)}
 try{await supLoad()}catch(e){console.warn('supply card',e);el.innerHTML='';return}
 const open=SUP.open.filter(r=>r.status==='open');if(!open.length){el.innerHTML='';return}
 el.innerHTML=`<div class="card" style="margin-top:18px"><div class="row between"><div class="section-title" style="margin:0">📦 Running low <span class="badge bad">${open.length}</span></div><button class="btn small" onclick="go('supplies')">See all</button></div>${open.slice(0,6).map(supRowHtml).join('')}${open.length>6?`<div class="smalltext">+${open.length-6} more</div>`:''}</div>`}
if(typeof fillDashToday==='function'){const _supToday=fillDashToday;fillDashToday=async function(){await _supToday();try{await supDashCard()}catch(e){console.warn('supply card',e)}}}

Object.assign(window,{renderSupplies,supSetKind,supSetUrg,supReport,supSet,supToTodo,supDashCard,fillDashToday,leadNav});
