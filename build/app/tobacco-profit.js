/* StoreOps v44zp – Tobacco Profit (owner only). Same idea as Alcohol Profit, for cigarettes, Vuse, cigars, papers and
   other tobacco. Sales come from the Bulloch Sales Mix reports already stored for each store (the same PDFs the alcohol pages
   use; their tobacco departments). Cost per pack comes from the product's carton cost typed by the owner, else from the
   newest Core-Mark / Imperial invoice line for that product (either store). A till line is tied to the store's tobacco
   product list (smoke_products) by name; the owner can match the rest once and it is remembered. Weeks of stock use the
   latest submitted weekly tobacco count. Only the owner's matching and carton costs are written to the database. */
// Canadian Tire's tobacco model: the margin (sales − cost) is split between Corporate and the retailer.
// Retailer share: singles 34%, multis 34%, cartons 40% (Corp 66 / 66 / 60). The owner can change them; remembered on this device.
// Weekly tobacco rebates (Retailer Charge Summary, Miscellaneous Charges) can be added per store.
const TPR={stores:{},storeId:null,chosen:{},busy:{},err:{},share:{single:34,multi:34,carton:40},open:{},inv:null,rebate:{},prog:null,cover:3};
try{const w=+localStorage.getItem('storeops_tpr_cover');if(w>=1&&w<=12)TPR.cover=w}catch(e){}
try{const s=JSON.parse(localStorage.getItem('storeops_tpr_share')||'null');if(s)Object.assign(TPR.share,s);TPR.rebate=JSON.parse(localStorage.getItem('storeops_tpr_rebate')||'{}')||{}}catch(e){}
// Multi-packs: till lines sold as a bundle of packs that aren't a carton (e.g. "2pk", "Twin", "Multi").
const tprType=(name,carton)=>carton?'carton':/\bmulti|\btwin\b|\b[2-5]\s*-?\s*(pk|pack)\b|\bx\s*[2-5]\b/i.test(name||'')?'multi':'single';
const tprRebateMo=sid=>(+TPR.rebate[sid]||0)*APR_MONTH/7;
const TPR_DEPT=/cigarette|cig\s*sngl|cig\s*ctn|carton|cigar|smoklss|smokeless|tobac|cig\s*paper|vuse|vape|nicotine|pouch|zonnic/i;
function tprCat(dept,name){const d=String(dept||'')+' '+String(name||'');
 if(/vuse|vape/i.test(d))return 'Vape';if(/cigar(?!ette)/i.test(dept||''))return 'Cigars';if(/smoklss|smokeless|pouch|nicotine|zonnic/i.test(d))return 'Smokeless & nicotine';
 if(/paper|access/i.test(dept||''))return 'Papers & accessories';return 'Cigarettes'}
// "LD Bld 25KS JTI, Carton 8" -> {clean:"LD Bld 25KS", carton:8}
function tprClean(name){let n=String(name||'').trim(),carton=0;const m=n.match(/,\s*Carton\s*(\d+)?\s*$/i);if(m){carton=+m[1]||10;n=n.slice(0,m.index)}
 n=n.replace(/,\s*Each\s*$/i,'').replace(/\s+[A-Z]{2,5}\s*$/,'').trim();return {clean:n,carton}}
const tprPC=p=>+p?.per_carton||swPerCarton(+p?.size||null)||1;
const tprKeyOf=p=>p.sku?'s'+p.sku:'n'+swKey(p.name)+'|'+(p.size||'');

/* ---------- data ---------- */
async function tprLoadInvoices(){if(TPR.inv)return TPR.inv;
 const inv=await alcRowsAll('purchase_invoices',q=>q.order('invoice_date',{ascending:false}));
 const tob=inv.filter(i=>/core[\s-]*mark|imperial/i.test(i.supplier||''));let items=[];
 for(let k=0;k<tob.length;k+=100){const ids=tob.slice(k,k+100).map(i=>i.id);const {data,error}=await client.from('purchase_invoice_items').select('*').in('invoice_id',ids);if(error)throw error;items=items.concat(data||[])}
 const byId=new Map(tob.map(i=>[i.id,i]));items=items.map(it=>({...it,inv:byId.get(it.invoice_id)})).filter(it=>it.inv);
 // Core-Mark / Imperial invoices still waiting for review count too (marked "waiting for review"), so costs are there before
 // every invoice is approved. Once approved, the same lines come from the approved invoice instead.
 const sub=await client.from('invoice_submissions').select('id,store_id,extracted_data,created_at').eq('status','review');
 for(const s of sub.data||[]){const x=s.extracted_data||{};if(!/core[\s-]*mark|imperial/i.test(x.supplier||''))continue;
  const inv={store_id:s.store_id,supplier:x.supplier,invoice_date:/^\d{4}-\d{2}-\d{2}$/.test(x.invoice_date||'')?x.invoice_date:String(s.created_at).slice(0,10),pending:true};
  for(const it of x.items||[])items.push({...it,inv})}
 TPR.inv={items};return TPR.inv}
async function tprLoadStore(sid){
 if(TPR.stores[sid]?.ready||TPR.busy[sid])return;TPR.busy[sid]=true;delete TPR.err[sid];tprDraw(sid);
 try{const [products,imports,counts]=await Promise.all([
   alcRowsAll('smoke_products',q=>q.eq('store_id',sid).order('sort')),
   alcRowsAll('alcohol_imports',q=>q.eq('store_id',sid).eq('kind','sales_mix').order('period_end',{ascending:false})),
   client.from('smoke_weekly').select('count_date,counts,status').eq('store_id',sid).neq('status','draft').order('count_date',{ascending:false}).limit(1).then(r=>{if(r.error)throw r.error;return r.data||[]})]);
  await Promise.all([tprLoadInvoices(),tprLoadPrograms()]);
  const all=imports.concat(await tprDailyReports(sid,imports));
  TPR.stores[sid]={products:products.map(p=>({...p,aliases:p.aliases||[]})),imports:all,count:counts[0]||null,parsed:{},ready:true};
  if(!TPR.chosen[sid])TPR.chosen[sid]=aprDefaultChoice(all);
  await tprParseChosen(sid);await tprParseSince(sid)}
 catch(e){TPR.err[sid]=e.message||String(e)}
 TPR.busy[sid]=false;tprDraw(sid)}
// v64: daily Sales Mix reports sent by the work PC (📥 Sales reports) that aren't an Alcohol import (e.g. not imported yet,
// or a day with no beer, wine or liquor). Same shape as an alcohol_imports row; the file is in the storeops-salesmix bucket.
async function tprDailyReports(sid,imports){
 try{const shas=new Set(imports.map(i=>i.file_sha256));
  const rows=await alcRowsAll('sales_reports',q=>q.eq('store_id',sid).eq('report_type','sales_mix').is('review_of',null).in('status',['stored','imported']));
  return rows.filter(r=>!shas.has(r.sha256)).map(r=>({id:'smx:'+r.id,kind:'sales_mix',bucket:'storeops-salesmix',file_path:r.file_path,file_name:r.file_name,file_sha256:r.sha256,
   period_start:r.business_date,period_end:r.business_date,affects_stock:false,created_at:r.received_at}))}
 catch(e){return []}}
// Tobacco Stock subtracts the real sales of each day since the count when that day's report is here.
async function tprParseSince(sid){const st=TPR.stores[sid],c=st.count;if(!c)return;const today=dateISO();
 for(const imp of st.imports)if(imp.period_start>=c.count_date&&imp.period_end<today&&!st.parsed[imp.id])await tprParseOne(sid,imp)}
async function tprParseChosen(sid){const st=TPR.stores[sid];
 for(const id of TPR.chosen[sid]){if(st.parsed[id])continue;const imp=st.imports.find(i=>i.id===id);if(!imp?.file_path)continue;await tprParseOne(sid,imp)}}
async function tprParseOne(sid,imp){const st=TPR.stores[sid];if(!imp?.file_path)return;{const id=imp.id;
  const ck='storeops_tpr2_'+(imp.file_sha256||imp.id);let items=null;
  try{items=JSON.parse(localStorage.getItem(ck)||'null')}catch(e){}
  if(!items){const {data,error}=await client.storage.from(imp.bucket||'storeops-alcohol').download(String(imp.file_path).split('\n')[0]);if(error)throw new Error('Could not open a stored sales report: '+error.message);
   const r=AP().parseSalesAll(await alcPdfLines(await data.arrayBuffer()),{reductions:true});
   items=r.items.filter(i=>TPR_DEPT.test(i.department||'')).map(i=>({key:i.key,name:i.name,department:i.department,units:i.units,net:i.net,red:i.red||0}));
   try{localStorage.setItem(ck,JSON.stringify(items))}catch(e){}}
  st.parsed[id]=items;tprDraw(sid)}}

/* ---------- the numbers ---------- */
// Cost per carton: the owner's carton cost, else the newest Core-Mark / Imperial invoice line for the product.
function tprCostMap(st){const out=new Map();
 for(const p of st.products)if(p.carton_cost!=null&&p.carton_cost!=='')out.set(p.id,{carton:+p.carton_cost,from:'typed'});
 for(const it of TPR.inv?.items||[]){const cc=+it.case_cost||(+it.unit_cost&&+it.units_per_case?+it.unit_cost*+it.units_per_case:0);if(!(cc>0))continue;
  const text=it.description||'',size=(swSizeFrom(text)||swSizeFrom(it.pack_size||''));const p=swMatch(text,it.product_code,size,st.products);if(!p||out.get(p.id)?.from==='typed')continue;
  const was=out.get(p.id);if(!was||was.date<it.inv.invoice_date||(was.date===it.inv.invoice_date&&was.pending&&!it.inv.pending))out.set(p.id,{carton:cc,from:it.inv.supplier+(it.inv.pending?' (waiting for review)':''),pending:!!it.inv.pending,date:it.inv.invoice_date})}
 // No typed cost and no invoice yet: the catalog cost from the supplier's Retail Item Report. Invoices override it.
 for(const p of st.products)if(!out.has(p.id)&&+p.catalog_cost>0)out.set(p.id,{carton:+p.catalog_cost,from:'catalog',date:p.catalog_date||null});
 // Cigarettes with no cost yet take the carton cost of the same brand (all Belmonts cost the same, all Next, all Canadian
 // Classics…): the newest invoice cost in the brand, else a typed one. As invoices come in, each product gets its own.
 // Same brand and same pack size first (LD Smooth 25s = the other LD 25s), else the same brand in any size.
 const fam=new Map(),rank=x=>x.from==='typed'?'0000':x.date||'0000';
 for(const p of st.products){const c=out.get(p.id),f=tprFamily(p);if(!c||!f)continue;
  for(const k of [f+'|'+(p.size||''),f]){const was=fam.get(k);if(!was||rank(c)>rank(was.c))fam.set(k,{c,p})}}
 for(const p of st.products){if(out.has(p.id))continue;const f=tprFamily(p),src=f&&(fam.get(f+'|'+(p.size||''))||fam.get(f));
  if(src)out.set(p.id,{carton:src.c.carton,from:'brand',like:src.p.name+(src.p.size&&!/\dx(20|25)\b/.test(src.p.name)?' '+src.p.size+'s':''),date:src.c.date||null,via:src.c.from})}
 return out}
// Brand family of a cigarette product: its first name word after the usual spellings are evened out (du Maurier, Belmont,
// Canadian Classic, Next, John Player, Pall Mall, Player's, LD, Macdonald, Export…). Vapes and papers have no family.
function tprFamily(p){if(p.kind&&p.kind!=='cigarettes')return null;const t=swTokens(p.name);if(!t.length)return null;
 return t[0]==='cc'&&t.includes('next')?'cc next':t[0]}
function tprCompute(sid){const st=TPR.stores[sid];if(!st?.ready)return null;
 const chosen=TPR.chosen[sid].map(id=>st.imports.find(i=>i.id===id)).filter(Boolean).filter(i=>st.parsed[i.id]).sort((a,b)=>a.period_start.localeCompare(b.period_start));if(!chosen.length)return {empty:true};
 const days=chosen.reduce((a,i)=>a+alcDays(i.period_start,i.period_end),0),perMonth=APR_MONTH/days,perWeek=7/days;
 const costs=tprCostMap(st),byP=new Map(),unmatched=new Map(),cat={},sup={},progReb=new Map(),soldP=new Map(),netP=new Map();let progTotal=0,net=0,cost=0,costedNet=0,royalty=0,cartonNet=0,cartonPacks=0,cartonCost=0,packNet=0,packPacks=0,packCost=0;
 const add=(g,k,n,c,kp)=>{const o=g[k]=g[k]||{net:0,costedNet:0,cost:0,keep:0};o.net+=n;if(c!=null){o.costedNet+=n;o.cost+=c;o.keep+=kp}};
 for(const imp of chosen)for(const it of st.parsed[imp.id]){const {clean,carton}=tprClean(it.name),c0=tprCat(it.department,it.name);
  net+=it.net;
  const p=swMatch(clean,null,swSizeFrom(clean),st.products);const packs=it.units*(carton||1);
  const cpp=p&&costs.get(p.id)?costs.get(p.id).carton/tprPC(p):null;
  // Program rebates count even when the item has no cost yet (they don't depend on it).
  const rb=tprItemRebate(it,clean,carton,imp,progReb);progTotal+=rb;if(p){soldP.set(p.id,(soldP.get(p.id)||0)+it.units*(carton||1));netP.set(p.id,(netP.get(p.id)||0)+it.net)}
  if(!p||cpp==null){const k=it.key,u=unmatched.get(k)||{key:k,name:it.name,clean,units:0,net:0,cat:c0,product:p||null};u.units+=it.units;u.net+=it.net;unmatched.set(k,u);add(cat,c0,it.net,null);add(sup,p?.supplier||'none',it.net,null);continue}
  const c=packs*cpp,sh=(+TPR.share[tprType(it.name,carton)]||0)/100,corp=(it.net-c)*(1-sh),kp=(it.net-c)*sh+rb;royalty+=corp;cost+=c;costedNet+=it.net;add(cat,c0,it.net,c,kp);add(sup,p.supplier||'other',it.net,c,kp);
  if(c0==='Cigarettes'){if(carton){cartonNet+=it.net;cartonPacks+=packs;cartonCost+=c}else{packNet+=it.net;packPacks+=packs;packCost+=c}}
  const x=byP.get(p.id)||{p,net:0,cost:0,packs:0,royalty:0,cat:c0,costFrom:costs.get(p.id)};x.net+=it.net;x.cost+=c;x.packs+=packs;x.royalty+=corp;byP.set(p.id,x)}
 // On hand from the latest submitted weekly tobacco count.
 const onHand=new Map();for(const l of st.count?.counts||[]){if(!(l.cartons!=null||l.packs!=null))continue;const p=(l.pid&&st.products.find(x=>x.id===l.pid))||swMatch(l.name,l.sku,l.size,st.products);if(p)onHand.set(p.id,(onHand.get(p.id)||0)+(+l.cartons||0)*tprPC(p)+(+l.packs||0))}
 const rows=[...byP.values()].map(x=>{const keep=x.net-x.cost-x.royalty,w=x.packs*perWeek,oh=onHand.has(x.p.id)?onHand.get(x.p.id):null;
  return {...x,keep,margin:x.net?keep/x.net*100:0,monthNet:x.net*perMonth,monthKeep:keep*perMonth,weekly:w,onHand:oh,weeksLeft:oh!=null&&w>0?oh/w:null,storesIn:[aprStoreName(sid)]}});
 const noCost=st.products.filter(p=>p.active!==false&&!costs.has(p.id));
 return {chosen,days,perMonth,net,cost,costedNet,royalty,gross:costedNet-cost+progTotal,rows,cat,sup,unmatched:[...unmatched.values()].sort((a,b)=>b.net-a.net),uNet:[...unmatched.values()].reduce((a,u)=>a+u.net,0),
  progTotal,progReb,soldP,netP,perWeek,stockUp:tprStockUp(st,soldP,perWeek,sid),cartons:{net:cartonNet,packs:cartonPacks,cost:cartonCost},singles:{net:packNet,packs:packPacks,cost:packCost},countDate:st.count?.count_date||null,noCost,costs}}
function tprCombine(list){const out={both:true,perMonth:1,net:0,cost:0,costedNet:0,royalty:0,gross:0,uNet:0,cat:{},sup:{},unmatched:[],noCost:[],cartons:{net:0,packs:0,cost:0},singles:{net:0,packs:0,cost:0},stores:[]};const rows=new Map();
 for(const [sid,c] of list){const m=c.perMonth;out.stores.push({sid,from:c.chosen[0].period_start,to:c.chosen.at(-1).period_end,days:c.days,countDate:c.countDate});
  for(const k of ['net','cost','costedNet','royalty','gross','uNet','progTotal'])out[k]=(out[k]||0)+c[k]*m;
  for(const g of ['cartons','singles'])for(const k of ['net','packs','cost'])out[g][k]+=c[g][k]*m;
  for(const g of ['cat','sup'])for(const [k,v] of Object.entries(c[g])){const o=out[g][k]=out[g][k]||{net:0,costedNet:0,cost:0,keep:0};for(const f of ['net','costedNet','cost','keep'])o[f]+=v[f]*m}
  for(const r of c.rows){const k=tprKeyOf(r.p),x=rows.get(k)||{p:r.p,cat:r.cat,net:0,cost:0,packs:0,royalty:0,keep:0,weekly:0,onHand:null,storesIn:[]};
   x.net+=r.net*m;x.cost+=r.cost*m;x.packs+=r.packs*m;x.royalty+=r.royalty*m;x.keep+=r.keep*m;x.weekly+=r.weekly;if(r.onHand!=null)x.onHand=(x.onHand||0)+r.onHand;x.storesIn.push(aprStoreName(sid));rows.set(k,x)}
  out.stockUp=(out.stockUp||[]).concat(c.stockUp||[]);
  for(const u of c.unmatched)out.unmatched.push({...u,net:u.net*m,units:Math.round(u.units*m*10)/10,store:aprStoreName(sid),sid})}
 out.rows=[...rows.values()].map(x=>({...x,margin:x.net?x.keep/x.net*100:0,monthNet:x.net,monthKeep:x.keep,weeksLeft:x.onHand!=null&&x.weekly>0?x.onHand/x.weekly:null}));
 out.unmatched.sort((a,b)=>b.net-a.net);return out}

/* ---------- page ---------- */
function tprStoreList(){const ks=stores.filter(s=>/kincardine|port\s*elgin/i.test(s.name));return ks.length?ks:stores}
function renderTobaccoProfit(){
 if(profile?.role!=='owner'){page='dashboard';return render()}
 const list=tprStoreList();
 if(!TPR.storeId||!(TPR.storeId==='BOTH'&&list.length>1)&&!list.some(s=>s.id===TPR.storeId))TPR.storeId=(selectedStoreId&&selectedStoreId!=='ALL'&&list.some(s=>s.id===selectedStoreId))?selectedStoreId:list[0]?.id;
 $('content').innerHTML=`<div class="page-title"><div><h1>🚬 Tobacco Profit</h1><div class="muted">Cigarettes, Vuse, cigars, papers · from your stored Bulloch sales reports · per month · only you see this page</div></div>
  <div class="row" style="gap:8px;align-items:center"><div class="smalltext">Your share of the margin: ${[['single','Singles'],['multi','Multis'],['carton','Cartons']].map(([k,l])=>`<label>${l} <input id="tprSh_${k}" type="number" min="0" max="100" step="1" value="${TPR.share[k]}" style="width:56px" onchange="tprSetShare('${k}',this.value)">%</label>`).join(' ')}</div></div></div>
  <div class="tabs" style="margin-bottom:12px">${list.map(s=>`<button class="btn ${s.id===TPR.storeId?'primary':''}" onclick="tprPick('${s.id}')">${esc(s.name)}</button>`).join(' ')}${list.length>1?` <button class="btn ${TPR.storeId==='BOTH'?'primary':''}" onclick="tprPick('BOTH')">Both stores</button>`:''}</div>
  <div id="tprBody"></div>`;
 list.forEach(s=>tprLoadStore(s.id));tprDraw()}
function tprPick(id){TPR.storeId=id;renderTobaccoProfit()}
function tprSetShare(k,v){const n=Number(v);if(v===''||!(n>=0&&n<=100)||n===TPR.share[k])return;TPR.share[k]=n;try{localStorage.setItem('storeops_tpr_share',JSON.stringify(TPR.share))}catch(e){}tprDraw()}
function tprSetRebate(sid,v){const n=Math.max(0,+v||0);if(n===(+TPR.rebate[sid]||0))return;TPR.rebate[sid]=n;try{localStorage.setItem('storeops_tpr_rebate',JSON.stringify(TPR.rebate))}catch(e){}tprDraw()}
function tprOpen(k){TPR.open[k]=!TPR.open[k];tprDraw()}
function tprToggle(sid,id,on){const st=TPR.stores[sid];let c=TPR.chosen[sid].filter(x=>x!==id);
 if(on){const imp=st.imports.find(i=>i.id===id);const clash=c.map(x=>st.imports.find(i=>i.id===x)).find(o=>o.period_start<=imp.period_end&&o.period_end>=imp.period_start);
  if(clash){toast(`That overlaps ${clash.period_start} to ${clash.period_end}; untick it first so no days count twice.`);return tprDraw()}c.push(id)}
 if(!c.length){toast('Keep at least one report.');return tprDraw()}
 TPR.chosen[sid]=c;tprParseChosen(sid).catch(e=>{TPR.err[sid]=e.message;tprDraw()}).then(tprDraw)}
const tprMore=(k,n,limit)=>n>limit?`<button class="btn small" style="margin-top:6px" onclick="tprOpen('${k}')">${TPR.open[k]?'Show fewer':`Show all ${n}`}</button>`:'';
const tprCut=(k,arr,limit)=>TPR.open[k]?arr:arr.slice(0,limit);
function tprDraw(forSid){if(page!=='tobaccoprofit')return;
 // A background load for the other store must not redraw (and wipe a box being typed in) unless both stores are shown.
 if(forSid&&TPR.storeId!=='BOTH'&&forSid!==TPR.storeId)return;const body=$('tprBody');if(!body)return;
 const both=TPR.storeId==='BOTH',sid=TPR.storeId,list=tprStoreList();let c,picker='';
 if(both){const e=list.find(s=>TPR.err[s.id]);if(e){body.innerHTML=`<div class="card">Couldn't load: ${esc(TPR.err[e.id])}</div>`;return}
  if(list.some(s=>!TPR.stores[s.id]?.ready)){body.innerHTML='<div class="card">⏳ Opening the stored sales reports for both stores…</div>';return}
  const cs=list.map(s=>[s.id,tprCompute(s.id)]).filter(([,x])=>x&&!x.empty);if(!cs.length){body.innerHTML='<div class="card">No sales reports yet. Import a Bulloch Sales Mix report on the Alcohol page.</div>';return}
  c=tprCombine(cs)}
 else{const st=TPR.stores[sid];
  if(TPR.err[sid]){body.innerHTML=`<div class="card">Couldn't load: ${esc(TPR.err[sid])}</div>`;return}
  if(!st?.ready){body.innerHTML='<div class="card">⏳ Opening the stored sales reports… (the first time takes a little while; after that it is quick)</div>';return}
  c=tprCompute(sid);
  picker=`<details class="card" style="margin-top:14px"><summary class="smalltext">Sales reports used (${TPR.chosen[sid].length}) · change</summary><div style="margin-top:8px">${st.imports.filter(i=>i.file_path&&i.period_start).map(i=>`<label style="display:block"><input type="checkbox" ${TPR.chosen[sid].includes(i.id)?'checked':''} onchange="tprToggle('${sid}','${i.id}',this.checked)"> ${i.period_start} to ${i.period_end} <span class="smalltext">(${alcDays(i.period_start,i.period_end)} days)${st.parsed[i.id]||!TPR.chosen[sid].includes(i.id)?'':' ⏳'}</span></label>`).join('')||'<div class="smalltext">No sales reports with a stored file yet.</div>'}
   <div class="smalltext" style="margin-top:6px">The same Bulloch Sales Mix reports you import on the Alcohol page; their tobacco departments are used here. Ticked reports can't overlap.</div></div></details>`;
  if(!c||c.empty){body.innerHTML=`<div class="card">No sales reports for ${esc(aprStoreName(sid))} yet. Import a Bulloch Sales Mix report (the whole store) on the Alcohol page.</div>${picker}`;return}}
 const m=c.perMonth,rows=c.rows,sk=both?'BOTH':sid,own=profile.role==='owner';
 const card=(t,v,sub,hl)=>`<div class="card stat ${hl?'apr-hl':''}" style="flex:1;min-width:150px;margin:0"><div class="smalltext">${t}</div><div style="font-size:1.6em;font-weight:700">${v}</div><div class="smalltext">${sub}</div></div>`;
 const reb=both?list.reduce((a,s)=>a+tprRebateMo(s.id),0):tprRebateMo(sid);
 const keepAll=c.gross-c.royalty+reb/m;
 const where=r=>both&&r.storesIn?` <span class="smalltext">${r.storesIn.length>1?'both':esc(r.storesIn[0])}</span>`:'';
 const wk=r=>r.weeksLeft==null?(r.onHand==null?'<span class="smalltext">not counted</span>':'—'):r.onHand<=0?'<span class="badge bad">Out</span>':r.weeksLeft<1?`<span class="badge bad">${Math.max(0,Math.round(r.weeksLeft*7))} days</span>`:r.weeksLeft<1.5?`<span class="badge warn">${Math.round(r.weeksLeft*10)/10} wks</span>`:`${Math.round(r.weeksLeft*10)/10} wks`;
 const prodRow=(r,extra)=>`<tr><td>${esc(r.p.name)}${r.p.size&&!/\dx(20|25)\b/.test(r.p.name)?` <span class="task-meta">${r.p.size}s</span>`:''}${where(r)}</td><td>${Math.round(r.weekly*10)/10}</td><td>${aprMoney(r.monthNet)}</td><td>${aprPct(r.margin)}</td><td><b>${aprMoney(r.monthKeep)}</b></td>${extra?extra(r):''}</tr>`;
 const grp=(g,label,field,names)=>{const ks=Object.keys(g).sort((a,b)=>g[b].net-g[a].net);
  return `<table class="table"><thead><tr><th>${label}</th><th>Sales /mo</th><th>You keep /mo</th><th>Margin</th></tr></thead><tbody>${ks.map(k=>{const o=g[k],ok=encodeURIComponent(`${sk}|${field}|${k}`).replace(/'/g,'%27'),open=TPR.open[ok];
   const items=open?rows.filter(r=>(field==='cat'?r.cat:(r.p.supplier||'other'))===k).sort((a,b)=>b.monthKeep-a.monthKeep):[];
   return `<tr class="apr-click" onclick="tprOpen('${ok}')"><td>${open?'▾':'▸'} ${esc((names||{})[k]||k)}</td><td>${aprMoney(o.net*m)}</td><td><b>${o.costedNet?aprMoney(o.keep*m):'—'}</b>${o.costedNet<o.net-0.5?` <span class="task-meta">${aprMoney((o.net-o.costedNet)*m)} no cost</span>`:''}</td><td>${o.costedNet?aprPct(o.keep/o.costedNet*100):'—'}</td></tr>
   ${open?`<tr><td colspan="4" style="padding:0 0 10px 18px"><table class="table apr-sub"><thead><tr><th>Product (${items.length})</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>Weeks of stock</th></tr></thead><tbody>${items.map(r=>prodRow(r,x=>`<td>${wk(x)}</td>`)).join('')||'<tr><td colspan="6" class="smalltext">No costed sales.</td></tr>'}</tbody></table></td></tr>`:''}`}).join('')}</tbody></table>`};
 const top=rows.slice().sort((a,b)=>b.monthKeep-a.monthKeep);
 const avgM=c.costedNet?(c.gross-c.royalty)/c.costedNet*100:0,thin=rows.filter(r=>r.margin<avgM/2&&r.margin>=0&&r.monthNet>=100).sort((a,b)=>b.monthNet-a.monthNet);
 const losing=rows.filter(r=>r.keep<0).sort((a,b)=>a.keep-b.keep);
 const low=rows.filter(r=>r.weeksLeft!=null&&r.weekly>=1&&r.weeksLeft<1.5).sort((a,b)=>b.monthKeep-a.monthKeep);
 const kpOf=(o,k)=>(o.net-o.cost)*(+TPR.share[k]||0)/100,marg=(o,k)=>o.net?kpOf(o,k)/o.net*100:0;
 const ct=c.cartons,sg=c.singles,ctShare=ct.packs+sg.packs?ct.packs/(ct.packs+sg.packs)*100:0;
 const head=both?`Both stores added together · ${c.stores.map(s=>`${esc(aprStoreName(s.sid))} ${s.from} to ${s.to} (${s.days} days)`).join(' · ')} · each averaged to a ${APR_MONTH}-day month`
  :`${esc(aprStoreName(sid))} · ${aprPeriodText(c.chosen)} (${c.days} days) · averaged to a ${APR_MONTH}-day month`;
 const counts=both?c.stores.map(s=>`${esc(aprStoreName(s.sid))}: ${s.countDate?pwDateLabel(s.countDate):'no count yet'}`).join(' · '):c.countDate?pwDateLabel(c.countDate):'no weekly tobacco count submitted yet';
 const stCol=both?'<th>Store</th>':'';
 body.innerHTML=`<div class="row" style="gap:12px;flex-wrap:wrap">${card('Tobacco sales a month',aprMoney(c.net*m),'retail, before HST')}${card('Margin (sales − cost)',aprMoney((c.gross-(c.progTotal||0))*m),c.costedNet?aprPct((c.gross-(c.progTotal||0))/c.costedNet*100)+' of costed sales':'no costs yet')}${card('Corporate share',aprMoney(c.royalty*m),`${100-TPR.share.single}% singles · ${100-TPR.share.carton}% cartons`)}${card('Rebates',aprMoney(reb+(c.progTotal||0)*m),`${TPR.prog?.programs?.length?`${aprMoney((c.progTotal||0)*m)} head office programs (est.)`:'no program summary yet'}${both?'':` · other <label>$<input type="number" min="0" step="1" value="${TPR.rebate[sid]||''}" placeholder="0" style="width:60px" onchange="tprSetRebate('${sid}',this.value)">/wk</label>`}`)}${card('You keep',aprMoney(keepAll*m),c.costedNet?aprPct(keepAll/c.costedNet*100)+' of costed sales':'',true)}</div>

 <div class="smalltext" style="margin-top:8px">${head}${c.uNet?` · <b>${aprMoney(c.uNet*m)}/mo of sales has no cost yet</b>, so its profit isn't counted (below)`:''}. Weeks of stock from the weekly tobacco count: ${counts}.</div>
 <div class="smalltext" style="margin-top:4px">Tap a category or supplier to see every product in it.</div>
 <div class="row apr-two" style="gap:14px;margin-top:8px;align-items:flex-start;flex-wrap:wrap">
  <div class="card" style="flex:1;min-width:300px;margin:0"><div class="section-title">By category</div>${grp(c.cat,'Category','cat')}</div>
  <div class="card" style="flex:1;min-width:300px;margin:0"><div class="section-title">By supplier</div>${grp(c.sup,'Supplier','sup',{imperial:'Imperial (ExtraHub)',coremark:'Core-Mark',other:'Other',none:'Not on the tobacco list'})}</div></div>
 ${tprProgramsCard(c,both?null:sid)}
 ${ct.packs&&sg.packs?`<div class="card" style="margin-top:14px"><div class="section-title">📦 Cartons vs single packs (cigarettes)</div><div class="smalltext">${aprPct(ctShare)} of cigarette packs go out as cartons. Margin before the split: ${aprPct(ct.net?(ct.net-ct.cost)/ct.net*100:0)} on cartons, ${aprPct(sg.net?(sg.net-sg.cost)/sg.net*100:0)} on single packs. With your ${TPR.share.carton}% / ${TPR.share.single}% share you keep <b>${aprMoney0(kpOf(ct,'carton')/ct.packs)}</b> a pack on a carton and <b>${aprMoney0(kpOf(sg,'single')/sg.packs)}</b> on a single pack (${aprPct(marg(ct,'carton'))} vs ${aprPct(marg(sg,'single'))} of sales).</div></div>`:''}
 <div class="card" style="margin-top:14px"><div class="section-title">⚠️ Running low (${low.length})</div><div class="smalltext">Selling at least a pack a week with under 1½ weeks left at the last count, biggest earners first.</div>
  ${low.length?`<table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>On hand</th><th>Weeks of stock</th></tr></thead><tbody>${tprCut(sk+'|low',low,15).map(r=>prodRow(r,x=>`<td>${x.onHand}</td><td>${wk(x)}</td>`)).join('')}</tbody></table>${tprMore(sk+'|low',low.length,15)}`:'<div class="smalltext" style="margin-top:6px">Nothing counted is running low. 👍</div>'}</div>
 <div class="card" style="margin-top:14px"><div class="section-title">🏆 Best earners</div><div class="smalltext">What brings in the most for you after cost and Corporate's share.</div>
  <table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>Weeks of stock</th></tr></thead><tbody>${tprCut(sk+'|top',top,15).map(r=>prodRow(r,x=>`<td>${wk(x)}</td>`)).join('')}</tbody></table>${tprMore(sk+'|top',top.length,15)}</div>
 ${thin.length?`<div class="card" style="margin-top:14px"><div class="section-title">🔻 Sells a lot, earns little (${thin.length})</div><div class="smalltext">$100+ a month in sales keeping under half your average (${aprPct(avgM/2)} of sales).</div>
  <table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th></tr></thead><tbody>${tprCut(sk+'|thin',thin,10).map(r=>prodRow(r)).join('')}</tbody></table>${tprMore(sk+'|thin',thin.length,10)}</div>`:''}
 ${losing.length?`<div class="card" style="margin-top:14px"><div class="section-title">❗ Losing money (${losing.length})</div><div class="smalltext">Cost is more than the selling price. Check the shelf price, or the cost (a carton cost typed wrong shows up here too).</div>
  <table class="table"><thead><tr><th>Product</th><th>Packs /wk</th><th>Sales /mo</th><th>Margin</th><th>Kept /mo</th><th>Cost per carton</th></tr></thead><tbody>${tprCut(sk+'|lose',losing,10).map(r=>prodRow(r,x=>`<td>${x.costFrom?'$'+(Math.round(x.costFrom.carton*100)/100).toFixed(2)+` <span class="task-meta">${x.costFrom.from==='typed'?'typed':x.costFrom.from==='brand'?'same brand':x.costFrom.from==='catalog'?'item report':'invoice'}</span>`:''}</td>`)).join('')}</tbody></table>${tprMore(sk+'|lose',losing.length,10)}</div>`:''}
 ${c.unmatched.length?`<div class="card" style="margin-top:14px"><div class="section-title">Sales with no cost (${c.unmatched.length})</div><div class="smalltext">Till items not tied to a tobacco product, or tied to one with no cost yet. Pick the product once and it's remembered; products without a cost can get one in the list below.${both?' Open a store tab to match.':''}</div>
  <table class="table"><thead><tr><th>Item on the till</th>${stCol}<th>Category</th><th>Sales /mo</th><th>${both?'':'Product'}</th></tr></thead><tbody>${tprCut(sk+'|um',c.unmatched,15).map((u,i)=>`<tr><td>${esc(u.name)}</td>${both?`<td class="smalltext">${esc(u.store)}</td>`:''}<td class="smalltext">${esc(u.cat)}</td><td>${aprMoney(u.net*m)}</td><td>${u.product?`${esc(u.product.name)} <span class="task-meta">no cost</span>`:both?'':tprPick2(u)}</td></tr>`).join('')}</tbody></table>${tprMore(sk+'|um',c.unmatched.length,15)}</div>`:''}
 ${!both&&own?tprCostCard(sid,c):''}
 ${picker}
 <div class="smalltext" style="margin-top:10px">Sales are the report's Item Net Sales (before HST) from its tobacco departments. Cost per pack = carton cost ÷ packs per carton: the carton cost you type, else the newest Core-Mark or Imperial invoice line for the product. Margin (sales − cost) is split with Corporate: you keep ${TPR.share.single}% on singles, ${TPR.share.multi}% on multis and ${TPR.share.carton}% on cartons. Head office program rebates (from the Nicotine Program Summary) are worked out per till line and added to each product; other weekly rebates are added to the total only. Margin % on products = what you keep as a % of sales. Weeks of stock = packs at the last weekly count ÷ packs sold a week.</div>`}
const aprMoney0=v=>(v<0?'−':'')+'$'+Math.abs(v).toFixed(2);
function tprPick2(u){const st=TPR.stores[TPR.storeId];if(!st||profile.role!=='owner')return '';const size=swSizeFrom(u.clean);
 return `<select onchange="tprAssign('${esc(u.key).replace(/'/g,'')}',this.value)"><option value="">Pick product…</option>${st.products.filter(p=>p.active!==false&&(!size||!p.size||p.size===size)).map(p=>`<option value="${p.id}">${esc(p.name)}${p.size&&!/\dx(20|25)\b/.test(p.name)?' ('+p.size+'s)':''}</option>`).join('')}</select>`}
async function tprAssign(key,pid){const sid=TPR.storeId,st=TPR.stores[sid],c=tprCompute(sid),u=c.unmatched.find(x=>x.key===key),p=st.products.find(x=>x.id===pid);if(!u||!p)return;
 const k=swKey(u.clean);
 for(const o of st.products.filter(o=>o.id!==p.id&&o.aliases.includes(k))){const al=o.aliases.filter(a=>a!==k);const {error}=await client.from('smoke_products').update({aliases:al}).eq('id',o.id);if(error)return toast(error.message);o.aliases=al}
 const al=[...new Set([k,...p.aliases])];const {error}=await client.from('smoke_products').update({aliases:al}).eq('id',p.id);if(error)return toast(error.message);p.aliases=al;toast(`Matched to ${p.name}`);tprDraw()}
// Carton costs: products that sold with no cost first, then everything else the store carries.
function tprCostCard(sid,c){const st=TPR.stores[sid],sold=new Set(c.unmatched.filter(u=>u.product).map(u=>u.product.id));
 const list=st.products.filter(p=>p.active!==false).sort((a,b)=>(sold.has(b.id)-sold.has(a.id))||(a.sort-b.sort));const k=sid+'|cost',open=TPR.open[k];
 const need=list.filter(p=>!c.costs.has(p.id)).length;
 return `<div class="card" style="margin-top:14px"><div class="row between"><div class="section-title" style="margin:0">💲 Carton costs (${need} without a cost)</div><button class="btn small" onclick="tprOpen('${k}')">${open?'Hide':'Show'}</button></div>
  <div class="smalltext">Costs come from Core-Mark and Imperial invoices on the Invoices page, including ones still waiting for review. A cigarette with no invoice yet uses the same brand's carton cost until its own invoice comes in. Type a cost here for anything without one, or to use instead of the invoice.</div>
  ${open?`<table class="table sw-t"><thead><tr><th>Product</th><th>Per ctn</th><th>From invoices</th><th>Your carton cost</th></tr></thead><tbody>${list.map(p=>{const inv=c.costs.get(p.id);return `<tr class="${sold.has(p.id)?'sw-off':''}"><td>${esc(p.name)}${p.size&&!/\dx(20|25)\b/.test(p.name)?` <span class="task-meta">${p.size}s</span>`:''}</td><td>${tprPC(p)}</td>
   <td class="smalltext">${inv&&inv.from==='brand'?`$${inv.carton.toFixed(2)} · same brand as ${esc(inv.like)}`:inv&&inv.from==='catalog'?`$${inv.carton.toFixed(2)} · Retail Item Report${inv.date?' '+pwDateLabel(inv.date):''}`:inv&&inv.from!=='typed'?`$${inv.carton.toFixed(2)} · ${esc(inv.from)} ${pwDateLabel(inv.date)}`:''}</td><td><input type="number" min="0" step="0.01" class="sw-n" style="width:90px" value="${p.carton_cost??''}" onchange="tprSetCost('${sid}','${p.id}',this.value)"></td></tr>`}).join('')}</tbody></table>`:''}</div>`}
async function tprSetCost(sid,pid,v){const p=TPR.stores[sid]?.products.find(x=>x.id===pid);if(!p)return;const val=v===''?null:Math.max(0,+v);
 const {error}=await client.from('smoke_products').update({carton_cost:val}).eq('id',pid);if(error)return toast(error.message);p.carton_cost=val;tprDraw()}


/* ---------- head office Nicotine Program Summary ---------- */
async function tprLoadPrograms(force){if(TPR.prog&&!force)return TPR.prog;
 const {data,error}=await client.from('tobacco_programs').select('*').eq('province','ON').order('created_at',{ascending:false}).limit(1);
 TPR.prog=error?{programs:[],error:error.message}:(data&&data[0])||{programs:[]};return TPR.prog}
const tprProgTokens=b=>[...new Set(swTokens(b))];
// Estimated rebate on one till line from the programs running during the report: "$X on every 2 pack sold" (deals counted
// from the line's Item Reductions ÷ the per-pack discount; cartons count as packs ÷ 2 when included), "$X on every pack",
// "$X on every carton". Amounts are already after the margin split. GTA-only programs are left out.
function tprItemRebate(it,clean,carton,imp,acc){const progs=(TPR.prog?.programs||[]).filter(p=>p.retailer_amount&&!p.gta_only&&/rebate/i.test(p.type||''));if(!progs.length)return 0;
 const tk=new Set(swTokens(clean)),size=swSizeFrom(clean),rd=alcDays(imp.period_start,imp.period_end);let total=0;
 for(const [i,p] of progs.entries()){if(!p.brands.some(b=>{const bt=tprProgTokens(b);return bt.length&&bt.every(x=>tk.has(x))}))continue;
  if(p.size&&p.size!==size)continue;   // a program for one pack size only counts lines whose size is known
  const from=p.start&&p.start>imp.period_start?p.start:imp.period_start,to=p.end&&p.end<imp.period_end?p.end:imp.period_end;if(to<from)continue;
  const f=alcDays(from,to)/rd,packs=it.units*(carton||1);let r=0;
  if(p.retailer_per==='2pack'){if(carton)r=p.cartons_included?packs/2*p.retailer_amount:0;else if(p.save>0)r=Math.min(it.units,(+it.red||0)/(p.save/2))/2*p.retailer_amount}
  else if(p.retailer_per==='pack')r=(carton&&!p.cartons_included?0:packs)*p.retailer_amount;
  else if(p.retailer_per==='carton')r=carton?it.units*p.retailer_amount:0;
  r*=f;if(r>0){total+=r;if(acc){const k=p.details+'|'+p.brands.join('/');acc.set(k,(acc.get(k)||0)+r)}}}
 return total}

// Off-invoice programs lower the invoice cost by their amount per carton (or per unit for vapes). When one ends, that cost
// comes back: stock up before. Products are tied to a program by brand (and pack size when the program names one).
const tprCostProgs=(progs,today,days)=>{today=today||dateISO();const lim=aprAddDays(today,days||30);
 return (progs||[]).filter(p=>p.end&&p.end>=today&&p.end<=lim&&/off-invoice|combination/i.test(p.type||'')&&p.investment_amount>0&&!p.gta_only)};
function tprStockUp(st,soldP,perWeek,sid){const out=[];
 for(const p of tprCostProgs(TPR.prog?.programs)){const bts=p.brands.map(tprProgTokens).filter(b=>b.length);
  for(const x of st.products){if(x.active===false)continue;const tk=new Set(swTokens(x.name));if(!bts.some(b=>b.every(w=>tk.has(w))))continue;
   if(p.size&&x.size&&p.size!==x.size)continue;if(p.section==='Tobacco'&&x.kind&&x.kind!=='cigarettes')continue;if(p.section==='Vape'&&x.kind!=='vape')continue;
   const pc=tprPC(x),weekly=(soldP.get(x.id)||0)*perWeek,per=p.investment_per==='carton'?p.investment_amount:p.investment_amount*pc;
   out.push({prog:p,p:x,pc,weekly,perCarton:per,store:aprStoreName(sid),sid})}}
 return out}
function tprSetCover(v){const n=Math.round(+v);if(!(n>=1&&n<=12)||n===TPR.cover)return;TPR.cover=n;try{localStorage.setItem('storeops_tpr_cover',String(n))}catch(e){}tprDraw()}
function tprStockUpHtml(c,both){const list=(c.stockUp||[]).filter(x=>x.weekly>0);if(!list.length)return '';const k='stock',open=TPR.open[k];
 const rows=list.map(x=>{const ctn=Math.ceil(x.weekly*TPR.cover/x.pc);return {...x,ctn,save:ctn*x.perCarton}}).filter(x=>x.ctn>0).sort((a,b)=>b.save-a.save);
 const ends=[...new Set(rows.map(x=>x.prog.end))].sort(),total=rows.reduce((a,x)=>a+x.save,0),cartons=rows.reduce((a,x)=>a+x.ctn,0);
 return `<div class="notice" style="margin-top:8px">📦 <b>Costs go up ${ends.map(pwDateLabel).join(', ')}</b> when ${rows.length>1?'these off-invoice programs end':'this off-invoice program ends'} (unless the new summary renews ${rows.length>1?'them':'it'}). Stocking up <label><input type="number" min="1" max="12" value="${TPR.cover}" style="width:48px" onchange="tprSetCover(this.value)"> weeks</label> of sales before then: <b>${cartons} cartons, saving about ${aprMoney(total)}</b>.</div>
  <table class="table sw-t"><thead><tr><th>Product</th>${both?'<th>Store</th>':''}<th>Cost up</th><th>Sells /wk</th><th>Buy before ${pwDateLabel(ends[0])}</th><th>Saves</th></tr></thead><tbody>
  ${(open?rows:rows.slice(0,12)).map(x=>`<tr><td>${esc(x.p.name)}${x.p.size&&!/\dx(20|25)\b/.test(x.p.name)?` <span class="task-meta">${x.p.size}s</span>`:''}<div class="task-meta">${esc(x.prog.brands.join(' / '))}: ${esc(x.prog.details)} · ends ${pwDateLabel(x.prog.end)}</div></td>${both?`<td class="smalltext">${esc(x.store)}</td>`:''}
   <td>+$${x.perCarton.toFixed(2)}/ctn</td><td>${Math.round(x.weekly*10)/10} packs</td><td><b>${x.ctn} ctn</b></td><td>${aprMoney(x.save)}</td></tr>`).join('')}</tbody></table>
  ${rows.length>12?`<button class="btn small" onclick="tprOpen('${k}')">${open?'Show fewer':`Show all ${rows.length}`}</button>`:''}
  <div class="smalltext">Cartons = weekly sales × weeks ÷ packs per carton, on top of your normal order. Check what's already on hand from the weekly count, and that there's room and cash for it.</div>`}

function tprAlerts(progs,today,days){today=today||dateISO();const lim=aprAddDays(today,days||30);
 const live=(progs||[]).filter(p=>p.end&&p.end>=today),ending=live.filter(p=>p.end<=lim),starting=(progs||[]).filter(p=>p.start&&p.start>today&&p.start<=lim);
 const by=(arr,k)=>{const m=new Map();for(const p of arr){const d=p[k];if(!m.has(d))m.set(d,[]);m.get(d).push(p)}return [...m.entries()].sort((a,b)=>a[0].localeCompare(b[0]))};
 return {ending:by(ending,'end'),starting:by(starting,'start'),live,allEnded:(progs||[]).length>0&&!live.length}}
const tprProgLabel=p=>`${esc(p.brands.join(' / '))}: ${esc(p.details)}`;
function tprProgramsCard(c,sid){const P=TPR.prog||{programs:[]},progs=P.programs||[],a=tprAlerts(progs),k='prog',open=TPR.open[k];
 const est=[...(c.progReb||new Map()).entries()].sort((x,y)=>y[1]-x[1]),m=c.perMonth;
 const rules=a.live.filter(p=>p.price_rule&&p.section==='Tobacco');
 const dl=d=>pwDateLabel(d);
 return `<div class="card" style="margin-top:14px"><div class="row between"><div class="section-title" style="margin:0">📅 Head office tobacco programs</div>
  <label class="btn small">⬆ Upload Nicotine Program Summary<input type="file" accept=".xlsx,.xls" hidden onchange="tprUploadPrograms(this)"></label></div>
  <div class="smalltext">${progs.length?`${esc(P.title||'Program summary')} · ${esc(P.file_name||'')} · uploaded ${dl(String(P.created_at||'').slice(0,10))} · ${a.live.length} programs running`:P.error?`Couldn't load the programs: ${esc(P.error)}`:'Upload the Nicotine Program Summary from head office (the ON tab is used). StoreOps adds the program rebates to your profit and reminds you when programs end or start so you can change prices.'}</div>
  ${a.allEnded?'<div class="notice" style="margin-top:8px">⚠ Every program in this summary has ended. Upload the new Nicotine Program Summary.</div>':''}
  ${a.ending.map(([d,ps])=>`<div class="notice" style="margin-top:8px">⏰ <b>${ps.length} program${ps.length>1?'s':''} end ${dl(d)}</b> (${Math.max(0,Math.round((Date.parse(d)-Date.parse(dateISO()))/864e5))} days). Take the deals off the till and change prices for ${dl(aprAddDays(d,1))}, then upload the new summary.<div class="task-meta">${ps.slice(0,open?999:6).map(tprProgLabel).join(' · ')}${ps.length>6&&!open?' …':''}</div></div>`).join('')}
  ${tprStockUpHtml(c,!sid)}
  ${a.starting.map(([d,ps])=>`<div class="notice" style="margin-top:8px">🆕 <b>${ps.length} program${ps.length>1?'s':''} start ${dl(d)}</b>: set the prices and deals on the till for that day.<div class="task-meta">${ps.map(tprProgLabel).join(' · ')}</div></div>`).join('')}
  ${est.length?`<table class="table sw-t"><thead><tr><th>Program rebate (est.)${sid?'':' · both stores'}</th><th>A month</th></tr></thead><tbody>${est.slice(0,open?999:8).map(([n,v])=>`<tr><td>${esc(n.split('|')[1])}: ${esc(n.split('|')[0])}</td><td><b>${aprMoney(v*m)}</b></td></tr>`).join('')}</tbody></table>
   <div class="smalltext">"Buy 2" deals are counted from the till's item reductions on those brands, so other discounts on the same packs can make this a little high.</div>`:''}
  ${progs.length?`<button class="btn small" style="margin-top:6px" onclick="tprOpen('${k}')">${open?'Hide details':`Price rules and all programs (${a.live.length})`}</button>`:''}
  ${open?`${rules.length?`<div class="section-title" style="margin-top:10px">Price rules to follow</div>${rules.map(p=>`<div class="smalltext">• ${tprProgLabel(p)} <span class="task-meta">until ${dl(p.end)}</span></div>`).join('')}`:''}
   <div class="section-title" style="margin-top:10px">All running programs</div><table class="table sw-t"><thead><tr><th>Brand</th><th>Program</th><th>Type</th><th>You get</th><th>Dates</th></tr></thead><tbody>
   ${a.live.map(p=>`<tr><td>${esc(p.brands.join(' / '))}<div class="task-meta">${esc(p.section||'')}</div></td><td>${esc(p.details)}${p.gta_only?' <span class="badge">GTA only</span>':''}</td><td class="smalltext">${esc(p.type||'')}${p.investment?' · '+esc(p.investment):''}</td><td class="smalltext">${p.retailer_amount?`$${p.retailer_amount.toFixed(2)} per ${p.retailer_per==='2pack'?'2 packs':p.retailer_per}`:esc(p.comment||'')}</td><td class="smalltext">${dl(p.start)} – ${dl(p.end)}</td></tr>`).join('')}</tbody></table>`:''}</div>`}
async function tprUploadPrograms(input){const f=input.files?.[0];input.value='';if(!f)return;
 try{const wb=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:true});const name=wb.SheetNames.find(n=>/^on$/i.test(n.trim()))||wb.SheetNames.find(n=>/ontario/i.test(n));
  if(!name)throw new Error('No "ON" tab in this workbook.');
  const r=AP().parseNicotineSummary(XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,raw:true,defval:null}),name);
  if(!r.programs.length)throw new Error('No programs found on the ON tab.');
  const {error}=await client.from('tobacco_programs').insert({province:'ON',file_name:f.name,title:r.title,programs:r.programs});if(error)throw error;
  await tprLoadPrograms(true);toast(`${r.programs.length} programs loaded`);tprDraw()}
 catch(e){toast('Could not read that file: '+(e.message||e))}}

/* ---------- reminder on the owner's home screen ---------- */
async function tprDashReminder(){if(page!=='dashboard'||profile?.role!=='owner')return;const host=$('dashTodayCard');if(!host)return;
 let P;try{P=await tprLoadPrograms()}catch(e){return}const a=tprAlerts(P.programs||[],dateISO(),14);
 if(!a.ending.length&&!a.starting.length&&!a.allEnded)return;if(host.querySelector('#tprDash'))return;
 const card=host.querySelector('.card');if(!card)return;
 const parts=[...a.ending.map(([d,ps])=>`${ps.length} end ${pwDateLabel(d)}`),...a.starting.map(([d,ps])=>`${ps.length} start ${pwDateLabel(d)}`)],up=tprCostProgs(P.programs,dateISO(),14);
 const d=document.createElement('div');d.id='tprDash';
 d.innerHTML=`<div class="task" style="border-left:4px solid var(--warn,#d97706)"><div class="task-main"><b>🚬 Tobacco programs: ${a.allEnded?'all ended, upload the new summary':parts.join(' · ')}</b><div class="task-meta">${up.length?`<b>Stock up:</b> costs go up on ${esc([...new Set(up.flatMap(p=>p.brands))].slice(0,8).join(', '))} when ${up.length>1?'their programs end':'its program ends'}. `:''}Change the till prices and deals on the day, and upload the new Nicotine Program Summary.</div></div><div class="task-actions"><button class="btn small" onclick="go('tobaccoprofit')">Open</button></div></div>`;
 card.appendChild(d)}
if(typeof fillDashToday==='function'){const _tprToday=fillDashToday;fillDashToday=async function(){await _tprToday.apply(this,arguments);try{await tprDashReminder()}catch(e){}}}

if(!ownerNav.some(n=>n[0]==='tobaccoprofit')){const i=ownerNav.findIndex(n=>n[0]==='alcoholprofit');ownerNav.splice(i>=0?i+1:ownerNav.length,0,['tobaccoprofit','🚬','Tobacco Profit'])}
{const _tprRender=render;render=function(){if(page==='tobaccoprofit'){$('content').classList.remove('is-home');return renderTobaccoProfit()}return _tprRender.apply(this,arguments)}}
Object.assign(window,{tprSetCover,tprStockUp,tprCostProgs,tprUploadPrograms,tprLoadPrograms,tprAlerts,tprItemRebate,tprDashReminder,tprSetShare,tprType,TPR,renderTobaccoProfit,tprPick,tprOpen,tprToggle,tprDraw,tprCompute,tprCombine,tprAssign,tprSetCost,tprClean,tprCat,render});
