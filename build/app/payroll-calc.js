/* StoreOps payroll maths (v44s). Pure functions – used by payroll.js and by the tests.
   Ontario rules used:
   - Work week Friday–Thursday (same as Ceridian's pay periods). Overtime after 44 hours in a work week, at 1.5×.
   - Public holiday pay = (regular wages + vacation pay payable in the 4 work weeks before the holiday's work week) ÷ 20.
   - Hours worked on a public holiday are paid at 1.5× (STAT 1.5) on top of holiday pay, and don't count toward overtime. */
(function(root){
const PAY={};
PAY.ANCHOR='2026-11-06';            // first day of a known Ceridian pay period (Friday)
PAY.OT_MIN=44*60;
const d2n=iso=>Math.round(Date.UTC(+iso.slice(0,4),+iso.slice(5,7)-1,+iso.slice(8,10))/86400000);
const n2d=n=>new Date(n*86400000).toISOString().slice(0,10);
PAY.add=(iso,days)=>n2d(d2n(iso)+days);
PAY.diff=(a,b)=>d2n(a)-d2n(b);
PAY.dow=iso=>new Date(d2n(iso)*86400000).getUTCDay();
PAY.weekStart=iso=>PAY.add(iso,-((PAY.dow(iso)+2)%7));          // the Friday on or before
PAY.r2=x=>Math.round((x+Number.EPSILON)*100)/100;

PAY.periodOf=iso=>{const k=Math.floor(PAY.diff(iso,PAY.ANCHOR)/14);const start=PAY.add(PAY.ANCHOR,k*14),end=PAY.add(start,13);
 return {start,end,submit:PAY.add(end,1),payday:PAY.add(end,7)}};
PAY.periodStarting=start=>PAY.periodOf(start);
/* v63: payday is the Thursday a week after each period ends (every 2 weeks) */
PAY.isPayday=iso=>((PAY.diff(iso,PAY.add(PAY.ANCHOR,20))%14)+14)%14===0;
/* the period to work on: the one that just ended until it is sent, otherwise the current one */
PAY.defaultPeriod=(today,submitted)=>{const cur=PAY.periodOf(today),prev=PAY.periodOf(PAY.add(cur.start,-1));
 return (!submitted?.has(prev.start)&&today<=prev.payday)?prev:cur};

/* Ontario's nine public holidays */
function nthDow(y,m,dow,n){const first=n2d(d2n(`${y}-${String(m).padStart(2,'0')}-01`));const off=(dow-PAY.dow(first)+7)%7;return PAY.add(first,off+7*(n-1))}
function easter(y){const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1;return `${y}-${String(mo).padStart(2,'0')}-${String(da).padStart(2,'0')}`}
PAY.holidays=y=>{const vic=(()=>{let d=`${y}-05-24`;while(PAY.dow(d)!==1)d=PAY.add(d,-1);return d})();
 return [[`${y}-01-01`,"New Year's Day"],[nthDow(y,2,1,3),'Family Day'],[PAY.add(easter(y),-2),'Good Friday'],[vic,'Victoria Day'],[`${y}-07-01`,'Canada Day'],
  [nthDow(y,9,1,1),'Labour Day'],[nthDow(y,10,1,2),'Thanksgiving'],[`${y}-12-25`,'Christmas Day'],[`${y}-12-26`,'Boxing Day']].map(([date,name])=>({date,name}))};
PAY.table=null;   // [{date,name}] from the stat_holidays table; years not in it use the built-in list
PAY.setHolidays=list=>{PAY.table=list&&list.length?list.map(h=>({date:h.date,name:h.name})).sort((x,y)=>x.date.localeCompare(y.date)):null};
PAY.holidaysBetween=(a,b)=>{const out=[];for(let y=+a.slice(0,4);y<=+b.slice(0,4);y++){const t=PAY.table&&PAY.table.filter(h=>h.date.startsWith(y+'-'));for(const h of (t&&t.length?t:PAY.holidays(y)))if(h.date>=a&&h.date<=b)out.push(h)}return out};
PAY.ROSTER=['Catherine','Bre','Nirali','Parmpal','Jacquie','Paloma','Paige','Michayla','Christine','Starr','Julia','Corey'];
PAY.rosterSort=(a,b)=>{const ia=PAY.ROSTER.findIndex(n=>n.toLowerCase()===String(a).toLowerCase()),ib=PAY.ROSTER.findIndex(n=>n.toLowerCase()===String(b).toLowerCase());return (ia<0?99:ia)-(ib<0?99:ib)||String(a).localeCompare(String(b))};

PAY.shiftMinutes=(start,end)=>{const a=String(start).slice(0,5).split(':').map(Number),b=String(end).slice(0,5).split(':').map(Number);let m=(b[0]*60+b[1])-(a[0]*60+a[1]);if(m<0)m+=1440;return m};
PAY.applyBreak=(min,rule)=>rule==='30over5'&&min>300?min-30:min;

/* ---------- Ceridian pay stub page ---------- */
const num=s=>{const v=parseFloat(String(s).replace(/,/g,''));return Number.isFinite(v)?v:null};
const isNum=s=>/^-?[\d,]*\.\d+$|^-?\d[\d,]*$/.test(s);
const ymd=s=>s?s.replace(/\//g,'-'):null;
/* rows: [[{x,s},…],…] top to bottom, items left to right (from pdf.js). Returns null for pages that aren't a stub. */
PAY.parseStubRows=rows=>{
 const lines=rows.map(r=>r.map(i=>i.s).join(' '));const all=lines.join('\n');
 const em=all.match(/Employee #\s*(\d+)/);if(!em)return null;
 const head=rows.find(r=>r.some(i=>/Employee #/.test(i.s)));const name=head.map(i=>i.s).join(' ').split(/Employee #/)[0].trim();
 const g=re=>(all.match(re)||[])[1]||null;
 const st={employee_no:em[1],full_name:name,period_start:ymd(g(/Period Start\s+(\d{4}\/\d{2}\/\d{2})/)),period_end:ymd(g(/Period End\s+(\d{4}\/\d{2}\/\d{2})/)),
  payday:ymd(g(/Payday\s+(\d{4}\/\d{2}\/\d{2})/)),sequence_no:g(/Sequence\s+(\S+)/),employer:g(/Employer #\s*(\S+)/),lines:[]};
 // earnings / deduction lines: the earnings block is left of x≈280, deductions right of it
 let inBody=false,afterSummary=false;const totals=[];
 for(const r of rows){const txt=r.map(i=>i.s).join(' ');
  if(/^TYPE\b/.test(txt)){inBody=true;continue}
  if(/^SUMMARY\b/.test(txt)){inBody=false;afterSummary=true;continue}
  if(afterSummary){const n=r.filter(i=>isNum(i.s));if(n.length===3&&!r.some(i=>/[A-Za-z]/.test(i.s)))totals.push(n.map(i=>num(i.s)));continue}
  if(!inBody)continue;
  const cols=[r.filter(i=>i.x<280),r.filter(i=>i.x>=280&&i.x<440),r.filter(i=>i.x>=440)];
  cols.forEach((c,ci)=>{if(!c.length)return;const words=c.filter(i=>!isNum(i.s)),nums=c.filter(i=>isNum(i.s));if(!words.length)return;
   let type=words.map(i=>i.s).join(' '),mult=null;const m=type.match(/^(.*?)\s+(\d\.\d)$/);if(m){type=m[1];mult=num(m[2])}
   // a lone number right after the type can be the multiplier (e.g. "REG 1.0" split into two items)
   if(mult===null&&nums.length&&/^\d\.\d$/.test(nums[0].s)&&nums[0].x<80){mult=num(nums.shift().s)}
   const v=nums.map(i=>num(i.s));const ln={type,mult,kind:ci===0?'earning':'deduction',hours:null,rate:null,amount:null,ytd:null};
   if(ci===0){if(v.length>=4){[ln.hours,ln.rate,ln.amount,ln.ytd]=v.slice(-4)}else if(v.length===3){[ln.hours,ln.amount,ln.ytd]=v}else if(v.length===2){[ln.amount,ln.ytd]=v}else if(v.length===1)ln.ytd=v[0]}
   else{if(v.length>=2){[ln.amount,ln.ytd]=v.slice(-2)}else if(v.length===1)ln.ytd=v[0]}
   st.lines.push(ln)})}
 const E=st.lines.filter(l=>l.kind==='earning');const sum=f=>PAY.r2(E.filter(f).reduce((n,l)=>n+(l.amount||0),0));
 st.reg_hours=PAY.r2(E.filter(l=>l.type==='REG').reduce((n,l)=>n+(l.hours||0),0));
 st.reg_amount=sum(l=>l.type==='REG'||l.type==='SALARY');
 st.vac_amount=sum(l=>/^VAC\.?PAY/.test(l.type));
 st.stat_amount=sum(l=>/^STAT/.test(l.type));
 st.rate=E.find(l=>l.type==='REG'&&l.rate)?.rate??null;
 st.salaried=E.some(l=>l.type==='SALARY');
 st.vac_mode=E.some(l=>/^VACACC/.test(l.type))||st.lines.some(l=>/^VACACC/.test(l.type))?'banked':'paid';
 st.vac_pct=st.vac_amount>0&&st.reg_amount>0?(Math.abs(st.vac_amount/st.reg_amount-0.06)<0.004?6:4):null;
 if(totals[0]){[st.gross,st.deductions,st.net]=totals[0]}else{st.gross=null;st.net=null}
 return st};

/* POS "Retail Item Report" PDF (one per supplier): name, barcode, retail, catalog (case) cost, package, margin, supplier, supplier product code.
   rows as from pdf.js: [[{x,s}]]. Names wrap onto the next line(s) at the same indent (x≈41); category headings sit at x≈36. */
PAY.parseRetailItemReport=pages=>{
 const items=[];let last=null,cat=[],catOpen=false,unit=null,supplierHdr=null,ageX=null;
 const money=v=>{const m=String(v||'').replace(/[$,\s]/g,'');const n=parseFloat(m);return Number.isFinite(n)?n:null};
 const isHeader=t=>/^(Retail Item Report|Business Unit:|Category:|Supplier:|Supplier Item:|Retail Item Name|Page \d)/i.test(t)||/Report Date:/i.test(t);
 for(const rows of pages)for(const r of rows){
  const txt=r.map(i=>i.s).join(' ').trim();if(!txt)continue;
  const bu=txt.match(/Business Unit:\s*(\S+)/i);if(bu)unit=bu[1];const sh=txt.match(/^Supplier:\s*(.+)$/i);if(sh)supplierHdr=sh[1].trim();
  if(/^Retail Item Name/i.test(txt)){const a=r.find(i=>/^Min Age/i.test(i.s));ageX=a?a.x:null}
  if(isHeader(txt))continue;
  const bc=r.find(i=>i.x>=110&&i.x<200&&/^\d{8,14}$/.test(i.s));
  if(bc){
   const name=r.filter(i=>i.x<bc.x).map(i=>i.s).join(' ');
   const col=(a,b)=>r.filter(i=>i.x>=a&&i.x<b).map(i=>i.s).join(' ');
   let ms=col(400,680),retail=money(col(200,290)),caseCost=money(col(290,345)),pack=money(col(345,420)),code=col(680,900).trim();
   // Read the columns in order after the barcode (Retail $, Catalog Cost $, Package, Margin%Supplier, Supplier Product Code):
   // reports from different suppliers print them at different widths (ITL adds a Min Age column), so fixed positions misread.
   const rest=r.filter(i=>i.x>bc.x&&(ageX==null||i.x<ageX-4)).sort((a,b)=>a.x-b.x),mon=rest.filter(i=>/^\(?-?\$[\d,]*\.?\d*\)?$/.test(i.s)),mi=rest.findIndex(i=>i.s.includes('%'));
   if(mon.length>=2&&mi>=0){retail=money(mon[0].s);caseCost=money(mon[1].s);const pk=rest.slice(0,mi).find(i=>/^\d+(\.\d+)?$/.test(i.s));pack=pk?money(pk.s):null;ms=rest[mi].s;code=rest.slice(mi+1).map(i=>i.s).join(' ').trim()}
   const sup=(ms.split('%').slice(1).join('%')||'').trim();
   last={barcode:bc.s,name,retail_price:retail,case_cost:caseCost,pack,pb_cost:caseCost!=null&&pack>0?Math.round(caseCost/pack*10000)/10000:null,supplier:sup||supplierHdr,vendor_code:code||null,department:cat.join(' ').split('/')[0].trim()||null};
   items.push(last);catOpen=false;continue}
  const x=Math.min(...r.map(i=>i.x));
  if(last&&x>=38.5&&x<60&&!catOpen){   // name (and sometimes the supplier / code columns) carried onto the next line
   const part=(a,b)=>r.filter(i=>i.x>=a&&i.x<b).map(i=>i.s).join(' ').trim();
   last.name=(last.name+' '+part(0,110)).trim();const sp=part(400,680),cd=part(680,900);
   if(sp)last.supplier=((last.supplier||'')+' '+sp).trim();if(cd)last.vendor_code=((last.vendor_code||'')+cd).trim();continue}
  // a category heading (may take two lines)
  if(!catOpen){cat=[];catOpen=true}cat.push(txt);last=null}
 for(const it of items){
  // several linked supplier items print in the supplier column ("… Meat 20018/20019/20021"): use the first as the code
  const multi=String(it.supplier||'').match(/\s(\d{3,}(?:\/\d{3,})+)(?=\s|$)/);if(multi){it.supplier=(it.supplier.slice(0,multi.index)+it.supplier.slice(multi.index+multi[0].length)).replace(/\s+/g,' ').trim();if(!it.vendor_code)it.vendor_code=multi[1].split('/')[0]}
  if(supplierHdr&&it.supplier&&supplierHdr.startsWith(it.supplier))it.supplier=supplierHdr;
  // A carton barcode ("…, Carton 10") is sold as the whole carton: its cost is the full case cost, not case ÷ package.
  if(/,?\s*Carton\s*\d+\s*$/i.test(it.name)&&it.case_cost!=null)it.pb_cost=it.case_cost;
  it.name=it.name.replace(/,?\s*Each\s*$/i,'').replace(/\s+,/g,',').replace(/\s+/g,' ').trim();it.name=it.name.slice(0,120)}
 return {items,business_unit:unit,supplier:supplierHdr}};

/* Match "LAST FIRST" from Ceridian to StoreOps names */
PAY.nameKey=s=>String(s||'').toLowerCase().replace(/[^a-z\s'-]/g,' ').split(/\s+/).filter(Boolean).sort().join(' ');
PAY.matchName=(stubName,people)=>{const k=PAY.nameKey(stubName);const exact=people.filter(p=>PAY.nameKey(p.full_name)===k);if(exact.length===1)return {person:exact[0],sure:true};
 const toks=new Set(k.split(' '));let best=null,score=0;for(const p of people){const pt=PAY.nameKey(p.full_name).split(' ');const s=pt.filter(t=>toks.has(t)).length;if(s>score){score=s;best=p}}
 return score?{person:best,sure:false}:{person:null,sure:false}};

/* ---------- The worksheet ----------
 input: {period:{start,end}, people:[{id,name,store_id,rate,vac_pct,vac_mode,salaried}],
         shifts:[{employee_id,store_id,work_date,minutes,label,source}]  (all shifts from period.start-35 to period.end, breaks already applied)
         fixes:{'empId|date':{minutes,missed,note,uncertain}}, stubs:[{profile_id,period_start,period_end,payday,reg_hours,reg_amount,vac_amount}],
         storeWeeksWithData:Set('storeId|weekStart'), otHours (default 44), includeVacation (default true) }  */
PAY.compute=inp=>{
 const {period,people,shifts,fixes={},stubs=[]}=inp;const OT=(inp.otHours??44)*60,incVac=inp.includeVacation!==false;
 const hols=PAY.holidaysBetween(period.start,period.end);const holSet=new Set(hols.map(h=>h.date));
 const byEmpDay=new Map();for(const s of shifts){const k=s.employee_id+'|'+s.work_date;const e=byEmpDay.get(k)||{minutes:0,shifts:[]};e.minutes+=s.minutes;e.shifts.push(s);byEmpDay.set(k,e)}
 const dayMin=(emp,date)=>{const f=fixes[emp+'|'+date];if(f)return f.missed?0:f.minutes;return byEmpDay.get(emp+'|'+date)?.minutes||0};
 const scheduledOn=(emp,date)=>!!byEmpDay.get(emp+'|'+date)||!!(fixes[emp+'|'+date]&&!fixes[emp+'|'+date].missed);
 const weeks=[period.start,PAY.add(period.start,7)];
 const rows=[],errors=[];
 for(const p of people){
  const days=[];for(let d=period.start;d<=period.end;d=PAY.add(d,1)){const k=p.id+'|'+d;const sch=byEmpDay.get(k);const fix=fixes[k]||null;const minutes=dayMin(p.id,d);
   const uncertain=!!fix?.uncertain||(sch?.shifts||[]).some(x=>/\?/.test(x.label||''));
   const edited=!!fix&&(fix.missed||fix.minutes!==(sch?.minutes||0));
   days.push({date:d,minutes,scheduled:sch?.minutes||0,shifts:sch?.shifts||[],fix,holiday:hols.find(h=>h.date===d)||null,uncertain,edited})}
  const worked=days.reduce((n,d)=>n+d.minutes,0);
  if(!worked&&!p.always&&!hols.length)continue;
  const row={person:p,days,reg:0,ot:0,stat15:0,stat10:0,stat10Hours:0,stats:[],flags:[],weeks:[]};
  for(const ws of weeks){let other=0,hol=0,all=0;for(let i=0;i<7;i++){const d=PAY.add(ws,i),m=dayMin(p.id,d);all+=m;if(holSet.has(d))hol+=m;else other+=m}
   const ot=Math.max(0,other-OT);row.weeks.push({start:ws,total:all/60,holiday:hol/60,ot:ot/60});row.reg+=Math.min(other,OT);row.ot+=ot;row.stat15+=hol}
  if(p.salaried){row.flags.push('Salaried — Ceridian pays the salary; hours shown for your records only.')}
  const vacF=p.vac_mode==='paid'&&incVac?(p.vac_pct||4)/100:0;
  for(const h of hols){
   const hw=PAY.weekStart(h.date),lb=[];let wages=0,hours=0;
   for(let k=4;k>=1;k--){const ws=PAY.add(hw,-7*k),we=PAY.add(ws,6);
    const stub=stubs.find(s=>s.profile_id===p.id&&s.period_start<=ws&&we<=s.period_end);
    if(stub){const share=7/(PAY.diff(stub.period_end,stub.period_start)+1);const hrs=Number(stub.reg_hours||0)*share;const w=(Number(stub.reg_amount||0)+(p.vac_mode==='paid'&&incVac?Number(stub.vac_amount||0):0))*share;
     lb.push({week:ws,hours:PAY.r2(hrs),wages:PAY.r2(w),source:'pay stub (paid '+stub.payday+')'});hours+=hrs;wages+=w;continue}
    const lbHol=new Set(PAY.holidaysBetween(ws,we).map(x=>x.date));let m=0;for(let i=0;i<7;i++){const d=PAY.add(ws,i);if(!lbHol.has(d))m+=dayMin(p.id,d)}   // hours on an earlier stat are premium pay, not regular wages
    const regM=Math.min(m,OT);const w=regM/60*(p.rate||0)*(1+vacF);
    const known=inp.storeWeeksWithData?[...inp.storeWeeksWithData].some(x=>x.endsWith('|'+ws)):true;
    lb.push({week:ws,hours:PAY.r2(regM/60),wages:PAY.r2(w),source:m?'schedule':(known?'no shifts':'no schedule in StoreOps'),missing:!m&&!known});hours+=regM/60;wages+=w}
   const statHours=PAY.r2(hours/20*(1+vacF));const pay=PAY.r2(wages/20);
   row.stat10+=pay;row.stat10Hours+=statHours;row.stats.push({holiday:h,pay,hours:statHours,baseHours:PAY.r2(hours),vacPct:vacF*100,weeks:lb,workedMin:dayMin(p.id,h.date)});
   if(lb.some(w=>w.missing))row.flags.push(`${h.name}: StoreOps has no schedule for some of the 4 weeks before it, so stat pay may be too low. Upload those schedules or the pay stubs, or check the amount.`);
   if(p.vac_mode==='banked')row.flags.push(`${h.name}: vacation pay is banked for this person, so it isn't in their stat pay. Add it if they took vacation in the 4 weeks before.`);
   let before=null,after=null;for(let i=1;i<=14&&!before;i++){const d=PAY.add(h.date,-i);if(scheduledOn(p.id,d)||fixes[p.id+'|'+d]?.missed)before=d}
   for(let i=1;i<=14&&!after;i++){const d=PAY.add(h.date,i);if(scheduledOn(p.id,d)||fixes[p.id+'|'+d]?.missed)after=d}
   for(const [d,w] of [[before,'before'],[after,'after']])if(d&&fixes[p.id+'|'+d]?.missed)row.flags.push(`${h.name}: missed their shift on ${d} (their ${w==='before'?'last shift before':'first shift after'} the stat). Without a good reason, like being sick, they may not get stat pay — check before sending.`);
   if(fixes[p.id+'|'+h.date]?.missed)row.flags.push(`${h.name}: was scheduled on the stat but missed it. Without a good reason they may not get stat pay — check before sending.`);
  }
  for(const d of days)if(d.uncertain)row.flags.push(`${d.date}: marked “not sure” — check this day against the paper schedule.`);
  if(!p.rate&&!p.salaried&&worked)row.flags.push('No hourly rate yet — upload a pay stub or enter the rate.');
  if(!worked&&!p.always&&!row.stat10Hours)continue;   // nothing to pay this period
  row.flags=[...new Set(row.flags)];
  row.edited=days.filter(d=>d.edited).length;row.uncertain=days.filter(d=>d.uncertain).length;
  row.reg=PAY.r2(row.reg/60);row.ot=PAY.r2(row.ot/60);row.stat15=PAY.r2(row.stat15/60);row.stat10=PAY.r2(row.stat10);row.stat10Hours=PAY.r2(row.stat10Hours);
  row.total=PAY.r2(worked/60);
  // self-check: totals must equal the sum of the days, and regular + overtime + stat hours must equal the total
  const sumDays=PAY.r2(days.reduce((n,d)=>n+d.minutes/60,0)),sumWeeks=PAY.r2(row.weeks.reduce((n,w)=>n+w.total,0));
  if(Math.abs(sumDays-row.total)>0.001||Math.abs(sumWeeks-row.total)>0.001||Math.abs(row.reg+row.ot+row.stat15-row.total)>0.011)errors.push(`${p.name}: totals don't add up (days ${sumDays}, weeks ${sumWeeks}, reg+OT+stat ${PAY.r2(row.reg+row.ot+row.stat15)}, total ${row.total})`);
  row.estimate=p.rate?PAY.r2((row.reg+row.stat15*1.5+row.ot*1.5)*p.rate+row.stat10):null;
  rows.push(row)}
 rows.sort((a,b)=>PAY.rosterSort(a.person.name,b.person.name));
 return {holidays:hols,rows,errors,otHours:OT/60,includeVacation:incVac}};

root.PAY=PAY;if(typeof module!=='undefined')module.exports=PAY;
})(typeof window!=='undefined'?window:globalThis);
