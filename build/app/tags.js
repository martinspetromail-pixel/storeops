/* StoreOps v63 – Shelf tag list. Anyone scans or searches items that need a new shelf tag; the owner or a team lead
   downloads the UPCs as a text file (one per line) for the tag printer, then clears the list.
   Table (migration v44zx): tag_requests. Scanning reuses alcStartScan(); name search reuses storeops_tab_search. */
const TAG={rows:[],store:null,seq:0};
(function(){if(document.getElementById('tagStyle'))return;const s=document.createElement('style');s.id='tagStyle';s.textContent=`
.tag-row{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid #eef0f4}
.tag-row:last-child{border-bottom:0}
.tag-upc{font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:700}
.tag-hit{display:block;width:100%;text-align:left;margin:6px 0}
.tag-add{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.tag-add input{flex:1;min-width:180px}
`;document.head.appendChild(s)})();

/* ---------- navigation for everyone ---------- */
if(!ownerNav.some(n=>n[0]==='tags'))ownerNav.splice(ownerNav.findIndex(n=>n[0]==='orders')+1,0,['tags','🏷️','Shelf Tags']);
if(!employeeNav.some(n=>n[0]==='tags'))employeeNav.splice(employeeNav.findIndex(n=>n[0]==='alcohol')+1,0,['tags','🏷️','Shelf Tags']);
{const _tagLeadNav=leadNav;leadNav=function(){const n=_tagLeadNav();const i=n.findIndex(x=>x[0]==='alcohol');n.splice(i<0?1:i+1,0,['tags','🏷️','Shelf Tags']);return n}}
const _tagRender=render;
render=function(){if(page==='tags'){$('content').classList.remove('is-home');return renderTags()}const r=_tagRender();if(page==='dashboard'&&!isMgr())tagStaffTile();return r};
function tagStaffTile(){const t=document.querySelector('.home-tiles');if(!t||t.querySelector('[data-tag-tile]'))return;
 t.insertAdjacentHTML('beforeend',`<button data-tag-tile onclick="go('tags')"><span>🏷️</span><b>Shelf tags</b><small>Scan items that need a new tag</small></button>`)}

function tagStoreId(){if(!isMgr())return profile.store_id;if(selectedStoreId!=='ALL')return selectedStoreId;return TAG.store||stores[0]?.id}
function tagStoreName(id){return stores.find(s=>s.id===id)?.name||''}

async function renderTags(){const mgr=isMgr(),c=$('content'),sid=tagStoreId();
 const storePick=mgr&&selectedStoreId==='ALL'?`<div style="margin-bottom:10px"><label>Store</label><select id="tagStore" onchange="TAG.store=this.value;renderTags()">${stores.map(s=>`<option value="${s.id}" ${s.id===sid?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div>`:'';
 c.innerHTML=`<div class="page-title"><div><h1>🏷️ Shelf tags</h1><div class="muted">Scan or search items that need a new shelf tag${sid?' · '+esc(tagStoreName(sid)):''}.${mgr?' Download the list for the tag printer when you are ready.':''}</div></div></div>
 <div class="grid2"><div class="card"><div class="section-title">Add an item</div>${storePick}
   <button class="btn primary" style="width:100%;padding:14px;font-size:17px;margin-bottom:12px" onclick="tagScan()">📷 Scan barcodes</button>
   <label>Or type a UPC or search by name</label>
   <div class="tag-add"><input id="tagFind" type="text" inputmode="search" autocomplete="off" placeholder="e.g. 055000123456 or red bull 473" oninput="tagSearch()" onkeydown="if(event.key==='Enter')tagTyped()"><button class="btn" onclick="tagTyped()">Add</button></div>
   <div id="tagHits"></div></div>
  <div class="card"><div class="section-title" id="tagCount">Tags to print</div>
   ${mgr?`<div class="modal-actions" style="justify-content:flex-start;margin:0 0 10px"><button class="btn primary" id="tagDl" onclick="tagDownload()">⬇ Generate UPC list (.txt)</button><button class="btn" id="tagClear" onclick="tagClear()">✓ Clear list</button></div>`:''}
   <div id="tagList">Loading…</div></div></div>`;
 await tagLoad()}

async function tagLoad(){const sid=tagStoreId();if(!sid){$('tagList').innerHTML='<div class="smalltext">No store.</div>';return}
 const {data,error}=await client.from('tag_requests').select('*').eq('store_id',sid).is('printed_at',null).order('created_at');
 if(page!=='tags'||!$('tagList'))return;
 if(error){$('tagList').innerHTML=`<div class="smalltext">Couldn't load: ${esc(error.message)}</div>`;return}
 TAG.rows=data||[];tagDraw()}
function tagDraw(){const el=$('tagList');if(!el)return;const n=TAG.rows.length;
 $('tagCount').textContent=`Tags to print (${n})`;
 if(!n){el.innerHTML='<div class="smalltext">Nothing on the list yet.</div>';return}
 el.innerHTML=TAG.rows.map(r=>{const mine=isMgr()||r.added_by===profile.id;
  return `<div class="tag-row"><div><div class="tag-upc">${esc(r.upc)}</div><div class="smalltext">${esc(r.name||'')}${r.name?' · ':''}${esc(r.added_name||'')} · ${typeof supAgo==='function'?supAgo(r.created_at):''}</div></div>${mine?`<button class="btn small" title="Take off the list" onclick="tagRemove('${r.id}')">✕</button>`:''}</div>`}).join('')}

/* Look up a name for a UPC in the price list (best effort; the UPC is saved either way). */
async function tagName(upc){try{const {data}=await client.rpc('storeops_tab_search',{p_q:upc});
 const h=(data||[]).find(x=>!String(x.barcode).startsWith('tob:')&&(x.barcode===upc||x.barcode.replace(/^0+/,'')===upc.replace(/^0+/,'')));return h?.name||null}catch(e){return null}}

async function tagAdd(upc,name){upc=String(upc||'').replace(/\D/g,'');const sid=tagStoreId();
 if(upc.length<4||upc.length>14){toast('That doesn\'t look like a UPC');return false}
 if(TAG.rows.some(r=>r.upc===upc)){toast('Already on the list: '+upc);return false}
 if(name===undefined)name=await tagName(upc);
 const {data,error}=await client.from('tag_requests').insert({store_id:sid,upc,name,added_by:profile.id,added_name:profile.full_name||profile.name||null}).select().single();
 if(error){toast('Could not add: '+error.message);return false}
 TAG.rows.push(data);tagDraw();toast('Added '+(name?name+' ':'')+upc);return true}

/* Continuous scanning: after each barcode the camera opens again for the next one. */
function tagScan(){alcStartScan('tags',async code=>{const v=String(code||'').trim();
 if(/^\d+$/.test(v.replace(/\s/g,'')))await tagAdd(v);
 else{closeModal();const f=$('tagFind');if(f){f.value=v;tagSearch()}return}
 if(page==='tags')tagScan()})}

function tagTyped(){const v=($('tagFind')?.value||'').trim();if(!v)return;
 if(/^[\d\s-]+$/.test(v)){tagAdd(v).then(ok=>{if(ok){$('tagFind').value='';$('tagHits').innerHTML=''}})}else tagSearch(true)}
let tagSearchT;
function tagSearch(now){clearTimeout(tagSearchT);tagSearchT=setTimeout(tagSearchRun,now?0:300)}
async function tagSearchRun(){const q=($('tagFind')?.value||'').trim(),box=$('tagHits');if(!box)return;
 if(q.length<2||/^[\d\s-]+$/.test(q)){box.innerHTML='';return}
 const seq=++TAG.seq;box.innerHTML='<div class="smalltext">Searching…</div>';
 const {data,error}=await client.rpc('storeops_tab_search',{p_q:q});if(seq!==TAG.seq||!$('tagHits'))return;
 if(error){box.innerHTML=`<div class="smalltext">Search failed: ${esc(error.message)}</div>`;return}
 const hits=(data||[]).filter(h=>!String(h.barcode).startsWith('tob:'));TAG.hits=hits;
 box.innerHTML=hits.length?hits.map((h,i)=>`<button class="btn tag-hit" onclick="tagPick(${i})">${esc(h.name)}<div class="smalltext tag-upc">${esc(h.barcode)}</div></button>`).join('')
  :'<div class="smalltext">No match in the price list. Scan the barcode or type the UPC instead.</div>'}
async function tagPick(i){const h=TAG.hits?.[i];if(!h)return;if(await tagAdd(h.barcode,h.name)){$('tagFind').value='';$('tagHits').innerHTML=''}}

async function tagRemove(id){const {error}=await client.from('tag_requests').delete().eq('id',id);
 if(error){toast('Could not remove: '+error.message);return}TAG.rows=TAG.rows.filter(r=>r.id!==id);tagDraw()}

/* The tag printer file: just the UPCs, one per line, oldest first. */
function tagFileText(rows){return rows.map(r=>r.upc).join('\r\n')+'\r\n'}
async function tagDownload(){await tagLoad();if(!TAG.rows.length){toast('The list is empty');return}
 const sid=tagStoreId(),name=tagStoreName(sid).toLowerCase().replace(/[^a-z0-9]+/g,'_')||'store';
 const blob=new Blob([tagFileText(TAG.rows)],{type:'text/plain'});const a=document.createElement('a');
 a.href=URL.createObjectURL(blob);a.download=`shelf_tags_${name}_${new Date().toLocaleDateString('en-CA')}.txt`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 toast(TAG.rows.length+' UPCs downloaded. Tap "Clear list" once the tags are printed.')}
async function tagClear(){if(!TAG.rows.length){toast('The list is empty');return}
 if(!confirm(`Clear ${TAG.rows.length} item${TAG.rows.length===1?'':'s'} from the ${tagStoreName(tagStoreId())} list? Do this after the tags are printed.`))return;
 const ids=TAG.rows.map(r=>r.id);
 const {error}=await client.from('tag_requests').update({printed_at:new Date().toISOString(),printed_by:profile.id}).in('id',ids);
 if(error){toast('Could not clear: '+error.message);return}toast('List cleared');tagLoad()}
