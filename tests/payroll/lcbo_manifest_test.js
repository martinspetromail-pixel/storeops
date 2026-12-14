const AP=require('/home/claude/build/app/alcohol-parsers.js');let pass=0,fail=0;const ok=(n,c,x)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(c?'':' — '+JSON.stringify(x)))};
// lines as the scanner would record them from the LCBO Shipment Manifest (Dec 4 2026, Kincardine)
const L=(code,desc,caseQty,ord,shp,loose=0)=>({item_number:null,lcbo_item:code,description:desc,qty_delivered:null,unit_code:null,cases_shipped:shp,case_qty:caseQty,cases_ordered:ord,loose_shipped:loose});
const doc={supplier:'lcbo',lines:[L('14534','TWISTED TEA PEACH 473ML',24,1,1),L('19543','TWISTED TEA ORIGINAL 12X355ML',2,4,4),L('444497','AMERICAN VINTAGE LEMON HARD ICED TEA',4,3,3),L('293043','STONELEIGH SAUVIGNON BLANC',12,1,1),L('77933','REV PET',24,1,0),L('999999','NEW THING',24,1,1)]};
const products=[{id:'a',active:true,supplier_code:'14534',supplier_packs_per_case:24,name:'Twisted Tea Peach 473ml'},{id:'b',active:true,supplier_code:'19543',supplier_packs_per_case:2,name:'Twisted Tea 12pk'},{id:'c',active:true,supplier_code:'444497',supplier_packs_per_case:4,name:'AV Lemon 6pk'},{id:'d',active:true,supplier_code:'293043',supplier_packs_per_case:6,name:'Stoneleigh'},{id:'e',active:true,supplier_code:'77933',supplier_packs_per_case:24,name:'Rev'}];
const r=AP.mapDeliveryLines(doc,products,[]);const by=id=>r.matched.find(m=>m.product.id===id);
ok('singles: 1 case of 24 → 24 cans',by('a').packs===24&&!by('a').warn.length,by('a'));
ok('12-packs: 4 cases of 2 → 8 packs',by('b').packs===8,by('b'));
ok('6-packs: 3 cases of 4 → 12 packs',by('c').packs===12);
ok('wine case size different from catalogue is flagged',by('d').packs===12&&by('d').warn.some(w=>/case holds 12/.test(w)),by('d').warn);
ok('short-shipped line is flagged and counts 0',by('e').packs===0&&by('e').warn.some(w=>/ordered 1 case\(s\) but 0 shipped/.test(w)),by('e').warn);
ok('unknown product goes to "needs a product" with its quantity',r.unmatched.length===1&&r.unmatched[0].qty===24);
// Beer Store slips still work the old way
const bs=AP.mapDeliveryLines({lines:[{item_number:'1',lcbo_item:'14534',description:'x',qty_delivered:48,unit_code:'C24',cases_shipped:2,case_qty:null,cases_ordered:null,loose_shipped:null}]},products,[]);
ok('Beer Store quantity unchanged',bs.matched[0].packs===48&&!bs.matched[0].warn.length,bs.matched[0]);
console.log(`${pass}/${pass+fail} passed`);
