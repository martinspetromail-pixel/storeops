/* StoreOps v44zm – Weekly cigarette count (Kincardine).
   Kincardine doesn't count cigarettes daily. Once a week (Wednesday morning, after Tuesday's daily paperwork) staff photograph the
   itemized count sheets (Imperial order inventory form + the other-brands smoke count sheet) and the POS item sales
   report for the week. Claude reads them (paperwork-read: smoke_count, smoke_sales); staff check the numbers and submit.
   The owner's balance, per product:  last week's count + packs delivered (Core-Mark / Imperial invoices)
   - packs sold (POS) = expected,  and the difference to this week's count.
   Tables: migration v44zm (smoke_weekly, smoke_products). Photos go in the paperwork bucket. */
const SW={rec:null,prev:null,list:[],products:[],reading:{},showAll:false,bal:null,storeId:null,mode:null,filter:'',form:'imperial'};
const SW_DAY=3;                         // Wednesday morning, with Tuesday's paperwork
const SW_SUPPLIERS=/core[\s-]*mark|imperial/i;
// Both stores do the weekly tobacco count (same Imperial form and Core-Mark sheet). Kincardine also balances it against
// the POS weekly sales, since it doesn't count cigarettes daily; Port Elgin balances cigarettes in the daily paperwork.
const swStores=()=>stores.filter(s=>/kincardine|port\s*elgin/i.test(s.name||''));
// The weekly count is for ordering only: the till's tobacco-sales screens are photographed for the daily paperwork,
// not here. (The old sales-pictures step stays in the code, switched off.)
const swNeedsSales=sid=>false;
const swPerCarton=size=>size===25?8:size===20?10:null;
const swPacks=l=>{const pc=+l.per_carton||swPerCarton(+l.size||null);return (+l.cartons||0)*(pc||0)+(+l.packs||0)};
const swProdPC=p=>+p?.per_carton||swPerCarton(+p?.size||null)||1;
// The count is done at the start of Wednesday; a few packs sold before it are accepted as noise.
function swSizeFrom(t){t=String(t||'');const m=t.match(/(?:\dx|x\s?)(20|25)\b|\b(20|25)\s?(?:s|pk|'s|ks|k|rs|rg|r)\b|\b(20|25)$/i);return m?+(m[1]||m[2]||m[3]):null}

/* ---------- name matching: count sheet, invoices and the POS all spell products differently ---------- */
const SW_SYN=[[/\bnext\s+smooth\s+green\s+ks\s+on\s+king\b/g,'next smooth'],[/\bcan\s*clas\s*\/\s*next\b/g,'cc next'],[/\bnextxtra\b/g,'next xtra'],[/\bsm\b/g,'smooth'],[/\bsp\b/g,'special'],[/\blds\b/g,'ld standard'],[/\bnext\s*seven\b/g,'no7'],[/\bnum\s*7\b/g,'no7'],[/\bb\s*\/\s*h\b/g,'bh'],[/\bbldxtra\b/g,'bold xtra'],[/\bsmxtra\b/g,'smooth xtra'],[/\buni\b/g,'unison'],[/\bdu\s*maurier\b/g,'dumaurier'],[/\bjohn\s*player'?s?\b/g,'jps'],[/\bplayer'?s\b/g,'players'],[/\bpall\s*mall\b/g,'pallmall'],
 [/\bb\s*&\s*h\b|\bbenson\s*(&|and)\s*hedges\b/g,'bh'],[/\bcanadian\s*classics?\b|\bcnd\s*classics?\b/g,'canclassic'],[/\bnumber\s*7\b|\bno\.?\s*7\b/g,'no7'],[/\bmac\s*donald\b/g,'macdonald'],
 [/\bking\s*size\b|\bkings?\b|\bk\.s\.?\b/g,'ks'],[/\bregulars?\b|\breg\b|\brs\b/g,'rg'],[/\bxtar\b/g,'xtra'],[/\bextra\b/g,'xtra'],
 // POS screen abbreviations (e.g. "DuMa Smth 25KS", "Belm Sel 20", "JPS Stan Rc", "CanCls Org")
 [/\bduma\b/g,'dumaurier'],[/\bbelm\b/g,'belmont'],[/\bplay\b/g,'players'],[/\bpallmal\b|\bpall\s*mal\b/g,'pallmall'],[/\bcancls\b|\bcanclas\b/g,'canclassic'],[/\bmacd\b/g,'macdonald'],
 [/\bmati\b/g,'matinee'],[/\bmarl\b/g,'marlboro'],[/\bparli\b/g,'parliament'],[/\bexp\b/g,'export'],[/\bstan\b/g,'standard'],[/\bsig\b/g,'signature'],
 [/\bsmth\b|\bsmoo\b|\bsm\b/g,'smooth'],[/\bmllw\b|\bmell\b/g,'mellow'],[/\borg\b/g,'original'],[/\bmedm\b/g,'medium'],[/\bsel\b/g,'select'],[/\bfl\b/g,'full'],[/\bbld\b|\bbl\b/g,'bold'],[/\brc\b/g,'rich'],[/\bk\b/g,'ks'],[/\br\b/g,'rg']];
const SW_NOISE=new Set(['on','a','blend','gld','gold','blue','red','green','silver','gold','purple','orange','jti','rbh','itco','itl','cig','cigs','cigarettes','cigarette','ctn','carton','cartons','sngl','single','singles','pk','pack','packs','the','of','by','s']);
// v77: the same names are read thousands of times on Tobacco Stock / Profit; each name's words are worked out once.
const SW_TOK=new Map();
function swTokens(t){const k=String(t||'');let v=SW_TOK.get(k);if(!v){if(SW_TOK.size>20000)SW_TOK.clear();v=swTokensRaw(k);SW_TOK.set(k,v)}return v.slice()}
// v77: inside swMemo(fn) every swMatch answer is remembered until fn returns (nothing changes the product list meanwhile).
let SW_MEMO=null;
function swMemo(fn){if(SW_MEMO)return fn();SW_MEMO=new WeakMap();try{return fn()}finally{SW_MEMO=null}}
function swTokensRaw(t){let s=' '+String(t||'').toLowerCase().replace(/[’']/g,"'").replace(/(\d)([a-z])/g,'$1 $2')+' ';SW_SYN.forEach(([r,v])=>s=s.replace(r,' '+v+' '));
 s=s.replace(/\b\d+\s*x\s*(20|25)\b/g,' ').replace(/[^a-z0-9 ]/g,' ');
 return s.split(/\s+/).filter(w=>w&&!SW_NOISE.has(w)&&!/^\d+$/.test(w))}
const swKey=t=>swTokens(t).sort().join(' ');
function swMatch(text,code,size,list){const L=list||SW.products;
 if(SW_MEMO){let m=SW_MEMO.get(L);if(!m)SW_MEMO.set(L,m=new Map());const k=text+'\u0001'+(code||'')+'\u0001'+(size||'');if(m.has(k))return m.get(k);const r=swMatchRaw(text,code,size,L);m.set(k,r);return r}
 return swMatchRaw(text,code,size,L)}
function swMatchRaw(text,code,size,L){const key=swKey(text),c=String(code||'').trim().toLowerCase();
 const ok=p=>!size||!p.size||p.size===size;
 let hit=(c&&L.find(p=>p.aliases.includes('#'+c)))||L.find(p=>ok(p)&&p.aliases.includes(key))||L.find(p=>ok(p)&&((c&&(p.sku||'').toLowerCase()===c)||swKey(p.name)===key));
 if(hit)return hit;
 const tk=new Set(swTokens(text));if(!tk.size)return null;
 const sub=(a,b)=>{let i=0;for(const ch of b)if(ch===a[i])i++;return i===a.length};   // a's letters appear in order in b
 const near=(a,b)=>a===b||(a.length>=3&&b.length>=3&&(a.startsWith(b)||b.startsWith(a)||(a[0]===b[0]&&(sub(a,b)||sub(b,a)))));
 const scored=L.filter(ok).map(p=>{const pt=[...new Set(swTokens(p.name))];const inter=[...tk].filter(x=>pt.some(y=>near(x,y))).length;return {p,s:inter/(tk.size+pt.length-inter)}}).sort((a,b)=>b.s-a.s);
 if(scored[0]&&scored[0].s>=0.6&&(!scored[1]||scored[0].s-scored[1].s>=0.15))return scored[0].p;
 return swVapeMatch(text,L)}

/* Vuse: the till's short names ("ePod G/Tob 20mg VUSE", "GO 5K MintIce 20mg VUSE", "P/O PMint 20mg VUSE") against the
   product list's long ones ("Vuse Pod 20mg Golden Tobacco 5x2", "Vuse GO 5K 2.0 Mint Ice 20mg 6x1", "Vuse Pro One 20mg Polar Mint 1x1").
   Both are turned into line | strength | flavour and must agree on all three. Devices and unknown flavours stay unmatched. */
const SW_VAPE_FLAV=[[/bold\+?\s*rich\s*tob(acco)?/,'bold rich tobacco'],[/bold\+?\s*exotic\s*tob(acco)?/,'bold exotic tobacco'],[/bold\+?\s*polar\s*mint/,'bold polar mint'],[/\b(bold\+?|bld)\s*(spearmint|spmnt|sprmnt)/,'bold spearmint'],
 [/golden\s*tob(acco)?\s*ice|g\/?tob\s*ice|gtobice/,'golden tobacco ice'],[/rich\s*tob(acco)?\s*ice|r\/?tob\s*ice|rtobice/,'rich tobacco ice'],[/clear\s*ice\s*tob(acco)?|clr\s*ice\s*tob|clricetob/,'clear ice tobacco'],
 [/golden\s*tob(acco)?|\bg\/?tob\b/,'golden tobacco'],[/rich\s*tob(acco)?|\br\/?tob\b|\brchtob\b/,'rich tobacco'],[/smooth\s*tob(acco)?|\bs\/?tob\b|\bsmtob\b/,'smooth tobacco'],
 [/creamy\s*tob(acco)?|\bcrm\s*tob\b|\bcrmtob\b/,'creamy tobacco'],[/velvety\s*tob(acco)?|\bvlvt\s*tob\b/,'velvety tobacco'],[/exotic\s*tob(acco)?|\bexo\s*tob\b/,'exotic tobacco'],
 [/spearmint\s*ice|\bsprm?t?\s*ice\b|\bsprmice\b|\bsprmtice\b|\bspmnt\s*ice\b/,'spearmint ice'],[/\bmint\s*ice\b|\bmnt\s*ice\b|\bmntice\b|\bmintice\b/,'mint ice'],
 [/polar\s*mint|\bp\/?mi?nt\b|\bpolmnt\b|\bpmint\b/,'polar mint'],[/smooth\s*mint|\bsm\s*mnt\b|\bsmmnt\b/,'smooth mint'],[/fresh\s*peppermint|\bfr\s*ppmnt\b/,'fresh peppermint'],
 [/\bsprmint\b|\bspearmint\b/,'spearmint ice'],[/\bclear\b|\bclr\b/,'clear']];
function swVapeKey(t){const s=' '+String(t||'').toLowerCase().replace(/,\s*each\b/g,' ')+' ';
 if(!/vuse|\bepod|\bgo\s*(1k|5k|8k|8000|1000|5000)\b|vuse\s*pro|\bp\/o\b/.test(s))return null;
 if(/\bdev(ice)?\b/.test(s)&&!/\bgo\b/.test(s))return null;
 const line=/\bgo\s*(8k|8000)\b/.test(s)?'go8k':/\bgo\s*(5k|5000)\b/.test(s)?'go5k':/\bgo\s*(1k|1000)\b/.test(s)?'go1k':/pro\s*one|\bp\/o\b/.test(s)?'proone':/\bepod|vuse\s*pod\b/.test(s)?'pod':null;if(!line)return null;
 const mg=/nicotine[-\s]*free|\b0\s*mg\b/.test(s)?0:+((s.match(/(\d+)\s*mg/)||[])[1]||NaN);if(!Number.isFinite(mg))return null;
 let f=null;for(const [r,v] of SW_VAPE_FLAV)if(r.test(s)){f=v;break}if(!f)return null;
 return line+'|'+mg+'|'+f}
function swVapeMatch(text,L){const k=swVapeKey(text);if(!k)return null;const hits=L.filter(p=>(p.kind==='vape'||/vuse/i.test(p.name))&&swVapeKey(p.name)===k);
 if(!hits.length)return null;return hits.find(p=>p.active!==false)||hits[0]}

/* ---------- data ---------- */
async function swLoadProducts(storeId){const {data,error}=await client.from('smoke_products').select('*').eq('store_id',storeId).order('sort').order('name');if(error)throw error;
 SW.products=(data||[]).map(p=>({...p,aliases:p.aliases||[]}))}
async function swOpen(storeId,date){
 let {data,error}=await client.from('smoke_weekly').select('*').eq('store_id',storeId).eq('count_date',date).maybeSingle();if(error)throw error;
 const p=await client.from('smoke_weekly').select('*').eq('store_id',storeId).lt('count_date',date).neq('status','draft').order('count_date',{ascending:false}).limit(1).maybeSingle();
 SW.prev=p.data||null;
 if(!data){const ins=await client.from('smoke_weekly').insert({store_id:storeId,count_date:date,status:'draft',week_col:SW.prev?.week_col?SW.prev.week_col%5+1:null}).select('*').single();
  if(ins.error){const again=await client.from('smoke_weekly').select('*').eq('store_id',storeId).eq('count_date',date).maybeSingle();if(!again.data)throw ins.error;data=again.data}else data=ins.data}
 data.photos=data.photos||{};data.counts=data.counts||[];data.sales=data.sales||{};SW.rec=data;SW.storeId=storeId;SW.bal=null;SW.mode=null;SW.filter='';SW.ord=null;
 await swLoadProducts(storeId);await pwSignUrls([...(data.photos.count||[]),...(data.photos.sales||[])])}
async function swSave(){const r=SW.rec;if(!r)return;
 const {error}=await client.from('smoke_weekly').update({week_col:r.week_col||null,photos:r.photos,counts:r.counts,sales:r.sales,staff_note:r.staff_note||null}).eq('id',r.id);
 if(error)toast(error.message)}
let _swT=null;const swSaveSoon=()=>{clearTimeout(_swT);_swT=setTimeout(swSave,600)};
const swCanEdit=()=>SW.rec&&(isMgr()||SW.rec.status==='draft');

/* ---------- card on the Daily Paperwork page ---------- */
async function swCard(){const host=$('content');if(!host||page!=='paperwork'||PW.view!=='list')return;
 const list=isMgr()?swStores().filter(s=>selectedStoreId==='ALL'||s.id===selectedStoreId||PW.storeId===s.id):swStores().filter(s=>s.id===profile.store_id);
 if(!list.length)return;
 const ids=list.map(s=>s.id);
 const {data,error}=await client.from('smoke_weekly').select('id,store_id,count_date,status,results,submitted_name').in('store_id',ids).order('count_date',{ascending:false}).limit(12);
 if(error){console.warn('smoke weekly',error);return}
 SW.list=data||[];const today=dateISO(),tue=new Date(today+'T12:00:00').getDay()===SW_DAY;
 const el=document.createElement('div');el.className='card';el.id='swCard';el.style.marginTop='16px';
 el.innerHTML=`<div class="row between"><div><div class="section-title" style="margin:0">🚬 Weekly tobacco count</div><div class="smalltext">${list.map(s=>esc(s.name)+(pwNoDailySmokes(s.id)?' · every Wednesday morning, after the paperwork':' · once a week')).join('<br>')}<br>Type the counts, scan barcodes, or photograph the paper forms.</div></div>
  <div class="row">${list.map(s=>{const done=SW.list.find(x=>x.store_id===s.id&&x.count_date===today&&x.status!=='draft');
   return `<button class="btn ${tue&&!done?'primary':''}" onclick="swStart('${s.id}')">${done?'Open':'Start'} today's count${list.length>1?' – '+esc(s.name):''}</button>`}).join('')}</div></div>
  ${SW.list.length?SW.list.map(w=>`<div class="pw-day" onclick="swView('${w.store_id}','${w.count_date}')"><div><b>${pwDateLabel(w.count_date)}</b>${list.length>1?' · '+esc(pwStoreName(w.store_id)):''}<div class="task-meta">${w.status==='draft'?'In progress':'Submitted by '+esc(w.submitted_name||'staff')}</div></div><div>${swBadge(w)}</div></div>`).join(''):'<div class="smalltext" style="margin-top:8px">No weekly counts yet.</div>'}`;
 const first=host.querySelector('.card');if(first)first.after(el);else host.appendChild(el)}
function swBadge(w){if(w.status==='draft')return '<span class="badge warn">In progress</span>';
 const r=w.results||{};let b='';
 if(r.baseline)b='<span class="badge">First count</span>';
 else if(r.off!=null)b=r.off?`<span class="badge bad">${r.off} off · ${r.net>0?'+':''}${r.net} packs</span>`:'<span class="badge good">Balanced ✓</span>';
 else if(isMgr())b='<span class="badge warn">Not balanced yet</span>';
 return b+(w.status==='reviewed'?' <span class="badge good">Reviewed</span>':'')}
async function swStart(sid){try{await swOpen(sid,dateISO())}catch(e){return toast(e.message||String(e))}PW.view='smokeweek';renderPaperwork()}
async function swView(sid,date){try{await swOpen(sid,date)}catch(e){return toast(e.message||String(e))}PW.view='smokeweek';renderPaperwork()}
function swBack(){clearTimeout(_swT);swSave();SW.rec=null;PW.view='list';renderPaperwork()}

/* ---------- the count screen ---------- */
function swMethod(){const r=SW.rec;return SW.mode||r.photos.method||((r.photos.count||[]).length?'photo':'type')}
function swSetMode(m){SW.mode=m;if(swCanEdit()){SW.rec.photos.method=m;swSaveSoon()}swDraw()}
const swActive=()=>SW.products.filter(p=>p.active!==false).sort((a,b)=>(a.sort-b.sort)||a.name.localeCompare(b.name));
const swLineOf=pid=>SW.rec.counts.find(l=>l.pid===pid);
const swCounted=l=>!!l&&(l.cartons!=null&&l.cartons!==''||l.packs!=null&&l.packs!=='');
const swProdLabel=p=>`${esc(p.name)}${p.size&&!/\dx(20|25)\b/.test(p.name)?` <span class="task-meta">${p.size}s</span>`:''}`;
function swUncounted(){if(swMethod()==='photo')return [];return swActive().filter(p=>!swCounted(swLineOf(p.id)))}
function swDraw(){const r=SW.rec,c=$('content'),ed=swCanEdit(),mgr=isMgr(),method=swMethod(),sales=swNeedsSales(r.store_id);
 const wk=r.week_col,sl=r.sales||{},lines=sl.lines||[];
 const shots=g=>`<div class="pw-shots">${(r.photos[g]||[]).map(p=>`<div class="pw-shot">${PW.urls[p]?`<img src="${PW.urls[p]}" onclick="pwBig('${p}')" alt="">`:''}${ed?`<button onclick="swRemovePhoto('${g}','${p}')">✕</button>`:''}</div>`).join('')}</div>`;
 const addBtn=(g,max)=>ed?`<label class="btn small">📷 Add photos<input type="file" accept="image/*" multiple hidden onchange="swAddPhotos('${g}',this,${max})"></label>`:'';
 const reading=g=>SW.reading[g]?`<span class="smalltext">⏳ ${SW.reading[g]}</span>`:'';
 const num=(v,on)=>ed?`<input type="number" inputmode="numeric" min="0" class="sw-n" value="${v??''}" onchange="${on}">`:esc(v??'');
 // Lines the product list doesn't cover: read from photos, or added by hand.
 const loose=method==='photo'?r.counts.map((l,i)=>[l,i]):r.counts.map((l,i)=>[l,i]).filter(([l])=>!l.pid);
 const table=rows=>rows.length?`<table class="table sw-t"><thead><tr><th>Product</th><th>Size</th><th>Cartons</th><th>Packs</th><th>Total packs</th>${ed?'<th></th>':''}</tr></thead><tbody>
   ${rows.map(([l,i])=>`<tr><td>${ed&&!l.pid?`<input class="sw-name" value="${esc(l.name)}" onchange="swSetCount(${i},'name',this.value)">`:esc(l.name)}${l.sku?`<div class="task-meta">SKU ${esc(l.sku)}</div>`:''}</td>
    <td>${l.per_carton&&!l.size?`<span class="task-meta">${l.per_carton}/ctn</span>`:ed&&!l.pid?`<select onchange="swSetCount(${i},'size',this.value)"><option value="">?</option><option ${l.size==25?'selected':''}>25</option><option ${l.size==20?'selected':''}>20</option></select>`:esc(l.size||'?')}</td>
    <td>${num(l.cartons,`swSetCount(${i},'cartons',this.value)`)}</td><td>${num(l.packs,`swSetCount(${i},'packs',this.value)`)}</td><td><b>${l.size||l.per_carton?swPacks(l):'—'}</b></td>${ed?`<td><button class="btn small" onclick="swDelCount(${i})">✕</button></td>`:''}</tr>`).join('')}
   </tbody>${method==='photo'?`<tfoot><tr><td colspan="4"><b>${r.counts.length} products</b></td><td><b>${r.counts.reduce((a,l)=>a+swPacks(l),0)}</b></td>${ed?'<td></td>':''}</tr></tfoot>`:''}</table>`:'';
 const tabs=`<div class="row sw-modes" style="gap:6px;margin:8px 0">${[['type','✍️ Type counts'],['scan','📷 Scan barcodes'],['photo','🖼 Photos of the sheets']].map(([k,l])=>`<button class="btn small ${method===k?'primary':''}" onclick="swSetMode('${k}')">${l}</button>`).join('')}</div>`;
 const unc=swUncounted();
 let step1;
 if(method==='photo')step1=`<div class="smalltext">Count at the start of the day. Write the counts in the week's columns, then photograph every page of both sheets (the Imperial form and the Core-Mark sheet), flat and in focus.</div>
  <div class="toolbar" style="margin-top:8px"><label>Week column used on the sheets <select id="swWeek" ${ed?'':'disabled'} onchange="swSetWeek(this.value)"><option value="">Pick…</option>${[1,2,3,4,5].map(n=>`<option ${wk===n?'selected':''}>${n}</option>`).join('')}</select></label>${addBtn('count',12)} ${reading('count')}
   ${ed&&(r.photos.count||[]).length&&wk?`<button class="btn small" onclick="swReadCounts(true)">↻ Read again</button>`:''}</div>
  ${shots('count')}
  ${r.counts.length?table(loose):'<div class="smalltext">The products and counts appear here once the photos are read.</div>'}
  ${ed?'<button class="btn small" style="margin-top:6px" onclick="swAddCount()">+ Product row</button>':''}
  ${(r.photos.count_unclear||[]).length?`<div class="notice" style="margin-top:8px">Check: ${esc(r.photos.count_unclear.join(' · '))}</div>`:''}`;
 else step1=`<div class="smalltext">${method==='scan'?'Scan a pack or carton, then type how many cartons and loose packs of it there are. A barcode StoreOps doesn\'t know yet: pick the product once and it is remembered.':'Type the cartons and loose packs for each product, in the same order as the paper forms. Type 0 when there are none.'}</div>
  ${method==='scan'&&ed?`<div class="toolbar" style="margin-top:8px"><button class="btn primary" onclick="swScan()">📷 Scan item</button></div>`:''}
  <div class="toolbar" style="margin-top:8px"><input id="swFilter" class="sw-filter" placeholder="Find a product" value="${esc(SW.filter)}" oninput="SW.filter=this.value;swDrawList()"> <span class="smalltext" id="swProgress">${swProgressTxt()}</span>
   ${ed&&unc.length&&unc.length<swActive().length?`<button class="btn small" onclick="swFillZero()">Fill the ${unc.length} not counted with 0</button>`:''}</div>
  <div id="swList">${swListHtml()}</div>
  ${loose.length?`<div class="section-title" style="margin-top:12px">Other items</div>${table(loose)}`:''}
  ${ed?'<button class="btn small" style="margin-top:6px" onclick="swAddCount()">+ Item not on the list</button>':''}`;
 c.innerHTML=`<div class="page-title"><div><h1>🚬 Weekly tobacco count</h1><div class="muted">${esc(pwStoreName(r.store_id))} · ${pwDateLabel(r.count_date)} · ${r.status==='draft'?'In progress':'Submitted by '+esc(r.submitted_name||'staff')} ${swBadge(r)}</div></div><button class="btn small" onclick="swBack()">‹ Back</button></div>
 ${mgr&&r.status!=='draft'&&sales?'<div id="swBalance" class="card" style="margin-bottom:16px">Working out the balance…</div>':''}
 ${mgr&&r.counts.some(swCounted)?`<div id="swForms" class="card" style="margin-bottom:16px">${swFormsHtml()}</div>`:''}
 <div class="card"><div class="section-title">1 · Count</div>${ed?tabs:''}${step1}</div>
 ${sales?`<div class="card" style="margin-top:16px"><div class="section-title">2 · Weekly cigarette sales (POS)</div>
  <div class="smalltext">On the POS, run the weekly item sales report from last Wednesday to yesterday (Tuesday). Take the pictures in this order:</div>
  ${swSalesGuide(ed)}
  <div class="toolbar" style="margin-top:8px">${addBtn('sales',10).replace('📷 Add photos','📷 Take / add picture')} ${reading('sales')}${ed&&(r.photos.sales||[]).length?`<button class="btn small" onclick="swReadSales(true)">↻ Read again</button>`:''}</div>
  ${shots('sales')}
  ${lines.length?`<table class="table sw-t"><thead><tr><th>Item</th><th>Sold</th><th>Cartons?</th>${ed?'<th></th>':''}</tr></thead><tbody>
   ${lines.map((l,i)=>`<tr><td>${esc(l.name)} <span class="task-meta">${esc(l.code||'')}</span></td><td>${num(l.qty,`swSetSale(${i},'qty',this.value)`)}</td>
    <td>${ed?`<input type="checkbox" ${l.carton?'checked':''} onchange="swSetSale(${i},'carton',this.checked)">`:l.carton?'Cartons':'Packs'}</td>${ed?`<td><button class="btn small" onclick="swDelSale(${i})">✕</button></td>`:''}</tr>`).join('')}</tbody></table>`:''}
  ${(sl.unclear||[]).length?`<div class="notice" style="margin-top:8px">Check: ${esc(sl.unclear.join(' · '))}</div>`:''}</div>`:''}
 <div class="card" style="margin-top:16px"><label class="pw-f" style="display:block"><span>Note for the owner (optional)</span><textarea class="pw-note" rows="2" ${ed?'':'disabled'} oninput="SW.rec.staff_note=this.value;swSaveSoon()">${esc(r.staff_note||'')}</textarea></label>
  ${r.status==='draft'?`<div class="pw-nav"><span class="smalltext" id="swMissingTxt">${swMissingText()}</span><button id="swSubmit" class="btn primary" onclick="swSubmit()" ${swMissing().length?'disabled':''}>Submit count</button></div>`:''}
  ${mgr&&r.status!=='draft'?`<textarea class="pw-note" id="swOwnerNote" rows="2" placeholder="Owner note (optional)" style="margin-top:10px">${esc(r.owner_note||'')}</textarea>
   <div class="toolbar" style="margin-top:8px">${r.status!=='reviewed'?'<button class="btn primary" onclick="swReview(\'reviewed\')">Mark reviewed</button>':''}<button class="btn" onclick="swReview('draft')">Send back to staff</button>${profile.role==='owner'?'<button class="btn danger" onclick="swDelete()">Delete</button>':''}</div>`:''}</div>`;
 if(mgr&&r.status!=='draft'&&sales)swBalance()}
function swProgressTxt(){const all=swActive(),n=all.length-swUncounted().length;return `${n} of ${all.length} counted`}
// The product list in paper-form order: Imperial form page by page, then the Core-Mark sheet.
function swListHtml(){const ed=swCanEdit(),q=swKey(SW.filter||''),all=swActive();
 const shown=q?all.filter(p=>{const k=swKey(p.name);return q.split(' ').every(w=>k.includes(w))||(p.sku||'').includes(SW.filter.trim())}):all;
 if(!all.length)return '<div class="smalltext">No products for this store yet.</div>';
 if(!shown.length)return '<div class="smalltext">Nothing matches.</div>';
 let out='',head='';
 for(const p of shown){const h=p.supplier==='imperial'?`Imperial form${p.form_page?' · page '+p.form_page:''}`:p.supplier==='coremark'?'Core-Mark sheet':'Other';
  if(h!==head){out+=`${head?'</tbody></table>':''}<div class="sw-grp">${h}</div><table class="table sw-t sw-list"><thead><tr><th>Product</th><th title="Cartons">CAR</th><th title="Loose packs">PCK</th><th>Total</th></tr></thead><tbody>`;head=h}
  const l=swLineOf(p.id),v=k=>l?.[k]??'';
  const inp=k=>ed?`<input type="number" inputmode="numeric" min="0" class="sw-n" data-pid="${p.id}" data-k="${k}" value="${v(k)}" onchange="swTypeSet('${p.id}','${k}',this.value)">`:esc(v(k));
  out+=`<tr id="swr-${p.id}" class="${swCounted(l)?'sw-done':''}"><td>${swProdLabel(p)}${p.sku?`<div class="task-meta">SKU ${esc(p.sku)} · ${swProdPC(p)} per carton</div>`:`<div class="task-meta">${swProdPC(p)} per carton</div>`}</td><td>${inp('cartons')}</td><td>${inp('packs')}</td><td class="sw-tot"><b>${swCounted(l)?swPacks(l):''}</b></td></tr>`}
 return out+'</tbody></table>'}
function swDrawList(){const el=$('swList');if(el)el.innerHTML=swListHtml()}
function swEnsureLine(p){let l=swLineOf(p.id);if(!l){l={pid:p.id,name:p.name,sku:p.sku||null,size:p.size||null,per_carton:swProdPC(p),cartons:null,packs:null};SW.rec.counts.push(l)}return l}
function swAfterTyping(pid){const l=swLineOf(pid),row=$('swr-'+pid);
 if(row){row.classList.toggle('sw-done',swCounted(l));const t=row.querySelector('.sw-tot');if(t)t.innerHTML=swCounted(l)?`<b>${swPacks(l)}</b>`:''}
 const pr=$('swProgress');if(pr)pr.textContent=swProgressTxt();
 const m=swMissing(),mt=$('swMissingTxt'),sb=$('swSubmit');if(mt)mt.textContent=swMissingText();if(sb)sb.disabled=!!m.length}
function swTypeSet(pid,k,v){const p=SW.products.find(x=>x.id===pid);if(!p)return;const l=swEnsureLine(p);
 l[k]=v===''?null:Math.max(0,Math.round(+v));
 // One box filled means the other is 0.
 if(l[k]!=null){const o=k==='cartons'?'packs':'cartons';if(l[o]==null)l[o]=0;const inp=document.querySelector(`input[data-pid="${pid}"][data-k="${o}"]`);if(inp&&inp.value==='')inp.value='0'}
 if(l.cartons==null&&l.packs==null)SW.rec.counts=SW.rec.counts.filter(x=>x!==l);
 swSaveSoon();swAfterTyping(pid)}
function swFillZero(){const unc=swUncounted();if(!unc.length)return;if(!confirm(`Set ${unc.length} product${unc.length>1?'s':''} not counted yet to 0? Only do this when there are none of them in the store.`))return;
 for(const p of unc){const l=swEnsureLine(p);l.cartons=0;l.packs=0}swSave();swDraw()}

/* ---------- scanning ---------- */
const swDigits=c=>String(c||'').replace(/\D/g,'').replace(/^0+/,'');
function swFindCode(code){const d=swDigits(code);if(!d)return null;
 for(const p of SW.products){if((p.carton_upcs||[]).some(x=>swDigits(x)===d))return {p,carton:true};if((p.pack_upcs||[]).some(x=>swDigits(x)===d))return {p,carton:false}}return null}
function swScan(){if(typeof alcStartScan!=='function')return toast('Scanner not available here');alcStartScan('count',swScanned)}
function swScanned(code){const raw=String(code||'').trim(),d=raw.replace(/\D/g,'');
 if(d.length>=6&&d.length===raw.replace(/\s/g,'').length){let hit=swFindCode(d);const full=typeof upcEtoA==='function'?upcEtoA(d):d;if(!hit&&full!==d)hit=swFindCode(full);if(hit)return swCountModal(hit.p.id,hit.carton);return swLearnModal(full,'')}
 return swLearnModal(null,raw)}
function swLearnModal(code,q){SW.learn={code,carton:false};
 modal(`<h2>${code?'New barcode':'Find product'}</h2>${code?`<div class="smalltext">Barcode <b>${esc(code)}</b> isn't on StoreOps' list yet. Pick the product it's on; it's remembered for next time.</div>
  <div class="row" style="gap:12px;margin:8px 0"><label><input type="radio" name="swLc" checked onchange="SW.learn.carton=false"> It's a pack</label><label><input type="radio" name="swLc" onchange="SW.learn.carton=true"> It's a carton</label></div>`:''}
  <div class="field"><input id="swLearnQ" placeholder="Type part of the name, e.g. dumaurier smooth ks 25" value="${esc(q||'')}" oninput="swLearnList()"></div>
  <div id="swLearnList" class="sw-learn"></div>
  <div class="modal-actions"><button class="btn" onclick="swScan()">Scan again</button><button class="btn" onclick="closeModal()">Close</button></div>`);
 swLearnList();setTimeout(()=>$('swLearnQ')?.focus(),50)}
function swLearnList(){const el=$('swLearnList');if(!el)return;const q=swKey($('swLearnQ')?.value||'');
 const hits=swActive().filter(p=>!q||q.split(' ').every(w=>swKey(p.name).includes(w)||(p.sku||'').includes(w))).slice(0,30);
 el.innerHTML=hits.map(p=>`<button class="btn" style="display:block;width:100%;text-align:left;margin:4px 0" onclick="swLearnPick('${p.id}')">${swProdLabel(p)}<div class="smalltext">${p.supplier==='imperial'?'Imperial':p.supplier==='coremark'?'Core-Mark':''}${p.sku?' · SKU '+esc(p.sku):''}</div></button>`).join('')||'<div class="smalltext">No product matches. Use “+ Item not on the list” on the count instead.</div>'}
async function swLearnPick(pid){const L=SW.learn||{};const p=SW.products.find(x=>x.id===pid);if(!p)return;
 if(L.code){const {error}=await client.rpc('storeops_smoke_learn_barcode',{p_product:pid,p_code:L.code,p_carton:!!L.carton});if(error)return toast(error.message);
  for(const o of SW.products){o.pack_upcs=(o.pack_upcs||[]).filter(x=>x!==L.code);o.carton_upcs=(o.carton_upcs||[]).filter(x=>x!==L.code)}
  (L.carton?(p.carton_upcs=p.carton_upcs||[]):(p.pack_upcs=p.pack_upcs||[])).push(L.code)}
 swCountModal(pid,!!L.carton)}
function swCountModal(pid,carton){const p=SW.products.find(x=>x.id===pid);if(!p)return;const l=swLineOf(pid),pc=swProdPC(p);
 modal(`<h2>${carton?'📦 Carton':'Pack'}</h2><b>${swProdLabel(p)}</b><div class="smalltext">${pc} packs per carton${p.sku?' · SKU '+esc(p.sku):''}</div>
  <div class="smalltext" style="margin-top:6px">${swCounted(l)?`Counted so far: <b>${+l.cartons||0} carton${+l.cartons===1?'':'s'}, ${+l.packs||0} pack${+l.packs===1?'':'s'}</b> (${swPacks(l)} packs). What you type now is added.`:'Not counted yet. Count every one in the store: shelf, drawer and back room.'}</div>
  <div class="row" style="gap:10px;margin-top:10px"><div class="field" style="flex:1"><label>Cartons</label><input id="swcC" type="number" inputmode="numeric" min="0" value=""></div><div class="field" style="flex:1"><label>Loose packs</label><input id="swcP" type="number" inputmode="numeric" min="0" value=""></div></div>
  ${swCounted(l)?`<label class="smalltext"><input type="checkbox" id="swcReplace"> Replace what's counted instead of adding</label>`:''}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn" onclick="swCountSave('${pid}',false)">Save</button><button class="btn primary" id="swcNext" onclick="swCountSave('${pid}',true)">Save &amp; scan next</button></div>`);
 setTimeout(()=>{const f=$(carton?'swcC':'swcP');f?.focus()},60)}
function swCountSave(pid,next){const p=SW.products.find(x=>x.id===pid);if(!p)return;
 const c=$('swcC').value,k=$('swcP').value;if(c===''&&k==='')return toast('Type how many cartons or packs (0 if none).');
 const l=swEnsureLine(p),rep=$('swcReplace')?.checked||!swCounted(l);
 const nc=Math.max(0,Math.round(+c||0)),np=Math.max(0,Math.round(+k||0));
 if(rep){l.cartons=nc;l.packs=np}else{l.cartons=(+l.cartons||0)+nc;l.packs=(+l.packs||0)+np}
 swSave();toast(`${p.name}: ${swPacks(l)} packs`);swDraw();if(next)swScan();else closeModal()}

/* ---------- owner: weekly use, ideal inventory and suggested order ---------- */
const swLineProd=l=>(l.pid&&SW.products.find(p=>p.id===l.pid))||swMatch(l.name,l.sku,l.size);
const SW_COVER=1.5;   // with no Ideal set, order up to 1.5 weeks of use (one week plus a cushion until the next delivery)
// Packs per product from invoice lines (cartons of 8 or 10, single packs, else the product's carton size).
function swInvoicePacks(items){const m=new Map();
 for(const it of items){const text=it.description||'',size=(swSizeFrom(text)||swSizeFrom(it.pack_size||''));const p=swMatch(text,it.product_code,size);if(!p)continue;
  const q=+it.quantity_cases||0,u=+it.units_per_case||0;m.set(p.id,(m.get(p.id)||0)+(u===8||u===10?q*u:u===1?q:q*swProdPC(p)))}
 return m}
// Live on hand: on the store's newest finished count, Core-Mark / Imperial invoices dated on or after the count day are stock
// received after the count, so they are added to the on-hand numbers (sales since the count aren't known until the next count).
async function swReceivedSince(r){if(r.status==='draft')return {};
 const nx=await client.from('smoke_weekly').select('id').eq('store_id',r.store_id).gt('count_date',r.count_date).neq('status','draft').limit(1);
 if(nx.error)throw nx.error;if((nx.data||[]).length)return {};
 const {invs,items}=await swDeliveries(r.count_date,'9999-12-31');
 return {since:swInvoicePacks(items),sinceInvs:invs.map(i=>i.supplier+' '+pwDateLabel(i.invoice_date))}}
// Weekly use per product = (last count + delivered − this count) ÷ weeks between the counts.
async function swLoadOrder(){const r=SW.rec,key=r.id+'|'+r.count_date;if(SW.ord?.key===key)return;SW.ord={key,loading:true,use:new Map()};
 try{const since=await swReceivedSince(r);if(!SW.prev||SW.prev.count_date>=r.count_date){SW.ord={key,use:new Map(),none:true,...since};return}
  const {invs,items}=await swDeliveries(SW.prev.count_date,r.count_date),inn=swInvoicePacks(items),last=new Map(),now=new Map();
  for(const l of SW.prev.counts||[]){if(!swCounted(l))continue;const p=swLineProd(l);if(p)last.set(p.id,(last.get(p.id)||0)+swPacks(l))}
  for(const l of r.counts){if(!swCounted(l))continue;const p=swLineProd(l);if(p)now.set(p.id,(now.get(p.id)||0)+swPacks(l))}
  const weeks=Math.max(1,Math.round((Date.parse(r.count_date)-Date.parse(SW.prev.count_date))/864e5))/7,use=new Map();
  for(const [pid,n] of now){if(!last.has(pid))continue;use.set(pid,Math.max(0,(last.get(pid)+(inn.get(pid)||0)-n)/weeks))}
  SW.ord={key,use,weeks,invN:invs.length,from:SW.prev.count_date,...since}}
 catch(e){SW.ord={key,use:new Map(),err:e.message||String(e)}}
 finally{const el=$('swForms');if(el&&SW.rec===r)el.innerHTML=swFormsHtml()}}
function swOrderFor(p,tot){const pc=swProdPC(p),use=SW.ord?.use?.get(p.id);
 const target=p.ideal_cartons!=null&&p.ideal_cartons!==''?+p.ideal_cartons*pc:use!=null?Math.ceil(use*SW_COVER):null;
 return {use,target,auto:!(p.ideal_cartons!=null&&p.ideal_cartons!==''),qty:target==null||tot==null?null:Math.max(0,Math.ceil((target-tot)/pc))}}
async function swSetIdeal(pid,v){const p=SW.products.find(x=>x.id===pid);if(!p)return;const val=v===''?null:Math.max(0,+v);
 const {error}=await client.from('smoke_products').update({ideal_cartons:val}).eq('id',pid);if(error)return toast(error.message);
 p.ideal_cartons=val;const el=$('swForms');if(el)el.innerHTML=swFormsHtml()}
async function swUseSuggested(){const f=SW.form,rows=swFormRows(f).filter(x=>x.ord.auto&&x.ord.use!=null);if(!rows.length)return toast('No weekly use worked out yet.');
 if(!confirm(`Save an Ideal for ${rows.length} product${rows.length>1?'s':''} from their weekly use (about ${SW_COVER} weeks' worth, in whole cartons)? You can change any of them after.`))return;
 for(const x of rows){const pc=swProdPC(x.p),v=Math.max(1,Math.ceil(x.ord.use*SW_COVER/pc));const {error}=await client.from('smoke_products').update({ideal_cartons:v}).eq('id',x.p.id);if(error)return toast(error.message);x.p.ideal_cartons=v}
 toast('Ideals saved');$('swForms').innerHTML=swFormsHtml()}

/* ---------- owner: the store's tobacco product list ---------- */
function swProductsModal(){if(profile.role!=='owner')return;const list=SW.products.slice().sort((a,b)=>((a.supplier==='imperial'?0:1)-(b.supplier==='imperial'?0:1))||(a.sort-b.sort)||a.name.localeCompare(b.name));
 const sup=p=>p.supplier==='imperial'?'Imperial':p.supplier==='coremark'?'Core-Mark':'Other';
 modal(`<h2>Tobacco products · ${esc(pwStoreName(SW.rec.store_id))}</h2><div class="smalltext">Untick what the store doesn't carry; it leaves the count but stays here to turn back on. Ideal = cartons you want on hand after the order arrives.</div>
  <div class="field" style="margin-top:8px"><input id="swPmQ" placeholder="Find a product" oninput="swPmFilter(this.value)"></div>
  <div class="sw-pm"><table class="table sw-t sw-pmt"><thead><tr><th>Carry</th><th>Product</th><th>Per ctn</th><th>Ideal</th><th>Barcodes</th></tr></thead><tbody>
  ${list.map(p=>{const n=(p.pack_upcs||[]).length+(p.carton_upcs||[]).length;return `<tr data-q="${esc(swKey(p.name)+' '+(p.sku||''))}"><td><input type="checkbox" ${p.active!==false?'checked':''} onchange="swPmSet('${p.id}','active',this.checked)"></td>
   <td>${esc(p.name)}${p.size&&!/\dx(20|25)\b/.test(p.name)?` <span class="task-meta">${p.size}s</span>`:''}<div class="task-meta">${sup(p)}${p.sku?' · SKU '+esc(p.sku):''}${p.form_page?' · page '+p.form_page:''}</div></td>
   <td><input type="number" min="1" class="sw-n" value="${swProdPC(p)}" onchange="swPmSet('${p.id}','per_carton',this.value)"></td>
   <td><input type="number" min="0" step="1" class="sw-n" value="${p.ideal_cartons??''}" onchange="swPmSet('${p.id}','ideal_cartons',this.value)"></td>
   <td>${n?`${n} <button class="btn small" onclick="swPmSet('${p.id}','barcodes',null)">Clear</button>`:''}</td></tr>`}).join('')}</tbody></table></div>
  <details style="margin-top:10px"><summary><b>+ Add a product</b></summary><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
   <select id="swPaSup"><option value="imperial">Imperial (ExtraHub)</option><option value="coremark">Core-Mark</option><option value="other">Other</option></select>
   <input id="swPaName" placeholder="Name as on the form" style="flex:2;min-width:180px"><input id="swPaSku" placeholder="SKU (Imperial)" style="width:120px">
   <select id="swPaSize" onchange="$('swPaPc').value=this.value==='25'?8:this.value==='20'?10:$('swPaPc').value"><option value="">Not cigarettes</option><option value="25">25s</option><option value="20">20s</option></select>
   <label class="smalltext">Per carton <input id="swPaPc" type="number" min="1" value="8" style="width:60px"></label><button class="btn primary" onclick="swPmAdd()">Add</button></div></details>
  <div class="modal-actions"><button class="btn primary" onclick="closeModal();swDraw()">Done</button></div>`)}
function swPmFilter(q){const k=swKey(q||'');document.querySelectorAll('.sw-pmt tbody tr').forEach(tr=>{tr.style.display=!k||k.split(' ').every(w=>tr.dataset.q.includes(w))?'':'none'})}
async function swPmSet(pid,k,v){const p=SW.products.find(x=>x.id===pid);if(!p)return;let upd;
 if(k==='active')upd={active:!!v};else if(k==='per_carton'){const n=Math.round(+v);if(!(n>=1))return toast('Packs per carton must be 1 or more');upd={per_carton:n}}
 else if(k==='ideal_cartons')upd={ideal_cartons:v===''?null:Math.max(0,+v)};else if(k==='barcodes')upd={pack_upcs:[],carton_upcs:[]};else return;
 const {error}=await client.from('smoke_products').update(upd).eq('id',pid);if(error)return toast(error.message);Object.assign(p,upd);
 if(k==='barcodes'){toast('Barcodes cleared');swProductsModal()}}
async function swPmAdd(){const name=($('swPaName').value||'').trim(),sup=$('swPaSup').value,sku=($('swPaSku').value||'').trim()||null,size=+$('swPaSize').value||null,pc=Math.round(+$('swPaPc').value);
 if(!name)return toast('Type the product name');if(!(pc>=1))return toast('Packs per carton must be 1 or more');
 if(sku&&SW.products.some(p=>p.sku===sku))return toast('That SKU is already on the list');
 const sort=Math.max(0,...SW.products.filter(p=>p.supplier===sup).map(p=>+p.sort||0))+1;
 const {data,error}=await client.from('smoke_products').insert({store_id:SW.rec.store_id,name,supplier:sup,sku,size,per_carton:pc,kind:size?'cigarettes':'other',sort:sup==='coremark'?Math.max(sort,1000):sort,aliases:[swKey(name)]}).select('*').single();
 if(error)return toast(error.message);SW.products.push({...data,aliases:data.aliases||[]});toast('Added: '+name);swProductsModal()}

/* ---------- owner: the counts laid out for ExtraHub (Imperial) and the Core-Mark website ---------- */
function swFormRows(sup){const r=SW.rec;
 const byPid=new Map();for(const l of r.counts){const p=(l.pid&&SW.products.find(x=>x.id===l.pid))||swMatch(l.name,l.sku,l.size);if(!p||!swCounted(l))continue;
  const x=byPid.get(p.id)||{cartons:0,packs:0};x.cartons+=+l.cartons||0;x.packs+=+l.packs||0;byPid.set(p.id,x)}
 return swActive().filter(p=>sup==='imperial'?p.supplier==='imperial':p.supplier!=='imperial').map(p=>{const x=byPid.get(p.id);
  // Loose packs past a full carton are shown as cartons, like on the paper form.
  // On hand = counted + received since the count (newest count only); shown as cartons + loose packs like the paper form.
  const pc=swProdPC(p),counted=x?(+x.cartons||0)*pc+(+x.packs||0):null,got=SW.ord?.since?.get(p.id)||0;
  const tot=counted==null?(got||null):counted+got;let car=null,pk=null;
  if(tot!=null){if(pc>1){car=Math.floor(tot/pc);pk=tot%pc}else{car=+x?.cartons||0;pk=(+x?.packs||0)+got}}
  return {p,car,pk,tot,counted,got,ord:swOrderFor(p,tot)}})}
function swFormsHtml(){const f=SW.form,rows=swFormRows(f),missing=rows.filter(x=>x.counted==null).length,own=profile.role==='owner',o=SW.ord||{};
 if(!o.key||o.key!==SW.rec.id+'|'+SW.rec.count_date)setTimeout(swLoadOrder,0);
 const order=rows.filter(x=>x.ord.qty>0),autoN=rows.filter(x=>x.ord.auto&&x.ord.use!=null).length;
 const fmtUse=u=>u==null?'':(Math.round(u*10)/10);
 return `<div class="row between"><div class="section-title" style="margin:0">📋 ${f==='imperial'?'ExtraHub (Imperial)':'Core-Mark'}: counts and order</div>
  <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn small ${f==='imperial'?'primary':''}" onclick="SW.form='imperial';$('swForms').innerHTML=swFormsHtml()">ExtraHub</button><button class="btn small ${f==='coremark'?'primary':''}" onclick="SW.form='coremark';$('swForms').innerHTML=swFormsHtml()">Core-Mark</button>
  <button class="btn small" onclick="swFormCopy()">Copy</button><button class="btn small" onclick="swFormCsv()">⬇ CSV</button>${own?'<button class="btn small" onclick="swProductsModal()">Products</button>':''}</div></div>
  <div class="smalltext">${f==='imperial'?'Same order as the ExtraHub order page and the paper form. Type CAR and PCK into the Inventory on Hand boxes and the order into QTY.':'Same order as the Core-Mark sheet. Use the on-hand numbers and the order column when you order on the Core-Mark website.'}${missing?` · <b>${missing} not counted</b>`:''}</div>
  <div class="smalltext" style="margin-top:4px">${o.loading?'⏳ Working out weekly use…':o.err?`Couldn't work out weekly use: ${esc(o.err)}`:o.none?'Weekly use shows from the second count on.':`Used / wk = last count (${pwDateLabel(o.from)}) + ${o.invN} Core-Mark / Imperial invoice${o.invN===1?'':'s'} − this count. `}
   ${o.sinceInvs?.length?`<b>On hand = this count + ${o.sinceInvs.length} invoice${o.sinceInvs.length===1?'':'s'} received since (${esc(o.sinceInvs.join(', '))}).</b> `:''}Order (QTY, cartons) = Ideal − on hand${autoN?`; where no Ideal is set, ${SW_COVER} weeks of use (shown in grey)`:''}.${order.length?` <b>${order.length} to order, ${order.reduce((a,x)=>a+x.ord.qty,0)} cartons.</b>`:''}
   ${own&&autoN?` <button class="btn small" onclick="swUseSuggested()">Save weekly-use Ideals for ${autoN}</button>`:''}</div>
  <div class="table-wrap"><table class="table sw-t"><thead><tr>${f==='imperial'?'<th>Page</th><th>SKU</th>':''}<th>Product</th>${f==='coremark'?'<th>Size</th>':''}<th>CAR</th><th>PCK</th><th>Packs</th>${o.since?.size?'<th>Received since</th>':''}<th>Used / wk</th><th>Ideal</th><th>Order (QTY)</th></tr></thead><tbody>
  ${rows.map(x=>`<tr class="${x.counted==null?'sw-off':''}">${f==='imperial'?`<td>${x.p.form_page||''}</td><td>${esc(x.p.sku||'')}</td>`:''}<td>${esc(x.p.name)}</td>${f==='coremark'?`<td>${x.p.size||''}</td>`:''}<td>${x.car??''}</td><td>${x.pk??''}</td><td>${x.tot??'not counted'}</td>${o.since?.size?`<td>${x.got||''}</td>`:''}
   <td>${fmtUse(x.ord.use)}</td><td>${own?`<input type="number" min="0" class="sw-n" value="${x.p.ideal_cartons??''}" placeholder="${x.ord.auto&&x.ord.target!=null?Math.ceil(x.ord.target/swProdPC(x.p)):''}" onchange="swSetIdeal('${x.p.id}',this.value)">`:(x.p.ideal_cartons??'')}</td>
   <td>${x.ord.qty==null?'':`<b class="${x.ord.auto?'sw-auto':''}">${x.ord.qty||''}</b>`}</td></tr>`).join('')}</tbody></table></div>`}
function swFormText(sep){const f=SW.form,rows=swFormRows(f);const q=v=>sep===','&&/[",\n]/.test(String(v))?`"${String(v).replace(/"/g,'""')}"`:String(v??'');
 const head=f==='imperial'?['Page','SKU','Product','CAR','PCK','Packs total','Used per week','Ideal (cartons)','Order QTY (cartons)']:['Product','Size','CAR','PCK','Packs total','Used per week','Ideal (cartons)','Order QTY (cartons)'];
 const tail=x=>[x.ord.use==null?'':Math.round(x.ord.use*10)/10,x.p.ideal_cartons??'',x.ord.qty??''];
 return [head,...rows.map(x=>f==='imperial'?[x.p.form_page||'',x.p.sku||'',x.p.name,x.car??'',x.pk??'',x.tot??'',...tail(x)]:[x.p.name,x.p.size||'',x.car??'',x.pk??'',x.tot??'',...tail(x)])].map(r=>r.map(q).join(sep)).join('\n')}
async function swFormCopy(){try{await navigator.clipboard.writeText(swFormText('\t'));toast('Copied: paste it into a spreadsheet or note')}catch(e){toast('Copy not allowed here: use CSV')}}
function swFormCsv(){const r=SW.rec,b=new Blob([swFormText(',')],{type:'text/csv'}),a=document.createElement('a');a.href=URL.createObjectURL(b);
 a.download=`${SW.form==='imperial'?'ExtraHub-Imperial':'Core-Mark'} count ${pwStoreName(r.store_id)} ${r.count_date}.csv`.replace(/[^\w .-]/g,'');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
function swMissing(){const r=SW.rec,m=[],method=swMethod();
 if(method==='photo'){if(!r.week_col)m.push('Pick the week column');if(!(r.photos.count||[]).length)m.push('Add the count sheet photos');else if(!r.counts.length)m.push('Counts not read yet')}
 else{const u=swUncounted().length;if(u)m.push(`${u} product${u>1?'s':''} not counted yet (type 0 if there are none)`)}
 if(r.counts.some(l=>!l.size&&!l.per_carton))m.push('Set the pack size for every product');
 return m}
// Till tobacco-sales pictures: they let the count be checked against the till, but a count can go in without them
// (an extra count, or no report handy) — Submit asks first.
function swMissingText(){const m=swMissing(),soft=swSalesMissing();return m.length?m.join(' · '):soft.length?`Optional: till sales pictures (${soft.length} missing) — you can still submit`:''}
function swSalesMissing(){const r=SW.rec,m=[];if(!swNeedsSales(r.store_id))return m;const st=swSalesState();
 if(!st.from)m.push('the picture of the dates (Included shifts)');else if(!st.dateOk)m.push('report dates that match this week');
 if(st.single.total==null)m.push('every Cig Sngl page down to its Grand Total');
 if(st.carton.total==null&&!r.sales?.no_cartons)m.push('the Cig CTN (cartons) page');
 return m}
// The POS report: dates from the shifts starting with 1; each department's lines must add up to its Grand Total.
function swSalesState(){const r=SW.rec,s=r.sales||{};const iso=d=>d.toISOString().slice(0,10);
 const day=n=>{const d=new Date(r.count_date+'T12:00:00');d.setDate(d.getDate()+n);return iso(d)};
 const wantTo=day(-1),wantFrom=SW.prev?.count_date&&SW.prev.count_date<r.count_date?SW.prev.count_date:day(-7);
 const dates=[...new Set((s.shifts||[]).filter(x=>/^1/.test(x.number)).map(x=>x.date).filter(Boolean))].sort();
 const from=dates[0]||null,to=dates[dates.length-1]||null;const missing=[];
 if(from){for(let d=new Date(wantFrom+'T12:00:00');iso(d)<=wantTo;d.setDate(d.getDate()+1))if(!dates.includes(iso(d)))missing.push(iso(d))}
 const dateOk=!!from&&from===wantFrom&&to===wantTo&&!missing.length;
 const dep=c=>{const ls=(s.lines||[]).filter(l=>!!l.carton===c);const sum=ls.reduce((a,l)=>a+(+l.qty||0),0);const t=s.totals?.[c?'carton':'single'];return {n:ls.length,sum,total:t==null?null:+t,ok:t!=null&&+t===sum}};
 return {from,to,wantFrom,wantTo,missing,dateOk,single:dep(false),carton:dep(true),last:s.last_code||null}}
function swSalesGuide(ed){const r=SW.rec,st=swSalesState(),L=d=>pwDateLabel(d);
 const row=(ico,title,detail)=>`<div class="pw-check"><span class="pw-ico">${ico}</span><div><b>${title}</b>${detail?`<div class="task-meta">${detail}</div>`:''}</div></div>`;
 const dates=!st.from?row('1️⃣','The dates','Open the Included shifts screen and take a picture. Only the shifts starting with 1 are checked.')
  :st.dateOk?row('✅','Dates',`${L(st.from)} to ${L(st.to)}`)
  :row('⚠️','Dates are wrong',`The report shows ${L(st.from)} to ${L(st.to)}${st.missing.length?` (missing ${st.missing.map(L).join(', ')})`:''}. It should be ${L(st.wantFrom)} to ${L(st.wantTo)}. Fix the dates on the POS, run it again and retake the picture.`);
 const sg=st.single;
 const singles=sg.total!=null?row(sg.ok?'✅':'⚠️','Cig Sngl (packs)',sg.ok?`${sg.n} items · ${sg.sum} packs, matches the Grand Total`:`The items add up to ${sg.sum} but the Grand Total is ${sg.total}. Check the numbers below against the pictures, or retake a page.`)
  :!sg.n?row('2️⃣','Cig Sngl (packs)','Take a picture of the first page of Cig Sngl.')
  :row('➡️',`Next: scroll down until <span class="sw-code">${esc(st.last||'the last item')}</span> is at the top of the screen`,`Then take the next picture. Keep going until you see the Grand Total. (${sg.n} items so far)`);
 const cg=st.carton,noC=r.sales.no_cartons;
 const cartons=cg.total!=null?row(cg.ok?'✅':'⚠️','Cig CTN (cartons)',cg.ok?`${cg.n} items · ${cg.sum} cartons, matches the Grand Total`:`The items add up to ${cg.sum} but the Grand Total is ${cg.total}. Check them below.`)
  :row(noC?'✅':'3️⃣','Cig CTN (cartons)',noC?'No carton sales this week.':`Take a picture of the Cig CTN (cartons) department.${ed?` <label><input type="checkbox" onchange="SW.rec.sales.no_cartons=this.checked;swSave();swDraw()"> No cartons sold this week</label>`:''}`);
 return `<div class="sw-guide">${dates}${singles}${cartons}</div>`}

/* ---------- editing ---------- */
function swSetWeek(v){SW.rec.week_col=+v||null;swSave();if(SW.rec.week_col&&(SW.rec.photos.count||[]).length&&!SW.rec.counts.length)swReadCounts(false);else swDraw()}
function swSetCount(i,k,v){const l=SW.rec.counts[i];l[k]=k==='name'?v.trim():(v===''?null:+v);swSaveSoon();swDraw()}
function swDelCount(i){SW.rec.counts.splice(i,1);swSaveSoon();swDraw()}
function swAddCount(){SW.rec.counts.push({name:'',sku:null,size:null,cartons:0,packs:0});swDraw()}
function swSetSale(i,k,v){const l=SW.rec.sales.lines[i];l[k]=k==='name'?v.trim():k==='carton'?!!v:(v===''?null:+v);swSaveSoon();swDraw()}
function swDelSale(i){SW.rec.sales.lines.splice(i,1);swSaveSoon();swDraw()}
function swAddSale(){const s=SW.rec.sales;const name=prompt('Item name or number as on the POS');if(!name)return;(s.lines=s.lines||[]).push({name:name.trim(),code:/^\d+$/.test(name.trim())?name.trim():null,qty:0,carton:false});swDraw()}

/* ---------- photos ---------- */
async function swShrink(file){try{const bmp=await createImageBitmap(file);const k=Math.min(1,2200/Math.max(bmp.width,bmp.height));const c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
 const b=await new Promise(r=>c.toBlob(r,'image/jpeg',0.85));if(b)return b}catch(e){}return file}
async function swAddPhotos(g,input,max){const files=[...(input.files||[])];input.value='';if(!files.length)return;
 const r=SW.rec,list=r.photos[g]=r.photos[g]||[];if(list.length+files.length>max)return toast(`Up to ${max} photos here.`);
 SW.reading[g]='Uploading…';swDraw();
 for(const f of files){const blob=await swShrink(f);const path=`${r.store_id}/weekly-${r.count_date}/${g}-${Date.now()}-${Math.random().toString(36).slice(2,7)}.jpg`;
  const {error}=await client.storage.from(PW_BUCKET).upload(path,blob,{contentType:'image/jpeg'});if(error){toast('Upload failed: '+error.message);continue}list.push(path)}
 delete SW.reading[g];await pwSignUrls(list);await swSave();
 if(g==='count'){if(r.week_col)swReadCounts(false);else{swDraw();toast('Pick the week column so the right numbers are read.')}}else swReadSales(false)}
async function swRemovePhoto(g,p){const r=SW.rec;r.photos[g]=(r.photos[g]||[]).filter(x=>x!==p);await client.storage.from(PW_BUCKET).remove([p]);
 if(g==='count'){if(r.photos.count_read)delete r.photos.count_read[p];r.counts=r.counts.filter(l=>l.src!==p)}
 else{const x=r.sales;if(x.read)delete x.read[p];x.lines=(x.lines||[]).filter(l=>l.src!==p);x.shifts=(x.shifts||[]).filter(l=>l.src!==p);
  for(const k of ['single','carton'])if(x.totals_src?.[k]===p){delete x.totals[k];delete x.totals_src[k]}}
 await swSave();swDraw()}
// Count sheets: one photo per read (they are dense handwritten tables), then merged. Only photos not read yet are sent.
async function swReadCounts(force){const r=SW.rec,paths=r.photos.count||[];if(!paths.length||!r.week_col||SW.reading.count)return;
 const done=force?{}:(r.photos.count_read||{});const todo=paths.filter(p=>!done[p]||done[p].week!==r.week_col);
 if(!todo.length)return swDraw();
 if(force){r.counts=r.counts.filter(l=>!l.src);r.photos.count_unclear=[]}
 const unclear=r.photos.count_unclear=r.photos.count_unclear||[],readMap=r.photos.count_read=force?{}:{...done};
 let n=0,fails=[];
 for(const p of todo){SW.reading.count=`Reading page ${++n} of ${todo.length}…`;swDraw();
  try{const {data,error}=await client.functions.invoke('paperwork-read',{body:{step:'smoke_count',store_id:r.store_id,paths:[p],week:r.week_col}});
   if(error||data?.error)throw new Error(await pwErr(error,data));
   const items=data.read?.items||[];
   for(const it of items){const size=+it.size||swSizeFrom(it.name)||null;const line={src:p,name:String(it.name||'').trim(),sku:it.sku||null,size:size===20||size===25?size:null,cartons:+it.cartons||0,packs:+it.packs||0};
    if(!line.name)continue;
    const same=r.counts.findIndex(x=>(line.sku&&x.sku===line.sku)||(!line.sku&&swKey(x.name)===swKey(line.name)&&x.size===line.size));
    if(same>=0){unclear.push(`${line.name} was on two photos — kept the first reading`);continue}
    r.counts.push(line)}
   (data.read?.unclear||[]).forEach(u=>unclear.push(u));readMap[p]={week:r.week_col,n:items.length}}
  catch(e){fails.push(e.message||String(e))}}
 delete SW.reading.count;await swSave();swDraw();
 toast(fails.length?`${fails.length} photo${fails.length>1?'s':''} couldn't be read: ${fails[0]}`:'Counts read — check them against the sheets.')}
// POS report: one picture per read, in the order taken. Pages overlap (staff scroll until the last item is at the top),
// so lines are kept once per item number; a page with no Department heading continues the department of the page before.
async function swReadSales(force){const r=SW.rec,paths=r.photos.sales||[];if(!paths.length||SW.reading.sales)return;
 const x=r.sales=r.sales||{};
 if(force||!x.read){Object.assign(x,{read:{},lines:(x.lines||[]).filter(l=>!l.src),shifts:[],totals:{},totals_src:{},unclear:[],cur_dept:null,last_code:null})}
 const todo=paths.filter(p=>!x.read[p]);if(!todo.length)return swDraw();
 let n=0;const fails=[];
 for(const p of todo){SW.reading.sales=todo.length>1?`Reading picture ${++n} of ${todo.length}…`:'Reading the picture…';swDraw();
  try{const {data,error}=await client.functions.invoke('paperwork-read',{body:{step:'smoke_sales',store_id:r.store_id,paths:[p]}});
   if(error||data?.error)throw new Error(await pwErr(error,data));
   const d=data.read||{};
   for(const sh of d.shifts||[]){const num=String(sh.number||'').replace(/\D/g,'');if(num&&!x.shifts.some(y=>y.number===num))x.shifts.push({src:p,number:num,date:sh.date||null})}
   let cur=x.cur_dept||null,lastSingle=null;
   for(const l of d.lines||[]){const dept=l.department||cur;cur=dept;if(!dept)continue;
    const carton=dept==='cig_carton',code=String(l.code||'').trim(),qty=+l.qty||0;
    const same=(x.lines||[]).find(y=>code&&y.code===code&&!!y.carton===carton);
    if(same){if(+same.qty!==qty)x.unclear.push(`${code} read as ${same.qty} and ${qty} on two pictures — kept ${same.qty}`)}
    else (x.lines=x.lines||[]).push({src:p,code:code||null,name:String(l.name||'').trim(),qty,carton});
    if(!carton&&code)lastSingle=code}
   for(const t of d.totals||[]){const dept=t.department||cur;if(!dept)continue;const k=dept==='cig_carton'?'carton':'single';x.totals[k]=+t.qty;x.totals_src[k]=p;cur=dept}
   x.cur_dept=cur;if(lastSingle)x.last_code=d.last_code&&/^\d+$/.test(d.last_code)?d.last_code:lastSingle;
   (d.unclear||[]).forEach(u=>x.unclear.push(u));x.read[p]={screen:d.screen||null}}
  catch(e){fails.push(e.message||String(e))}}
 delete SW.reading.sales;await swSave();swDraw();
 if(fails.length)toast(`Couldn't read a picture: ${fails[0]}`)}

/* ---------- submit / review ---------- */
async function swSubmit(){const r=SW.rec;if(swMissing().length)return toast(swMissing()[0]);
 const soft=swSalesMissing();if(soft.length&&!confirm(`Submit without the till sales pictures?\n\nMissing: ${soft.join('; ')}.\n\nThe count is saved, but it can't be checked against the till's tobacco sales this week.`))return;
 clearTimeout(_swT);await swSave();
 const btn=$('swSubmit');if(btn)btn.disabled=true;
 const {data,error}=await client.from('smoke_weekly').update({status:'submitted'}).eq('id',r.id).select('*').single();
 if(error){if(btn)btn.disabled=false;return toast(error.message)}
 SW.rec={...data,photos:data.photos||{},counts:data.counts||[],sales:data.sales||{}};toast('Weekly count submitted ✓');swDraw()}
async function swReview(status){const note=($('swOwnerNote')?.value||'').trim()||null;
 const {data,error}=await client.from('smoke_weekly').update({status,owner_note:note}).eq('id',SW.rec.id).select('*').single();if(error)return toast(error.message);
 SW.rec={...data,photos:data.photos||{},counts:data.counts||[],sales:data.sales||{}};toast(status==='reviewed'?'Marked reviewed':'Sent back — staff can edit it again');swDraw()}
async function swDelete(){if(!confirm('Delete this weekly count and its photos? This cannot be undone.'))return;const r=SW.rec;
 const paths=[...(r.photos.count||[]),...(r.photos.sales||[])];if(paths.length)await client.storage.from(PW_BUCKET).remove(paths);
 const {error}=await client.from('smoke_weekly').delete().eq('id',r.id);if(error)return toast(error.message);toast('Deleted');swBack()}

/* ---------- owner: the balance ---------- */
// New products from a count (Imperial items carry their SKU) are added to the store's list the first time the owner opens it.
async function swEnsureProducts(){if(profile.role!=='owner')return;const add=[];
 for(const l of SW.rec.counts){if(l.pid||!l.name||!l.size||swMatch(l.name,l.sku,l.size))continue;if(add.some(a=>a.name===l.name&&a.size===l.size))continue;
  add.push({store_id:SW.rec.store_id,name:l.name,size:l.size,sku:l.sku||null,supplier:l.sku?'imperial':'other',aliases:[swKey(l.name)],sort:100+SW.products.length+add.length})}
 if(!add.length)return;const {error}=await client.from('smoke_products').insert(add);if(error){toast(error.message);return}await swLoadProducts(SW.rec.store_id)}
async function swDeliveries(from,to){
 const inv=await client.from('purchase_invoices').select('id,supplier,invoice_number,invoice_date').eq('store_id',SW.rec.store_id).gte('invoice_date',from).lt('invoice_date',to);
 if(inv.error)throw inv.error;const invs=(inv.data||[]).filter(i=>SW_SUPPLIERS.test(i.supplier||''));
 let items=[];if(invs.length){const it=await client.from('purchase_invoice_items').select('*').in('invoice_id',invs.map(i=>i.id));if(it.error)throw it.error;items=it.data||[]}
 // Invoices still waiting for review aren't in the totals yet.
 const sub=await client.from('invoice_submissions').select('id,status,extracted_data,created_at').eq('store_id',SW.rec.store_id).neq('status','approved').neq('status','rejected').gte('created_at',from);
 const waiting=(sub.data||[]).filter(s=>SW_SUPPLIERS.test(s.extracted_data?.supplier||'')||!s.extracted_data?.supplier).length;
 return {invs,items,waiting}}
async function swBalance(){const el=$('swBalance');if(!el)return;const r=SW.rec;
 try{await swEnsureProducts();
  if(!SW.prev){await swStoreResults({baseline:true});el.innerHTML=`<div class="section-title">Balance</div><div class="smalltext">This is the first weekly count, so there's nothing to balance against yet. Next week's count will be checked against it: this count + Core-Mark and Imperial deliveries − POS sales.</div>`;return}
  const {invs,items,waiting}=await swDeliveries(SW.prev.count_date,r.count_date);
  const rows=new Map(),unmatched=[],matched=[];
  const row=p=>{if(!rows.has(p.id))rows.set(p.id,{p,last:null,inn:0,sold:0,now:null});return rows.get(p.id)};
  const lineProd=swLineProd;
  for(const l of SW.prev.counts||[]){const p=lineProd(l);if(p){const x=row(p);x.last=(x.last||0)+swPacks(l)}}
  for(const l of r.counts){if(!swCounted(l))continue;const p=lineProd(l);if(p){const x=row(p);x.now=(x.now||0)+swPacks(l)}else unmatched.push({kind:'count',text:l.name,code:l.sku,size:l.size,qty:swPacks(l)})}
  const invById=new Map(invs.map(i=>[i.id,i]));
  for(const it of items){const text=it.description||'',size=(swSizeFrom(text)||swSizeFrom(it.pack_size||''));const p=swMatch(text,it.product_code,size);const q=+it.quantity_cases||0,u=+it.units_per_case||0;
   const packs=p=>u===8||u===10?q*u:u===1?q:q*(p?swProdPC(p):(swPerCarton(size)||10));
   if(p){row(p).inn+=packs(p);matched.push({kind:'invoice',text,code:it.product_code,size,qty:packs(p),pid:p.id,from:invById.get(it.invoice_id)?.supplier})}else if(/cig|\b(ks|rg|king|reg)\b|\dx(20|25)|\b(20|25)s?\b/i.test(text))unmatched.push({kind:'invoice',text,code:it.product_code,size,qty:packs(null),from:invById.get(it.invoice_id)?.supplier})}
  for(const l of r.sales.lines||[]){const size=swSizeFrom(l.name);const p=swMatch(l.name,l.code,size);
   if(p){row(p).sold+=l.carton?l.qty*swProdPC(p):l.qty;matched.push({kind:'sale',text:l.name,code:l.code,size,qty:l.qty,carton:l.carton,pid:p.id})}else unmatched.push({kind:'sale',text:l.name,code:l.code,size,qty:l.qty,carton:l.carton})}
  const list=[...rows.values()].map(x=>{const exp=(x.last||0)+x.inn-x.sold;return {...x,exp,diff:x.now==null?null:x.now-exp}}).sort((a,b)=>(a.p.sort-b.p.sort)||a.p.name.localeCompare(b.p.name));
  const off=list.filter(x=>x.diff!=null&&x.diff!==0),notCounted=list.filter(x=>x.now==null&&(x.exp||0)!==0);
  const net=off.reduce((a,x)=>a+x.diff,0);
  await swStoreResults({off:off.length+notCounted.length,net,unmatched:unmatched.length,waiting});
  SW.bal={list,all:[...unmatched,...matched]};const st=swSalesState();
  const shown=SW.showAll?list:list.filter(x=>x.diff!==0);
  el.innerHTML=`<div class="row between"><div class="section-title" style="margin:0">Balance since ${pwDateLabel(SW.prev.count_date)}</div><label class="smalltext"><input type="checkbox" ${SW.showAll?'checked':''} onchange="SW.showAll=this.checked;swBalance()"> Show all products</label></div>
   <div class="smalltext">Last count + delivered (${invs.length} Core-Mark / Imperial invoice${invs.length===1?'':'s'}: ${invs.map(i=>esc(i.supplier)+' '+pwDateLabel(i.invoice_date)).join(', ')||'none'}) − sold (POS) = expected. All in packs.</div>
   ${!st.dateOk?`<div class="notice" style="margin-top:8px">⚠ POS report dates: ${st.from?`${pwDateLabel(st.from)} to ${pwDateLabel(st.to)}${st.missing.length?', missing '+st.missing.map(pwDateLabel).join(', '):''}`:'no dates picture'}; should be ${pwDateLabel(st.wantFrom)} to ${pwDateLabel(st.wantTo)}.</div>`:''}
   ${st.single.total!=null&&!st.single.ok?`<div class="notice" style="margin-top:8px">⚠ Cig Sngl lines add up to ${st.single.sum} packs but the POS Grand Total is ${st.single.total}.</div>`:''}
   ${st.carton.total!=null&&!st.carton.ok?`<div class="notice" style="margin-top:8px">⚠ Cig CTN lines add up to ${st.carton.sum} cartons but the POS Grand Total is ${st.carton.total}.</div>`:''}
   ${waiting?`<div class="notice" style="margin-top:8px">⚠ ${waiting} invoice${waiting>1?'s are':' is'} still waiting for review on the Invoices page. Deliveries count only once approved.</div>`:''}
   ${!invs.length?'<div class="notice" style="margin-top:8px">⚠ No Core-Mark or Imperial invoices found for this week. Core-Mark comes Mondays and Imperial Fridays. Make sure they are uploaded and approved.</div>':''}
   <div class="pw-check"><span class="pw-ico">${off.length||notCounted.length?'⚠️':'✅'}</span><div><b>${off.length?`${off.length} product${off.length>1?'s':''} off · ${net>0?'+':''}${net} packs overall`:'Every counted product balances'}</b>${notCounted.length?`<div class="task-meta">${notCounted.length} product${notCounted.length>1?'s':''} expected on hand but not on this week's count.</div>`:''}</div></div>
   ${shown.length?`<table class="table sw-t"><thead><tr><th>Product</th><th>Last count</th><th>+ In</th><th>− Sold</th><th>Expected</th><th>Counted</th><th>Off by</th></tr></thead><tbody>
    ${shown.map(x=>`<tr class="${x.diff?'sw-off':''}"><td>${esc(x.p.name)} <span class="task-meta">${x.p.size||''}s</span></td><td>${x.last??'—'}</td><td>${x.inn||''}</td><td>${x.sold||''}</td><td>${x.exp}</td><td>${x.now??'not counted'}</td><td><b>${x.diff==null?'':x.diff>0?'+'+x.diff:x.diff}</b></td></tr>`).join('')}</tbody></table>`:''}
   ${unmatched.length?`<div class="section-title" style="margin-top:14px">Not matched to a product (${unmatched.length})</div><div class="smalltext">Pick the product each line is. StoreOps remembers it for next week.${profile.role==='owner'?'':' Only the owner can do this.'}</div>
    <table class="table sw-t"><tbody>${unmatched.map((u,i)=>`<tr><td><span class="badge">${u.kind==='sale'?'POS sale':u.kind==='invoice'?'Invoice'+(u.from?' · '+esc(u.from):''):'Count'}</span> ${esc(u.text)}${u.code?` <span class="task-meta">${esc(u.code)}</span>`:''}</td><td>${u.qty}${u.carton?' ctn':''}</td>
     <td>${swPick(u,i)}</td></tr>`).join('')}</tbody></table>`:''}
   ${matched.length&&profile.role==='owner'?`<details style="margin-top:12px"><summary class="smalltext">Check how invoice and POS lines were matched (${matched.length})</summary>
    <table class="table sw-t"><tbody>${matched.map((u,k)=>`<tr><td><span class="badge">${u.kind==='sale'?'POS sale':'Invoice'+(u.from?' · '+esc(u.from):'')}</span> ${esc(u.text)}${u.code?` <span class="task-meta">${esc(u.code)}</span>`:''}</td><td>${u.qty}${u.carton?' ctn':''}</td><td>${swPick(u,unmatched.length+k)}</td></tr>`).join('')}</tbody></table></details>`:''}`}
 catch(e){el.innerHTML=`<div class="smalltext">Couldn't work out the balance: ${esc(e.message||String(e))}</div>`}}
async function swStoreResults(res){const r=SW.rec;if(r.results?.shrink_reset)res={...res,shrink_reset:r.results.shrink_reset};  // keep the Tobacco Stock shrinkage reset
 const same=JSON.stringify(r.results||{})===JSON.stringify(res);if(same||profile.role!=='owner')return;
 const {error}=await client.from('smoke_weekly').update({results:res}).eq('id',r.id);if(!error)r.results=res}
function swPick(u,i){if(profile.role!=='owner')return '';
 return `<select onchange="swAssign(${i},this.value)"><option value="">${u.pid?'':'Pick product…'}</option>${SW.products.filter(p=>!u.size||!p.size||p.size===u.size).map(p=>`<option value="${p.id}" ${u.pid===p.id?'selected':''}>${esc(p.name)} (${p.size||'?'}s)</option>`).join('')}</select>`}
// Remember the choice by item code (and name); the same code/name is taken off any other product so the choice wins.
async function swAssign(i,pid){const u=SW.bal?.all?.[i],p=SW.products.find(x=>x.id===pid);if(!u||!p)return;
 const keys=[swKey(u.text)];if(u.code)keys.push('#'+String(u.code).trim().toLowerCase());
 for(const o of SW.products.filter(o=>o.id!==p.id&&o.aliases.some(a=>keys.includes(a)))){const al=o.aliases.filter(a=>!keys.includes(a));
  const {error}=await client.from('smoke_products').update({aliases:al}).eq('id',o.id);if(error)return toast(error.message);o.aliases=al}
 const al=[...new Set([...keys,...p.aliases])];
 const {error}=await client.from('smoke_products').update({aliases:al}).eq('id',p.id);if(error)return toast(error.message);
 p.aliases=al;toast(`Matched to ${p.name}`);swBalance()}

/* ---------- hooks into Daily Paperwork ---------- */
{const _swRP=renderPaperwork;renderPaperwork=async function(){if(PW.view==='smokeweek'&&SW.rec)return swDraw();const out=await _swRP.apply(this,arguments);try{await swCard()}catch(e){console.warn('smoke card',e)}return out}}
// After the paperwork done on a Wednesday morning is submitted at a weekly-count store, point straight to the weekly count.
{const _swSum=pwDrawSummary;pwDrawSummary=async function(){const out=await _swSum.apply(this,arguments);const r=PW.rec;
 if(r&&r.status!=='draft'&&pwNoDailySmokes(r.store_id)&&new Date(dateISO()+'T12:00:00').getDay()===SW_DAY){
  const {data}=await client.from('smoke_weekly').select('status').eq('store_id',r.store_id).eq('count_date',dateISO()).maybeSingle();
  if(!data||data.status==='draft'){const c=$('content');c?.insertAdjacentHTML('afterbegin',`<div class="notice" id="swNext" style="margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:10px"><span>🚬 It's Wednesday: next, do the <b>weekly tobacco count</b>.</span><button class="btn primary small" onclick="swStart('${r.store_id}')">Start</button></div>`)}}
 return out}}
{const s=document.createElement('style');s.textContent=`.sw-t{margin-top:10px}.sw-t input.sw-n{width:70px}.sw-t input.sw-name{width:100%;min-width:180px}.sw-t tr.sw-off td{background:#fff4e5}.sw-guide{margin:8px 0}.sw-grp{margin:14px 0 2px;font-weight:700;color:var(--muted,#667)}.table.sw-list{width:100%;min-width:0;table-layout:fixed}.sw-list th:not(:first-child),.sw-list td:not(:first-child){width:64px;padding-left:4px;padding-right:4px}.sw-list td:first-child{word-break:break-word}.sw-list input.sw-n{width:56px;font-size:16px}@media(max-width:600px){.sw-list th:not(:first-child),.sw-list td:not(:first-child){width:58px}.sw-list input.sw-n{width:50px}}.sw-t tr.sw-done td{background:#f1faf3}.sw-filter{min-width:220px}.sw-learn{max-height:50vh;overflow:auto}.sw-auto{color:#8a94a3}.sw-pm{max-height:55vh;overflow:auto}.table.sw-pmt{min-width:0}.sw-pmt input.sw-n{width:60px}.sw-code{font-family:monospace;font-size:1.15em;background:#fff3c4;padding:1px 6px;border-radius:4px}`;document.head.appendChild(s)}

Object.assign(window,{swLoadOrder,swSetIdeal,swUseSuggested,swProductsModal,swPmFilter,swPmSet,swPmAdd,swOrderFor,swSetMode,swTypeSet,swFillZero,swDrawList,swScan,swScanned,swLearnList,swLearnPick,swCountModal,swCountSave,swFormsHtml,swFormCopy,swFormCsv,swFormRows,swUncounted,SW,swStart,swView,swBack,swSetWeek,swSetCount,swDelCount,swAddCount,swSetSale,swDelSale,swAddSale,swAddPhotos,swRemovePhoto,swReadCounts,swReadSales,swSubmit,swReview,swDelete,swAssign,swBalance,swSaveSoon,swMatch,swKey,renderPaperwork,pwDrawSummary});
