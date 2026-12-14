/* StoreOps v44zc – Notebooks stage 3 (kept apart from notes.js so any piece can be removed on its own):
   1. PIN lock per notebook        2. share one page with a team lead (read-only)   3. links to suppliers and invoices
   4. dictation and recorded voice notes   5. notes on the planner calendar   6. Claude helpers (summarize, to-dos, handwriting, ask)
   Tables (migration v44zc): note_notebooks.pin_hash/pin_salt, note_links, note_shares. Edge function: notes-ai. */
NB.links=[];NB.shares=[];
(function(){if(document.getElementById('nb3Style'))return;const s=document.createElement('style');s.id='nb3Style';s.textContent=`
.nb-chips{display:flex;flex-wrap:wrap;gap:6px}
.nb-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid #dbe3ef;background:#f1f5fb;border-radius:999px;padding:4px 10px;font-size:13px;font-weight:600;cursor:pointer}
.nb-chip.share{background:#ecfdf5;border-color:#bbe5d3}
.nb-chip button{border:0;background:transparent;cursor:pointer;padding:0 0 0 2px;font-size:12px;color:#64748b}
.nb-lock{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:40px 20px;text-align:center;flex:1}
.nb-lock input{width:180px;text-align:center;font-size:22px;letter-spacing:.3em}
.nb-ai-opt{display:flex;gap:12px;align-items:flex-start;text-align:left;border:1px solid #e5e7eb;border-radius:12px;background:#fff;padding:12px 14px;cursor:pointer;width:100%}
.nb-ai-opt:hover{border-color:#94a3b8}
.nb-ai-opt b{display:block}
.nb-ai-thumbs{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.nb-ai-thumbs img{width:92px;height:92px;object-fit:cover;border-radius:10px;border:3px solid transparent;cursor:pointer}
.nb-ai-thumbs img.on{border-color:#e8a33d}
.nb-rec{font-size:40px;font-weight:800;font-variant-numeric:tabular-nums;text-align:center;margin:10px 0}
.nb-rec-dot{display:inline-block;width:14px;height:14px;border-radius:50%;background:#dc2626;margin-right:8px;animation:nbPulse 1s infinite}
@keyframes nbPulse{50%{opacity:.3}}
.nb-bar button.rec{background:#fee2e2;border-color:#ef4444}
.nb-att audio{height:32px;max-width:230px}
.nb-ro{font-size:16px;line-height:1.6}
.nb-ro img{max-width:100%;border-radius:10px;margin:6px 0}
.nb-ro table{border-collapse:collapse}.nb-ro td,.nb-ro th{border:1px solid #cbd5e1;padding:6px 10px}
.nb-ro ul.nb-check{list-style:none;padding-left:4px}.nb-ro ul.nb-check li:before{content:'☐ '}.nb-ro ul.nb-check li[data-checked=true]:before{content:'☑ '}
`;document.head.appendChild(s)})();

async function nbAI(action,extra){const {data,error}=await client.functions.invoke('notes-ai',{body:{action,...extra}});
 if(error){let msg=error.message;try{const j=await error.context?.json?.();if(j?.error)msg=j.error}catch(e){}throw new Error(msg)}
 if(data?.error)throw new Error(data.error);return data}

/* ================= 1. PIN lock ================= */
const NB_UNLOCK_MIN=15;
function nbUnlockMap(){try{return JSON.parse(sessionStorage.getItem('storeops_nb_unlocked')||'{}')}catch(e){return {}}}
function nbSetUnlock(id,on){const m=nbUnlockMap();if(on)m[id]=Date.now()+NB_UNLOCK_MIN*60000;else delete m[id];try{sessionStorage.setItem('storeops_nb_unlocked',JSON.stringify(m))}catch(e){}}
function nbIsLocked(nb){return !!nb?.pin_hash&&!((nbUnlockMap()[nb.id]||0)>Date.now())}
function nbTouchUnlock(){const n=nbPageNotebook(NB.page)||nbNotebook(nbState.nb);if(n?.pin_hash&&!nbIsLocked(n))nbSetUnlock(n.id,true)}
async function nbHash(pin,salt){const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(salt+':'+pin));return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')}
function nbLockedIds(){return NB.notebooks.filter(nbIsLocked).map(n=>n.id)}
// Locked notebooks drop out of Favourites, Recent, search, Ask and the calendar until unlocked.
{const _vp=nbVisiblePages;nbVisiblePages=function(){return _vp().filter(p=>!nbIsLocked(nbPageNotebook(p)))}}
{const _c1=nbCol1;nbCol1=function(){let h=_c1();for(const n of NB.notebooks)if(n.pin_hash)h=h.replace(`data-nb="${n.id}" onclick="nbPickNotebook('${n.id}')"><span class="nb-dot" style="background:${esc(n.color)}"></span><span class="t">`,`data-nb="${n.id}" onclick="nbPickNotebook('${n.id}')"><span class="nb-dot" style="background:${esc(n.color)}"></span><span class="t">${nbIsLocked(n)?'🔒':'🔓'} `);return h}}
function nbLockHtml(n){return `<div class="nb-lock" data-lock="${n.id}"><div style="font-size:40px">🔒</div><b style="font-size:18px">${esc(n.title)} is locked</b><div class="smalltext">Enter its PIN to open it for ${NB_UNLOCK_MIN} minutes.</div>
 <input id="nbPinIn" type="password" inputmode="numeric" autocomplete="off" maxlength="8" onkeydown="if(event.key==='Enter')nbUnlock('${n.id}')"><button class="btn primary" onclick="nbUnlock('${n.id}')">Unlock</button><a href="#" class="smalltext" onclick="nbForgotPin('${n.id}');return false">Forgot PIN?</a></div>`}
{const _c2=nbCol2;nbCol2=function(){const n=!nbState.q&&!nbState.special&&nbNotebook(nbState.nb);if(n&&nbIsLocked(n))return `<div class="nb-head"><button class="nb-ibtn nb-back" onclick="nbView('nb')">‹ Notebooks</button><span>${esc(n.title)}</span><span></span></div>${nbLockHtml(n)}`;
 let h=_c2();if(n?.pin_hash)h=h.replace(`title="Notebook options"`,`title="Lock now" onclick="event.stopPropagation();nbLockNow('${n.id}')">🔒</button><button class="nb-ibtn" title="Notebook options"`);return h}}
{const _c3=nbCol3;nbCol3=function(){const n=NB.page?nbPageNotebook(NB.page):nbNotebook(nbState.nb);if(n&&nbIsLocked(n)&&!nbState.special)return `<div class="nb-empty">🔒 Locked</div>`;return nb3Col3(_c3())}}
{const _op=nbOpenPage;nbOpenPage=async function(id,quiet){const m=nbPageMeta(id),n=m&&nbPageNotebook(m);
 if(n&&nbIsLocked(n)){await nbFlush();nbState.special=null;nbState.q='';nbState.nb=n.id;nbState.sec=m.section_id;nbState.page=id;NB.page=null;nbSave();const sb=$('nbSearch');if(sb)sb.value='';nbDraw();nbView('sec');setTimeout(()=>$('nbPinIn')?.focus(),50);return}
 await _op(id,quiet);if(NB.page?.id===id)nb3AfterOpen()}}
async function nbUnlock(id){const n=nbNotebook(id),pin=$('nbPinIn')?.value||'';if(!n)return;
 if(await nbHash(pin,n.pin_salt||'')!==n.pin_hash){toast('Wrong PIN');const i=$('nbPinIn');if(i){i.value='';i.focus()}return}
 nbSetUnlock(id,true);toast('Unlocked');if(nbState.page&&nbPageMeta(nbState.page)?.section_id&&nbPageNotebook(nbPageMeta(nbState.page))?.id===id)await nbOpenPage(nbState.page,true);else{nbFixSelection();if(nbState.page)await nbOpenPage(nbState.page,true);else nbDraw()}}
async function nbLockNow(id){await nbFlush();nbSetUnlock(id,false);NB.page=null;nbDraw();toast('Locked')}
function nbPinSection(n){if(!n)return '';return `<div style="margin-top:14px;padding-top:12px;border-top:1px solid #eef0f4"><b>🔒 PIN lock</b><div class="smalltext" style="margin:4px 0 8px">A PIN screen for this notebook on top of your StoreOps login — handy if someone picks up your phone. It hides the notebook from search, Ask and the calendar until you unlock it.</div>
 ${n.pin_hash?`<div class="row" style="gap:6px"><button class="btn small" onclick="nbPinModal('${n.id}','change')">Change PIN</button><button class="btn small" onclick="nbPinModal('${n.id}','remove')">Remove PIN</button></div>`:`<button class="btn small" onclick="nbPinModal('${n.id}','set')">Set a PIN</button>`}</div>`}
{const _en=nbEditNotebook;nbEditNotebook=function(id){_en(id);if(!id)return;const host=document.querySelector('#modal .modal-actions');if(host)host.insertAdjacentHTML('beforebegin',nbPinSection(nbNotebook(id)))}}
function nbPinModal(id,mode){const n=nbNotebook(id);
 modal(`<h2>${mode==='set'?'Set a PIN':mode==='change'?'Change PIN':'Remove PIN'} · ${esc(n.title)}</h2>
  ${mode!=='set'?`<label>Current PIN</label><input id="nbPinOld" type="password" inputmode="numeric" maxlength="8" autocomplete="off">`:''}
  ${mode!=='remove'?`<label style="margin-top:10px;display:block">New PIN (4 to 8 digits)</label><input id="nbPinNew" type="password" inputmode="numeric" maxlength="8" autocomplete="off"><label style="margin-top:10px;display:block">New PIN again</label><input id="nbPinNew2" type="password" inputmode="numeric" maxlength="8" autocomplete="off">`:''}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="nbPinSave('${id}','${mode}')">${mode==='remove'?'Remove':'Save'}</button></div>`);setTimeout(()=>($('nbPinOld')||$('nbPinNew'))?.focus(),50)}
async function nbPinSave(id,mode){const n=nbNotebook(id);
 if(mode!=='set'&&await nbHash($('nbPinOld').value,n.pin_salt||'')!==n.pin_hash)return toast('Current PIN is wrong');
 let row={pin_hash:null,pin_salt:null};
 if(mode!=='remove'){const a=$('nbPinNew').value,b=$('nbPinNew2').value;if(!/^\d{4,8}$/.test(a))return toast('Use 4 to 8 digits.');if(a!==b)return toast('The two PINs don’t match.');
  const salt=[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');row={pin_salt:salt,pin_hash:await nbHash(a,salt)}}
 const {error}=await client.from('note_notebooks').update(row).eq('id',id);if(error)return toast(error.message);Object.assign(n,row);
 if(mode!=='remove')nbSetUnlock(id,true);closeModal();toast(mode==='remove'?'PIN removed':'PIN saved');nbDraw()}
function nbForgotPin(id){modal(`<h2>Forgot the PIN?</h2><div class="smalltext" style="margin-bottom:8px">Enter your StoreOps password to remove the PIN from this notebook. Nothing in it is deleted.</div>
 <label>StoreOps password</label><input id="nbPwd" type="password" autocomplete="current-password"><div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="nbForgotSave('${id}')">Remove PIN</button></div>`);setTimeout(()=>$('nbPwd')?.focus(),50)}
async function nbForgotSave(id){const pwd=$('nbPwd').value;if(!pwd)return;const email=session?.user?.email||profile?.email;
 const {error:e}=await client.auth.signInWithPassword({email,password:pwd});if(e)return toast('Password not accepted');
 const {error}=await client.from('note_notebooks').update({pin_hash:null,pin_salt:null}).eq('id',id);if(error)return toast(error.message);
 Object.assign(nbNotebook(id),{pin_hash:null,pin_salt:null});closeModal();toast('PIN removed');nbDraw()}

/* ================= page extras: toolbar buttons, link and share chips ================= */
function nb3Col3(h){if(!NB.page)return h;
 h=h.replace(`<button title="More" onclick="nbPageMenu()">⋯</button>`,`<span class="sep"></span><button title="Dictate (speak to type)" id="nbDictBtn" onclick="nbDictate()">🎙 Dictate</button><button title="Record a voice note" onclick="nbRecordStart()">⏺ Record</button><button title="Link a supplier or invoice" onclick="nbLinkModal()">🔗 Link</button><button title="Claude helpers" onclick="nbAIMenu()">✨ Claude</button><button title="More" onclick="nbPageMenu()">⋯</button>`);
 return h.replace(`<div class="nb-bar" id="nbBar"`,`<div class="nb-chips" id="nbChips">${nb3ChipsHtml()}</div><div class="nb-bar" id="nbBar"`)}
function nb3ChipsHtml(){const lead=id=>employees.find(e=>e.id===id)?.full_name||'team lead';
 return NB.links.map(l=>`<span class="nb-chip" data-link="${l.id}" onclick="nbLinkOpen('${l.id}')">${l.kind==='supplier'?'🚚':'🧾'} ${esc(l.label||l.ref)}<button title="Remove link" onclick="event.stopPropagation();nbLinkDel('${l.id}')">✕</button></span>`).join('')
  +NB.shares.map(s=>`<span class="nb-chip share" data-share="${s.shared_with}" onclick="nbShareModal()">👥 ${esc(lead(s.shared_with))} can read</span>`).join('')}
function nbDrawChips(){const c=$('nbChips');if(c)c.innerHTML=nb3ChipsHtml()}
async function nb3AfterOpen(){const id=NB.page.id;const [l,s]=await Promise.all([client.from('note_links').select('*').eq('page_id',id).order('created_at'),client.from('note_shares').select('*').eq('page_id',id)]);
 if(NB.page?.id!==id)return;NB.links=l.data||[];NB.shares=s.data||[];nbDrawChips()}
{const _d=nbDirty;nbDirty=function(){_d();nbTouchUnlock()}}
{const _pm=nbPageMenu;nbPageMenu=function(){_pm();const g=document.querySelector('#modal div[style*="display:grid"]');if(g)g.insertAdjacentHTML('afterbegin',`<button class="btn" onclick="nbShareModal()">👥 Share with a team lead</button>`)}}

/* ================= 2. sharing with team leads ================= */
function nbShareModal(){const leads=employees.filter(e=>e.team_lead&&e.active!==false&&e.role!=='owner'),on=new Set(NB.shares.map(s=>s.shared_with));
 modal(`<h2>👥 Share “${esc(NB.page.title||'Untitled page')}”</h2><div class="smalltext" style="margin-bottom:8px">Team leads you tick can read this one page (with its photos and files) under “Shared notes”. They can’t change it or see anything else in your notebooks.</div>
  ${leads.length?leads.map(e=>`<label class="row" style="gap:8px;margin:8px 0;font-weight:600"><input type="checkbox" class="nbShareCb" value="${e.id}" ${on.has(e.id)?'checked':''} style="width:auto"> ${esc(e.full_name)}</label>`).join(''):'<div class="notice">You have no team leads yet. Make someone a team lead on the Employees page first.</div>'}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>${leads.length?`<button class="btn primary" onclick="nbShareSave()">Save</button>`:''}</div>`)}
async function nbShareSave(){await nbFlush();const want=new Set([...document.querySelectorAll('.nbShareCb:checked')].map(x=>x.value)),have=new Set(NB.shares.map(s=>s.shared_with)),pid=NB.page.id;
 const add=[...want].filter(x=>!have.has(x)),del=[...have].filter(x=>!want.has(x));
 if(add.length){const {error}=await client.from('note_shares').insert(add.map(w=>({owner_id:profile.id,page_id:pid,shared_with:w})));if(error)return toast(error.message);
  await client.from('notifications').insert(add.map(w=>({employee_id:w,store_id:null,title:'A note was shared with you',body:`${profile.full_name} shared “${NB.page.title||'a note'}” — open Shared notes to read it.`,notification_type:'note_share'})))}
 for(const w of del){const {error}=await client.from('note_shares').delete().eq('page_id',pid).eq('shared_with',w);if(error)return toast(error.message)}
 closeModal();toast(add.length||del.length?'Sharing updated':'No change');nb3AfterOpen()}

// Team lead side: "Shared notes" appears in the menu once something is shared with them.
window._nbSharedN=0;
{const _ln=leadNav;leadNav=function(){const n=_ln();if(window._nbSharedN>0&&!n.some(x=>x[0]==='sharednotes'))n.push(['sharednotes','📓','Shared notes']);return n}}
{const _r=render;render=function(){if(page==='sharednotes'){if(!isLead()){page='dashboard';return _r()}$('content').classList.remove('is-home');return renderSharedNotes()}return _r()}}
async function nbSharedCount(){if(!isLead())return;const {data}=await client.from('note_shares').select('id').eq('shared_with',profile.id);const n=(data||[]).length;if(n!==window._nbSharedN){window._nbSharedN=n;buildNav()}}
(function(){let k=0;const t=setInterval(()=>{k++;if(profile&&$('app')&&!$('app').classList.contains('hidden')){clearInterval(t);nbSharedCount()}else if(k>300)clearInterval(t)},1000)})();
async function renderSharedNotes(id){const c=$('content');
 c.innerHTML=`<div class="page-title"><div><h1>📓 Shared notes</h1><div class="muted">Notes the owner has shared with you · read only</div></div></div><div id="nbShared"><div class="card">Loading…</div></div>`;
 const {data:sh}=await client.from('note_shares').select('page_id,created_at').eq('shared_with',profile.id);const ids=(sh||[]).map(s=>s.page_id);
 if(!ids.length){$('nbShared').innerHTML='<div class="card"><div class="empty">Nothing shared with you right now.</div></div>';return}
 const {data:pages,error}=await client.from('note_pages').select('id,title,body_html,updated_at').in('id',ids).order('updated_at',{ascending:false});if(error){$('nbShared').innerHTML=`<div class="card">${esc(error.message)}</div>`;return}
 const cur=(pages||[]).find(p=>p.id===id)||(pages||[])[0];
 $('nbShared').innerHTML=`<div class="grid2" style="grid-template-columns:minmax(200px,300px) 1fr"><div class="card">${(pages||[]).map(p=>`<div class="task" style="cursor:pointer;${p.id===cur?.id?'background:#f1f5fb;border-radius:10px;padding-left:8px':''}" data-shared="${p.id}" onclick="renderSharedNotes('${p.id}')"><div class="task-main"><b>${esc(p.title||'Untitled page')}</b><div class="task-meta">updated ${nbAgo(p.updated_at)}</div></div></div>`).join('')}</div>
  <div class="card" id="nbSharedPage">${cur?`<h2 style="margin-top:0">${esc(cur.title||'Untitled page')}</h2><div class="nb-ro" id="nbRo">${nbClean(cur.body_html)}</div><div id="nbRoAtts"></div>`:''}</div></div>`;
 if(!cur)return;await nbSignImages($('nbRo'));
 const {data:atts}=await client.from('note_attachments').select('*').eq('page_id',cur.id).order('created_at');window._nbRoAtts=atts||[];
 if(atts?.length)$('nbRoAtts').innerHTML=`<div class="smalltext" style="font-weight:700;margin:10px 0 6px">📎 Files</div><div class="nb-atts">${atts.map(a=>`<div class="nb-att"><a onclick="nbRoOpen('${a.id}')">${esc(a.name)}</a></div>`).join('')}</div>`}
async function nbRoOpen(id){const a=(window._nbRoAtts||[]).find(x=>x.id===id);if(!a)return;const {data,error}=await client.storage.from(NB_BUCKET).createSignedUrl(a.path,600);if(error)return toast(error.message);window.open(data.signedUrl,'_blank','noopener')}

/* ================= 3. links to suppliers and invoices ================= */
const nbInvLabel=r=>{const x=r.extracted_data||{};return [x.supplier||'Invoice',x.invoice_number?'#'+x.invoice_number:'',x.invoice_date||String(r.created_at||'').slice(0,10),typeof invoiceStoreName==='function'?invoiceStoreName(r.store_id):''].filter(Boolean).join(' · ')};
async function nbLinkModal(){await nbFlush();modal(`<h2>🔗 Link this page</h2><div class="card" style="padding:12px">Loading…</div>`);
 const {data:inv}=await client.from('invoice_submissions').select('id,store_id,extracted_data,created_at,status').order('created_at',{ascending:false}).limit(80);window._nbInv=inv||[];
 const sups=[...new Set([...(inv||[]).map(r=>r.extracted_data?.supplier).filter(Boolean),...NB.links.filter(l=>l.kind==='supplier').map(l=>l.ref)])].sort();
 modal(`<h2>🔗 Link this page</h2>
  <label>Supplier</label><div class="row" style="gap:6px"><input id="nbLinkSup" type="text" list="nbSupList" placeholder="e.g. Core-Mark" style="flex:1"><datalist id="nbSupList">${sups.map(s=>`<option value="${esc(s)}">`).join('')}</datalist><button class="btn" onclick="nbLinkAdd('supplier')">Add</button></div>
  <label style="margin-top:12px;display:block">Invoice</label><div class="row" style="gap:6px"><select id="nbLinkInv" style="flex:1"><option value="">— pick an invoice —</option>${(inv||[]).map(r=>`<option value="${r.id}">${esc(nbInvLabel(r))}</option>`).join('')}</select><button class="btn" onclick="nbLinkAdd('invoice')">Add</button></div>
  <div class="smalltext" style="margin-top:10px">Linked notes show up when you tap a supplier chip, next to that supplier’s recent invoices.</div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Done</button></div>`)}
async function nbLinkAdd(kind){let ref,label;
 if(kind==='supplier'){ref=$('nbLinkSup').value.trim().replace(/\s+/g,' ');if(!ref)return toast('Type a supplier name.');label=ref}
 else{ref=$('nbLinkInv').value;if(!ref)return toast('Pick an invoice.');label=nbInvLabel(window._nbInv.find(r=>r.id===ref)||{})}
 if(NB.links.some(l=>l.kind===kind&&l.ref.toLowerCase()===ref.toLowerCase()))return toast('Already linked');
 const {data,error}=await client.from('note_links').insert({owner_id:profile.id,page_id:NB.page.id,kind,ref,label}).select().single();if(error)return toast(error.message);
 NB.links.push(data);nbDrawChips();toast('Linked');if(kind==='supplier')$('nbLinkSup').value='';else $('nbLinkInv').value=''}
async function nbLinkDel(id){const {error}=await client.from('note_links').delete().eq('id',id);if(error)return toast(error.message);NB.links=NB.links.filter(l=>l.id!==id);nbDrawChips()}
async function nbLinkOpen(id){const l=NB.links.find(x=>x.id===id);if(!l)return;await nbFlush();
 if(l.kind==='invoice'){page='invoices';buildNav();render();for(let i=0;i<30&&typeof viewInvoiceOriginal!=='function';i++)await new Promise(r=>setTimeout(r,100));setTimeout(()=>{try{viewInvoiceOriginal(l.ref)}catch(e){toast('Open the invoice from the Invoices page.')}},700);return}
 const [ls,inv]=await Promise.all([client.from('note_links').select('page_id,ref').eq('kind','supplier'),client.from('invoice_submissions').select('id,store_id,extracted_data,created_at').order('created_at',{ascending:false}).limit(200)]);
 const key=l.ref.toLowerCase().replace(/[^a-z0-9]/g,''),same=v=>{const k=String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');return k.length>=3&&(k.includes(key)||key.includes(k))};
 const pids=[...new Set((ls.data||[]).filter(x=>same(x.ref)).map(x=>x.page_id))],pages=pids.map(nbPageMeta).filter(Boolean).filter(p=>!nbIsLocked(nbPageNotebook(p))),invs=(inv.data||[]).filter(r=>same(r.extracted_data?.supplier)).slice(0,10);
 modal(`<h2>🚚 ${esc(l.ref)}</h2><div class="section-title" style="font-size:15px">📓 Notes</div>${pages.map(p=>`<a href="#" style="display:block;margin:4px 0" data-sup-note="${p.id}" onclick="closeModal();nbOpenPage('${p.id}');return false">${esc(p.title||'Untitled page')}</a>`).join('')||'<div class="smalltext">No other notes.</div>'}
  <div class="section-title" style="font-size:15px;margin-top:12px">🧾 Recent invoices</div>${invs.map(r=>`<a href="#" style="display:block;margin:4px 0" onclick="closeModal();page='invoices';buildNav();render();setTimeout(()=>viewInvoiceOriginal('${r.id}'),700);return false">${esc(nbInvLabel(r))}</a>`).join('')||'<div class="smalltext">No invoices from this supplier yet.</div>'}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}

/* ================= 4. dictation and voice notes ================= */
let _nbRec=null,_nbDict=null;
function nbDictate(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(_nbDict){_nbDict.stop();return}
 if(!SR)return toast('Dictation isn’t available in this browser — tap the 🎤 on your keyboard instead.');
 nbRestoreRange();const r=new SR();r.lang='en-CA';r.continuous=true;r.interimResults=false;_nbDict=r;
 const btn=()=>$('nbDictBtn');btn()?.classList.add('rec');if(btn())btn().textContent='⏹ Stop';
 r.onresult=e=>{let t='';for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)t+=e.results[i][0].transcript;if(!t.trim())return;nbRestoreRange();document.execCommand('insertText',false,t.trim()+' ');nbKeepRange();nbDirty()};
 r.onerror=e=>{if(e.error==='not-allowed')toast('Allow the microphone to dictate.');else if(e.error!=='no-speech'&&e.error!=='aborted')toast('Dictation stopped: '+e.error)};
 r.onend=()=>{_nbDict=null;const b=btn();if(b){b.classList.remove('rec');b.textContent='🎙 Dictate'}};
 try{r.start();toast('Listening… tap Stop when done')}catch(e){_nbDict=null;toast('Couldn’t start dictation.')}}
async function nbRecordStart(){if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')return toast('Recording isn’t available in this browser.');
 let stream;try{stream=await navigator.mediaDevices.getUserMedia({audio:true})}catch(e){return toast('Allow the microphone to record.')}
 const mime=['audio/webm','audio/mp4','audio/ogg'].find(m=>MediaRecorder.isTypeSupported?.(m))||'';const rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined),chunks=[];
 _nbRec={rec,stream,chunks,start:Date.now(),cancel:false};rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
 rec.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());clearInterval(_nbRec?.timer);const st=_nbRec;_nbRec=null;closeModal();if(st.cancel)return;await nbSaveAudio(new Blob(chunks,{type:rec.mimeType||mime||'audio/webm'}))};
 rec.start(1000);
 modal(`<h2>⏺ Recording</h2><div class="nb-rec"><span class="nb-rec-dot"></span><span id="nbRecT">0:00</span></div><div class="smalltext" style="text-align:center">Up to 10 minutes. It’s saved to this page’s files.</div>
  <div class="modal-actions"><button class="btn" onclick="nbRecordStop(true)">Cancel</button><button class="btn primary" onclick="nbRecordStop(false)">Stop and save</button></div>`);
 _nbRec.timer=setInterval(()=>{if(!_nbRec)return;const s=Math.floor((Date.now()-_nbRec.start)/1000);const t=$('nbRecT');if(t)t.textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;if(s>=600)nbRecordStop(false)},500)}
function nbRecordStop(cancel){if(!_nbRec)return closeModal();_nbRec.cancel=cancel;_nbRec.rec.stop()}
async function nbSaveAudio(blob){if(!NB.page||!blob?.size)return;const ext=/mp4/.test(blob.type)?'m4a':/ogg/.test(blob.type)?'ogg':'webm';
 const now=new Date(),name=`Voice note ${now.toLocaleDateString('en-CA')} ${String(now.getHours()).padStart(2,'0')}-${String(now.getMinutes()).padStart(2,'0')}.${ext}`,path=`${profile.id}/${NB.page.id}/files/${Date.now()}-voice.${ext}`;
 const up=await client.storage.from(NB_BUCKET).upload(path,blob,{contentType:blob.type||'audio/webm'});if(up.error)return toast('Voice note not saved: '+up.error.message);
 const {data,error}=await client.from('note_attachments').insert({owner_id:profile.id,page_id:NB.page.id,path,name,mime:blob.type||'audio/webm',size:blob.size}).select().single();if(error)return toast(error.message);
 NB.atts.push(data);nbDrawAtts();toast('Voice note saved')}
{const _da=nbDrawAtts;nbDrawAtts=function(){_da();for(const a of NB.atts.filter(x=>/^audio\//.test(x.mime||''))){const el=document.querySelector(`.nb-att[data-att="${a.id}"]`);if(!el||el.querySelector('audio'))continue;
 client.storage.from(NB_BUCKET).createSignedUrl(a.path,3600).then(({data})=>{if(data?.signedUrl&&!el.querySelector('audio'))el.insertAdjacentHTML('afterbegin',`<audio controls preload="none" src="${esc(data.signedUrl)}"></audio>`)})}}}

/* ================= 5. notes on the planner calendar ================= */
if(typeof plItems==='function'){
 const _pi=plItems;plItems=function(date){const out=_pi(date);if(!plState.notes)return out;
  if(!NB.loaded){if(!NB._loading){NB._loading=true;nbLoad().then(()=>{NB._loading=false;if(page==='planner')plDraw()}).catch(()=>{NB._loading=false})}return out}
  for(const p of nbVisiblePages())if(dateISO(new Date(p.created_at))===date)out.push({k:'note',id:p.id,area:nbArea(nbPageNotebook(p)),title:p.title||'Untitled page',cls:'pl-chip-note',icon:'📓'});return out};
 const _pc=plCalendarHtml;plCalendarHtml=function(){let h=_pc();return h.replace(`onclick="plCalStore()">🏪 Store events</button>`,`onclick="plCalStore()">🏪 Store events</button><button class="cal-filter ${plState.notes?'on':''}" onclick="plCalNotes()">📓 Notes</button>`)
  .replace(`<span class="cal-legend"><i style="background:#16a34a"></i>Goal deadlines</span>`,`<span class="cal-legend"><i style="background:#16a34a"></i>Goal deadlines</span>${plState.notes?'<span class="cal-legend"><i style="background:#d97706"></i>Notes</span>':''}`)}}
function plCalNotes(){plState.notes=!plState.notes;plSave();plDraw()}
(function(){const s=document.createElement('style');s.textContent='.pl-chip-note{border-left-color:#d97706!important}';document.head.appendChild(s)})();

/* ================= 6. Claude helpers ================= */
function nbAIMenu(){if(!NB.page)return;
 modal(`<h2>✨ Claude</h2><div class="smalltext" style="margin-bottom:10px">Uses your Anthropic API key (the same one the invoice reader uses); each one costs about as much as reading an invoice.</div>
  <div style="display:grid;gap:8px">
   <button class="nb-ai-opt" onclick="nbAISummary()"><span style="font-size:24px">📝</span><span><b>Summarize this page</b><span class="smalltext">A few bullet points you can add to the top.</span></span></button>
   <button class="nb-ai-opt" onclick="nbAITodos()"><span style="font-size:24px">☑️</span><span><b>Find to-dos</b><span class="smalltext">Pulls the action items out of the page for My Planner.</span></span></button>
   <button class="nb-ai-opt" onclick="nbAIHandwriting()"><span style="font-size:24px">✍️</span><span><b>Read handwriting</b><span class="smalltext">Turns a photo of written notes into typed text.</span></span></button>
   <button class="nb-ai-opt" onclick="nbAskOpen()"><span style="font-size:24px">💬</span><span><b>Ask your notebooks</b><span class="smalltext">A question answered from all your notes.</span></span></button></div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
const nbWait=(t)=>modal(`<h2>✨ ${esc(t)}</h2><div class="card" style="padding:16px">Claude is working on it…</div>`);
const nbAIErr=(t,e)=>modal(`<h2>✨ ${esc(t)}</h2><div class="notice">${esc(e.message||String(e))}</div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);
async function nbAISummary(){await nbFlush();nbWait('Summary');let r;try{r=await nbAI('summarize',{page_id:NB.page.id})}catch(e){return nbAIErr('Summary',e)}window._nbSum=r.bullets||[];
 modal(`<h2>📝 Summary</h2><ul id="nbSumList">${window._nbSum.map(b=>`<li>${esc(b)}</li>`).join('')}</ul><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button><button class="btn primary" onclick="nbSumInsert()">Add to top of page</button></div>`)}
function nbSumInsert(){const b=$('nbBody');if(!b)return;b.insertAdjacentHTML('afterbegin',`<h2>Summary</h2><ul>${window._nbSum.map(x=>`<li>${esc(x)}</li>`).join('')}</ul><p><br></p>`);closeModal();nbDirty();toast('Summary added')}
async function nbAITodos(){await nbFlush();nbWait('Find to-dos');let r;try{r=await nbAI('todos',{page_id:NB.page.id})}catch(e){return nbAIErr('Find to-dos',e)}window._nbAiTodos=r.todos||[];
 if(!window._nbAiTodos.length)return modal(`<h2>☑️ Find to-dos</h2><div class="smalltext">Claude didn’t find any action items on this page.</div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);
 modal(`<h2>☑️ To-dos on this page</h2>${window._nbAiTodos.map((t,i)=>`<label class="row" style="gap:8px;margin:6px 0;font-weight:600"><input type="checkbox" class="nbAiTd" data-i="${i}" checked style="width:auto"> ${esc(t.title)}${t.due?` <span class="smalltext">· ${esc(t.due)}</span>`:''}</label>`).join('')}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="nbAITodosSave()">Add to My Planner</button></div>`)}
async function nbAITodosSave(){const pick=[...document.querySelectorAll('.nbAiTd:checked')].map(x=>window._nbAiTodos[Number(x.dataset.i)]);if(!pick.length)return closeModal();
 const area=nbArea(nbPageNotebook(NB.page)),note=`From note: ${NB.page.title||'Untitled page'}`;
 const {error}=await client.from('planner_todos').insert(pick.map(t=>({owner_id:profile.id,title:t.title,due_date:t.due||null,horizon:'short',area,goal_id:NB.page.goal_id||null,notes:note})));if(error)return toast(error.message);
 closeModal();toast(`${pick.length} to-do${pick.length>1?'s':''} added`);if(typeof plLoad==='function')plLoad().catch(()=>{})}
function nbAIHandwriting(){const imgs=[...($('nbBody')?.querySelectorAll('img[data-path]')||[])];
 modal(`<h2>✍️ Read handwriting</h2>${imgs.length?`<div class="smalltext">Pick a photo on this page:</div><div class="nb-ai-thumbs">${imgs.map((im,i)=>`<img src="${esc(im.src)}" data-path="${esc(im.dataset.path)}" alt="Photo ${i+1}" class="${i===imgs.length-1?'on':''}" onclick="document.querySelectorAll('.nb-ai-thumbs img').forEach(x=>x.classList.toggle('on',x===this))">`).join('')}</div>`:'<div class="smalltext">No photos on this page yet.</div>'}
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn" onclick="closeModal();window._nbReadAfter=true;nbPickFile('photo')">📷 New photo</button>${imgs.length?`<button class="btn primary" onclick="nbAIRead(document.querySelector('.nb-ai-thumbs img.on')?.dataset.path)">Read it</button>`:''}</div>`)}
async function nbAIRead(path){if(!path)return;nbWait('Read handwriting');let r;try{r=await nbAI('handwriting',{path})}catch(e){return nbAIErr('Read handwriting',e)}window._nbHw=r.lines||[];
 modal(`<h2>✍️ Text from the photo</h2>${r.unclear?'<div class="notice">Some parts were hard to read — check it over.</div>':''}<div class="card" style="padding:12px;white-space:pre-wrap" id="nbHwText">${esc(window._nbHw.join('\n'))}</div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button><button class="btn primary" onclick="nbHwInsert()">Add to page</button></div>`)}
function nbHwInsert(){closeModal();nbRestoreRange();document.execCommand('insertHTML',false,window._nbHw.map(l=>`<p>${esc(l)||'<br>'}</p>`).join(''));nbDirty();toast('Text added')}
{const _up=nbUploadPhoto;nbUploadPhoto=async function(inp){await _up(inp);if(window._nbReadAfter){window._nbReadAfter=false;const im=[...($('nbBody')?.querySelectorAll('img[data-path]')||[])].pop();if(im)nbAIRead(im.dataset.path)}}}
function nbAskOpen(){const scope=typeof plState!=='undefined'&&plState.area!=='both'?(plState.area==='work'?'💼 work':'🏠 personal'):'all your';const locked=nbLockedIds().length;
 modal(`<h2>💬 Ask your notebooks</h2><div class="smalltext" style="margin-bottom:8px">Claude answers from ${scope} notebooks${locked?` (skipping ${locked} locked)`:''}.</div>
  <textarea id="nbAskQ" rows="3" placeholder="e.g. What did the Core-Mark rep say about pricing?" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();nbAskGo()}"></textarea><div id="nbAskA" style="margin-top:10px"></div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button><button class="btn primary" onclick="nbAskGo()">Ask</button></div>`);setTimeout(()=>$('nbAskQ')?.focus(),50)}
async function nbAskGo(){const q=$('nbAskQ').value.trim();if(!q)return;await nbFlush();const a=$('nbAskA');a.innerHTML='<div class="smalltext">Claude is reading your notes…</div>';
 if(!NB.loaded)try{await nbLoad()}catch(e){}
 let r;try{r=await nbAI('ask',{question:q,exclude_notebooks:nbLockedIds(),area:typeof plState!=='undefined'&&plState.area!=='both'?plState.area:null})}catch(e){a.innerHTML=`<div class="notice">${esc(e.message)}</div>`;return}
 if(!$('nbAskA'))return;$('nbAskA').innerHTML=`<div class="card" style="padding:12px;white-space:pre-wrap">${esc(r.answer)}</div>${(r.sources||[]).length?`<div class="smalltext" style="margin-top:8px;font-weight:700">From</div>${r.sources.map(id=>{const p=nbPageMeta(id);return p?`<a href="#" style="display:block;margin:3px 0" data-src="${id}" onclick="closeModal();nbGoTo('${id}');return false">📓 ${esc(p.title||'Untitled page')}</a>`:''}).join('')}`:''}`}
{const _rn=renderNotes;renderNotes=async function(){const p=_rn();const row=document.querySelector('#content .page-title .row');if(row&&!row.querySelector('[data-ask]'))row.insertAdjacentHTML('afterbegin',`<button class="btn" data-ask onclick="nbAskOpen()">💬 Ask</button>`);return p}}

Object.assign(window,{nbVisiblePages,nbCol1,nbCol2,nbCol3,nbOpenPage,nbUnlock,nbLockNow,nbEditNotebook,nbPinModal,nbPinSave,nbForgotPin,nbForgotSave,nbDirty,nbPageMenu,nbShareModal,nbShareSave,leadNav,renderSharedNotes,nbRoOpen,
 nbLinkModal,nbLinkAdd,nbLinkDel,nbLinkOpen,nbDictate,nbRecordStart,nbRecordStop,nbSaveAudio,nbDrawAtts,plItems,plCalendarHtml,plCalNotes,nbAIMenu,nbAISummary,nbSumInsert,nbAITodos,nbAITodosSave,nbAIHandwriting,nbAIRead,nbHwInsert,nbUploadPhoto,nbAskOpen,nbAskGo,renderNotes,nbSharedCount});
