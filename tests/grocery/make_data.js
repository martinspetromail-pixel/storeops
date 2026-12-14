// Test data for suggested orders: pricebook SQL (from the vendor reports) and two weekly sales reports cut from the 2026 YTD report.
const PAY=require('/home/claude/build/app/payroll-calc.js');const fs=require('fs');
const files=['/tmp/pt/f03928d5-Core_Mark','/tmp/pt/773b0338-Pepsi','/tmp/pt/39d185ae-Coke','/tmp/pb2/0c465629-krispy_kernels','/tmp/pb2/e7664f47-great_canadian_meat','/tmp/pb2/685b3ad6-jack_links','/tmp/pb2/3338a404-lays','/tmp/pb2/46f45f99-red_bull'];
const all=new Map();for(const f of files)for(const it of PAY.parseRetailItemReport(require(f+'.json')).items){const {case_cost,pack,...x}=it;all.set(x.barcode,{...x,pb_pack:pack,pb_case_cost:case_cost,pb_supplier:x.supplier})}
const js=JSON.stringify([...all.values()]).replace(/'/g,"''");
fs.writeFileSync('pricebook.sql',`insert into public.tab_items(barcode,name,supplier,pb_supplier,vendor_code,pb_cost,pb_pack,pb_case_cost,retail_price,department,from_pricebook,updated_at)
select barcode,name,supplier,pb_supplier,vendor_code,pb_cost,pb_pack,pb_case_cost,retail_price,department,true,now() from jsonb_to_recordset('${js}'::jsonb) as x(barcode text,name text,supplier text,pb_supplier text,vendor_code text,pb_cost numeric,pb_pack numeric,pb_case_cost numeric,retail_price numeric,department text)
on conflict (barcode) do nothing;`);
const RE=/^(.+?)\s+\$([\d,]+\.\d{2})\s+(-?\d+)\s+(.*)$/;const src=fs.readFileSync('/home/claude/inputs/lines.txt','utf8').split('\n');
const week=(from,to,div)=>src.map(l=>{if(/^Business Unit:/.test(l))return 'Business Unit: 1053 - Kincardine Start Business Date: '+from;if(/^End Business Date:/.test(l))return 'End Business Date: '+to;if(/^Report Time:/.test(l))return 'Report Time: '+to.replace(/(\d+)\/(\d+)\/(\d+)/,(m,a,b,c)=>`${a}/${String(+b+1).padStart(2,'0')}/${c}`)+' 09:00:00';
 const m=l.trim().match(RE);if(!m||/Subtotal/i.test(l))return l;const n=Math.round(+m[3]/div);return `${m[1]} $${m[2]} ${n} $${(n*parseFloat(m[2].replace(/,/g,''))).toFixed(2)} 0.00% $0.00 $0.00 $${(n*parseFloat(m[2].replace(/,/g,''))).toFixed(2)}`});
fs.writeFileSync('week1.json',JSON.stringify(week('11/20/2026','11/26/2026',40)));fs.writeFileSync('week2.json',JSON.stringify(week('11/27/2026','12/03/2026',36)));
console.log('items',all.size);
