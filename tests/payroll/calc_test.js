const PAY=require('/home/claude/build/app/payroll-calc.js');let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' — '+JSON.stringify(x)))};
ok('periods line up with Ceridian (Nov 6–19, payday Nov 26, send Nov 20)',JSON.stringify(PAY.periodOf('2026-11-12'))===JSON.stringify({start:'2026-11-06',end:'2026-11-19',submit:'2026-11-20',payday:'2026-11-26'}),PAY.periodOf('2026-11-12'));
ok('today Dec 4: the Nov 20–Dec 3 period is the one due',PAY.defaultPeriod('2026-12-04',new Set()).start==='2026-11-20');
ok('once sent, the current period shows',PAY.defaultPeriod('2026-12-04',new Set(['2026-11-20'])).start==='2026-12-04');
ok('weeks start on Friday',PAY.weekStart('2026-12-25')==='2026-12-25'&&PAY.weekStart('2026-12-31')==='2026-12-25'&&PAY.weekStart('2026-12-24')==='2026-12-18');
const h26=PAY.holidays(2026).map(h=>h.date).join(',');ok('2026 Ontario holidays',h26==='2026-01-01,2026-02-16,2026-04-03,2026-05-18,2026-07-01,2026-09-07,2026-10-12,2026-12-25,2026-12-26',h26);
const h27=PAY.holidays(2027).map(h=>h.date).join(',');ok('2027 Ontario holidays',h27==='2027-01-01,2027-02-15,2027-03-26,2027-05-24,2027-07-01,2027-09-06,2027-10-11,2027-12-25,2027-12-26',h27);
// Christmas period Dec 18–31 2026
const period=PAY.periodOf('2026-12-20');ok('Christmas period is Dec 18–31',period.start==='2026-12-18'&&period.end==='2026-12-31');
const shifts=[];const add=(emp,d,h)=>shifts.push({employee_id:emp,store_id:'S',work_date:d,minutes:h*60});
// A: $20/h, 30 h a week for the 4 weeks before Christmas week (Nov 27–Dec 24), works 8h on Christmas, 50 h in week 1 of period
for(let w=0;w<3;w++)for(let i=0;i<5;i++)add('A',PAY.add('2026-11-27',w*7+i),6);
// period week 1 Dec 18–24: 5 x 10h = 50h → 44 reg, 6 OT
for(let i=0;i<5;i++)add('A',PAY.add('2026-12-18',i),10);
add('A','2026-12-25',8);add('A','2026-12-27',8);
const A={id:'A',name:'Alex',store_id:'S',rate:20,vac_pct:4,vac_mode:'paid'};
let r=PAY.compute({period,people:[A],shifts});const a=r.rows[0];
ok('two stats in the Christmas period',r.holidays.length===2);
// Dec 18-24 overlaps lookback week 4 (Dec18-24) which has 50h → capped 44h regular: weeks: Nov27,Dec4,Dec11 = 30h each, Dec18 = 44h(after cap)
const expect=(30*3+44)*20*1.04/20;
ok('Christmas pay = 4 weeks regular wages + 4% vacation ÷ 20',Math.abs(a.stats[0].pay-PAY.r2(expect))<0.01,[a.stats[0].pay,expect]);
ok('Boxing Day uses the same 4 weeks',a.stats[1].pay===a.stats[0].pay);
ok('Christmas hours go to STAT 1.5, not regular',a.stat15===8);
ok('overtime: 50 h week → 6 h OT; week 2 has 8 regular',a.ot===6&&a.reg===52,[a.reg,a.ot]);
ok('STAT 1.0 total is both stats',Math.abs(a.stat10-2*PAY.r2(expect))<0.02);
// missed shift before the stat → flag
r=PAY.compute({period,people:[A],shifts,fixes:{'A|2026-12-22':{minutes:0,missed:true}}});
r=PAY.compute({period,people:[A],shifts,fixes:{'A|2026-12-22':{minutes:0,missed:true}}});
ok('missing a shift reduces hours',r.rows[0].reg===48&&r.rows[0].ot===0,[r.rows[0].reg,r.rows[0].ot]);
r=PAY.compute({period,people:[A],shifts,fixes:{'A|2026-12-27':{minutes:0,missed:true}}});
ok('missed first shift after Boxing Day is flagged',r.rows[0].flags.some(f=>/Boxing Day: missed their shift on 2026-12-27/.test(f)),r.rows[0].flags);
// pay stub used for lookback weeks it covers
const stubs=[{profile_id:'A',period_start:'2026-11-20',period_end:'2026-12-03',payday:'2026-12-10',reg_amount:1000,vac_amount:40},{profile_id:'A',period_start:'2026-12-04',period_end:'2026-12-17',payday:'2026-12-24',reg_amount:1200,vac_amount:48}];
r=PAY.compute({period,people:[A],shifts,stubs});const s0=r.rows[0].stats[0];
// weeks Nov27 (stub1 half=520), Dec4 (stub2 half=624), Dec11 (624), Dec18 schedule 44h*20*1.04=915.2
ok('stubs used for weeks they cover',Math.abs(s0.pay-PAY.r2((520+624+624+915.2)/20))<0.01,s0);
// banked vacation → no vac, flag
r=PAY.compute({period,people:[{...A,vac_mode:'banked'}],shifts});
ok('banked vacation left out and flagged',Math.abs(r.rows[0].stats[0].pay-PAY.r2((30*3+44)*20/20))<0.01&&r.rows[0].flags.some(f=>/banked/.test(f)));
// nobody hours in lookback with no data → missing flag
r=PAY.compute({period,people:[{...A}],shifts:shifts.filter(s=>s.work_date>='2026-12-18'),storeWeeksWithData:new Set(['S|2026-12-18'])});
ok('missing schedules before the stat are flagged',r.rows[0].flags.some(f=>/no schedule for some of the 4 weeks/.test(f)));
// break rule
ok('30-min break rule',PAY.applyBreak(480,'30over5')===450&&PAY.applyBreak(300,'30over5')===300&&PAY.applyBreak(480,'none')===480);
ok('overnight shift minutes',PAY.shiftMinutes('22:00','06:00')===480);
// name matching
const people=[{id:1,full_name:'Christine Norman'},{id:2,full_name:'Chris North'}];
ok('LAST FIRST matches',PAY.matchName('NORMAN CHRISTINE',people).person?.id===1&&PAY.matchName('NORMAN CHRISTINE',people).sure);
ok('partial name is only a suggestion',PAY.matchName('NORMAN CHRIS',people).sure===false);
console.log(`${pass}/${pass+fail} passed`);
// --- v44t additions ---
{const P2=PAY.periodOf('2026-12-20');const sh=[];const ad=(e,d,h,label)=>sh.push({employee_id:e,store_id:'S',work_date:d,minutes:h*60,label});
 for(let w=0;w<4;w++)for(let i=0;i<5;i++)ad('B',PAY.add('2026-11-20',w*7+i),8);   // Nov20..Dec17: 40h/wk
 for(let i=0;i<5;i++)ad('B',PAY.add('2026-11-27',21+i),8);                           // Dec 18-22 40h (week before Xmas week)
 ad('B','2026-12-28',9,'9am-6pm?');
 const B={id:'B',name:'Bre',store_id:'S',rate:20,vac_pct:4,vac_mode:'paid'};
 let r=PAY.compute({period:P2,people:[B],shifts:sh,otHours:40});let b=r.rows[0];
 ok('overtime threshold is a setting (40)',b.weeks[0].ot===0&&b.ot===0&&r.otHours===40);
 r=PAY.compute({period:P2,people:[B],shifts:sh.concat([{employee_id:'B',store_id:'S',work_date:'2026-12-23',minutes:120}]),otHours:40});
 ok('42 h week with threshold 40 → 2 h OT',r.rows[0].ot===2,r.rows[0].weeks);
 r=PAY.compute({period:P2,people:[B],shifts:sh});b=r.rows[0];
 ok('stat hours = 4 weeks regular hours ÷ 20 × 1.04',b.stats[0].hours===PAY.r2(160/20*1.04)&&b.stats[0].baseHours===160,b.stats[0]);
 r=PAY.compute({period:P2,people:[B],shifts:sh,includeVacation:false});
 ok('vacation switch off → 8 h',r.rows[0].stats[0].hours===8&&r.rows[0].stats[0].pay===160);
 ok('"?" in a shift is flagged',b.days.find(d=>d.date==='2026-12-28').uncertain&&b.flags.some(f=>/2026-12-28: marked/.test(f)));
 r=PAY.compute({period:P2,people:[B],shifts:sh,fixes:{'B|2026-12-21':{minutes:6*60,missed:false,uncertain:false}}});
 ok('changed day counted as edited',r.rows[0].edited===1&&r.rows[0].total===47);
 ok('totals self-check passes',r.errors.length===0,r.errors);
 // off for the whole period but worked the 4 weeks before → still gets stat pay
 const sh2=sh.filter(x=>x.work_date<'2026-12-18');r=PAY.compute({period:P2,people:[B],shifts:sh2});
 ok('person on vacation over Christmas still gets stat pay',r.rows.length===1&&r.rows[0].total===0&&r.rows[0].stat10Hours>0,r.rows);
 ok('roster order',['Julia','Catherine','Zed','Bre','Corey'].sort(PAY.rosterSort).join()==='Catherine,Bre,Julia,Corey,Zed');
 PAY.setHolidays([{date:'2026-12-25',name:'Xmas (table)'}]);ok('holiday table used when present',PAY.holidaysBetween('2026-12-01','2026-12-31').map(h=>h.name).join()==='Xmas (table)');
 ok('built-in list for years not in table',PAY.holidaysBetween('2028-01-01','2028-01-02').length===1);PAY.setHolidays(null);
 {const R=(y,a)=>a.map(([x,s])=>({x,s}));const pages=[[R(0,[[36,'Business Unit: 1053']]),R(0,[[36,'Supplier: Great Canadian Meat Compay / Meat Snax']]),R(0,[[36,'Meat Snacks']]),
  R(0,[[41,'All Beef Pepp 40g'],[129,'825382105033'],[247,'$3.79'],[319,'$45.40'],[359,'20.000000'],[488,'40.11%Great Canadian Meat Compay / Meat'],[697,'10503']]),R(0,[[41,'GCMC, Each'],[516,'Snax']]),
  R(0,[[41,'Beef Jrk Strp 225g'],[129,'825382200189'],[243,'$19.99'],[323,'$11.99'],[361,'1.000000'],[488,'40.02%Great Canadian Meat Compay / Meat 20018/20019/20021']]),R(0,[[41,'GCMC, Each'],[516,'Snax']])]];
  const it=PAY.parseRetailItemReport(pages).items;
  ok('wrapped supplier stays out of the item name',it[0].name==='All Beef Pepp 40g GCMC'&&it[0].supplier==='Great Canadian Meat Compay / Meat Snax'&&it[0].pb_cost===2.27);
  ok('several linked supplier codes: first one used',it[1].vendor_code==='20018'&&it[1].name==='Beef Jrk Strp 225g GCMC'&&it[1].supplier==='Great Canadian Meat Compay / Meat Snax')}
 console.log(`${pass}/${pass+fail} passed`)}
