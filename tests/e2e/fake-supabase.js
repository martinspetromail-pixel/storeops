// Minimal Supabase stand-in for browser tests: auth, PostgREST-style REST with real Postgres RLS, RPC, storage.
// Every data request runs as role "authenticated" with the caller's user id, so row-level security is enforced exactly as written.
const http=require('http'),fs=require('fs'),path=require('path'),{Pool}=require('/home/claude/tools/node_modules/pg');
const FAKE_PW={};  // email → password for this server run (default 'test'); manage-staff stand-in changes it
const PORT=+process.env.PORT||54321,APP=process.env.APP_DIR,DB=process.env.DB||'e2e';
const {types}=require('/home/claude/tools/node_modules/pg');types.setTypeParser(1082,v=>v);types.setTypeParser(1700,v=>v===null?null:Number(v));
const pool=new Pool({host:'/tmp/pg',port:5499,user:'postgres',database:DB,max:4});
const files=new Map();const log=[];
const b64u=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt=u=>`${b64u({alg:'HS256',typ:'JWT'})}.${b64u({sub:u.id,email:u.email,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})}.sig`;
const uidOf=req=>{const a=req.headers.authorization||'';try{return JSON.parse(Buffer.from(a.split('.')[1],'base64url').toString()).sub}catch(e){return null}};
const send=(res,code,body,hdr={})=>{res.writeHead(code,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*','Access-Control-Expose-Headers':'Content-Range',...hdr});res.end(body===undefined?'':typeof body==='string'||Buffer.isBuffer(body)?body:JSON.stringify(body))};
const qi=s=>{if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s))throw new Error('bad identifier '+s);return '"'+s+'"'};
async function asUser(uid,fn){const c=await pool.connect();try{await c.query('begin');await c.query('set local role authenticated');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[uid||'']);const r=await fn(c);await c.query('commit');return r}catch(e){await c.query('rollback').catch(()=>{});throw e}finally{c.release()}}
function splitTop(s){const out=[];let d=0,cur='';for(const ch of s){if(ch==='('){d++}if(ch===')'){d--}if(ch===','&&d===0){out.push(cur);cur=''}else cur+=ch}if(cur)out.push(cur);return out}
function parseVal(op,v){return v}
function where(params,vals){
 const cl=[];
 for(const [k,raw] of params){if(['select','order','limit','offset','columns','on_conflict'].includes(k))continue;
  if(k==='or'||k==='and'){const parts=splitTop(raw.replace(/^\(|\)$/g,''));const sub=parts.map(p=>{const m=p.match(/^([^.]+)\.(\w+)\.(.*)$/);return cond(m[1],m[2],m[3],vals)});cl.push('('+sub.join(k==='or'?' or ':' and ')+')');continue}
  const m=raw.match(/^(not\.)?(\w+)\.(.*)$/s);if(!m)continue;const c=cond(k,m[2],m[3],vals);cl.push(m[1]?`not (${c})`:c)}
 return cl.length?' where '+cl.join(' and '):'';
}
function cond(col,op,v,vals){const C=qi(col);const p=x=>{vals.push(x);return '$'+vals.length};
 switch(op){case 'eq':return `${C}::text = ${p(v)}`;case 'neq':return `${C}::text <> ${p(v)}`;
  case 'gt':case 'gte':case 'lt':case 'lte':{const o={gt:'>',gte:'>=',lt:'<',lte:'<='}[op];return `${C} ${o} ${p(v)}`}
  case 'is':return `${C} is ${v==='null'?'null':v==='true'?'true':'false'}`;
  case 'in':{const items=v.replace(/^\(|\)$/g,'').split(',').map(s=>s.replace(/^"|"$/g,''));return `${C}::text = any(${p(items)}::text[])`}
  case 'like':return `${C} like ${p(v.replace(/\*/g,'%'))}`;case 'ilike':return `${C} ilike ${p(v.replace(/\*/g,'%'))}`;
  case 'cs':return `${C} @> ${p(v)}`;case 'ov':return `${C} && ${p(v)}`;
  default:throw new Error('unsupported filter '+op)}}
function parseSelect(sel){const cols=[],embeds=[];for(const part of splitTop(sel||'*')){const s=part.trim();const m=s.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?\((.*)\)$/);if(m)embeds.push({alias:m[1]||m[2],table:m[2],hint:m[3],cols:m[4]});else cols.push(s==='*'?'*':qi(s.replace(/^\w+:/,'')))}return {cols:cols.length?cols.join(','):'*',embeds}}
async function rest(req,res,table,url,body,uid){
 const params=[...url.searchParams.entries()];const vals=[];const prefer=req.headers.prefer||'';
 const sel=parseSelect(url.searchParams.get('select'));const T='public.'+qi(table);
 const ret=r=>{const range=`0-${Math.max(0,r.length-1)}/${/count=/.test(prefer)?r.length:'*'}`;
  if(req.headers.accept==='application/vnd.pgrst.object+json'){if(r.length!==1)return send(res,406,{message:'JSON object requested, multiple (or no) rows returned',code:'PGRST116'});return send(res,200,r[0],{'Content-Range':range})}
  send(res,200,r,{'Content-Range':range})};
 const embed=async(c,rows)=>{for(const e of sel.embeds){const fk=(e.hint&&(e.hint.match(new RegExp('^'+table+'_(\\w+)_fkey$'))||[])[1])||(e.alias+'_id');
  for(const r of rows){const v=r[fk];if(v==null){r[e.alias]=null;continue}const cols=e.cols==='*'?'*':e.cols.split(',').map(x=>qi(x.trim())).join(',');const q=await c.query(`select ${cols} from public.${qi(e.table)} where id::text=$1`,[String(v)]);r[e.alias]=q.rows[0]||null}}return rows};
 return asUser(uid,async c=>{
  if(req.method==='GET'||req.method==='HEAD'){let sql=`select ${sel.cols} from ${T}`+where(params,vals);
   const order=url.searchParams.get('order');if(order)sql+=' order by '+order.split(',').map(o=>{const [col,dir,nl]=o.split('.');return qi(col)+(dir==='desc'?' desc':' asc')+(nl==='nullslast'?' nulls last':nl==='nullsfirst'?' nulls first':'')}).join(',');
   let lim=url.searchParams.get('limit'),off=url.searchParams.get('offset');const rg=(req.headers.range||'').match(/(\d+)-(\d+)/);if(rg){off=rg[1];lim=String(+rg[2]-+rg[1]+1)}
   if(lim)sql+=' limit '+(+lim);if(off)sql+=' offset '+(+off);
   const r=await c.query(sql,vals);return ret(await embed(c,r.rows))}
  if(req.method==='POST'){const rows=Array.isArray(body)?body:[body];if(!rows.length)return ret([]);const out=[];
   for(const row of rows){const ks=Object.keys(row);const v=ks.map(k=>row[k]!==null&&typeof row[k]==='object'&&(!Array.isArray(row[k])||row[k].some(x=>x&&typeof x==='object'))?JSON.stringify(row[k]):row[k]);
    const conflict=/resolution=merge-duplicates/.test(prefer)?` on conflict (${(url.searchParams.get('on_conflict')||'id').split(',').map(qi).join(',')}) do update set ${ks.map(k=>qi(k)+'=excluded.'+qi(k)).join(',')}`:/resolution=ignore-duplicates/.test(prefer)?' on conflict do nothing':'';
    const r=await c.query(`insert into ${T}(${ks.map(qi).join(',')}) values (${ks.map((_,i)=>'$'+(i+1)).join(',')})${conflict} returning *`,v);out.push(...r.rows)}
   return /return=representation/.test(prefer)?ret(out):send(res,201,'')}
  if(req.method==='PATCH'){const ks=Object.keys(body);const v=ks.map(k=>body[k]!==null&&typeof body[k]==='object'&&(!Array.isArray(body[k])||body[k].some(x=>x&&typeof x==='object'))?JSON.stringify(body[k]):body[k]);vals.push(...v);
   const r=await c.query(`update ${T} set ${ks.map((k,i)=>qi(k)+'=$'+(i+1)).join(',')}`+where(params,vals)+' returning *',vals);return /return=representation/.test(prefer)?ret(r.rows):send(res,204,'')}
  if(req.method==='DELETE'){const r=await c.query(`delete from ${T}`+where(params,vals)+' returning *',vals);return /return=representation/.test(prefer)?ret(r.rows):send(res,204,'')}
 });
}
async function rpc(req,res,fn,body,uid){
 const ks=Object.keys(body||{});const v=ks.map(k=>body[k]!==null&&typeof body[k]==='object'&&!(Array.isArray(body[k])&&body[k].length&&body[k].every(x=>x===null||typeof x!=='object'))?JSON.stringify(body[k]):body[k]);
 return asUser(uid,async c=>{const args=ks.map((k,i)=>qi(k)+'=>$'+(i+1)).join(',');
  const t=await c.query(`select bool_or(t.typtype='c') comp, bool_or(p.proretset) setof from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_type t on t.oid=p.prorettype where n.nspname='public' and p.proname=$1`,[fn]);
  if(t.rows[0]?.comp||t.rows[0]?.setof){const rg=(req.headers.range||'').match(/(\d+)-(\d+)/);const r=await c.query(`select row_to_json(x) r from public.${qi(fn)}(${args}) x`+(rg&&t.rows[0].setof?` limit ${+rg[2]-+rg[1]+1} offset ${+rg[1]}`:''),v);return send(res,200,JSON.stringify(t.rows[0].setof?r.rows.map(x=>x.r):(r.rows[0]?.r??null)))}
  const r=await c.query(`select public.${qi(fn)}(${args}) as r`,v);send(res,200,JSON.stringify(r.rows[0]?.r??null))});
}
const pgErr=(res,e)=>{log.push({err:e.message});send(res,e.code==='42501'?403:400,{message:e.message,code:e.code,details:e.detail||null,hint:e.hint||null})};
http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://x');let chunks=[];for await(const ch of req)chunks.push(ch);const raw=Buffer.concat(chunks);
 if(req.method==='OPTIONS')return send(res,204,'');
 let body=null;try{if(raw.length&&/json/.test(req.headers['content-type']||''))body=JSON.parse(raw.toString())}catch(e){}
 const uid=uidOf(req);log.push({m:req.method,u:url.pathname+url.search});
 try{
  if(url.pathname==='/__log')return send(res,200,log.splice(0));
  if(url.pathname==='/__files')return send(res,200,[...files.keys()]);
  if(url.pathname==='/__putfile'){const k=url.searchParams.get('key');files.set(k,raw);return send(res,200,{ok:true})}
  {const dm=url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);if(dm&&req.method==='GET'&&dm[1]!=='sign'&&dm[1]!=='public-test'){
   const name=decodeURIComponent(dm[2]);const ok=await asUser(uid,c=>c.query('select 1 from storage.objects where bucket_id=$1 and name=$2',[dm[1],name]));
   const f=files.get(dm[1]+'/'+name);if(!ok.rowCount||!f){res.writeHead(400,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});return res.end(JSON.stringify({statusCode:'404',error:'not_found',message:'Object not found'}))}
   res.writeHead(200,{'Content-Type':'application/octet-stream','Access-Control-Allow-Origin':'*'});return res.end(f)}}
  if(url.pathname.startsWith('/auth/v1/token')){const r=await pool.query('select id,email,full_name from public.profiles where email=$1',[body?.email]);if(!r.rows[0]||body.password!==(FAKE_PW[r.rows[0].email]||'test'))return send(res,400,{error:'invalid_grant',error_description:'Invalid login credentials',msg:'Invalid login credentials'});
   const u=r.rows[0];const user={id:u.id,aud:'authenticated',role:'authenticated',email:u.email,app_metadata:{},user_metadata:{},created_at:new Date().toISOString()};
   return send(res,200,{access_token:jwt(u),token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'r-'+u.id,user})}
  if(url.pathname==='/auth/v1/user'){if(!uid)return send(res,401,{msg:'no user'});const r=await pool.query('select id,email from public.profiles where id=$1',[uid]);return send(res,200,{id:uid,aud:'authenticated',role:'authenticated',email:r.rows[0]?.email,app_metadata:{},user_metadata:{}})}
  if(url.pathname.startsWith('/auth/v1/logout'))return send(res,204,'');
  if(url.pathname.startsWith('/auth/v1/'))return send(res,200,{});
  let m;
  if((m=url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)))return await rpc(req,res,m[1],body,uid);
  if((m=url.pathname.match(/^\/rest\/v1\/(\w+)$/)))return await rest(req,res,m[1],url,body,uid);
  if((m=url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/?$/))&&req.method==='POST'){const out=[];for(const n of body?.paths||[]){const ok=await asUser(uid,c=>c.query('select 1 from storage.objects where bucket_id=$1 and name=$2',[m[1],n]));out.push(ok.rowCount?{path:n,signedURL:`/storage/v1/object/public-test/${m[1]}/${n}`,error:null}:{path:n,signedURL:null,error:'Object not found'})}return send(res,200,out)}
  if((m=url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/))){const key=m[1]+'/'+decodeURIComponent(m[2]);const ok=await asUser(uid,c=>c.query('select 1 from storage.objects where bucket_id=$1 and name=$2',[m[1],decodeURIComponent(m[2])]));if(!ok.rowCount)return send(res,400,{statusCode:'404',error:'not_found',message:'Object not found'});return send(res,200,{signedURL:`/storage/v1/object/public-test/${key}`})}
  if((m=url.pathname.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/))&&req.method==='POST'){const name=decodeURIComponent(m[2]);
   try{await asUser(uid,c=>c.query('insert into storage.objects(bucket_id,name) values ($1,$2)',[m[1],name]))}catch(e){if(e.code==='23505')return send(res,400,{statusCode:'409',error:'Duplicate',message:'The resource already exists'});return send(res,403,{statusCode:'403',error:'Unauthorized',message:'new row violates row-level security policy'})}
   files.set(m[1]+'/'+name,raw);return send(res,200,{Key:m[1]+'/'+name,Id:name})}
  if((m=url.pathname.match(/^\/storage\/v1\/object\/([^/]+)\/?$/))&&req.method==='DELETE'){const del=[];for(const n of body?.prefixes||[]){const r=await asUser(uid,c=>c.query('delete from storage.objects where bucket_id=$1 and name=$2 returning name',[m[1],n]));if(r.rowCount){files.delete(m[1]+'/'+n);del.push({name:n})}}return send(res,200,del)}
  if(url.pathname.startsWith('/storage/v1/'))return send(res,200,[]);
  if(url.pathname==='/functions/v1/manage-staff'){
   // Stand-in for manage-staff (v44zh rules): own password change for anyone allowed; owner update with password / switch. Passwords live in FAKE_PW (default 'test').
   if(!uid)return send(res,401,{error:'Sign in first.'});
   const me=(await pool.query('select id,role,active,full_name,email,store_id,can_change_password from public.profiles where id=$1',[uid])).rows[0];
   if(body?.action==='change_own_password'){
    if(!me||!me.active)return send(res,403,{error:'Your account is not active.'});
    if(me.role!=='owner'&&me.can_change_password===false)return send(res,403,{error:'Your password is set by the owner. Ask the owner to change it.'});
    const cur=String(body.current_password||''),nx=String(body.new_password||'');
    if(nx.length<8||nx.length>72)return send(res,400,{error:'The new password needs 8 to 72 characters.'});
    if(nx===cur)return send(res,400,{error:'The new password must be different from the current one.'});
    if(cur!==(FAKE_PW[me.email]||'test'))return send(res,400,{error:'Your current password is not right.'});
    FAKE_PW[me.email]=nx;
    await pool.query("update public.profiles set password_changed_at=now(),password_changed_by='self' where id=$1",[uid]);
    if(me.role!=='owner')await pool.query("insert into public.notifications(store_id,employee_id,title,body,notification_type) select $1,id,'Password changed',$2,'staff' from public.profiles where role='owner' and active",[me.store_id,(me.full_name||'A staff member')+' changed their StoreOps password.']);
    return send(res,200,{ok:true})}
   if(!me||me.role!=='owner'||!me.active)return send(res,403,{error:'Only the active owner can manage staff.'});
   if(body?.action==='update'){const t=(await pool.query('select id,email,role from public.profiles where id=$1',[body.id])).rows[0];if(!t||t.role!=='employee')return send(res,404,{error:'Employee not found.'});
    const pw=String(body.password||'');if(pw&&pw.length<8)return send(res,400,{error:'Enter valid employee details. New passwords need at least 8 characters.'});
    await pool.query('update public.profiles set full_name=$2,email=$3,store_id=$4,active=$5,can_change_password=coalesce($6,can_change_password) where id=$1',[t.id,body.full_name,String(body.email).toLowerCase(),body.store_id,body.active===true,typeof body.can_change_password==='boolean'?body.can_change_password:null]);
    if(pw){FAKE_PW[String(body.email).toLowerCase()]=pw;await pool.query("update public.profiles set password_changed_at=now(),password_changed_by='owner' where id=$1",[t.id])}
    return send(res,200,{ok:true,id:t.id,active:body.active===true})}
   return send(res,400,{error:'Unknown staff action.'});
  }
  if(url.pathname==='/functions/v1/scan-invoice'){
   if(!uid)return send(res,401,{error:'Sign in required'});
   if(fs.existsSync('/tmp/fake_no_key'))return send(res,503,{error:'Set ANTHROPIC_API_KEY in Supabase secrets. Original invoice remains saved.'});
   const fn=(await pool.query('select file_name from invoice_submissions where id=$1',[body.submission_id])).rows[0]?.file_name||'';
   const bad=/\.jpg$/i.test(fn)&&!/^Batch /.test(fn);
   const ex={supplier:'OpenAI OpCo, LLC',invoice_number:'INV-'+fn,invoice_date:'2026-12-01',currency:'USD',subtotal:25,hst:3.25,gst:null,other_tax:null,total:bad?30:28.25,tax_registration:null,expense_category:'Software',items:[{product_code:null,description:'Subscription',pack_size:null,units_per_case:null,quantity_cases:1,case_cost:25}],warnings:[]};
   const r=await pool.query("update invoice_submissions set status='review',extracted_data=$2,review_flags=$3 where id=$1 and status in ('ready','failed') returning id",[body.submission_id,JSON.stringify(ex),bad?['not_reconciled']:[]]);
   return r.rowCount?send(res,200,{status:'review'}):send(res,409,{error:'Invoice is already processing or is not ready'});
  }
  if(url.pathname==='/functions/v1/match-alcohol-names'){
   // fake AI: a fixed answer key for a few POS names (one wrong-size answer to test the app's safety check)
   const key={'Canadian 473ml MOLS':'Molson Canadian 473 ml Can','Canadian 6x473ml MOLS':'Molson Canadian 6X473 ml Can','CoronaExt 473mL Cn LABA':'Corona Extra 710ml Bottle','Busch 473ml Cn LABA':'Busch Lager 473Ml Can'};
   const low={'Pabst 473ml SLEE':'Pabst Max 7.1% 473 ml Can'};
   const byName=new Map((body.products||[]).map(p=>[p.name,p.id]));
   return send(res,200,{matches:(body.items||[]).map(it=>({key:it.key,product_id:byName.get(key[it.name]||low[it.name])||null,confidence:key[it.name]?'high':'low'}))});
  }
  if(url.pathname==='/functions/v1/scan-schedule'){
   // fake reading of a schedule photo: 2 rows, one cell unsure, one person StoreOps doesn't know
   const col=i=>({day:['Friday','Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday'][i],x0:200+i*110,x1:300+i*110});
   const C=(t,s,e,u,n)=>({text:t,start:s,end:e,off:!t,uncertain:!!u,note:n||''});
   return send(res,200,{week_start:'2026-12-18',columns:[0,1,2,3,4,5,6].map(col),rows:[
    {name:'Pat',y0:200,y1:260,cells:[C('6am-2pm','06:00','14:00'),C('6am-2pm','06:00','14:00'),C('','',''),C('2pm-10pm','14:00','22:00',true,'sticker over printed 6am-2pm'),C('6am-2pm','06:00','14:00'),C('6-2','06:00','14:00'),C('','','')]},
    {name:'Robin Visitor',y0:270,y1:330,cells:[C('9am-5pm','09:00','17:00'),C('','',''),C('','',''),C('','',''),C('','',''),C('','',''),C('','','')]}],warnings:[]});
  }
  if(url.pathname==='/functions/v1/match-tab-items'){
   // fake AI: answer key from pricebook name to invoice description
   const key={'Coca-Cola Classic 2 Litre':'COKE 2L'};
   const r=await pool.query(`select pi.supplier, nullif(trim(i.product_code),'') product_code, i.description, round(coalesce(i.unit_cost,i.case_cost/nullif(i.units_per_case,0)),4) unit_cost from purchase_invoice_items i join purchase_invoices pi on pi.id=i.invoice_id`);
   const byDesc=new Map(r.rows.map(x=>[x.description,x]));
   return send(res,200,{checked:(body.items||[]).length,matches:(body.items||[]).filter(it=>key[it.name]&&byDesc.get(key[it.name])).map(it=>({key:it.key,...byDesc.get(key[it.name]),unit_cost:Number(byDesc.get(key[it.name]).unit_cost),confidence:'high'}))});
  }
  if(url.pathname==='/functions/v1/scan-alcohol-delivery'){
   // Simulates the Claude reader: large photo = the real Port Elgin bill of lading (transcribed); anything else = not readable.
   const big=(body?.paths||[]).some(p=>(files.get('storeops-alcohol/'+p)||Buffer.alloc(0)).length>150000);
   if(!uid)return send(res,401,{error:'Sign in required'});
   if(!big)return send(res,502,{error:'Could not read the document. Enter the items manually.'});
   const L=[['1060042','568170','COORS LIGHT 473ML 12TC CAN',2,'C12',2],['1060038','300681','COORS LIGHT 473ML 6TC CAN',20,'C06',5],['2341042','014095','COORS ORIGINAL, 473ML 12TC CAN',2,'C12',2],['2341238','014400','COORS ORIGINAL, 473ML 6TC CAN',4,'C06',1],['1873038','558940','MILLER LITE, 473ML 6TC CAN',4,'C06',1],['1063106','042584','MOLSON COLD SHOTS, 222ML 8IC CAN',3,'C08',1],['1496424','921478','PABST BLUE RIBBON 355ML 6UC CAN 12CV/LAY',8,'C06',2],['1492042','041518','PABST BLUE RIBBON 5.9 473ML 12TC CAN',2,'C12',2],['1492038','036809','PABST BLUE RIBBON 5.9 473ML 6TC CAN',4,'C06',1],['2597353','017818','CORONA, 330ML 6EB BTL REFILL',4,'C06',1],['1041172','676684','BUD LIGHT 355ML 30UC CAN',2,'C30',2],['1041042','218107','BUD LIGHT 473ML 12TC CAN',2,'C12',2],['1035042','218099','BUDWEISER 473ML 12TC CAN',2,'C12',2],['1035038','311787','BUDWEISER 473ML 6TC CAN',20,'C06',5]];
   return send(res,200,{supplier:'beer_store',delivery_number:'92188522',order_number:'16369085',document_date:'2026-11-23',ship_to:'33264 CANADIAN TIRE GAS + 5124 HIGHWAY 21 PORT ELGIN ON',pages:'1 of 2',lines:L.map(([a,b,c,d,e,f])=>({item_number:a,lcbo_item:b,description:c,qty_delivered:d,unit_code:e,cases_shipped:f})),warnings:['Page 1 of 2 printed; only one page provided.']});
  }
  if(url.pathname==='/functions/v1/notes-ai'){
   // Stand-in for the Claude notebook helpers: fixed answers, but the same owner and data checks.
   if(!uid)return send(res,401,{error:'Sign in required'});
   const role=(await pool.query('select role from profiles where id=$1',[uid])).rows[0]?.role;if(role!=='owner')return send(res,403,{error:'Notebooks are for the owner only.'});
   fs.writeFileSync('/tmp/notes_ai_last.json',JSON.stringify(body||{}));
   const a=body?.action;
   if(a==='summarize'||a==='todos'){const r=await pool.query('select title from note_pages where id=$1 and owner_id=$2',[body.page_id,uid]);if(!r.rowCount)return send(res,404,{error:'Page not found'});
    return a==='summarize'?send(res,200,{bullets:['Summary of '+r.rows[0].title,'Second point']}):send(res,200,{todos:[{title:'Call the plumber',due:null},{title:'Order 12oz cups',due:'2026-12-10'}]})}
   if(a==='handwriting'){if(!String(body.path||'').startsWith(uid+'/'))return send(res,400,{error:'That photo is not in your notes.'});return send(res,200,{lines:['Milk 2 cases','Call Dave re: cooler'],unclear:false})}
   if(a==='ask'){const skip=Array.isArray(body.exclude_notebooks)?body.exclude_notebooks:[];const w=String(body.question||'').split(/\s+/).sort((x,y)=>y.length-x.length)[0]||'';
    const r=await pool.query(`select p.id,p.title from note_pages p join note_sections s on s.id=p.section_id where p.owner_id=$1 and not p.is_template and not (s.notebook_id::text = any($2::text[])) and p.body_text ilike $3 order by p.updated_at desc limit 1`,[uid,skip,'%'+w+'%']);
    return send(res,200,r.rowCount?{answer:'From your notes: '+r.rows[0].title,sources:[r.rows[0].id],found:true}:{answer:'Your notes don\'t say.',sources:[],found:false})}
   return send(res,400,{error:'Unknown action'});
  }
  if(url.pathname==='/functions/v1/paperwork-read'){
   // Stand-in for the Claude reader: Dec 6 Port Elgin numbers. Same photo-access check as the real one (storage rules as the caller).
   if(!uid)return send(res,401,{error:'Sign in required'});
   const paths=(body?.paths||[]).filter(p=>String(p).startsWith(String(body?.store_id)+'/'));if(!paths.length)return send(res,400,{error:'Add a photo first.'});
   for(const p of paths){const ok=await asUser(uid,c=>c.query('select 1 from storage.objects where bucket_id=$1 and name=$2',['storeops-paperwork',p]));if(!ok.rowCount)return send(res,403,{error:'A photo could not be opened.'})}
   fs.writeFileSync('/tmp/paperwork_read_last.json',JSON.stringify(body||{}));
   const R={sheet:{sheet_date:'2026-12-06',shift1_name:'Kim',shift2_name:'Lee',smokes:{shift1:819,added:0,shift2:777},lotto:[{price:5,shift1:50,added:0,shift2:45},{price:30,shift1:80,added:0,shift2:76}],unclear:['$30 shift 2 count smudged']},
    olg:{report_date:'2026-12-06',online_sales:410,sports_sales:35,instant_sales:null,online_redemptions:61,sports_redemptions:0,instant_redemptions:280,net_terminal:104,unclear:[]},
    invoices:{invoices:[{vendor:'Bimbo Bakeries',invoice_number:'B-1',total:42.5}],unclear:[]},
    cash:{report_date:'2026-12-06',cash_on_hand:-3.25,total_payouts:371,safedrops_amount:1200,unclear:[]},
    cigs:{single_qty:16,single_sales:280,cartons_of_20s:1,cartons_of_25s:2,cartons_unknown:0,carton_sales:450,unclear:[]},
    lotto:{rows:[{price:5,qty:5,amount:25},{price:30,qty:2,amount:60}],gift_pack_amount:null,machine_lotto_amount:445,lotto_payouts:341,unclear:[]}};
   // Optional activations on the OLG slip (run_paperwork_act.py writes this file; other suites leave it absent).
   try{Object.assign(R.olg,JSON.parse(fs.readFileSync('/tmp/pw_fake_activations.json','utf8')))}catch(e){}
   // Weekly cigarette count (run_smokeweek.py writes /tmp/sw_fake.json: smoke_count is a list, one answer per photo read).
   if(body.step==='smoke_count'||body.step==='smoke_sales'){let F={};try{F=JSON.parse(fs.readFileSync('/tmp/sw_fake.json','utf8'))}catch(e){}
    if(body.step==='smoke_count'){if(!(body.week>=1&&body.week<=5))return send(res,400,{error:'Pick which week column was used (1 to 5).'});const list=F.smoke_count||[];const n=F._n||0;F._n=n+1;fs.writeFileSync('/tmp/sw_fake.json',JSON.stringify(F));return send(res,200,{step:body.step,read:list[n%Math.max(1,list.length)]||{items:[],unclear:[]}})}
    const sl=F.smoke_sales||[];const k=F._s||0;F._s=k+1;fs.writeFileSync('/tmp/sw_fake.json',JSON.stringify(F));return send(res,200,{step:body.step,read:sl[k%Math.max(1,sl.length)]||{screen:'other',shifts:[],lines:[],last_code:null,totals:[],unclear:[]}})}
   // Fuel shrink log (run_fuelshrink.py writes /tmp/fs_fake.json; default: two days of week 45 at station 1053).
   if(body.step==='shrink'){let F=null;try{F=JSON.parse(fs.readFileSync('/tmp/fs_fake.json','utf8'))}catch(e){}
    R.shrink=F||{station:'1053',days:[{date:'2026-11-02',rul_delivery:0,rul_sales:20849,rul_shrink:-139,pul_delivery:0,pul_sales:1610,pul_shrink:-9,dsl_delivery:0,dsl_sales:2054,dsl_shrink:-17}],unclear:[]}}
   if(!R[body.step])return send(res,400,{error:'Unknown paperwork step'});
   return send(res,200,{step:body.step,read:R[body.step]});
  }
  if(url.pathname.startsWith('/functions/v1/'))return send(res,503,{error:'functions not available in test'});
  // static app
  let p=decodeURIComponent(url.pathname);if(p==='/')p='/index.html';const f=path.join(APP,path.normalize(p));if(!f.startsWith(APP)||!fs.existsSync(f)||fs.statSync(f).isDirectory())return send(res,404,'not found',{'Content-Type':'text/plain'});
  let data=fs.readFileSync(f);const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'}[path.extname(f)]||'application/octet-stream';
  if(p==='/index.html')data=Buffer.from(data.toString().replace(/https:\/\/fldiqxjbjbikoahwbwox\.supabase\.co/g,`http://localhost:${PORT}`));
  return send(res,200,data,{'Content-Type':type});
 }catch(e){return pgErr(res,e)}
}).listen(PORT,()=>console.log('fake supabase on',PORT,'serving',APP));
