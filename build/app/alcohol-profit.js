/* StoreOps v44zo – Alcohol Profit (owner only).
   Reads the Bulloch Sales Mix reports already stored for each store (the PDFs in the storeops-alcohol bucket), and
   works out per month: retail sales (Item Net Sales, before HST), cost (units × the product's cost per pack from the price
   lists), the royalty (a % of retail, 30-packs exempt) and what the owner keeps. Then what helps grow sales and avoid
   running out: best earners, big sellers that earn little, products about to run out (current stock ÷ weekly sales),
   cash tied up in slow stock, and sales not matched to a product (no cost). Nothing is written to the database. */
const APR={stores:{},storeId:null,chosen:{},busy:{},err:{},rate:6,showAllRisk:false};
const APR_MONTH=30.44;
try{const r=Number(localStorage.getItem('storeops_apr_rate'));if(r>0&&r<50)APR.rate=r}catch(e){}
const aprMoney=v=>(v<0?'−':'')+'$'+Math.abs(Math.round(v)).toLocaleString('en-CA');
const aprPct=v=>Number.isFinite(v)?(Math.round(v*10)/10).toFixed(1)+'%':'—';
const aprIs30=(pName,posName)=>/(^|[^\d])30\s*x\s*\d/i.test(pName||'')||/30x\d|\d30cn|30\s*pk/i.test(posName||'');
const aprSupLabel={beer_store:'Beer Store',lcbo:'LCBO',other:'Other suppliers'};
// Several daily reports read as one range: "14 daily reports, Dec 1 to Dec 14".
const aprPeriodText=ch=>ch.length>3?`${ch.length} reports, ${ch[0].period_start} to ${ch.at(-1).period_end}`:ch.map(i=>`${i.period_start} to ${i.period_end}`).join(' + ');
const aprAddDays=(iso,n)=>new Date(Date.parse(iso+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
// Run-out date: stock is right as of the day after the last sales report, then sells at the weekly rate.
const aprRunOut=r=>r.counted&&r.asOf&&r.weekly>0&&r.stock>0?aprAddDays(r.asOf,Math.floor(r.stock/r.weekly*7)):null;
const aprDateTxt=iso=>new Date(iso+'T12:00:00Z').toLocaleDateString('en-CA',{month:'short',day:'numeric',timeZone:'UTC'});
const aprStoreName=id=>stores.find(s=>s.id===id)?.name||'Store';

/* ---------- data ---------- */
async function aprLoadStore(sid){
 if(APR.stores[sid]?.ready||APR.busy[sid])return;APR.busy[sid]=true;delete APR.err[sid];aprDraw();
 try{
  const [products,aliases,imports,events,salesLines]=await Promise.all([
   alcRowsAll('alcohol_products',q=>q.eq('store_id',sid).order('name')),
   alcRowsAll('alcohol_product_aliases',q=>q.eq('store_id',sid).eq('source','pos')),
   alcRowsAll('alcohol_imports',q=>q.eq('store_id',sid).eq('kind','sales_mix').order('period_end',{ascending:false})),
   alcRowsAll('alcohol_stock_events',q=>q.eq('store_id',sid)),
   alcRowsAll('alcohol_sales_lines',q=>q.eq('store_id',sid))]);
  APR.stores[sid]={products,aliases,imports,events,salesLines,parsed:{},ready:true};
  if(!APR.chosen[sid])APR.chosen[sid]=aprDefaultChoice(imports);
  await aprParseChosen(sid);
 }catch(e){APR.err[sid]=e.message||String(e)}
 APR.busy[sid]=false;aprDraw()}
// Default: the report covering the most days among those ending in the last 45 days, plus any later reports that start after it.
function aprDefaultChoice(imports){const withFile=imports.filter(i=>i.file_path&&i.period_start&&i.period_end);if(!withFile.length)return [];
 const latestEnd=withFile.map(i=>i.period_end).sort().at(-1);
 // v64: daily reports from the work PC: once there are 7+ one-day reports in the last 28 days, use exactly those (one per day).
 const from28=aprAddDays(latestEnd,-27),seen=new Set();
 const daily=withFile.filter(i=>i.period_start===i.period_end&&i.period_start>=from28).sort((a,b)=>a.period_start.localeCompare(b.period_start)).filter(i=>!seen.has(i.period_start)&&seen.add(i.period_start));
 if(daily.length>=7)return daily.map(i=>i.id);const cut=new Date(Date.parse(latestEnd+'T12:00:00Z')-45*alcDay).toISOString().slice(0,10);
 const recent=withFile.filter(i=>i.period_end>=cut).sort((a,b)=>alcDays(b.period_start,b.period_end)-alcDays(a.period_start,a.period_end));
 const pick=[recent[0]];for(const i of withFile.slice().sort((a,b)=>a.period_start.localeCompare(b.period_start)))if(i.period_start>pick.at(-1).period_end)pick.push(i);
 return pick.map(i=>i.id)}
async function aprParseChosen(sid){const st=APR.stores[sid];
 for(const id of APR.chosen[sid]){if(st.parsed[id])continue;const imp=st.imports.find(i=>i.id===id);if(!imp?.file_path)continue;
  const ck='storeops_apr_'+(imp.file_sha256||imp.id);let items=null;
  try{items=JSON.parse(localStorage.getItem(ck)||'null')}catch(e){}
  if(!items){const {data,error}=await client.storage.from('storeops-alcohol').download(String(imp.file_path).split('\n')[0]);if(error)throw new Error('Could not open a stored sales report: '+error.message);
   const r=AP().parseSalesMix(await alcPdfLines(await data.arrayBuffer()));items=r.items.map(i=>({key:i.key,name:i.name,units:i.units,net:i.net}));
   try{localStorage.setItem(ck,JSON.stringify(items))}catch(e){}}
  st.parsed[id]=items;aprDraw()}}

/* ---------- the numbers ---------- */
function aprCompute(sid){const st=APR.stores[sid];if(!st?.ready)return null;
 const chosen=APR.chosen[sid].map(id=>st.imports.find(i=>i.id===id)).filter(Boolean).filter(i=>st.parsed[i.id]).sort((a,b)=>a.period_start.localeCompare(b.period_start));if(!chosen.length)return {empty:true};
 const days=chosen.reduce((a,i)=>a+alcDays(i.period_start,i.period_end),0),perMonth=APR_MONTH/days,perWeek=7/days,rate=APR.rate/100;
 const prod=new Map(st.products.map(p=>[p.id,p])),alias=new Map(st.aliases.map(a=>[a.alias_key,a]));
 const byP=new Map(),unmatched=new Map();let net=0,cost=0,costedNet=0,royalty=0,exempt=0;
 for(const imp of chosen)for(const it of st.parsed[imp.id]){
  net+=it.net;const a=alias.get(it.key),p=a&&prod.get(a.product_id),is30=aprIs30(p?.name,it.name);
  if(!is30)royalty+=it.net*rate;else exempt+=it.net;
  if(!p||p.unit_cost==null){const u=unmatched.get(it.key)||{name:it.name,units:0,net:0,product:p?.name||null};u.units+=it.units;u.net+=it.net;unmatched.set(it.key,u);continue}
  const packs=it.units*alcN(a.packs_per_unit||1),c=packs*alcN(p.unit_cost);cost+=c;costedNet+=it.net;
  const x=byP.get(p.id)||{p,net:0,cost:0,packs:0,royalty:0,is30};x.net+=it.net;x.cost+=c;x.packs+=packs;x.royalty+=is30?0:it.net*rate;byP.set(p.id,x)}
 const stock=new Map();let counted=new Set();for(const e of st.events){stock.set(e.product_id,(stock.get(e.product_id)||0)+alcN(e.quantity_packs));if((e.event_type==='opening'||e.event_type==='adjustment')&&!e.reason)counted.add(e.product_id)}
 // Weekly sales for "running out": the last 8 weeks of reports applied to stock when there are 14+ days of them, else the chosen period.
 const cut=new Date(Date.now()-56*alcDay).toISOString().slice(0,10),recent=st.imports.filter(i=>i.affects_stock&&i.period_end>=cut),rDays=recent.reduce((a,i)=>a+alcDays(i.period_start,i.period_end),0);
 const lastEnd=st.imports.filter(i=>i.affects_stock&&i.period_end).map(i=>i.period_end).sort().at(-1)||null,asOf=lastEnd?aprAddDays(lastEnd,1):null;
 const weekly=new Map();let basis;
 if(rDays>=14){const ids=new Set(recent.map(i=>i.id));for(const l of st.salesLines)if(ids.has(l.import_id))weekly.set(l.product_id,(weekly.get(l.product_id)||0)+alcN(l.packs)*7/rDays);basis=`the last ${rDays} days of sales`}
 else{for(const x of byP.values())weekly.set(x.p.id,x.packs*perWeek);basis=`sales ${chosen[0].period_start} to ${chosen.at(-1).period_end}`}
 const rows=[...byP.values()].map(x=>{const keep=x.net-x.cost-x.royalty,s=stock.get(x.p.id)||0,w=weekly.get(x.p.id)||0;
  return {...x,keep,margin:x.net?keep/x.net*100:0,monthNet:x.net*perMonth,monthKeep:keep*perMonth,weekly:w,stock:s,counted:counted.has(x.p.id),cover:w>0?s/w:null,keepPerPack:x.packs?keep/x.packs:0,asOf}});
 const sup={},cat={};for(const r of rows){for(const [g,k] of [[sup,r.p.supplier||'other'],[cat,r.p.category||'Other']]){const o=g[k]=g[k]||{net:0,keep:0,cost:0};o.net+=r.net;o.keep+=r.keep;o.cost+=r.cost}}
 // Slow stock: products on hand with cost, more than 12 weeks of cover or no sales at all in the period.
 const slow=st.products.filter(p=>p.active!==false&&p.unit_cost!=null&&(stock.get(p.id)||0)>0).map(p=>{const s=stock.get(p.id),w=weekly.get(p.id)||0;return {p,stock:s,weekly:w,cover:w>0?s/w:Infinity,value:s*alcN(p.unit_cost)}}).filter(x=>x.cover>12).sort((a,b)=>b.value-a.value);
 const stockValue=st.products.reduce((a,p)=>a+Math.max(0,stock.get(p.id)||0)*alcN(p.unit_cost),0);
 const gross=costedNet-cost,uNet=[...unmatched.values()].reduce((a,u)=>a+u.net,0);
 return {chosen,days,perMonth,net,cost,costedNet,royalty,exempt,gross,rows,sup,cat,unmatched:[...unmatched.values()].sort((a,b)=>b.net-a.net),uNet,slow,stockValue,basis,countedN:counted.size,products:st.products.filter(p=>p.active!==false).length}}

/* ---------- page ---------- */
function aprStoreList(){const ks=stores.filter(s=>/kincardine|port\s*elgin/i.test(s.name));return ks.length?ks:stores}
function renderAlcoholProfit(){
 if(profile?.role!=='owner'){page='dashboard';return render()}
 const list=aprStoreList();
 if(!APR.storeId||!(APR.storeId==='BOTH'&&list.length>1)&&!list.some(s=>s.id===APR.storeId))APR.storeId=(selectedStoreId&&selectedStoreId!=='ALL'&&list.some(s=>s.id===selectedStoreId))?selectedStoreId:list[0]?.id;
 $('content').innerHTML=`<div class="page-title"><div><h1>💰 Alcohol Profit</h1><div class="muted">From your stored Bulloch sales reports · per month · only you see this page</div></div>
  <div class="row" style="gap:8px;align-items:center"><label class="smalltext">Royalty <input id="aprRate" type="number" min="0" max="30" step="0.1" value="${APR.rate}" style="width:64px" onchange="aprSetRate(this.value)"> % of retail (30-packs exempt)</label></div></div>
  <div class="tabs" style="margin-bottom:12px">${list.map(s=>`<button class="btn ${s.id===APR.storeId?'primary':''}" onclick="aprPick('${s.id}')">${esc(s.name)}</button>`).join(' ')}${list.length>1?` <button class="btn ${APR.storeId==='BOTH'?'primary':''}" onclick="aprPick('BOTH')">Both stores</button>`:''}</div>
  <div id="aprCompare"></div><div id="aprBody"></div>`;
 list.forEach(s=>aprLoadStore(s.id));aprDraw()}
function aprPick(id){APR.storeId=id;renderAlcoholProfit()}
function aprSetRate(v){const n=Number(v);if(!(n>=0&&n<50))return;APR.rate=n;try{localStorage.setItem('storeops_apr_rate',String(n))}catch(e){}aprDraw()}
function aprToggle(sid,id,on){const st=APR.stores[sid];let c=APR.chosen[sid].filter(x=>x!==id);
 if(on){const imp=st.imports.find(i=>i.id===id);const clash=c.map(x=>st.imports.find(i=>i.id===x)).find(o=>o.period_start<=imp.period_end&&o.period_end>=imp.period_start);
  if(clash){toast(`That overlaps ${clash.period_start} to ${clash.period_end}; untick it first so no days count twice.`);return aprDraw()}c.push(id)}
 if(!c.length){toast('Keep at least one report.');return aprDraw()}
 APR.chosen[sid]=c;aprParseChosen(sid).catch(e=>{APR.err[sid]=e.message;aprDraw()}).then(aprDraw)}
function aprCards(c){const card=(t,v,sub,hl)=>`<div class="card stat ${hl?'apr-hl':''}" style="flex:1;min-width:150px;margin:0"><div class="smalltext">${t}</div><div style="font-size:1.6em;font-weight:700">${v}</div><div class="smalltext">${sub}</div></div>`;
 const m=c.perMonth;return `<div class="row" style="gap:12px;flex-wrap:wrap">${card('Sales a month',aprMoney(c.net*m),'retail, before HST')}${card('Profit before royalty',aprMoney(c.gross*m),aprPct(c.costedNet?c.gross/c.costedNet*100:0)+' margin')}${card('Royalty',aprMoney(c.royalty*m),`${APR.rate}% · ${aprMoney(c.exempt*m)} of 30-packs exempt`)}${card('You keep',aprMoney((c.gross-c.royalty)*m),aprPct(c.costedNet?(c.gross-c.royalty)/c.costedNet*100:0)+' of sales',true)}</div>`}
/* ---------- both stores: everything turned into per-month figures, then added up ---------- */
const aprKey=p=>{const u=String(p.upc||'').replace(/^0+/,'');return u?'u'+u:'n'+String(p.name||'').toUpperCase().replace(/[^A-Z0-9]/g,'')};
function aprCombine(list){const parts=list.map(([id,c])=>[id,c,c.perMonth]);
 const out={both:true,chosen:[],days:0,perMonth:1,net:0,cost:0,costedNet:0,royalty:0,exempt:0,gross:0,sup:{},cat:{},uNet:0,stockValue:0,countedN:0,products:0,unmatched:[],slow:[],basis:'each store\'s own recent sales',stores:parts.map(([id,c])=>({id,from:c.chosen[0].period_start,to:c.chosen.at(-1).period_end,days:c.days}))};
 const rows=new Map();
 for(const [id,c,m] of parts){for(const k of ['net','cost','costedNet','royalty','exempt','gross','uNet'])out[k]+=c[k]*m;out.stockValue+=c.stockValue;out.countedN+=c.countedN;out.products+=c.products;
  for(const g of ['sup','cat'])for(const [k,v] of Object.entries(c[g])){const o=out[g][k]=out[g][k]||{net:0,keep:0,cost:0};o.net+=v.net*m;o.keep+=v.keep*m;o.cost+=v.cost*m}
  for(const r of c.rows){const k=aprKey(r.p),x=rows.get(k)||{p:r.p,is30:r.is30,net:0,cost:0,packs:0,royalty:0,keep:0,weekly:0,stock:0,counted:false,storesIn:[]};
   x.net+=r.net*m;x.cost+=r.cost*m;x.packs+=r.packs*m;x.royalty+=r.royalty*m;x.keep+=r.keep*m;x.weekly+=r.weekly;x.stock+=r.stock;x.counted=x.counted||r.counted;x.asOf=x.asOf&&r.asOf?(x.asOf<r.asOf?x.asOf:r.asOf):(x.asOf||r.asOf);x.storesIn.push(aprStoreName(id));rows.set(k,x)}
  for(const u of c.unmatched)out.unmatched.push({...u,net:u.net*m,units:Math.round(u.units*m*10)/10,store:aprStoreName(id)});
  for(const s of c.slow)out.slow.push({...s,store:aprStoreName(id)})}
 out.rows=[...rows.values()].map(x=>({...x,margin:x.net?x.keep/x.net*100:0,monthNet:x.net,monthKeep:x.keep,cover:x.weekly>0?x.stock/x.weekly:null,keepPerPack:x.packs?x.keep/x.packs:0}));
 out.unmatched.sort((a,b)=>b.net-a.net);out.slow.sort((a,b)=>b.value-a.value);return out}

/* ---------- open/closed lists ---------- */
APR.open=APR.open||{};
function aprOpen(k){APR.open[k]=!APR.open[k];aprDraw()}
const aprMore=(k,n,limit)=>n>limit?`<button class="btn small" style="margin-top:6px" onclick="aprOpen('${k}')">${APR.open[k]?'Show fewer':`Show all ${n}`}</button>`:'';
const aprCut=(k,arr,limit)=>APR.open[k]?arr:arr.slice(0,limit);

function aprDraw(){if(page!=='alcoholprofit')return;const cmp=$('aprCompare'),body=$('aprBody');if(!cmp||!body)return;
 const ids=stores.filter(s=>APR.stores[s.id]||APR.busy[s.id]).map(s=>s.id);
 const cs=ids.map(id=>[id,aprCompute(id)]).filter(([,c])=>c&&!c.empty);
 const both=APR.storeId==='BOTH';
 cmp.innerHTML=cs.length>1?`<div class="card" style="margin-bottom:14px"><div class="section-title">Stores side by side (per month)</div><table class="table"><thead><tr><th>Store</th><th>Sales</th><th>Profit before royalty</th><th>Royalty</th><th>You keep</th><th>Margin</th><th>Stock at cost</th><th>Period</th></tr></thead><tbody>
  ${cs.map(([id,c])=>`<tr><td><b>${esc(aprStoreName(id))}</b></td><td>${aprMoney(c.net*c.perMonth)}</td><td>${aprMoney(c.gross*c.perMonth)}</td><td>${aprMoney(c.royalty*c.perMonth)}</td><td><b>${aprMoney((c.gross-c.royalty)*c.perMonth)}</b></td><td>${aprPct(c.costedNet?(c.gross-c.royalty)/c.costedNet*100:0)}</td><td>${aprMoney(c.stockValue)}</td><td class="smalltext">${c.chosen[0].period_start} to ${c.chosen.at(-1).period_end}</td></tr>`).join('')}
  <tr><td><b>Both</b></td><td><b>${aprMoney(cs.reduce((a,[,c])=>a+c.net*c.perMonth,0))}</b></td><td>${aprMoney(cs.reduce((a,[,c])=>a+c.gross*c.perMonth,0))}</td><td>${aprMoney(cs.reduce((a,[,c])=>a+c.royalty*c.perMonth,0))}</td><td><b>${aprMoney(cs.reduce((a,[,c])=>a+(c.gross-c.royalty)*c.perMonth,0))}</b></td><td></td><td>${aprMoney(cs.reduce((a,[,c])=>a+c.stockValue,0))}</td><td></td></tr></tbody></table></div>`:'';
 const sid=APR.storeId,st=APR.stores[sid];let c,picker='';
 if(both){const all=aprStoreList();const errs=all.filter(s=>APR.err[s.id]);if(errs.length){body.innerHTML=`<div class="card">Couldn't load the sales reports: ${esc(APR.err[errs[0].id])}</div>`;return}
  if(all.some(s=>!APR.stores[s.id]?.ready)){body.innerHTML='<div class="card">⏳ Opening the stored sales reports for both stores…</div>';return}
  if(!cs.length){body.innerHTML='<div class="card">No sales reports yet. Import a Bulloch Sales Mix report on the Alcohol page.</div>';return}
  c=aprCombine(cs)}
 else{
 if(APR.err[sid]){body.innerHTML=`<div class="card">Couldn't load the sales reports: ${esc(APR.err[sid])}</div>`;return}
 if(!st?.ready){body.innerHTML='<div class="card">⏳ Opening the stored sales reports… (the first time takes a little while; after that it is quick)</div>';return}
 c=aprCompute(sid);
 picker=`<details class="card" style="margin-top:14px"><summary class="smalltext">Sales reports used (${APR.chosen[sid].length}) · change</summary><div style="margin-top:8px">${st.imports.filter(i=>i.file_path&&i.period_start).map(i=>`<label style="display:block"><input type="checkbox" ${APR.chosen[sid].includes(i.id)?'checked':''} onchange="aprToggle('${sid}','${i.id}',this.checked)"> ${i.period_start} to ${i.period_end} <span class="smalltext">(${alcDays(i.period_start,i.period_end)} days${i.affects_stock?'':', history'})${st.parsed[i.id]||!APR.chosen[sid].includes(i.id)?'':' ⏳'}</span></label>`).join('')||'<div class="smalltext">No sales reports with a stored file yet.</div>'}
  <div class="smalltext" style="margin-top:6px">Ticked reports can't overlap, so no day is counted twice. Longer periods give steadier numbers; recent ones show where things are now.</div></div></details>`;
 if(!c||c.empty){body.innerHTML=`<div class="card">No sales reports for ${esc(aprStoreName(sid))} yet. Import a Bulloch Sales Mix report on the Alcohol page.</div>${picker}`;return}}
 const m=c.perMonth,rows=c.rows,sk=both?'BOTH':sid;
 const where=r=>both&&r.storesIn?` <span class="smalltext">${r.storesIn.length>1?'both':esc(r.storesIn[0])}</span>`:'';
 const prodRow=(r,extra)=>`<tr><td>${esc(r.p.name)}${r.is30?' <span class="badge">30-pack</span>':''}${where(r)}</td><td>${(Math.round(r.weekly*10)/10)}</td><td>${aprMoney(r.monthNet)}</td><td>${aprPct(r.margin)}</td><td><b>${aprMoney(r.monthKeep)}</b></td>${extra?extra(r):''}</tr>`;
 const coverTxt=r=>{if(!r.counted)return '<span class="smalltext">not counted</span>';if(r.stock<=0)return '<span class="badge bad">Out</span>';if(r.cover==null)return '—';
  const ro=aprRunOut(r),today=dateISO(),past=ro&&ro<=today,soon=ro&&ro<=aprAddDays(today,7);
  const len=r.cover<1?`${Math.max(0,Math.round(r.cover*7))} days`:r.cover<2?`${Math.round(r.cover*10)/10} wks`:`${Math.round(r.cover)} wks`;
  const date=ro?(past?'probably out now':`out ~${aprDateTxt(ro)}`):'';
  return r.cover<2||past||soon?`<span class="badge ${past||r.cover<1?'bad':'warn'}">${len}</span>${date?`<div class="smalltext">${date}</div>`:''}`:`${len}${date?`<div class="smalltext">${date}</div>`:''}`};
 // Supplier and category rows open to show every product in them.
 const grp=(g,label,field)=>{const ks=Object.keys(g).sort((a,b)=>g[b].keep-g[a].keep),tot=ks.reduce((a,k)=>a+g[k].keep,0);
  return `<table class="table"><thead><tr><th>${label}</th><th>Sales /mo</th><th>You keep /mo</th><th>Margin</th><th>Share of profit</th></tr></thead><tbody>${ks.map(k=>{const ok=encodeURIComponent(`${sk}|${field}|${k}`).replace(/'/g,'%27'),open=APR.open[ok];
   const items=open?rows.filter(r=>(field==='sup'?(r.p.supplier||'other'):(r.p.category||'Other'))===k).sort((a,b)=>b.monthKeep-a.monthKeep):[];
   return `<tr class="apr-click" onclick="aprOpen('${ok}')"><td>${open?'▾':'▸'} ${esc(aprSupLabel[k]||k)}</td><td>${aprMoney(g[k].net*m)}</td><td><b>${aprMoney(g[k].keep*m)}</b></td><td>${aprPct(g[k].net?g[k].keep/g[k].net*100:0)}</td><td><span class="apr-bar" style="width:${Math.max(2,Math.round(tot?g[k].keep/tot*120:0))}px"></span> ${aprPct(tot?g[k].keep/tot*100:0)}</td></tr>
   ${open?`<tr><td colspan="5" style="padding:0 0 10px 18px"><table class="table apr-sub"><thead><tr><th>Product (${items.length})</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>Lasts / runs out</th></tr></thead><tbody>${items.map(r=>prodRow(r,x=>`<td>${coverTxt(x)}</td>`)).join('')||'<tr><td colspan="6" class="smalltext">No costed sales.</td></tr>'}</tbody></table></td></tr>`:''}`}).join('')}</tbody></table>`};
 const top=rows.slice().sort((a,b)=>b.monthKeep-a.monthKeep);
 const thin=rows.filter(r=>r.margin<8&&r.margin>=0&&r.monthNet>=100).sort((a,b)=>b.monthNet-a.monthNet);
 const losing=rows.filter(r=>r.keep<0).sort((a,b)=>a.keep-b.keep);
 const risk=rows.filter(r=>r.counted&&r.weekly>=0.5&&(r.stock<=0||r.cover<2)).sort((a,b)=>b.monthKeep-a.monthKeep);
 const notCounted=rows.filter(r=>!r.counted&&r.weekly>=1).sort((a,b)=>b.monthKeep-a.monthKeep);
 const slowVal=c.slow.reduce((a,x)=>a+x.value,0);
 const s30=rows.filter(r=>r.is30),s30Net=s30.reduce((a,r)=>a+r.monthNet,0),thirtyKeep=s30.reduce((a,r)=>a+r.monthKeep,0);
 const head=both?`Both stores added together · ${c.stores.map(s=>`${esc(aprStoreName(s.id))} ${s.from} to ${s.to} (${s.days} days)`).join(' · ')} · each averaged to a ${APR_MONTH}-day month · stock at cost now ${aprMoney(c.stockValue)}${c.uNet?` · ${aprMoney(c.uNet)}/mo of sales has no cost yet (below)`:''}. To change which reports are used, open a store's tab.`
  :`${esc(aprStoreName(sid))} · ${aprPeriodText(c.chosen)} (${c.days} days) · averaged to a ${APR_MONTH}-day month · stock at cost now ${aprMoney(c.stockValue)}${c.uNet?` · ${aprMoney(c.uNet*m)}/mo of sales has no cost yet (below)`:''}`;
 const stCol=both?'<th>Store</th>':'',stTd=x=>both?`<td class="smalltext">${esc(x.store)}</td>`:'';
 body.innerHTML=`${aprCards(c)}
 <div class="smalltext" style="margin-top:8px">${head}</div>
 <div class="smalltext" style="margin-top:4px">Tap a supplier or category to see every product in it.</div>
 <div class="row apr-two" style="gap:14px;margin-top:8px;align-items:flex-start;flex-wrap:wrap">
  <div class="card" style="flex:1;min-width:300px;margin:0"><div class="section-title">By supplier</div>${grp(c.sup,'Supplier','sup')}</div>
  <div class="card" style="flex:1;min-width:300px;margin:0"><div class="section-title">By category</div>${grp(c.cat,'Category','cat')}</div></div>
 <div class="card" style="margin-top:14px"><div class="section-title">⚠️ About to run out (${risk.length})</div>
  <div class="smalltext">Counted products selling at least half a pack a week with under 2 weeks left, biggest earners first. Weekly sales from ${esc(c.basis)}. Run-out dates count from the day after the last sales report: import reports often to keep them right.${both?' On hand and weekly sales are both stores added together; check each store tab before ordering.':''}</div>
  ${risk.length?`<table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>On hand</th><th>Lasts / runs out</th><th>Profit lost per week out</th></tr></thead><tbody>${aprCut(sk+'|risk',risk,15).map(r=>prodRow(r,x=>`<td>${alcQ(x.stock)}</td><td>${coverTxt(x)}</td><td>${aprMoney(x.keep>0?x.weekly*x.keepPerPack:0)}</td>`)).join('')}</tbody></table>${aprMore(sk+'|risk',risk.length,15)}`:'<div class="smalltext" style="margin-top:6px">Nothing counted is about to run out. 👍</div>'}
  ${notCounted.length?`<div class="notice" style="margin-top:8px">${notCounted.length} products that sell every week haven't been counted, so StoreOps can't tell if they're running low: ${aprCut(sk+'|nc',notCounted,8).map(r=>esc(r.p.name)).join(', ')}${notCounted.length>8&&!APR.open[sk+'|nc']?'…':''} ${aprMore(sk+'|nc',notCounted.length,8)}</div>`:''}</div>
 <div class="card" style="margin-top:14px"><div class="section-title">🏆 Best earners</div><div class="smalltext">What brings in the most profit after royalty: keep these in stock and on display.</div>
  <table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>Lasts / runs out</th></tr></thead><tbody>${aprCut(sk+'|top',top,15).map(r=>prodRow(r,x=>`<td>${coverTxt(x)}</td>`)).join('')}</tbody></table>${aprMore(sk+'|top',top.length,15)}</div>
 ${thin.length?`<div class="card" style="margin-top:14px"><div class="section-title">🔻 Sells a lot, earns little (${thin.length})</div><div class="smalltext">Products selling $100+ a month with under 8% margin after royalty. Room space and staff time go to these: check the price, or place higher-margin choices next to them.</div>
  <table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th></tr></thead><tbody>${aprCut(sk+'|thin',thin,10).map(r=>prodRow(r)).join('')}</tbody></table>${aprMore(sk+'|thin',thin.length,10)}</div>`:''}
 ${losing.length?`<div class="card" style="margin-top:14px"><div class="section-title">❗ Losing money (${losing.length})</div><div class="smalltext">Cost plus royalty is more than the selling price. Usually the shelf price wasn't raised after a cost increase, or the cost on the price list is wrong.</div>
  <table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th></tr></thead><tbody>${aprCut(sk+'|lose',losing,10).map(r=>prodRow(r)).join('')}</tbody></table>${aprMore(sk+'|lose',losing.length,10)}</div>`:''}
 ${s30.length?`<div class="card" style="margin-top:14px"><div class="section-title apr-click" onclick="aprOpen('${sk}|s30')">${APR.open[sk+'|s30']?'▾':'▸'} 🍺 30-packs (no royalty)</div><div class="smalltext">${s30.length} 30-packs: ${aprMoney(s30Net)} sales and <b>${aprMoney(thirtyKeep)}</b> kept a month, ${aprPct(s30Net?thirtyKeep/s30Net*100:0)} margin. Royalty saved: ${aprMoney(c.exempt*m*APR.rate/100)} a month.</div>
  ${APR.open[sk+'|s30']?`<table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>Lasts / runs out</th></tr></thead><tbody>${s30.sort((a,b)=>b.monthKeep-a.monthKeep).map(r=>prodRow(r,x=>`<td>${coverTxt(x)}</td>`)).join('')}</tbody></table>`:`<button class="btn small" style="margin-top:6px" onclick="aprOpen('${sk}|s30')">Show the ${s30.length} 30-packs</button>`}</div>`:''}
 <div class="card" style="margin-top:14px"><div class="section-title">💤 Cash tied up in slow stock: ${aprMoney(slowVal)}</div><div class="smalltext">On hand with more than 12 weeks of sales (or no sales in the period), most money first. Order less of these, or move them to the other store.</div>
  ${c.slow.length?`<table class="table"><thead><tr><th>Product</th>${stCol}<th>On hand</th><th>Packs /wk</th><th>Weeks of stock</th><th>At cost</th></tr></thead><tbody>${aprCut(sk+'|slow',c.slow,15).map(x=>`<tr><td>${esc(x.p.name)}</td>${stTd(x)}<td>${alcQ(x.stock)}</td><td>${Math.round(x.weekly*10)/10}</td><td>${x.cover===Infinity?'no sales':Math.round(x.cover)}</td><td>${aprMoney(x.value)}</td></tr>`).join('')}</tbody></table>${aprMore(sk+'|slow',c.slow.length,15)}`:'<div class="smalltext" style="margin-top:6px">None. 👍</div>'}</div>
 ${c.unmatched.length?`<div class="card" style="margin-top:14px"><div class="section-title">Sales with no cost (${c.unmatched.length})</div><div class="smalltext">These sold but aren't matched to a product with a cost, so their profit isn't counted above (royalty is). Match them on the Alcohol page next time you import, or add the product's cost.</div>
  <table class="table"><thead><tr><th>Item on the till</th>${stCol}<th>Sold${both?' /mo':''}</th><th>Sales /mo</th><th></th></tr></thead><tbody>${aprCut(sk+'|um',c.unmatched,15).map(u=>`<tr><td>${esc(u.name)}</td>${stTd(u)}<td>${u.units}</td><td>${aprMoney(u.net*m)}</td><td class="smalltext">${u.product?`${esc(u.product)}: no cost`:'not matched'}</td></tr>`).join('')}</tbody></table>${aprMore(sk+'|um',c.unmatched.length,15)}</div>`:''}
 ${picker}
 <div class="smalltext" style="margin-top:10px">Sales are the report's Item Net Sales (before HST). Cost is today's cost per pack from the price lists, so older periods show today's costs. Royalty is ${APR.rate}% of those sales, 30-packs exempt. Margin = what you keep after cost and royalty, as a % of sales. "Lasts" = what's on hand ÷ weekly sales. The run-out date counts from the day after your last sales report, since stock is only known up to then.${both?' Both stores: products are matched across stores by UPC (or name).':''}</div>`}

{const s=document.createElement('style');s.textContent=`.apr-hl{border:2px solid var(--primary,#1e6fd9)}#aprBody,#aprCompare,#tprBody{max-width:100%;min-width:0}#aprBody .card,#aprCompare .card,#tprBody .card{overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch}.apr-two>.card{min-width:min(300px,100%)!important}.apr-click{cursor:pointer}.apr-click:hover{background:rgba(30,111,217,.06)}.apr-sub{font-size:.92em}.apr-bar{display:inline-block;height:8px;border-radius:4px;background:var(--primary,#1e6fd9);vertical-align:middle;opacity:.7}`;document.head.appendChild(s)}
if(!ownerNav.some(n=>n[0]==='alcoholprofit'))ownerNav.splice(ownerNav.findIndex(n=>n[0]==='alcohol')+1,0,['alcoholprofit','💰','Alcohol Profit']);
{const _aprRender=render;render=function(){if(page==='alcoholprofit'){$('content').classList.remove('is-home');return renderAlcoholProfit()}return _aprRender.apply(this,arguments)}}
Object.assign(window,{aprRunOut,aprOpen,aprCombine,APR,renderAlcoholProfit,aprPick,aprSetRate,aprToggle,aprCompute,aprDraw,aprIs30,render});
