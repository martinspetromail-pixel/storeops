// Unit tests for build/app/price-math.js (v68 price comparison). Run: node tests/pricecompare/math_test.js
const path=require('path');const M=require(path.join(__dirname,'../../build/app/price-math.js'));
let pass=0,fail=0;const ok=(name,c,info)=>{if(c){pass++;console.log('PASS',name)}else{fail++;console.log('FAIL',name,info===undefined?'':JSON.stringify(info))}};
const T='2026-12-16';const chk=(o)=>({status:'ok',in_stock:'unknown',price_date:T,...o});
const near=(a,b)=>Math.abs(a-b)<0.005;

// unit cost = pack price ÷ sellable units
let u=M.pcUnitCost(chk({regular_price:21.60}),12,T);ok('case of 12 at $21.60 = $1.80 each',near(u.unit,1.80),u);
u=M.pcUnitCost(chk({regular_price:2.97,sale_price:2.50,sale_ends:'2026-12-20'}),1,T);ok('sale on: $2.50 each, regular $2.97 kept',near(u.unit,2.50)&&near(u.regUnit,2.97)&&u.deal,u);
u=M.pcUnitCost(chk({regular_price:2.97,sale_price:2.50,sale_ends:'2026-12-10'}),1,T);ok('sale ended: back to $2.97',near(u.unit,2.97)&&!u.deal,u);
u=M.pcUnitCost(chk({regular_price:2.97,sale_price:2.50,sale_starts:'2026-12-18',sale_ends:'2026-12-24'}),1,T);ok('next flyer sale not on yet',near(u.unit,2.97),u);
u=M.pcUnitCost(chk({regular_price:3.49,multibuy_qty:2,multibuy_price:5}),1,T);ok('2 for $5 = $2.50 each',near(u.unit,2.50)&&u.multibuy.qty===2,u);
u=M.pcUnitCost(chk({regular_price:8.97}),3,T);ok('3-pack $8.97 = $2.99 each',near(u.unit,2.99),u);

// freshness
ok('price 3 days old is fresh',M.pcAge('2026-12-13',T).cls==='fresh');
ok('price 10 days old is aging',M.pcAge('2026-12-06',T).cls==='aging');
ok('price 20 days old is stale',M.pcAge('2026-11-26',T).cls==='stale');

// allocation: the Excel gum example from the brief — need 6 bottles
const cm={key:'coremark',upp:12,status:'verified',chk:chk({regular_price:21.60})};          // $1.80 each but a case of 12
const wm={key:'walmart',upp:1,status:'verified',chk:chk({regular_price:2.47})};             // singles
const fb={key:'foodbasics',upp:1,status:'verified',chk:chk({regular_price:2.99,multibuy_qty:2,multibuy_price:4.00})}; // 2 for $4
let a=M.pcAllocate(6,[cm,wm,fb],T,{extraOk:0});
ok('need 6, no room for extra: Food Basics 2 for $4 x3 = $12.00',a.lines.length===1&&a.lines[0].key==='foodbasics'&&a.lines[0].packs===6&&near(a.cost,12),a);
a=M.pcAllocate(6,[cm,wm],T,{extraOk:0});
ok('need 6, case of 12 not allowed (no shelf room): 6 Walmart singles $14.82',a.lines[0].key==='walmart'&&near(a.cost,14.82),a);
a=M.pcAllocate(6,[cm,wm],T,{extraOk:6});
ok('need 6, extra 6 allowed: case $21.60 ($3.60 per needed) loses to singles $2.47',a.lines[0].key==='walmart'&&near(a.cost,14.82),a);
const wm2={key:'walmart',upp:1,status:'verified',chk:chk({regular_price:3.79})};
a=M.pcAllocate(6,[cm,wm2],T,{extraOk:6});
ok('need 6, singles $3.79: the $21.60 case wins ($3.60 per needed bottle) when shelf life allows',a.lines[0].key==='coremark'&&a.lines[0].packs===1&&near(a.cost,21.60),a);
a=M.pcAllocate(12,[cm,wm],T,{extraOk:0});ok('need 12: one case $21.60',a.lines.length===1&&a.lines[0].key==='coremark'&&near(a.cost,21.6),a);

// limits: cheapest has limit 4, need 6 → 4 there, 2 at the next cheapest
const lim={key:'nofrills',upp:1,status:'verified',chk:chk({sale_price:1.50,limit_qty:4,sale_ends:'2026-12-20'})};
a=M.pcAllocate(6,[lim,wm],T,{extraOk:0});
const nf=a.lines.find(l=>l.key==='nofrills'),w=a.lines.find(l=>l.key==='walmart');
ok('limit 4: 4 at No Frills $6.00 + 2 at Walmart $4.94',nf&&nf.packs===4&&w&&w.packs===2&&near(a.cost,10.94),a);
const lim2={key:'nofrills',upp:1,status:'verified',chk:chk({regular_price:2.29,sale_price:1.50,limit_qty:4,sale_ends:'2026-12-20'})};
a=M.pcAllocate(6,[lim2,wm],T,{extraOk:0});
ok('limit 4 with a $2.29 regular price: 4 on sale + 2 regular, all No Frills ($10.58)',a.lines.every(l=>l.key==='nofrills')&&near(a.cost,10.58),a);
// multi-buy with an odd need
a=M.pcAllocate(5,[fb],T,{extraOk:0});
ok('2 for $4, need 5: 4 at the deal + 1 at $2.99 = $10.99',near(a.cost,10.99)&&a.short===0,a);
a=M.pcAllocate(5,[fb],T,{extraOk:1});
ok('2 for $4, need 5, one extra ok: 6 for $12.00 is cheaper than $10.99? no — $2.00 vs $2.40 per needed: picks deal for 6',near(a.cost,12)&&a.lines[0].packs===6,a);
// out of stock / stale / unverified are skipped
ok('out of stock not usable',!M.pcUsable({status:'verified',chk:chk({regular_price:1,in_stock:'no'})},T));
ok('unverified link not usable',!M.pcUsable({status:'proposed',chk:chk({regular_price:1})},T));
ok('stale (30 days) not usable',!M.pcUsable({status:'verified',chk:chk({regular_price:1,price_date:'2026-11-16'})},T));
ok('blocked check not usable',!M.pcUsable({status:'verified',chk:{status:'blocked',price_date:T}},T));
a=M.pcAllocate(3,[{key:'x',upp:1,status:'verified',chk:chk({sale_price:1,limit_qty:2,sale_ends:'2026-12-20'})}],T);
ok('nobody can supply the rest: short 1',a.short===1&&near(a.cost,2),a);

// whole basket with the trip threshold ($25 after fees)
const src=[{key:'coremark',is_baseline:true,trip_threshold:0,fee_flat:0,order_minimum:1500},
 {key:'walmart',trip_threshold:25,fee_flat:0,order_minimum:50},{key:'foodbasics',trip_threshold:25,fee_flat:3.99,order_minimum:50}];
const item=(bc,need,cmCase,upp,wmEach,fbEach)=>({barcode:bc,need,extraOk:need,offers:[
 {key:'coremark',upp,status:'verified',chk:chk({regular_price:cmCase})},
 ...(wmEach!=null?[{key:'walmart',upp:1,status:'verified',chk:chk({regular_price:wmEach})}]:[]),
 ...(fbEach!=null?[{key:'foodbasics',upp:1,status:'verified',chk:chk({regular_price:fbEach})}]:[])]});
// Core-Mark $48 / 24 = $2.00 each (2 cases = 48 for a need of 40: only the 40 needed count). Walmart $1.00 saves $40 → kept. Food Basics saves $0.10 on 10 units ($1 − $3.99 fee) → dropped.
let P=M.pcPlan([item('A',40,48,24,1.00,null),item('B',12,30,12,null,2.40)],src,T);
ok('Walmart basket saves $40 → kept',P.stores.walmart.kept&&near(P.stores.walmart.savings,40),P.stores.walmart);
ok('Food Basics saves $1.20 − $3.99 fee → dropped (under $25)',!P.stores.foodbasics.kept&&P.dropped.includes('foodbasics')&&/fees cost more than it would save/.test(P.stores.foodbasics.reason),P.stores.foodbasics);
const B=P.items.find(i=>i.barcode==='B');ok('item B goes back to Core-Mark',B.plan.lines.every(l=>l.key==='coremark'),B.plan);
ok('savings vs all Core-Mark = $40.00',near(P.savingsVsBaseline,40),P);
ok('Walmart under its $50 minimum is flagged',P.stores.walmart.under_minimum===true,P.stores.walmart);
ok('Core-Mark minimum (includes cigarettes) not flagged here',P.stores.coremark.under_minimum===false,P.stores.coremark);
console.log(`\n${pass}/${pass+fail} passed`);process.exit(fail?1:0);
