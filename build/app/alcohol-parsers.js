/* StoreOps v44 alcohol document parsers. Pure functions: shared by the browser app and the test suite. */
(function(root){
'use strict';
const ALC_HEADER=/beer|bi[eè]re|wine|\bvins?\b|liquor|alcool|cider|cooler|seltzer/i;
const money=s=>{if(s==null)return 0;s=String(s).trim();const neg=/^\(.*\)$/.test(s)||s.includes('-');const n=Number(s.replace(/[^0-9.]/g,''));return neg?-n:n};
const intval=s=>Number(String(s).replace(/[^0-9-]/g,''))||0;
// Key used to remember a POS item: ignore spacing/case/punctuation differences between PDF text extractors.
const posKey=s=>String(s||'').replace(/,\s*Each\s*$/i,'').normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9%]/g,'').toUpperCase();
const mdy=s=>{const m=String(s||'').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);return m?`${m[3]}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`:null};

// Group pdf.js text items into visual lines (top-to-bottom, left-to-right).
async function pdfTextLines(pdf){
 const out=[];
 for(let p=1;p<=pdf.numPages;p++){
  const page=await pdf.getPage(p);const tc=await page.getTextContent();
  const rows=[];
  for(const it of tc.items){if(!it.str||!it.str.trim())continue;const y=it.transform[5],x=it.transform[4];
   let r=rows.find(r=>Math.abs(r.y-y)<2.5);if(!r){r={y,items:[]};rows.push(r)}r.items.push({x,s:it.str,w:it.width||0})}
  rows.sort((a,b)=>b.y-a.y);
  for(const r of rows){r.items.sort((a,b)=>a.x-b.x);let line='',end=null;
   for(const it of r.items){if(end!==null&&it.x-end>1)line+=' ';line+=it.s;end=it.x+it.w}
   out.push(line.replace(/\s+/g,' ').trim())}
  out.push('\f');
 }
 return out;
}

// Bulloch / Canadian Tire Petroleum "Sales Mix Report".
const ITEM_RE=/^(.+?)\s*\$\s?([\d,]+\.\d{2})\s+(-?[\d,]+)\s+(-?\(?\$?\s?-?[\d,]+\.\d{2}\)?)\s+(-?[\d.]+)\s?%\s+(-?\(?\$?\s?-?[\d,]+\.\d{2}\)?)\s+(-?\(?\$?\s?-?[\d,]+\.\d{2}\)?)\s+(-?\(?\$?\s?-?[\d,]+\.\d{2}\)?)$/;
function parseSalesMix(lines){
 const text=lines.join('\n');
 if(!/Sales\s*Mix\s*Report/i.test(text))throw new Error('This is not a Bulloch Sales Mix Report.');
 const bu=text.match(/Business\s*Unit:\s*(\d+)\s*-\s*([A-Za-z .'-]+?)\s*(?:Start|\n|$)/i);
 const start=mdy((text.match(/Start\s*Business\s*Date:\s*([\d\/]+)/i)||[])[1]);
 const end=mdy((text.match(/End\s*Business\s*Date:\s*([\d\/]+)/i)||[])[1]);
 const runAt=mdy((text.match(/Report\s*Time:\s*([\d\/]+)/i)||[])[1]);
 if(!start||!end)throw new Error('Could not read the report start/end dates.');
 const warnings=[];let periodEnd=end;
 if(runAt&&runAt<end){periodEnd=runAt;warnings.push(`Report runs to ${end} but was printed ${runAt}; sales are treated as ending ${runAt}.`)}
 if(runAt&&runAt===periodEnd)warnings.push('The report was printed on its last business day, so that day may be incomplete.');
 const stack=[];const items=new Map();let alcoholLines=0,alcoholSubtotalUnits=0;
 const isHeaderNoise=l=>/^(Sales\s*Mix\s*Report|Business\s*Unit|End\s*Business|Start\s*Business|Report\s*Time|Item\s*Price|-\s*Page)/i.test(l)||l==='\f';
 for(const raw of lines){
  const l=raw.trim();if(!l||isHeaderNoise(l))continue;
  const sub=l.match(/^(.*?)\s*Subtotal\b(.*)$/i);
  if(sub){const name=posKey(sub[1]);const i=stack.lastIndexOf(name);
   if(i>=0){if(ALC_HEADER.test(sub[1])&&!stack.slice(0,i).some(h=>ALC_HEADER.test(h))){const nums=sub[2].trim().split(/\s+/);alcoholSubtotalUnits+=intval(nums[0])}stack.length=i}
   continue}
  const m=l.match(ITEM_RE);
  if(m){
   if(!stack.some(h=>ALC_HEADER.test(h)))continue;
   const name=m[1].replace(/,\s*Each\s*$/i,'').trim(),price=money(m[2]),sold=intval(m[3]),refunds=Math.abs(money(m[7])),net=money(m[8]);
   const refundUnits=price>0?Math.round(refunds/price):0,units=sold-refundUnits;
   const key=posKey(name);const e=items.get(key)||{key,name,section:stack.filter(h=>ALC_HEADER.test(h)).slice(-1)[0]||'',units:0,sold:0,refundUnits:0,net:0,prices:[]};
   e.units+=units;e.sold+=sold;e.refundUnits+=refundUnits;e.net+=net;e.prices.push(price);items.set(key,e);alcoholLines++;continue}
  if(!/\$/.test(l))stack.push(posKey(l));
 }
 const list=[...items.values()].map(e=>({...e,net:Math.round(e.net*100)/100})).sort((a,b)=>a.name.localeCompare(b.name));
 const parsedUnits=list.reduce((s,e)=>s+e.sold,0);
 if(!list.length)warnings.push('No beer, wine or liquor items were found in this report.');
 if(alcoholSubtotalUnits&&parsedUnits!==alcoholSubtotalUnits)warnings.push(`Check: item lines add up to ${parsedUnits} units sold but the report's alcohol subtotals say ${alcoholSubtotalUnits}.`);
 return {kind:'sales_mix',businessUnit:bu?bu[1]:null,storeName:bu?bu[2].trim():null,periodStart:start,periodEnd,reportedEnd:end,printed:runAt,items:list,lineCount:alcoholLines,subtotalUnits:alcoholSubtotalUnits,parsedUnits,warnings};
}

// Every item line of a Sales Mix Report (for grocery ordering): units sold net of refunds, with the department heading it sits under.
function parseSalesAll(lines,opts){const withRed=!!(opts&&opts.reductions);
 const head=parseSalesMix(lines);const stack=[],raw=[],items=new Map();
 const isHeaderNoise=l=>/^(Sales\s*Mix\s*Report|Business\s*Unit|End\s*Business|Start\s*Business|Report\s*Time|Item\s*Price|-\s*Page)/i.test(l)||l==='\f';
 for(const r0 of lines){const l=r0.trim();if(!l||isHeaderNoise(l))continue;
  const sub=l.match(/^(.*?)\s*Subtotal\b(.*)$/i);
  if(sub){const i=stack.lastIndexOf(posKey(sub[1]));if(i>=0){stack.length=i;raw.length=i}continue}
  const m=l.match(ITEM_RE);
  if(m){const name=m[1].replace(/,\s*Each\s*$/i,'').trim(),price=money(m[2]),sold=intval(m[3]),red=Math.abs(money(m[6])),refunds=Math.abs(money(m[7])),net=money(m[8]);
   const units=sold-(price>0?Math.round(refunds/price):0),key=posKey(name);if(!key)continue;
   const e=items.get(key)||{key,name,department:raw[raw.length-1]||'',units:0,net:0,...(withRed?{red:0}:{})};e.units+=units;e.net=Math.round((e.net+net)*100)/100;if(withRed)e.red=Math.round((e.red+red)*100)/100;items.set(key,e);continue}
  if(!/\$/.test(l)){stack.push(posKey(l));raw.push(l.slice(0,80))}
 }
 return {periodStart:head.periodStart,periodEnd:head.periodEnd,storeName:head.storeName,businessUnit:head.businessUnit,items:[...items.values()].filter(e=>e.units!==0),warnings:head.warnings.filter(w=>!/beer, wine or liquor|alcohol subtotals/i.test(w))};
}

// Format hints from names like "Bud6x473mlCanLABA", "Peroni 4X500 ml Can", "BudLt30x355ml".
function formatOf(name){
 const s=String(name||'').replace(/\s+/g,'');
 let m=s.match(/(\d{1,2})[xX](\d{3,4})m?l/i);if(m)return {units:+m[1],ml:+m[2]};
 m=s.match(/(\d{3,4})m?l(\d{1,2})(?:Cn|Can|Bt|Btl|p|pk)/i);if(m)return {units:+m[2],ml:+m[1]};
 m=s.match(/(\d{1,2})p(?:k|ack)?(\d{3,4})ml/i);if(m)return {units:+m[1],ml:+m[2]};
 m=s.match(/(\d(?:\.\d+)?)L\b/i);if(m&&!/ml/i.test(s))return {units:1,ml:Math.round(+m[1]*1000)};
 m=s.match(/(\d{3,4})m?l/i);if(m)return {units:1,ml:+m[1]};
 return null;
}
const ABBR={mh:'mikes hard',hn:'high noon',xtrm:'extreme',xtr:'extreme',wc:'white claw',twist:'twisted',twst:'twisted',mich:'michelob',ult:'ultra',milw:'milwaukee',cdn:'canadian',frz:'freeze',blk:'black',hpy:'happy',whsky:'whisky',wsky:'whisky',wkend:'weekend',vpk:'variety',var:'variety',srge:'surge',cab:'cabernet',sauv:'sauvignon',chard:'chardonnay',chrd:'chardonnay',pnt:'pinot',gri:'grigio',grig:'grigio',merl:'merlot',shz:'shiraz',rsl:'riesling',ries:'riesling',stw:'strawberry',strw:'strawberry',rasp:'raspberry',rsp:'raspberry',mng:'mango',pnapl:'pineapple',wtrmln:'watermelon',lme:'lime',orng:'orange',xspic:'extra spicy',spic:'spicy',stl:'steel',ipa:'ipa',ale:'ale',pils:'pilsner',pilsnr:'pilsner',coor:'coors',heine:'heineken',corna:'corona',mgd:'miller genuine draft',lt:'light',lght:'light',lite:'light',ext:'extra',org:'original',ori:'original',orig:'original',prem:'premium',lgr:'lager',lagr:'lager',lger:'lager',bud:'bud',budwsr:'budweiser',smir:'smirnoff',wht:'white',blu:'blue',chry:'cherry',grp:'grapefruit',lmn:'lemon',lmade:'lemonade',pch:'peach',vod:'vodka',vodk:'vodka',sltz:'seltzer',seltz:'seltzer',hrd:'hard',sauvblan:'sauvignon',pinotgrig:'pinot'};
const STOP=/^(ml|can|cn|cans|each|x|btl|bt|bottle|bottles|pk|pack|the|and|vqa|of|de|la|le)$/;
const PHRASE=[[/\bTwist(?:ed)?\s*T\b/gi,'Twisted Tea'],[/\bW\s*C\b/g,'White Claw'],[/\bNutrl\b/gi,'Nutrl']];
const tokens=s=>PHRASE.reduce((x,[re,to])=>x.replace(re,to),String(s||'')).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/(\d)([A-Za-z])/g,'$1 $2').replace(/([A-Za-z])(\d)/g,'$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(t=>t.length>1&&!STOP.test(t)&&!/^\d+$/.test(t)).flatMap(t=>(ABBR[t]||t).split(' '));
// Rank catalogue products for an unmatched POS / delivery line. Owner confirms; never auto-applied.
function suggestProducts(name,products,limit=5,counted=null){
 const f=formatOf(name),nt=tokens(String(name||'').replace(/\s+[A-Z]{4}\s*$/,'')).filter(t=>t.length>1);// trailing Bulloch vendor code (LABA, MOLS) is not part of the product name
 return products.map(p=>{const pf=formatOf(p.name);let score=0;
  if(f&&pf){if(f.ml===pf.ml)score+=3;if(f.units===pf.units)score+=3;else if(f.units===1||pf.units===1)score-=1}
  const pt=tokens(p.name);const used=new Set();
  for(const t of nt){let i=pt.indexOf(t);if(i>=0){score+=3;used.add(i);continue}
   i=pt.findIndex((x,j)=>!used.has(j)&&t.length>=2&&(x.startsWith(t)||t.startsWith(x)));if(i>=0){score+=2;used.add(i)}}
  score-=0.75*(pt.length-used.size);
  const MOD=/^(light|ice|ultra|max|zero|dry|black|strong|extra|gold|lime|lemon|cherry|mango|peach|grapefruit|strawberry|raspberry|pineapple|watermelon|orange|blue|red|white|rose|pink|spicy|original|mixer|variety|surge)$/;
  for(const t of pt)if(MOD.test(t)&&!nt.includes(t))score-=2;for(const t of nt)if(MOD.test(t)&&!pt.includes(t))score-=2;
  if(counted&&counted.has(p.id))score+=1.5;
  return {p,score:Math.round(score*100)/100,packsPerUnit:f&&pf&&pf.units%f.units===0&&f.units<pf.units?f.units/pf.units:1}}).filter(x=>x.score>=4).sort((a,b)=>b.score-a.score).slice(0,limit);
}

// Canadian Tire "Full Product List" price workbook -> catalogue rows.
function parsePriceList(rows){
 const hi=rows.findIndex(r=>r&&r.some(v=>String(v||'').trim()==='LCBO #')&&r.some(v=>String(v||'').trim()==='Pack/Case'));
 if(hi<0)throw new Error('Could not find the "Full Product List" header row (LCBO #, UPC, Pack/Case).');
 const h=rows[hi].map(v=>String(v||'').trim());const col=n=>h.indexOf(n);
 const need=['LCBO #','UPC','Description','Pack/Case','Supplier','Unit Cost','Category'];for(const n of need)if(col(n)<0)throw new Error('Price list column missing: '+n);
 const seen=new Set(),out=[],skipped=[];
 for(const r of rows.slice(hi+1)){if(!r||!r[col('Description')])continue;
  const code=String(r[col('LCBO #')]??'').trim(),upc=String(r[col('UPC')]??'').replace(/\D/g,''),pack=Number(r[col('Pack/Case')]),sup=String(r[col('Supplier')]||'').trim().toUpperCase();
  const name=String(r[col('Description')]).trim();
  if(!/^\d+$/.test(code)||!Number.isInteger(pack)||pack<1){skipped.push(name+': missing LCBO # or Pack/Case');continue}
  if(seen.has('c'+code)||(upc&&seen.has('u'+upc))){skipped.push(name+': duplicate LCBO # or UPC');continue}
  seen.add('c'+code);if(upc)seen.add('u'+upc);
  const cost=Number(r[col('Unit Cost')]);
  const units=Number(r[col('Selling Units')]);
  out.push({name,upc:upc||null,supplier_code:code,supplier:sup==='LCBO'?'lcbo':sup==='TBS'?'beer_store':'other',supplier_packs_per_case:pack,retail_units_per_pack:Number.isInteger(units)&&units>0?units:1,brand:col('Brand')>=0&&r[col('Brand')]?String(r[col('Brand')]).trim():null,unit_cost:Number.isFinite(cost)?Math.round(cost*10000)/10000:null,category:String(r[col('Category')]||'').trim()||null});
 }
 return {products:out,skipped};
}

// Supplier delivery documents. Text PDFs are read here; photos are read by the scan-alcohol-delivery function.
// Both produce: {supplier, delivery_number, order_number, document_date, ship_to, lines:[{item_number,lcbo_item,description,qty_delivered,unit_code,cases_shipped}], warnings}
function parseDelivery(lines,kindHint){
 const text=lines.join('\n');
 const supplier=kindHint||(/beer\s*store|brewers\s*retail/i.test(text)?'beer_store':/\bLCBO\b/i.test(text)?'lcbo':null);
 const pick=re=>(text.match(re)||[])[1]||null;
 const out={supplier,delivery_number:pick(/DELIVERY\s*#\s*:?\s*(\d{5,})/i)||pick(/(?:Invoice|Delivery|Shipment)\s*(?:No\.?|Number|#)\s*:?\s*([A-Z0-9-]{5,})/i),order_number:pick(/ORDER\s*#\s*:?\s*(\d{5,})/i),
  document_date:(()=>{const m=text.match(/DATE:\s*(\d{2})\.(\d{2})\.(\d{4})/i);return m?`${m[3]}-${m[2]}-${m[1]}`:null})(),ship_to:null,lines:[],warnings:[]};
 // Beer Store bill of lading row: ITEM# LCBO# DESCRIPTION QTY Cnn CASES
 for(const l of lines){const m=l.match(/^\s*(\d{6,8})\s+(\d{4,7})\s+(.+?)\s+(\d{1,4})\s+(C\d{2})\s+(\d{1,4})\s*$/i);
  if(m)out.lines.push({item_number:m[1],lcbo_item:m[2],description:m[3].trim(),qty_delivered:+m[4],unit_code:m[5].toUpperCase(),cases_shipped:+m[6]})}
 if(!out.lines.length)out.warnings.push('No product lines could be read from this PDF text.');
 return out;
}
const codeKey=c=>String(c??'').replace(/\D/g,'').replace(/^0+/,'');
// Match document lines to the store catalogue by LCBO item # (then by remembered codes). Quantities are retail packs.
/* LCBO Grocery & Convenience pickup slip descriptions: "MICHELOB ULTRA 473ML 6TC CAN", "BUSCH LAGER 355ML 30UC CAN",
   "MAXIMUM ICE 473ML 473C CAN" (a single), "BUSCH BULLET 222ML 4IC CAN 15CV/LAY". Pack = the number before TC/UC/IC/C/B…;
   a pack number equal to the mL is a single. Words = what's left once sizes, pack codes and container words go. */
function descFormat(desc){const s=String(desc||'').toUpperCase();const ml=+(s.match(/(\d{3,4})\s*ML\b/)||[])[1]||null;if(!ml)return null;
 const pm=s.match(/\b(\d{1,4})\s*(?:TC|UC|IC|SC|TB|UB|C|B|CN|BT|BTL|CAN|PK)\b/);let units=pm?+pm[1]:1;if(units===ml||units>48)units=1;
 const words=s.toLowerCase().replace(/['’]/g,'').replace(/\d+(\.\d+)?/g,' ').replace(/\b(ml|tc|uc|ic|sc|tb|ub|c|b|cn|bt|btl|can|cans|bottle|bottles|pk|cv|lay|x)\b/g,' ').replace(/[^a-z%]+/g,' ').trim().split(/\s+/).filter(w=>w.length>1);
 return {ml,units,words}}
function nameMatch(desc,products){const f=descFormat(desc);if(!f||!f.words.length)return null;
 const hits=[];for(const p of products){if(p.active===false||p.parent_product_id)continue;const pf=formatOf(p.name);if(!pf||pf.ml!==f.ml||pf.units!==f.units)continue;
  const pw=coreName(p.name);if(!f.words.every(w=>pw.includes(w)))continue;hits.push({p,extra:pw.filter(w=>!f.words.includes(w)).length})}
 if(!hits.length)return null;hits.sort((a,b)=>a.extra-b.extra);
 // one clear best: the fewest extra words in the product name ("Labatt Blue" over "Labatt Blue Light"), and only one with that many
 if(hits.length>1&&hits[0].extra===hits[1].extra)return null;return hits[0].p}
// v81: a delivery line for a product the store doesn't have yet -> catalogue details ("COWBELL HAZY DAYS IPA, 473ML 6TC CAN" ->
// "Cowbell Hazy Days IPA 6X473 ml Can", 6 per pack, 4 packs a case). null when the line has no mL size (empties, deposits, fees).
const STD_CASE={1:24,4:6,6:4,8:3};
function newProductFromLine(l){
 const desc=String(l&&l.description||'').trim(),f=descFormat(desc);if(!f||!f.words.length||/\b(empt(y|ies)|returns?|deposit)\b/i.test(desc))return null;
 const base=desc.slice(0,desc.search(/\d{3,4}\s*ML\b/i)).replace(/\b(\d+\.\d+)\s*$/,'$1%').replace(/[\s,;-]+$/,'').trim();if(!/[a-z]{2}/i.test(base))return null;
 const cu=+(String(l.unit_code||'').match(/^C(\d{1,2})$/i)||[])[1]||0,units=cu>=1&&cu<=48?cu:f.units;
 const title=base.toLowerCase().replace(/(^|[\s\-\/(.])([a-z])/g,(m,a,b)=>a+b.toUpperCase()).replace(/\b(Ipa|Apa|Ddh|Vqa|Neipa)\b/g,x=>x.toUpperCase());
 const box=/\b(btl|bt|bottles?|tb|eb)\b|\d(TB|EB)\b/i.test(desc)?'Bottle':'Can';
 const cs=Number(l.cases_shipped),q=Number(l.qty_delivered);let ppc=Number(l.case_qty)||0;
 if(!ppc&&cs>0&&q>0&&Number.isInteger(q/cs)&&units*q/cs<=48)ppc=q/cs;
 if(!Number.isInteger(ppc)||ppc<1||ppc>200)ppc=STD_CASE[units]||1;
 return {name:`${title} ${units>1?units+'X':''}${f.ml} ml ${box}`,units,ppc}}
function mapDeliveryLines(doc,products,aliases){
 const byCode=new Map(),alias=new Map();
 for(const p of products)if(p.active!==false&&p.supplier_code)byCode.set(codeKey(p.supplier_code),p);
 for(const a of aliases||[])if(a.source!=='pos')alias.set(codeKey(a.alias_key),a);
 const matched=[],unmatched=[];
 for(const l of doc.lines||[]){
  const code=codeKey(l.lcbo_item);
  // LCBO Shipment Manifest prints cases, not packs: packs = Cases Shipped × Case Qty + loose Qty Shipped
  const fromCases=(l.qty_delivered==null||l.qty_delivered==='')&&l.cases_shipped!=null&&Number(l.case_qty)>0;
  const qty=fromCases?Number(l.cases_shipped)*Number(l.case_qty)+(Number(l.loose_shipped)||0):Number(l.qty_delivered);
  const label=`${l.description||'?'}${l.lcbo_item?' (LCBO '+l.lcbo_item+')':''} × ${Number.isFinite(qty)?qty:'?'}${l.unit_code?' '+l.unit_code:''}${fromCases?` (${l.cases_shipped} case${Number(l.cases_shipped)===1?'':'s'} of ${l.case_qty})`:''}`;
  let p=code&&byCode.get(code);if(!p&&code&&alias.has(code))p=products.find(x=>x.id===alias.get(code).product_id);
  let byName=false;if(!p&&l.description){p=nameMatch(l.description,products);byName=!!p}
  const ord=l.order_qty==null||l.order_qty===''?null:Number(l.order_qty);
  // LCBO pickup slip: nothing picked up on this line — nothing to add, but say so.
  if(Number(qty)===0&&ord>0){(doc._short=doc._short||[]).push({label:`${l.description||'?'} — ordered ${ord}, none picked up`,product:p||null,ordered:ord});continue}
  const warn=[];
  if(ord!=null&&Number.isFinite(qty)&&qty>0&&qty!==ord)warn.push(`ordered ${ord}, picked up ${qty}`);
  if(!Number.isFinite(qty)||qty<=0||qty!==Math.round(qty))warn.push('quantity unreadable');
  if(l.cases_ordered!=null&&l.cases_shipped!=null&&Number(l.cases_ordered)!==Number(l.cases_shipped))warn.push(`ordered ${l.cases_ordered} case(s) but ${l.cases_shipped} shipped`);
  if(p&&fromCases&&p.supplier_packs_per_case&&Number(l.case_qty)!==Number(p.supplier_packs_per_case))warn.push(`LCBO case holds ${l.case_qty} but the catalogue says ${p.supplier_packs_per_case} per case`);
  if(p&&!fromCases&&Number.isFinite(qty)&&l.cases_shipped!=null&&p.supplier_packs_per_case&&qty!==Number(l.cases_shipped)*p.supplier_packs_per_case)warn.push(`document says ${l.cases_shipped} case(s) but ${qty} packs ≠ ${l.cases_shipped}×${p.supplier_packs_per_case} per case`);
  const pu=l.unit_code&&/^C(\d+)/i.test(l.unit_code)?+l.unit_code.match(/\d+/)[0]:null;
  if(p&&pu&&p.retail_units_per_pack&&p.retail_units_per_pack>1&&pu!==p.retail_units_per_pack)warn.push(`pack size ${l.unit_code} differs from catalogue (${p.retail_units_per_pack})`);
  if(p)matched.push({product:p,packs:Number.isFinite(qty)?qty:0,code,label,warn,byName});else unmatched.push({code,label,qty,line:l});
 }
 const short=doc._short||[];delete doc._short;
 return {matched,unmatched,short};
}

// Pair single cans/bottles with the 12-pack (else 6-pack) of the same product and size, so singles are sold out of packs.
const coreName=n=>String(n||'').toLowerCase().replace(/['’]/g,'').replace(/\d+\s*x\s*\d+\s*m?l/g,' ').replace(/\d+(\.\d+)?\s*m?l\b/g,' ').replace(/\b(can|cans|ccan|bottle|bottles|btl|ml|pack|pk)\b/g,' ').replace(/[^a-z0-9%]+/g,' ').trim().split(/\s+/).filter(Boolean);
const GENERIC=new Set(['lager','ale','premium','india','pale','ipa','original','springs','beer']);
function linkSingles(products){
 const multis=products.filter(p=>(p.retail_units_per_pack===12||p.retail_units_per_pack===6));
 const links=[];
 for(const s of products){if((s.retail_units_per_pack||1)!==1)continue;const f=formatOf(s.name);if(!f||f.units!==1)continue;const sc=coreName(s.name);
  const same=multis.filter(m=>{const mf=formatOf(m.name);if(!mf||mf.ml!==f.ml)return false;const mc=coreName(m.name);
   if(mc.join(' ')===sc.join(' '))return true;
   // pack name is the single's name minus generic words (e.g. "Lowenbrau Lager" -> "Lowenbrau")
   return mc.length>0&&mc.every(t=>sc.includes(t))&&sc.filter(t=>!mc.includes(t)).every(t=>GENERIC.has(t))&&(!s.brand||!m.brand||s.brand===m.brand)});
  const pick=same.filter(m=>m.retail_units_per_pack===12);const best=(pick.length?pick:same.filter(m=>m.retail_units_per_pack===6));
  if(best.length===1)links.push({single:s,pack:best[0]});
 }
 return links;
}


// Head office "Nicotine Program Summary" workbook, one province tab (ON): sections (Tobacco, Vape, Cigars, Heated Tobacco,
// Smokeless Tobacco), each with Start Date | End Date | Manufacturer | Brand | Program Details | Manufacturer Investment |
// Adjustment Type | Comment. Merged cells come through blank, so dates / manufacturer / brand carry down; a row with only a
// brand adds that brand to the program above it (e.g. "Player's" under "Pall Mall – Lowest Price Point").
function nicDate(v){if(v==null||v==='')return null;if(v instanceof Date&&!isNaN(v))return new Date(Date.UTC(v.getFullYear(),v.getMonth(),v.getDate()+(v.getHours()>=12?1:0))).toISOString().slice(0,10);
 if(typeof v==='number'&&v>20000&&v<80000)return new Date(Math.round((v-25569)*864e5)).toISOString().slice(0,10);
 const s=String(v).trim();let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return `${m[1]}-${m[2]}-${m[3]}`;
 m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(m)return `${m[3]}-${m[1].padStart(2,'0')}-${m[2].padStart(2,'0')}`;return null}
function parseNicotineSummary(rows,sheet){const out=[];let section=null,start=null,end=null,maker=null,brand=null,title=null;
 const txt=v=>v==null?'':String(v).replace(/\s+/g,' ').trim();
 for(const r0 of rows){const r=(r0||[]).slice(0,9);const c=r.map(txt);if(!c.some(Boolean))continue;
  if(/program summary/i.test(c[0])){title=c[0];continue}
  if(c[0]&&!c.slice(1,8).some(Boolean)&&!nicDate(r[0])){section=c[0];start=end=maker=brand=null;continue}
  if(/^start date$/i.test(c[0]))continue;
  const s=nicDate(r[0]),e=nicDate(r[1]);if(s)start=s;if(e)end=e;if(c[2])maker=c[2];
  const brands=c[3]?String(r[3]).split(/\n|\s{2,}/).map(txt).filter(Boolean):null;
  if(!c[4]){if(brands&&out.length){const last=out[out.length-1];for(const p of out.filter(p=>p.group===last.group))p.brands.push(...brands)}continue}
  if(brands){brand=brands}
  const inv=c[5],per=(inv.match(/\/\s*(carton|pack|unit)/i)||[])[1]||null,amt=+(inv.replace(/[^\d.]/g,''))||null;
  const ret=c[7].match(/\$\s?([\d.]+)\s+on\s+every\s+(2\s*pack|pack|carton)/i);
  const size=(c[4].match(/\((\d{2})s(?:\s*only)?\)/i)||[])[1];
  const save=(c[4].match(/save\s*\$\s?([\d.]+)/i)||[])[1];
  const group=brands||!out.length?out.length:out[out.length-1].group;
  out.push({group,section,start,end,manufacturer:maker,brands:[...(brand||[])],details:c[4],investment:inv||null,investment_amount:amt,investment_per:per?per.toLowerCase():(typeof r[5]==='number'?'unit':null),
   type:c[6]&&c[6]!=='-'?c[6]:null,comment:c[7]||null,size:size?+size:null,save:save?+save:null,
   retailer_amount:ret?+ret[1]:null,retailer_per:ret?ret[2].replace(/\s+/g,'').toLowerCase():null,cartons_included:/cartons included/i.test(c[7]),
   gta_only:/gta sites only/i.test(c[4]),price_rule:/price|lowest price point/i.test(c[4])&&!/^(pods|device|disposable|combo)/i.test(c[4])})}
 return {title,sheet:sheet||null,programs:out}}

// A suggestion is pre-filled only when it is clearly the best AND the size / pack count agree with the POS item.
function confidentMatch(name,sugg){const t=sugg[0],u=sugg[1];if(!t||t.score<9||(u&&t.score-u.score<2))return false;const f=formatOf(name),pf=formatOf(t.p.name);if(f&&pf&&(f.ml!==pf.ml||f.units!==pf.units))return false;if(f&&!pf)return false;return true}
const api={newProductFromLine,descFormat,nameMatch,parseNicotineSummary,parseSalesAll,confidentMatch,mapDeliveryLines,codeKey,linkSingles,pdfTextLines,parseSalesMix,parsePriceList,parseDelivery,suggestProducts,formatOf,posKey};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.AlcoholParsers=api;
})(typeof window!=='undefined'?window:globalThis);
