/* StoreOps v44zb – Notebooks: the owner's OneNote-style notebooks inside StoreOps, private to the owner.
   Notebooks > sections > pages, a page editor (headings, lists, checklists, tables, links, photos, attached files),
   search, favourites, recent pages, templates, Work / Personal (shared with My Planner), checklist lines to planner to-dos,
   pages linked to planner goals, and print / save as PDF.
   Tables (migration v44zb): note_notebooks, note_sections, note_pages, note_attachments; storage bucket storeops-notes. */
const NB={notebooks:[],sections:[],pages:[],templates:[],atts:[],page:null,loaded:false,saveTimer:null,saving:false,dirty:false,range:null};
const NB_BUCKET='storeops-notes';
const NB_COLORS=['#2563eb','#0f766e','#b45309','#be185d','#7c3aed','#475569'];
function nbLoadState(){let s={};try{s=JSON.parse(localStorage.getItem('storeops_notes')||'{}')}catch(e){}return {nb:s.nb||null,sec:s.sec||null,page:s.page||null,special:s.special||null,view:s.view||'nb',q:''}}
window.nbState=window.nbState||nbLoadState();
function nbSave(){try{const {q,...rest}=nbState;localStorage.setItem('storeops_notes',JSON.stringify(rest))}catch(e){}}
function nbAreaOk(nb){return typeof plAreaOk==='function'?plAreaOk(nb):true}
function nbArea(nb){return nb?.area==='personal'?'personal':'work'}
function nbNotebook(id){return NB.notebooks.find(n=>n.id===id)}
function nbSection(id){return NB.sections.find(s=>s.id===id)}
function nbPageMeta(id){return NB.pages.find(p=>p.id===id)}
function nbPageNotebook(p){const s=nbSection(p?.section_id);return s?nbNotebook(s.notebook_id):null}
function nbVisiblePages(){return NB.pages.filter(p=>{const n=nbPageNotebook(p);return n&&nbAreaOk(n)})}
function nbAgo(ts){if(!ts)return '';const m=Math.round((Date.now()-new Date(ts))/60000);if(m<1)return 'just now';if(m<60)return m+' min ago';const h=Math.round(m/60);if(h<24)return h+' h ago';const d=Math.round(h/24);if(d<30)return d===1?'yesterday':d+' days ago';return new Date(ts).toLocaleDateString('en-CA')}
function nbMobile(){return innerWidth<820}

/* ---------- sanitizing: only the tags the editor makes are kept ---------- */
const NB_TAGS=new Set(['P','DIV','BR','H1','H2','H3','B','STRONG','I','EM','U','UL','OL','LI','A','IMG','TABLE','THEAD','TBODY','TR','TH','TD','SPAN','BLOCKQUOTE','HR']);
function nbClean(html,keepSrc){const doc=new DOMParser().parseFromString(`<div>${html||''}</div>`,'text/html');const root=doc.body.firstChild;
 const walk=el=>{for(const c of [...el.children]){
  if(!NB_TAGS.has(c.tagName)){if(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','LINK','META'].includes(c.tagName))c.remove();else{walk(c);c.replaceWith(...c.childNodes)}continue}
  for(const a of [...c.attributes]){const n=a.name.toLowerCase(),v=a.value;
   const keep=(n==='href'&&c.tagName==='A'&&/^(https?:|mailto:|tel:)/i.test(v.trim()))||(n==='data-checked'&&c.tagName==='LI')||(n==='data-path'&&c.tagName==='IMG')||(n==='alt'&&c.tagName==='IMG')||(n==='class'&&c.tagName==='UL'&&v==='nb-check')||(n==='src'&&c.tagName==='IMG'&&keepSrc)||(n==='target'&&c.tagName==='A')||(n==='colspan'||n==='rowspan');
   if(!keep)c.removeAttribute(a.name)}
  if(c.tagName==='A'){c.setAttribute('target','_blank');c.setAttribute('rel','noopener')}
  if(c.tagName==='IMG'&&!c.getAttribute('data-path')){c.remove();continue}
  walk(c)}};
 walk(root);return root.innerHTML}

/* ---------- styles ---------- */
(function(){if(document.getElementById('nbStyle'))return;const s=document.createElement('style');s.id='nbStyle';s.textContent=`
.nb-app{display:grid;grid-template-columns:250px 290px 1fr;gap:0;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;background:#fff;min-height:620px}
.nb-col{border-right:1px solid #e5e7eb;display:flex;flex-direction:column;min-width:0}
.nb-col:last-child{border-right:0}
.nb-c1{background:#14213d;color:#f7f6f2}
.nb-c2{background:#f6f5f0}
.nb-head{display:flex;justify-content:space-between;align-items:center;padding:12px 14px 6px;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;opacity:.75}
.nb-head button{opacity:1}
.nb-item{display:flex;align-items:center;gap:8px;padding:9px 14px;margin:2px 8px;border-radius:10px;cursor:pointer;font-weight:600;font-size:14px;min-width:0}
.nb-item span.t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nb-c1 .nb-item:hover{background:#22345a}.nb-c1 .nb-item.on{background:#2e4572}
.nb-dot{width:10px;height:10px;border-radius:3px;flex:0 0 10px}
.nb-c2 .nb-item:hover{background:#ecebe4}.nb-c2 .nb-item.on{background:#fff;box-shadow:0 0 0 1px #dcd8cd}
.nb-sec{font-weight:800}
.nb-pg{font-weight:500;padding-left:28px}
.nb-pg small{color:#64748b;font-weight:500}
.nb-ibtn{border:0;background:transparent;color:inherit;cursor:pointer;font-size:16px;padding:2px 6px;border-radius:6px}
.nb-ibtn:hover{background:rgba(127,127,127,.18)}
.nb-c3{padding:18px 22px;gap:10px}
.nb-title{font-size:28px;font-weight:800;border:0;outline:0;width:100%;background:transparent;padding:4px 0;font-family:inherit}
.nb-meta{font-size:12px;color:#64748b;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.nb-bar{display:flex;flex-wrap:wrap;gap:4px;padding:6px;border:1px solid #e5e7eb;border-radius:12px;background:#fafaf7;position:sticky;top:0;z-index:2}
.nb-bar button,.nb-bar select{border:1px solid transparent;background:transparent;border-radius:8px;padding:6px 9px;font-weight:700;cursor:pointer;font-size:14px;width:auto}
.nb-bar button:hover{background:#ecebe4}
.nb-bar button.on{background:#fbebd0;border-color:#e8a33d}
.nb-bar .sep{width:1px;background:#e5e7eb;margin:2px 4px}
.nb-body{min-height:340px;outline:0;font-size:16px;line-height:1.6;padding:8px 2px}
.nb-body:empty:before{content:attr(data-ph);color:#94a3b8}
.nb-body h1{font-size:26px;margin:14px 0 6px}.nb-body h2{font-size:20px;margin:12px 0 4px}
.nb-body table{border-collapse:collapse;margin:8px 0;min-width:60%}
.nb-body td,.nb-body th{border:1px solid #cbd5e1;padding:6px 10px;min-width:60px}
.nb-body th{background:#f1f5f9}
.nb-body img{max-width:100%;border-radius:10px;margin:6px 0;display:block}
.nb-body a{color:#1d4ed8;text-decoration:underline}
.nb-body ul.nb-check{list-style:none;padding-left:4px}
.nb-body ul.nb-check li{position:relative;padding-left:32px;margin:4px 0}
.nb-body ul.nb-check li:before{content:'';position:absolute;left:0;top:3px;width:18px;height:18px;border:2px solid #1f7a70;border-radius:5px;cursor:pointer;background:#fff}
.nb-body ul.nb-check li[data-checked=true]{color:#94a3b8;text-decoration:line-through}
.nb-body ul.nb-check li[data-checked=true]:before{background:#1f7a70;box-shadow:inset 0 0 0 3px #fff}
.nb-atts{display:flex;flex-wrap:wrap;gap:8px}
.nb-att{display:flex;align-items:center;gap:6px;border:1px solid #e5e7eb;border-radius:10px;padding:6px 10px;font-size:13px;background:#fafaf7}
.nb-att a{font-weight:700;color:#0f172a;text-decoration:none;cursor:pointer}
.nb-empty{padding:30px;color:#64748b;text-align:center}
.nb-back{display:none}
.nb-hit{padding:10px 14px;border-bottom:1px solid #ecebe4;cursor:pointer}
.nb-hit:hover{background:#fff}
.nb-hit .s{font-size:12px;color:#64748b;margin-top:2px}
.nb-hit mark{background:#fde68a;padding:0 1px}
.nb-swatch{width:30px;height:30px;border-radius:8px;border:3px solid transparent;cursor:pointer}
.nb-swatch.on{border-color:#0f172a}
.nb-tpl{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;margin:10px 0}
.nb-tpl button{text-align:left;border:1px solid #e5e7eb;border-top:5px solid #e8a33d;border-radius:12px;background:#fff;padding:12px;cursor:pointer;font-weight:700;width:auto}
.nb-tpl button small{display:block;font-weight:500;color:#64748b;margin-top:4px}
@media (max-width:819px){
 .nb-app{grid-template-columns:1fr;min-height:0}
 .nb-app .nb-col{display:none;border-right:0}
 .nb-app[data-view=nb] .nb-c1,.nb-app[data-view=sec] .nb-c2,.nb-app[data-view=page] .nb-c3{display:flex}
 .nb-back{display:inline-block}
 .nb-c1,.nb-c2{min-height:420px}
 .nb-title{font-size:22px}
}`;document.head.appendChild(s)})();

/* ---------- templates ---------- */
const NB_TEMPLATES=[
 {key:'meeting',name:'Meeting notes',sub:'Who · decisions · to-dos',html:'<h2>Who was there</h2><p><br></p><h2>What we talked about</h2><ul><li><br></li></ul><h2>Decisions</h2><ul><li><br></li></ul><h2>To-dos</h2><ul class="nb-check"><li data-checked="false"><br></li></ul>'},
 {key:'supplier',name:'Supplier visit',sub:'Rep · products · prices · promos',html:'<h2>Supplier and rep</h2><p><br></p><h2>New products</h2><ul><li><br></li></ul><h2>Price changes</h2><table><tbody><tr><th>Item</th><th>Old</th><th>New</th><th>From</th></tr><tr><td><br></td><td><br></td><td><br></td><td><br></td></tr></tbody></table><h2>Promos and deals</h2><ul><li><br></li></ul><h2>Follow-ups</h2><ul class="nb-check"><li data-checked="false"><br></li></ul>'},
 {key:'walk',name:'Store walk',sub:'Outside · coolers · shelves · back room',html:'<h2>Outside and lot</h2><ul class="nb-check"><li data-checked="false">Lights, signs, garbage</li></ul><h2>Coolers</h2><ul class="nb-check"><li data-checked="false">Full, faced, dated</li></ul><h2>Shelves and counter</h2><ul class="nb-check"><li data-checked="false">Faced, prices showing</li></ul><h2>Back room</h2><ul class="nb-check"><li data-checked="false">Tidy, stock rotated</li></ul><h2>Safety</h2><ul class="nb-check"><li data-checked="false">Floors, exits, first aid</li></ul><h2>Notes and photos</h2><p><br></p>'},
 {key:'interview',name:'Job interview',sub:'Same questions · notes · score',html:'<h2>Candidate</h2><p>Name: <br>Position: <br>Date: </p><h2>Questions</h2><table><tbody><tr><th>Question</th><th>Notes</th><th>Score /5</th></tr><tr><td>Tell me about your work experience.</td><td><br></td><td><br></td></tr><tr><td>How would you handle an upset customer?</td><td><br></td><td><br></td></tr><tr><td>What availability do you have?</td><td><br></td><td><br></td></tr><tr><td>Have you handled cash or lottery?</td><td><br></td><td><br></td></tr><tr><td>Why do you want to work here?</td><td><br></td><td><br></td></tr></tbody></table><h2>Overall</h2><p><br></p><h2>Decision</h2><ul class="nb-check"><li data-checked="false">Check references</li><li data-checked="false">Offer / decline</li></ul>'},
 {key:'review',name:'Monthly review',sub:'Sales · costs · staff · next month',html:'<h2>Sales</h2><p><br></p><h2>Costs</h2><p><br></p><h2>Staff</h2><p><br></p><h2>What worked</h2><ul><li><br></li></ul><h2>What didn\'t</h2><ul><li><br></li></ul><h2>Goals for next month</h2><ul class="nb-check"><li data-checked="false"><br></li></ul>'}];

/* ---------- data ---------- */
async function nbLoad(){
 const [n,s,p]=await Promise.all([client.from('note_notebooks').select('*').order('sort').order('created_at'),client.from('note_sections').select('*').order('sort').order('created_at'),
  client.from('note_pages').select('id,section_id,title,body_text,goal_id,favourite,is_template,sort,created_at,updated_at').order('sort').order('created_at')]);
 const err=[n,s,p].find(r=>r.error);if(err)throw err.error;
 NB.notebooks=n.data||[];NB.sections=s.data||[];NB.pages=(p.data||[]).filter(x=>!x.is_template);NB.templates=(p.data||[]).filter(x=>x.is_template);NB.loaded=true;
 if(typeof PL!=='undefined'&&!PL.loaded){try{await plLoad()}catch(e){}}}

/* ---------- routing (owner only) ---------- */
if(!ownerNav.some(n=>n[0]==='notes')){const i=ownerNav.findIndex(n=>n[0]==='planner');ownerNav.splice(i<0?1:i+1,0,['notes','📓','Notebooks'])}
const _nbRender=render;
render=function(){if(page!=='notes')nbFlush();if(page==='notes'){if(profile?.role!=='owner'){page='dashboard';return _nbRender()}$('content').classList.remove('is-home');return renderNotes()}return _nbRender()};
window.addEventListener('beforeunload',()=>{if(NB.dirty)nbSavePage()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&NB.dirty)nbSavePage()});

async function renderNotes(){
 $('content').innerHTML=`<div class="page-title"><div><h1>📓 Notebooks</h1><div class="muted">Your own notes · only you can see these</div></div>
  <div class="row" style="gap:6px;flex-wrap:wrap"><input id="nbSearch" type="search" placeholder="🔍 Search all notes" style="width:220px" value="${esc(nbState.q)}" oninput="nbSearch(this.value)"><button class="btn primary" onclick="nbEditNotebook()">+ Notebook</button></div></div>
  ${typeof plAreaSwitch==='function'?plAreaSwitch():''}
  <div id="nbApp"><div class="card">Loading…</div></div>`;
 try{await nbLoad()}catch(e){$('nbApp').innerHTML=`<div class="card"><b>Couldn't load your notebooks.</b><div class="smalltext">${esc(e.message||String(e))}</div></div>`;return}
 if(!NB.notebooks.length){$('nbApp').innerHTML=`<div class="card nb-empty"><div style="font-size:44px">📓</div><h2 style="margin:6px 0">No notebooks yet</h2><p class="smalltext" style="margin-bottom:14px">Start with a couple of ready-made notebooks, or make your own.</p>
   <div class="row" style="gap:8px;justify-content:center"><button class="btn primary" onclick="nbStarter()">Create starter notebooks</button><button class="btn" onclick="nbEditNotebook()">+ My own notebook</button></div></div>`;return}
 nbFixSelection();if(nbState.page&&!nbState.q)await nbOpenPage(nbState.page,true);else nbDraw()}
function nbFixSelection(){const vis=NB.notebooks.filter(nbAreaOk);
 if(nbState.special)return;
 if(!nbNotebook(nbState.nb)||!nbAreaOk(nbNotebook(nbState.nb)))nbState.nb=vis[0]?.id||null;
 const secs=NB.sections.filter(s=>s.notebook_id===nbState.nb);if(!secs.some(s=>s.id===nbState.sec))nbState.sec=secs[0]?.id||null;
 const pg=nbPageMeta(nbState.page);if(!pg||pg.section_id!==nbState.sec&&!nbState.special)nbState.page=NB.pages.filter(p=>p.section_id===nbState.sec).sort(nbPageSort)[0]?.id||null}
function nbPageSort(a,b){return (a.sort-b.sort)||String(a.created_at).localeCompare(String(b.created_at))}

function nbDraw(){const app=$('nbApp');if(!app||page!=='notes')return;
 const view=nbMobile()?nbState.view:'all';
 app.innerHTML=`<div class="nb-app" data-view="${view}"><div class="nb-col nb-c1" id="nbC1">${nbCol1()}</div><div class="nb-col nb-c2" id="nbC2">${nbCol2()}</div><div class="nb-col nb-c3" id="nbC3">${nbCol3()}</div></div>`;
 nbWireEditor()}
function nbCol1(){const vis=NB.notebooks.filter(nbAreaOk),favN=nbVisiblePages().filter(p=>p.favourite).length;
 return `<div class="nb-head"><span>Notebooks</span><button class="nb-ibtn" title="New notebook" onclick="nbEditNotebook()">＋</button></div>
  ${vis.map(n=>`<div class="nb-item ${!nbState.special&&n.id===nbState.nb?'on':''}" data-nb="${n.id}" onclick="nbPickNotebook('${n.id}')"><span class="nb-dot" style="background:${esc(n.color)}"></span><span class="t">${n.icon?esc(n.icon)+' ':''}${esc(n.title)}</span>${plState?.area==='both'?`<small>${nbArea(n)==='work'?'💼':'🏠'}</small>`:''}</div>`).join('')||'<div class="smalltext" style="padding:8px 14px;color:#c9d3e3">No notebooks here — switch Work / Personal or add one.</div>'}
  <div class="nb-head" style="margin-top:14px"><span>Quick</span></div>
  <div class="nb-item ${nbState.special==='fav'?'on':''}" data-special="fav" onclick="nbPickSpecial('fav')">⭐ <span class="t">Favourites</span><small>${favN||''}</small></div>
  <div class="nb-item ${nbState.special==='recent'?'on':''}" data-special="recent" onclick="nbPickSpecial('recent')">🕘 <span class="t">Recent</span></div>
  <div class="nb-item" onclick="nbManageTemplates()">🧩 <span class="t">Templates</span></div>`}
function nbCol2(){
 if(nbState.q)return nbSearchHtml();
 const back=`<button class="nb-ibtn nb-back" onclick="nbView('nb')">‹ Notebooks</button>`;
 if(nbState.special){const list=nbVisiblePages().filter(p=>nbState.special==='fav'?p.favourite:true).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at))).slice(0,nbState.special==='recent'?20:500);
  return `<div class="nb-head">${back}<span>${nbState.special==='fav'?'⭐ Favourites':'🕘 Recent'}</span><span></span></div>${list.map(p=>nbPageItem(p,true)).join('')||`<div class="nb-empty">${nbState.special==='fav'?'Star a page to keep it here.':'Nothing yet.'}</div>`}`}
 const nb=nbNotebook(nbState.nb);if(!nb)return '<div class="nb-empty">Pick a notebook.</div>';
 const secs=NB.sections.filter(s=>s.notebook_id===nb.id).sort(nbPageSort);
 return `<div class="nb-head">${back}<span style="color:${esc(nb.color)}">${esc(nb.title)}</span><span><button class="nb-ibtn" title="Notebook options" onclick="nbEditNotebook('${nb.id}')">⋯</button><button class="nb-ibtn" title="New section" onclick="nbEditSection()">＋</button></span></div>
  ${secs.map(s=>{const on=s.id===nbState.sec,pgs=NB.pages.filter(p=>p.section_id===s.id).sort(nbPageSort);
   return `<div class="nb-item nb-sec ${on&&!nbState.page?'on':''}" data-sec="${s.id}" onclick="nbPickSection('${s.id}')"><span>${on?'▾':'▸'}</span><span class="t">${esc(s.title)}</span><small>${pgs.length}</small>${on?`<button class="nb-ibtn" title="Section options" onclick="event.stopPropagation();nbEditSection('${s.id}')">⋯</button>`:''}</div>
    ${on?pgs.map(p=>nbPageItem(p,false)).join('')+`<div class="nb-item nb-pg" style="color:#1d4ed8" data-newpage onclick="nbNewPage()">＋ New page</div>`:''}`}).join('')||`<div class="nb-empty">No sections yet.<br><button class="btn small" style="margin-top:8px" onclick="nbEditSection()">+ Section</button></div>`}`}
function nbPageItem(p,where){const n=where?nbPageNotebook(p):null,s=where?nbSection(p.section_id):null;
 return `<div class="nb-item nb-pg ${p.id===nbState.page?'on':''}" data-page="${p.id}" onclick="nbOpenPage('${p.id}')"><span class="t">${p.favourite?'⭐ ':''}${esc(p.title||'Untitled page')}${where?`<br><small>${esc(n?.title||'')} › ${esc(s?.title||'')} · ${nbAgo(p.updated_at)}</small>`:''}</span></div>`}
function nbCol3(){const p=NB.page;
 if(!p)return `<div class="nb-empty">${nbState.sec?`<p>No page open.</p><button class="btn primary" onclick="nbNewPage()">+ New page</button>`:'Pick or make a section, then add a page.'}</div>`;
 const s=nbSection(p.section_id),n=s&&nbNotebook(s.notebook_id),goals=(typeof PL!=='undefined'?PL.goals:[]).filter(g=>g.status==='active'||g.id===p.goal_id);
 return `<div class="row" style="gap:6px"><button class="nb-ibtn nb-back" onclick="nbView('sec')">‹ ${esc(s?.title||'Back')}</button></div>
  <input class="nb-title" id="nbTitle" value="${esc(p.title)}" placeholder="Page title" oninput="nbDirty()">
  <div class="nb-meta"><span style="color:${esc(n?.color||'#64748b')};font-weight:700">${esc(n?.title||'')}</span> › <span>${esc(s?.title||'')}</span> · <span>created ${new Date(p.created_at).toLocaleDateString('en-CA')}</span> · <span id="nbSaved">${NB.dirty?'Unsaved':'Saved'}</span></div>
  <div class="nb-bar" id="nbBar" onmousedown="if(event.target.closest('button'))event.preventDefault()">
   <button title="Heading" onclick="nbCmd('h1')">H1</button><button title="Subheading" onclick="nbCmd('h2')">H2</button><button title="Normal text" onclick="nbCmd('p')">¶</button><span class="sep"></span>
   <button title="Bold" onclick="nbCmd('bold')"><b>B</b></button><button title="Italic" onclick="nbCmd('italic')"><i>I</i></button><button title="Underline" onclick="nbCmd('underline')"><u>U</u></button><span class="sep"></span>
   <button title="Bullet list" onclick="nbCmd('ul')">• List</button><button title="Numbered list" onclick="nbCmd('ol')">1. List</button><button title="Checklist" onclick="nbCmd('check')">☑ Checklist</button><button title="Table" onclick="nbCmd('table')">▦ Table</button><button title="Link" onclick="nbCmd('link')">🔗</button><span class="sep"></span>
   <button title="Add a photo" onclick="nbPickFile('photo')">📷 Photo</button><button title="Attach a file" onclick="nbPickFile('file')">📎 File</button><span class="sep"></span>
   <button title="Make this line a to-do" onclick="nbLineTodo()">→ To-do</button><button title="Send unticked checklist items to My Planner" onclick="nbPullTodos()">☑→ To-dos</button>
   <select id="nbGoal" title="Linked goal" onchange="nbSetGoal(this.value)"><option value="">🎯 No goal</option>${goals.map(g=>`<option value="${g.id}" ${g.id===p.goal_id?'selected':''}>🎯 ${esc(g.title)}</option>`).join('')}</select>
   <button title="Favourite" class="${p.favourite?'on':''}" onclick="nbToggleFav()">${p.favourite?'⭐':'☆'}</button><button title="More" onclick="nbPageMenu()">⋯</button></div>
  <div class="nb-body" id="nbBody" contenteditable="true" data-ph="Start typing…" spellcheck="true"></div>
  <div id="nbAtts"></div>
  <input type="file" id="nbPhotoIn" accept="image/*" style="display:none" onchange="nbUploadPhoto(this)"><input type="file" id="nbFileIn" style="display:none" onchange="nbUploadFile(this)">`}
function nbView(v){nbState.view=v;nbSave();const a=document.querySelector('.nb-app');if(a&&nbMobile())a.dataset.view=v}

/* ---------- picking ---------- */
async function nbPickNotebook(id){await nbFlush();nbState.special=null;nbState.nb=id;nbState.sec=null;nbState.page=null;NB.page=null;nbFixSelection();nbSave();nbState.view='sec';if(nbState.page){await nbOpenPage(nbState.page,true);nbView('sec')}else nbDraw()}
async function nbPickSection(id){await nbFlush();nbState.special=null;nbState.sec=id;const first=NB.pages.filter(p=>p.section_id===id).sort(nbPageSort)[0];
 if(first&&!nbMobile())await nbOpenPage(first.id);else{nbState.page=null;NB.page=null;nbSave();nbDraw();nbView('sec')}}
async function nbPickSpecial(k){await nbFlush();nbState.special=k;nbSave();nbState.view='sec';nbDraw();nbView('sec')}
async function nbOpenPage(id,quiet){if(!quiet)await nbFlush();
 const {data,error}=await client.from('note_pages').select('*').eq('id',id).maybeSingle();if(error||!data){if(!quiet)toast(error?.message||'Page not found');nbState.page=null;NB.page=null;nbDraw();return}
 NB.page=data;nbState.page=id;const s=nbSection(data.section_id);if(s&&!nbState.special){nbState.sec=s.id;nbState.nb=s.notebook_id}nbSave();
 const a=await client.from('note_attachments').select('*').eq('page_id',id).order('created_at');NB.atts=a.data||[];
 NB.dirty=false;nbState.view='page';nbDraw();nbView('page')}

/* ---------- editor ---------- */
function nbWireEditor(){const b=$('nbBody');if(!b||!NB.page)return;
 b.innerHTML=nbClean(NB.page.body_html);nbSignImages(b);nbDrawAtts();
 b.addEventListener('input',nbDirty);
 b.addEventListener('click',e=>{const li=e.target.closest('ul.nb-check > li');if(li&&e.offsetX<28){li.dataset.checked=li.dataset.checked==='true'?'false':'true';nbDirty()}
  const a=e.target.closest('a[href]');if(a&&(e.ctrlKey||e.metaKey))window.open(a.href,'_blank','noopener')});
 b.addEventListener('keydown',e=>{if(e.key==='Enter'){setTimeout(()=>{const li=nbBlock()?.closest?.('ul.nb-check > li');if(li&&li.dataset.checked==='true'&&!li.textContent.trim())li.dataset.checked='false'},0)}
  if(e.key==='Tab'){e.preventDefault();document.execCommand(e.shiftKey?'outdent':'indent')}});
 b.addEventListener('paste',e=>{const cd=e.clipboardData;const imgs=[...(cd?.files||[])].filter(f=>/^image\//.test(f.type));
  if(imgs.length){e.preventDefault();nbKeepRange();nbInsertPhotos(imgs);return}
  const html=cd?.getData('text/html');if(html){e.preventDefault();document.execCommand('insertHTML',false,nbClean(html))}});
 b.addEventListener('dragover',e=>{if([...(e.dataTransfer?.items||[])].some(i=>i.kind==='file'))e.preventDefault()});
 b.addEventListener('drop',e=>{const imgs=[...(e.dataTransfer?.files||[])].filter(f=>/^image\//.test(f.type));if(!imgs.length)return;e.preventDefault();
  const r=document.caretRangeFromPoint?.(e.clientX,e.clientY);if(r){const s=getSelection();s.removeAllRanges();s.addRange(r)}nbKeepRange();nbInsertPhotos(imgs)});
 document.addEventListener('selectionchange',nbKeepRange)}
function nbKeepRange(){const s=getSelection(),b=$('nbBody');if(b&&s.rangeCount&&b.contains(s.anchorNode))NB.range=s.getRangeAt(0).cloneRange()}
function nbRestoreRange(){const b=$('nbBody');if(!b)return;b.focus();if(NB.range&&b.contains(NB.range.startContainer)){const s=getSelection();s.removeAllRanges();s.addRange(NB.range)}else{const r=document.createRange();r.selectNodeContents(b);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r)}}
function nbBlock(){const s=getSelection(),b=$('nbBody');if(!s.rangeCount||!b)return null;let n=s.anchorNode;if(!b.contains(n))return null;if(n.nodeType===3)n=n.parentNode;
 while(n&&n!==b&&!['P','DIV','LI','H1','H2','H3','TD','TH','BLOCKQUOTE'].includes(n.tagName))n=n.parentNode;return n===b?null:n}
function nbCmd(c){nbRestoreRange();const d=document;
 if(c==='h1'||c==='h2'||c==='p')d.execCommand('formatBlock',false,c==='p'?'P':c.toUpperCase());
 else if(['bold','italic','underline'].includes(c))d.execCommand(c);
 else if(c==='ol')d.execCommand('insertOrderedList');
 else if(c==='ul'||c==='check'){const ul0=nbBlock()?.closest?.('ul');
  if(ul0&&((c==='check')===ul0.classList.contains('nb-check')))d.execCommand('insertUnorderedList');      // same kind again: back to text
  else if(ul0){if(c==='check'){ul0.className='nb-check';ul0.querySelectorAll('li').forEach(li=>li.dataset.checked=li.dataset.checked||'false')}else{ul0.removeAttribute('class');ul0.querySelectorAll('li').forEach(li=>li.removeAttribute('data-checked'))}}
  else{d.execCommand('insertUnorderedList');const ul=nbBlock()?.closest?.('ul');if(ul&&c==='check'){ul.className='nb-check';ul.querySelectorAll('li').forEach(li=>li.dataset.checked='false')}}}
 else if(c==='table')d.execCommand('insertHTML',false,'<table><tbody><tr><th><br></th><th><br></th><th><br></th></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>');
 else if(c==='link'){const sel=String(getSelection()||'');const url=prompt('Link address (https://…)',sel.match(/^https?:/)?sel:'https://');if(!url||!/^(https?:|mailto:|tel:)/i.test(url))return;
  if(sel)d.execCommand('createLink',false,url);else d.execCommand('insertHTML',false,`<a href="${esc(url)}">${esc(url)}</a>`)}
 nbDirty()}
function nbDirty(){NB.dirty=true;const s=$('nbSaved');if(s)s.textContent='Saving…';clearTimeout(NB.saveTimer);NB.saveTimer=setTimeout(nbSavePage,900)}
async function nbFlush(){clearTimeout(NB.saveTimer);if(NB.dirty)await nbSavePage()}
async function nbSavePage(){const p=NB.page,b=$('nbBody');if(!p||!NB.dirty)return;if(NB.saving){clearTimeout(NB.saveTimer);NB.saveTimer=setTimeout(nbSavePage,400);return}
 NB.saving=true;NB.dirty=false;
 const title=($('nbTitle')?.value??p.title).trim(),html=b?nbClean(b.innerHTML):p.body_html,text=b?b.innerText.replace(/\n{3,}/g,'\n\n').trim():p.body_text,now=new Date().toISOString();
 const {error}=await client.from('note_pages').update({title,body_html:html,body_text:text,updated_at:now}).eq('id',p.id);NB.saving=false;
 if(error){NB.dirty=true;const s=$('nbSaved');if(s)s.textContent='Not saved — '+error.message;return toast('Note not saved: '+error.message)}
 Object.assign(p,{title,body_html:html,body_text:text,updated_at:now});const m=nbPageMeta(p.id);if(m)Object.assign(m,{title,body_text:text,updated_at:now});
 const s=$('nbSaved');if(s&&!NB.dirty)s.textContent='Saved';
 const it=document.querySelector(`.nb-item[data-page="${p.id}"] .t`);if(it&&!nbState.special)it.textContent=(p.favourite?'⭐ ':'')+(title||'Untitled page')}

/* ---------- photos and files ---------- */
async function nbSignImages(root){for(const img of root.querySelectorAll('img[data-path]')){const {data}=await client.storage.from(NB_BUCKET).createSignedUrl(img.dataset.path,3600);if(data?.signedUrl)img.src=data.signedUrl;img.alt=img.alt||'Photo'}}
function nbPickFile(kind){nbKeepRange();$(kind==='photo'?'nbPhotoIn':'nbFileIn')?.click()}
function nbShrink(file){return new Promise(res=>{if(!/^image\/(jpeg|png|webp)$/.test(file.type))return res(file);const img=new Image(),u=URL.createObjectURL(file);
 img.onload=()=>{const k=Math.min(1,1600/Math.max(img.width,img.height));if(k===1&&file.size<1500000){URL.revokeObjectURL(u);return res(file)}
  const c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(u);c.toBlob(b=>res(b||file),'image/jpeg',0.85)};
 img.onerror=()=>{URL.revokeObjectURL(u);res(file)};img.src=u})}
async function nbUploadPhoto(inp){const f=inp.files[0];inp.value='';if(!f||!NB.page)return;await nbInsertPhotos([f])}
// v44zn: photos can also be pasted (Ctrl+V / long-press Paste) or dragged onto the page; they go where the cursor is.
async function nbInsertPhotos(files){files=files.filter(f=>/^image\//.test(f.type));if(!files.length||!NB.page)return;
 toast(files.length>1?`Adding ${files.length} photos…`:'Adding photo…');let html='';
 for(const f of files){const blob=await nbShrink(f),ext=blob.type==='image/png'?'png':blob.type==='image/webp'?'webp':blob.type==='image/gif'?'gif':'jpg',
   path=`${profile.id}/${NB.page.id}/${Date.now()}-${Math.random().toString(36).slice(2,6)}.${ext}`;
  const up=await client.storage.from(NB_BUCKET).upload(path,blob,{contentType:blob.type||'image/jpeg'});if(up.error){toast('Photo not saved: '+up.error.message);continue}
  html+=`<img data-path="${esc(path)}" alt="Photo"><p><br></p>`}
 if(!html)return;nbRestoreRange();document.execCommand('insertHTML',false,html);await nbSignImages($('nbBody'));nbDirty();toast(files.length>1?'Photos added':'Photo added')}
async function nbUploadFile(inp){const f=inp.files[0];inp.value='';if(!f||!NB.page)return;if(f.size>25*1024*1024)return toast('Files up to 25 MB.');
 const safe=f.name.replace(/[^\w.\- ]+/g,'_').slice(-80),path=`${profile.id}/${NB.page.id}/files/${Date.now()}-${safe}`;toast('Attaching…');
 const up=await client.storage.from(NB_BUCKET).upload(path,f,{contentType:f.type||'application/octet-stream'});if(up.error)return toast('File not saved: '+up.error.message);
 const {data,error}=await client.from('note_attachments').insert({owner_id:profile.id,page_id:NB.page.id,path,name:f.name,mime:f.type||null,size:f.size}).select().single();if(error)return toast(error.message);
 NB.atts.push(data);nbDrawAtts();toast('File attached')}
function nbDrawAtts(){const el=$('nbAtts');if(!el)return;el.innerHTML=NB.atts.length?`<div class="smalltext" style="font-weight:700;margin:6px 0">📎 Attached files</div><div class="nb-atts">${NB.atts.map(a=>`<div class="nb-att" data-att="${a.id}"><a onclick="nbOpenAtt('${a.id}')">${esc(a.name)}</a><small>${a.size?Math.max(1,Math.round(a.size/1024))+' KB':''}</small><button class="nb-ibtn" title="Remove" onclick="nbDelAtt('${a.id}')">✕</button></div>`).join('')}</div>`:''}
async function nbOpenAtt(id){const a=NB.atts.find(x=>x.id===id);if(!a)return;const {data,error}=await client.storage.from(NB_BUCKET).createSignedUrl(a.path,600);if(error)return toast(error.message);window.open(data.signedUrl,'_blank','noopener')}
async function nbDelAtt(id){const a=NB.atts.find(x=>x.id===id);if(!a||!confirm(`Remove ${a.name}?`))return;
 const {error}=await client.from('note_attachments').delete().eq('id',id);if(error)return toast(error.message);await client.storage.from(NB_BUCKET).remove([a.path]);NB.atts=NB.atts.filter(x=>x.id!==id);nbDrawAtts()}

/* ---------- to-dos and goals ---------- */
function nbAreaOfPage(){return nbArea(nbPageNotebook(NB.page))}
function nbLineTodo(){const blk=nbBlock()||(NB.range&&(()=>{nbRestoreRange();return nbBlock()})());const text=(String(getSelection()||'').trim()||blk?.innerText||'').trim().slice(0,200);
 if(!text)return toast('Put the cursor on the line you want as a to-do.');
 if(typeof plEditTodo!=='function')return;plEditTodo();$('pltTitle').value=text;const a=document.querySelector(`input[name=pltA][value=${nbAreaOfPage()}]`);if(a)a.checked=true;if(NB.page?.goal_id&&$('pltGoal'))$('pltGoal').value=NB.page.goal_id;
 const n=$('pltNotes');if(n&&!n.value)n.value=`From note: ${NB.page.title||'Untitled page'}`}
function nbPullTodos(){const b=$('nbBody');if(!b)return;const items=[...b.querySelectorAll('ul.nb-check > li')].filter(li=>li.dataset.checked!=='true'&&li.innerText.trim()).map(li=>li.innerText.trim().slice(0,200));
 if(!items.length)return toast('No unticked checklist items on this page.');window._nbPull=items;
 modal(`<h2>Send to My Planner</h2><div class="smalltext" style="margin-bottom:8px">Unticked checklist items on “${esc(NB.page.title||'Untitled page')}”.</div>
  ${items.map((t,i)=>`<label class="row" style="gap:8px;margin:6px 0;font-weight:600"><input type="checkbox" class="nbPull" data-i="${i}" checked style="width:auto"> ${esc(t)}</label>`).join('')}
  <div class="grid2" style="gap:10px;margin-top:10px"><div><label>Due</label><input type="date" id="nbPullDue" value="${dateISO()}"></div><div><label>List</label><select id="nbPullH"><option value="short">Short term</option><option value="long">Long term</option></select></div></div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="nbPullSave(window._nbPull)">Add to-dos</button></div>`)}
async function nbPullSave(items){const pick=[...document.querySelectorAll('.nbPull:checked')].map(x=>items[Number(x.dataset.i)]);if(!pick.length)return closeModal();
 const due=$('nbPullDue').value||null,h=$('nbPullH').value,area=nbAreaOfPage();
 const {error}=await client.from('planner_todos').insert(pick.map(title=>({owner_id:profile.id,title,horizon:h,due_date:due,area,goal_id:NB.page.goal_id||null,notes:`From note: ${NB.page.title||'Untitled page'}`})));
 if(error)return toast(error.message);closeModal();toast(`${pick.length} to-do${pick.length>1?'s':''} added to My Planner`);if(typeof plLoad==='function')plLoad().catch(()=>{})}
async function nbSetGoal(id){const {error}=await client.from('note_pages').update({goal_id:id||null}).eq('id',NB.page.id);if(error)return toast(error.message);NB.page.goal_id=id||null;const m=nbPageMeta(NB.page.id);if(m)m.goal_id=id||null;toast(id?'Linked to goal':'Goal link removed')}
async function nbToggleFav(){const v=!NB.page.favourite;const {error}=await client.from('note_pages').update({favourite:v}).eq('id',NB.page.id);if(error)return toast(error.message);NB.page.favourite=v;const m=nbPageMeta(NB.page.id);if(m)m.favourite=v;await nbFlush();nbDraw()}
// Goal pop-up in My Planner: list the pages linked to the goal.
if(typeof plEditGoal==='function'){const _nbGoal=plEditGoal;plEditGoal=function(id,h){_nbGoal(id,h);if(id&&profile?.role==='owner')nbGoalPages(id)}}
async function nbGoalPages(id){const {data}=await client.from('note_pages').select('id,title,section_id').eq('goal_id',id).eq('is_template',false);if(!data?.length)return;
 const host=document.querySelector('#modal .modal-actions');if(!host||!$('plgTitle'))return;
 host.insertAdjacentHTML('beforebegin',`<div id="plgPages" style="margin-top:10px"><div class="smalltext" style="font-weight:700">📓 Notes</div>${data.map(p=>`<a href="#" style="display:block;margin:4px 0" onclick="closeModal();nbGoTo('${p.id}');return false">${esc(p.title||'Untitled page')}</a>`).join('')}</div>`)}
async function nbGoTo(id){nbState.page=id;nbState.special=null;nbState.q='';nbSave();page='notes';buildNav();render()}

/* ---------- page menu: template, move, print, delete ---------- */
function nbPageMenu(){const p=NB.page;if(!p)return;
 modal(`<h2>${esc(p.title||'Untitled page')}</h2>
  <div style="display:grid;gap:8px;margin-top:8px">
   <button class="btn" onclick="nbMovePage()">↪ Move to another section</button>
   <button class="btn" onclick="nbSaveTemplate()">🧩 Save as a template</button>
   <button class="btn" onclick="closeModal();nbPrint([NB.page],NB.page.title)">🖨 Print / save as PDF</button>
   <button class="btn danger" onclick="nbDeletePage()">🗑 Delete page</button></div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
function nbMovePage(){const opts=NB.notebooks.map(n=>`<optgroup label="${esc(n.title)}">${NB.sections.filter(s=>s.notebook_id===n.id).map(s=>`<option value="${s.id}" ${s.id===NB.page.section_id?'selected':''}>${esc(s.title)}</option>`).join('')}</optgroup>`).join('');
 modal(`<h2>Move page</h2><label>To section</label><select id="nbMoveTo">${opts}</select><div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="nbMoveSave()">Move</button></div>`)}
async function nbMoveSave(){const to=$('nbMoveTo').value;await nbFlush();const {error}=await client.from('note_pages').update({section_id:to}).eq('id',NB.page.id);if(error)return toast(error.message);
 NB.page.section_id=to;const m=nbPageMeta(NB.page.id);if(m)m.section_id=to;const s=nbSection(to);nbState.sec=to;nbState.nb=s?.notebook_id;nbState.special=null;nbSave();closeModal();toast('Page moved');nbDraw()}
async function nbSaveTemplate(){await nbFlush();const name=prompt('Template name',NB.page.title||'My template');if(!name)return;
 const {data,error}=await client.from('note_pages').insert({owner_id:profile.id,title:name.trim(),body_html:NB.page.body_html,body_text:NB.page.body_text,is_template:true,section_id:null}).select('id,section_id,title,body_text,goal_id,favourite,is_template,sort,created_at,updated_at').single();
 if(error)return toast(error.message);NB.templates.push(data);closeModal();toast('Template saved')}
async function nbDeletePage(){if(!confirm('Delete this page? This can’t be undone.'))return;const p=NB.page;
 for(const a of NB.atts)await client.storage.from(NB_BUCKET).remove([a.path]);
 const imgs=[...(p.body_html||'').matchAll(/data-path="([^"]+)"/g)].map(m=>m[1]);if(imgs.length)await client.storage.from(NB_BUCKET).remove(imgs);
 const {error}=await client.from('note_pages').delete().eq('id',p.id);if(error)return toast(error.message);
 NB.pages=NB.pages.filter(x=>x.id!==p.id);NB.page=null;NB.dirty=false;nbState.page=null;nbSave();closeModal();toast('Page deleted');nbDraw();nbView('sec')}
function nbPrintHtml(pages,title){const body=pages.map(p=>`<article><h1>${esc(p.title||'Untitled page')}</h1><div class="m">${esc((nbPageNotebook(p)?.title||''))} › ${esc(nbSection(p.section_id)?.title||'')} · ${new Date(p.updated_at||p.created_at).toLocaleDateString('en-CA')}</div>${p._html||nbClean(p.body_html||'',true)}</article>`).join('');
 return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title||'Notes')}</title><style>body{font-family:Arial,sans-serif;color:#14213d;max-width:780px;margin:30px auto;line-height:1.5}article{page-break-after:always}article:last-child{page-break-after:auto}h1{font-size:26px;margin:0 0 4px}.m{color:#64748b;font-size:12px;margin-bottom:16px}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px}img{max-width:100%}ul.nb-check{list-style:none;padding-left:4px}ul.nb-check li:before{content:'☐ '}ul.nb-check li[data-checked=true]:before{content:'☑ '}</style></head><body>${body}<script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`}
async function nbPrint(pages,title){await nbFlush();
 const full=[];for(const p of pages){let h=p.body_html;if(h===undefined){const r=await client.from('note_pages').select('*').eq('id',p.id).maybeSingle();if(r.data){p.body_html=r.data.body_html}h=p.body_html}
  const tmp=document.createElement('div');tmp.innerHTML=nbClean(h||'');await nbSignImages(tmp);full.push({...p,_html:tmp.innerHTML})}
 const html=nbPrintHtml(full,title);window._nbLastPrint=html;
 const w=window.open('','_blank');if(!w)return toast('Allow pop-ups to print.');w.document.open();w.document.write(html);w.document.close()}

/* ---------- notebooks, sections, pages ---------- */
function nbEditNotebook(id){const n=id?nbNotebook(id):null;const area=n?nbArea(n):(typeof plNewArea==='function'?plNewArea():'work');const col=n?.color||NB_COLORS[NB.notebooks.length%NB_COLORS.length];
 modal(`<h2>${n?'Notebook':'New notebook'}</h2><label>Name</label><input id="nbnTitle" type="text" value="${esc(n?.title||'')}" placeholder="e.g. Stores, Suppliers, Retirement">
  <label style="margin-top:10px;display:block">Work or personal</label>${typeof plAreaPick==='function'?plAreaPick('nbnA',area):''}
  <label>Colour</label><div class="row" style="gap:8px;margin:6px 0 10px" id="nbnCols">${NB_COLORS.map(c=>`<div class="nb-swatch ${c===col?'on':''}" data-c="${c}" style="background:${c}" onclick="document.querySelectorAll('#nbnCols .nb-swatch').forEach(x=>x.classList.toggle('on',x===this))"></div>`).join('')}</div>
  <label>Icon (optional emoji)</label><input id="nbnIcon" type="text" maxlength="4" value="${esc(n?.icon||'')}" placeholder="🏪" style="width:90px">
  <div class="modal-actions">${n?`<button class="btn danger" onclick="nbDeleteNotebook('${n.id}')">Delete</button><button class="btn" onclick="closeModal();nbPrintNotebook('${n.id}')">🖨 Print / PDF</button>`:''}<button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="nbSaveNotebook(${n?`'${n.id}'`:'null'})">Save</button></div>`);setTimeout(()=>$('nbnTitle')?.focus(),50)}
async function nbSaveNotebook(id){const title=$('nbnTitle').value.trim();if(!title)return toast('Name the notebook.');
 const row={title,area:typeof plPickedArea==='function'?plPickedArea('nbnA'):'work',color:document.querySelector('#nbnCols .nb-swatch.on')?.dataset.c||NB_COLORS[0],icon:$('nbnIcon').value.trim()||null};
 if(id){const {error}=await client.from('note_notebooks').update(row).eq('id',id);if(error)return toast(error.message);Object.assign(nbNotebook(id),row);closeModal();toast('Notebook saved');return nbDraw()}
 const {data,error}=await client.from('note_notebooks').insert({...row,owner_id:profile.id,sort:NB.notebooks.length}).select().single();if(error)return toast(error.message);
 const s=await client.from('note_sections').insert({owner_id:profile.id,notebook_id:data.id,title:'General'}).select().single();
 closeModal();toast('Notebook added');await nbFlush();
 if(typeof plState!=='undefined'&&plState.area!=='both'&&plState.area!==row.area&&typeof plSetArea==='function')plSetArea('both');
 nbState.special=null;nbState.nb=data.id;nbState.sec=s.data?.id||null;nbState.page=null;NB.page=null;nbState.q='';nbSave();await renderNotes()}
async function nbDeleteNotebook(id){const n=nbNotebook(id),secs=NB.sections.filter(s=>s.notebook_id===id),pgs=NB.pages.filter(p=>secs.some(s=>s.id===p.section_id));
 const ans=prompt(`Delete “${n.title}” with its ${secs.length} section(s) and ${pgs.length} page(s)? This can’t be undone.\n\nType DELETE to confirm.`);if(ans!=='DELETE')return;
 const {error}=await client.from('note_notebooks').delete().eq('id',id);if(error)return toast(error.message);closeModal();toast('Notebook deleted');nbState.nb=null;nbState.page=null;NB.page=null;nbSave();renderNotes()}
async function nbPrintNotebook(id){const secs=NB.sections.filter(s=>s.notebook_id===id).sort(nbPageSort);const pgs=[];for(const s of secs)pgs.push(...NB.pages.filter(p=>p.section_id===s.id).sort(nbPageSort).map(p=>({...p,body_html:undefined})));
 if(!pgs.length)return toast('No pages in this notebook yet.');nbPrint(pgs,nbNotebook(id)?.title)}
function nbEditSection(id){const s=id?nbSection(id):null;if(!nbState.nb&&!s)return toast('Pick a notebook first.');
 modal(`<h2>${s?'Section':'New section'}</h2><label>Name</label><input id="nbsTitle" type="text" value="${esc(s?.title||'')}" placeholder="e.g. Kincardine, Ideas, Meetings">
  <div class="modal-actions">${s?`<button class="btn danger" onclick="nbDeleteSection('${s.id}')">Delete</button>`:''}<button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="nbSaveSection(${s?`'${s.id}'`:'null'})">Save</button></div>`);setTimeout(()=>$('nbsTitle')?.focus(),50)}
async function nbSaveSection(id){const title=$('nbsTitle').value.trim();if(!title)return toast('Name the section.');
 if(id){const {error}=await client.from('note_sections').update({title}).eq('id',id);if(error)return toast(error.message);nbSection(id).title=title;closeModal();return nbDraw()}
 const {data,error}=await client.from('note_sections').insert({owner_id:profile.id,notebook_id:nbState.nb,title,sort:NB.sections.filter(s=>s.notebook_id===nbState.nb).length}).select().single();if(error)return toast(error.message);
 NB.sections.push(data);await nbFlush();nbState.sec=data.id;nbState.page=null;NB.page=null;nbSave();closeModal();toast('Section added');nbDraw();nbView('sec')}
async function nbDeleteSection(id){const n=NB.pages.filter(p=>p.section_id===id).length;if(!confirm(`Delete this section${n?` and its ${n} page${n>1?'s':''}`:''}? This can’t be undone.`))return;
 const {error}=await client.from('note_sections').delete().eq('id',id);if(error)return toast(error.message);NB.sections=NB.sections.filter(s=>s.id!==id);NB.pages=NB.pages.filter(p=>p.section_id!==id);
 if(nbState.sec===id){nbState.sec=null;nbState.page=null;NB.page=null}nbFixSelection();nbSave();closeModal();toast('Section deleted');nbDraw()}
function nbNewPage(){if(!nbState.sec)return toast('Pick a section first.');
 modal(`<h2>New page</h2><div class="nb-tpl"><button onclick="nbCreatePage()">📄 Blank page<small>Start from nothing</small></button>
  ${NB_TEMPLATES.map(t=>`<button onclick="nbCreatePage('${t.key}')">${esc(t.name)}<small>${esc(t.sub)}</small></button>`).join('')}
  ${NB.templates.map(t=>`<button onclick="nbCreatePage('u:${t.id}')">🧩 ${esc(t.title)}<small>Your template</small></button>`).join('')}</div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button></div>`)}
async function nbCreatePage(key){let title='',html='',text='';
 if(key&&key.startsWith('u:')){const t=NB.templates.find(x=>x.id===key.slice(2));const r=await client.from('note_pages').select('body_html,body_text,title').eq('id',key.slice(2)).maybeSingle();title=`${r.data?.title||t?.title||''} · ${typeof plFmt==='function'?plFmt(dateISO()):dateISO()}`;html=r.data?.body_html||'';text=r.data?.body_text||''}
 else if(key){const t=NB_TEMPLATES.find(x=>x.key===key);title=`${t.name} · ${typeof plFmt==='function'?plFmt(dateISO()):dateISO()}`;html=t.html;const d=document.createElement('div');d.innerHTML=html;text=d.innerText}
 await nbFlush();
 const {data,error}=await client.from('note_pages').insert({owner_id:profile.id,section_id:nbState.sec,title,body_html:html,body_text:text,sort:NB.pages.filter(p=>p.section_id===nbState.sec).length}).select('id,section_id,title,body_text,goal_id,favourite,is_template,sort,created_at,updated_at').single();
 if(error)return toast(error.message);NB.pages.push(data);closeModal();nbState.special=null;await nbOpenPage(data.id,true);setTimeout(()=>{const t=$('nbTitle');if(t&&!t.value){t.focus()}else $('nbBody')?.focus()},60)}
function nbManageTemplates(){modal(`<h2>🧩 Templates</h2><div class="smalltext">Built in: ${NB_TEMPLATES.map(t=>esc(t.name)).join(', ')}. Use ⋯ → “Save as a template” on any page to add your own.</div>
  <div style="margin-top:10px">${NB.templates.length?NB.templates.map(t=>`<div class="row between" style="padding:8px 0;border-bottom:1px solid #eef0f4" data-tpl="${t.id}"><b>${esc(t.title)}</b><button class="btn small danger" onclick="nbDeleteTemplate('${t.id}')">Delete</button></div>`).join(''):'<div class="smalltext">No templates of your own yet.</div>'}</div>
  <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`)}
async function nbDeleteTemplate(id){if(!confirm('Delete this template?'))return;const {error}=await client.from('note_pages').delete().eq('id',id).eq('is_template',true);if(error)return toast(error.message);NB.templates=NB.templates.filter(t=>t.id!==id);nbManageTemplates()}
async function nbStarter(){const mk=async(title,area,color,icon,secs)=>{const {data,error}=await client.from('note_notebooks').insert({owner_id:profile.id,title,area,color,icon,sort:NB.notebooks.length}).select().single();if(error)throw error;NB.notebooks.push(data);
  const r=await client.from('note_sections').insert(secs.map((t,i)=>({owner_id:profile.id,notebook_id:data.id,title:t,sort:i}))).select();if(r.error)throw r.error;return data};
 try{await mk('Stores','work','#2563eb','🏪',(stores.length>1?[...stores.map(s=>s.name).sort(),'Both stores']:stores.map(s=>s.name)));await mk('Suppliers','work','#0f766e','🚚',['Core-Mark','Beer Store & LCBO','Others']);await mk('Personal','personal','#be185d','🏠',['General','Ideas'])}
 catch(e){return toast(e.message||String(e))}
 if(typeof plState!=='undefined'&&plState.area!=='both'&&typeof plSetArea==='function')plSetArea('both');nbState.nb=null;nbState.sec=null;nbState.page=null;nbSave();toast('Notebooks ready');renderNotes()}

/* ---------- search ---------- */
let _nbSearchT=null;
function nbSearch(q){nbState.q=q.trim();clearTimeout(_nbSearchT);_nbSearchT=setTimeout(async()=>{await nbFlush();const c=$('nbC2');if(c){c.innerHTML=nbCol2();if(nbMobile()&&nbState.q)nbView('sec')}},200)}
function nbSearchHtml(){const q=nbState.q.toLowerCase(),words=q.split(/\s+/).filter(Boolean);
 const hits=nbVisiblePages().filter(p=>{const hay=(p.title+' '+p.body_text).toLowerCase();return words.every(w=>hay.includes(w))}).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));
 const mark=t=>{let h=esc(t);for(const w of words)h=h.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),m=>`<mark>${m}</mark>`);return h};
 const snip=p=>{const t=p.body_text||'',i=t.toLowerCase().indexOf(words[0]||'');return i<0?t.slice(0,90):(i>40?'…':'')+t.slice(Math.max(0,i-40),i+70)};
 return `<div class="nb-head"><button class="nb-ibtn nb-back" onclick="nbView('nb')">‹</button><span>${hits.length} result${hits.length===1?'':'s'}</span><button class="nb-ibtn" title="Clear" onclick="$('nbSearch').value='';nbSearch('')">✕</button></div>
  ${hits.map(p=>`<div class="nb-hit" data-hit="${p.id}" onclick="nbOpenPage('${p.id}')"><b>${mark(p.title||'Untitled page')}</b><div class="s">${esc(nbPageNotebook(p)?.title||'')} › ${esc(nbSection(p.section_id)?.title||'')}</div><div class="s">${mark(snip(p))}</div></div>`).join('')||'<div class="nb-empty">Nothing found.</div>'}`}

/* ---------- Work / Personal switch: also redraw notebooks ---------- */
if(typeof plSetArea==='function'){const _nbArea=plSetArea;plSetArea=function(a){_nbArea(a);if(page==='notes'&&NB.loaded){nbFlush().then(()=>{nbFixSelection();if(nbState.page&&nbPageMeta(nbState.page))nbOpenPage(nbState.page,true);else{NB.page=null;nbDraw()}})}}}
window.addEventListener('resize',()=>{const a=document.querySelector('.nb-app');if(a)a.dataset.view=nbMobile()?nbState.view:'all'});

Object.assign(window,{renderNotes,nbPickNotebook,nbPickSection,nbPickSpecial,nbOpenPage,nbView,nbCmd,nbDirty,nbPickFile,nbUploadPhoto,nbUploadFile,nbOpenAtt,nbDelAtt,nbLineTodo,nbPullTodos,nbPullSave,nbSetGoal,nbToggleFav,
 nbPageMenu,nbMovePage,nbMoveSave,nbSaveTemplate,nbDeletePage,nbPrint,nbPrintHtml,nbPrintNotebook,nbEditNotebook,nbSaveNotebook,nbDeleteNotebook,nbEditSection,nbSaveSection,nbDeleteSection,nbNewPage,nbCreatePage,
 nbManageTemplates,nbDeleteTemplate,nbStarter,nbSearch,nbGoTo,nbFlush,nbClean,plEditGoal,plSetArea});
