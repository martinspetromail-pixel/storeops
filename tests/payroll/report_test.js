const PAY=require('/home/claude/build/app/payroll-calc.js');
for(const f of ['f03928d5-Core_Mark','773b0338-Pepsi','39d185ae-Coke']){const pages=require('/tmp/pt/'+f+'.json');const r=PAY.parseRetailItemReport(pages);
 const bad=r.items.filter(i=>!i.name||!i.vendor_code||i.pb_cost==null||!/,? ?[A-Z]/.test(i.name));
 console.log(f,'unit',r.business_unit,'supplier',r.supplier,'items',r.items.length,'no code',r.items.filter(i=>!i.vendor_code).length,'no cost',r.items.filter(i=>i.pb_cost==null).length,'dup barcodes',r.items.length-new Set(r.items.map(i=>i.barcode)).size);
 for(const i of [r.items[0],r.items[1],r.items[3],r.items[r.items.length-1]])console.log('  ',JSON.stringify(i));}
