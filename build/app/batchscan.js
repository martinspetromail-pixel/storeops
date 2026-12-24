/* StoreOps v44m — Batch Scan Invoices. v44zh: waits for the hand to leave and for the counter to clear before the next capture.
   Continuous rear-camera scanner for an overhead phone stand: local document detection and quality checks (no camera
   frames are ever sent to the AI), hands-free capture, Standard / Long / Multi-page modes, originals + processed images,
   IndexedDB persistence with crash recovery, upload-while-scanning with retries, then the existing AI reader. */
(function(){
'use strict';
// ---------------------------------------------------------------- IndexedDB (sessions + image blobs)
const IDB_NAME='storeops-batchscan';let idbP=null;
function idb(){return idbP||(idbP=new Promise((res,rej)=>{const r=indexedDB.open(IDB_NAME,1);r.onupgradeneeded=()=>{const d=r.result;d.createObjectStore('sessions',{keyPath:'id'});d.createObjectStore('blobs')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}))}
async function idbDo(store,mode,fn){const d=await idb();return new Promise((res,rej)=>{const t=d.transaction(store,mode);const s=t.objectStore(store);let out;const r=fn(s);if(r)r.onsuccess=()=>{out=r.result};t.oncomplete=()=>res(out);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error||new Error('Storage aborted'))})}
const blobPut=(k,b)=>idbDo('blobs','readwrite',s=>s.put(b,k));
const blobGet=k=>idbDo('blobs','readonly',s=>s.get(k));
const blobDel=k=>idbDo('blobs','readwrite',s=>s.delete(k));
const sessPut=v=>idbDo('sessions','readwrite',s=>s.put(JSON.parse(JSON.stringify(v))));
const sessAll=()=>idbDo('sessions','readonly',s=>s.getAll());
const sessDel=id=>idbDo('sessions','readwrite',s=>s.delete(id));
const uid=()=>crypto.randomUUID?crypto.randomUUID():'x'+Date.now().toString(36)+Math.random().toString(36).slice(2);

// ---------------------------------------------------------------- image analysis (small grayscale frames)
const IMG={};
// v44zf: colour (chroma) per pixel, box blur, and erode/dilate — so speckled countertops aren't mistaken for paper.
IMG.chroma=(data,n)=>{const c=new Uint8Array(n);for(let i=0,j=0;i<n;i++,j+=4){const r=data[j],g=data[j+1],b=data[j+2];c[i]=Math.max(r,g,b)-Math.min(r,g,b)}return c};
IMG.blur=(a,w,h,r)=>{const t=new Float32Array(w*h),o=new Uint8Array(w*h);for(let y=0;y<h;y++){let s=0;const row=y*w;for(let x=-r;x<=r;x++)s+=a[row+Math.min(w-1,Math.max(0,x))];for(let x=0;x<w;x++){t[row+x]=s/(2*r+1);s+=a[row+Math.min(w-1,x+r+1)]-a[row+Math.max(0,x-r)]}}
 for(let x=0;x<w;x++){let s=0;for(let y=-r;y<=r;y++)s+=t[Math.min(h-1,Math.max(0,y))*w+x];for(let y=0;y<h;y++){o[y*w+x]=s/(2*r+1);s+=t[Math.min(h-1,y+r+1)*w+x]-t[Math.max(0,y-r)*w+x]}}return o};
IMG.morph=(m,w,h,iters,grow)=>{let a=m;for(let k=0;k<iters;k++){const b=new Uint8Array(w*h);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const p=y*w+x;const v=grow?(a[p]|a[p-1]|a[p+1]|a[p-w]|a[p+w]):(a[p]&a[p-1]&a[p+1]&a[p-w]&a[p+w]);b[p]=v}a=b}return a};
IMG.gray=(data,n)=>{const g=new Uint8Array(n);for(let i=0,j=0;i<n;i++,j+=4)g[i]=(data[j]*77+data[j+1]*150+data[j+2]*29)>>8;return g};
IMG.otsu=g=>{const h=new Float64Array(256);for(const v of g)h[v]++;const n=g.length;let sum=0;for(let i=0;i<256;i++)sum+=i*h[i];let sB=0,wB=0,best=0,t=128;
 for(let i=0;i<256;i++){wB+=h[i];if(!wB)continue;const wF=n-wB;if(!wF)break;sB+=i*h[i];const mB=sB/wB,mF=(sum-sB)/wF,b=wB*wF*(mB-mF)*(mB-mF);if(b>best){best=b;t=i}}
 let sl=0,nl=0,sh=0,nh=0;for(const v of g){if(v>t){sh+=v;nh++}else{sl+=v;nl++}}return {t,lo:nl?sl/nl:0,hi:nh?sh/nh:0}};
IMG.motion=(a,b)=>{if(!a||!b||a.length!==b.length)return 255;let s=0;for(let i=0;i<a.length;i+=2)s+=Math.abs(a[i]-b[i]);return s/(a.length/2)};
// Largest connected region of a mask (4-connected), with bounding box, area and corner extremes (for perspective).
IMG.largest=(mask,w,h)=>{const lab=new Int32Array(w*h);let best=null,cur=0;const st=new Int32Array(w*h);
 for(let p=0;p<w*h;p++){if(!mask[p]||lab[p])continue;cur++;let sp=0,area=0,x0=w,x1=0,y0=h,y1=0,tl=[0,0,1e9],br=[0,0,-1e9],tr=[0,0,-1e9],bl=[0,0,1e9];st[sp++]=p;lab[p]=cur;
  while(sp){const q=st[--sp],x=q%w,y=(q-x)/w;area++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
   const s1=x+y,s2=x-y;if(s1<tl[2])tl=[x,y,s1];if(s1>br[2])br=[x,y,s1];if(s2>tr[2])tr=[x,y,s2];if(s2<bl[2])bl=[x,y,s2];
   if(x>0&&mask[q-1]&&!lab[q-1]){lab[q-1]=cur;st[sp++]=q-1}if(x<w-1&&mask[q+1]&&!lab[q+1]){lab[q+1]=cur;st[sp++]=q+1}
   if(y>0&&mask[q-w]&&!lab[q-w]){lab[q-w]=cur;st[sp++]=q-w}if(y<h-1&&mask[q+w]&&!lab[q+w]){lab[q+w]=cur;st[sp++]=q+w}}
  if(!best||area>best.area)best={area,x0,x1,y0,y1,quad:[[tl[0],tl[1]],[tr[0],tr[1]],[br[0],br[1]],[bl[0],bl[1]]]}}
 return best};
IMG.quadArea=q=>{let a=0;for(let i=0;i<4;i++){const [x1,y1]=q[i],[x2,y2]=q[(i+1)%4];a+=x1*y2-x2*y1}return Math.abs(a)/2};
// Find the paper: brighter than the surface (Otsu split), or different from the learned empty surface.
IMG.detect=(g,w,h,ref,chroma)=>{const cands=[];let colourRan=false;
 const judge=(mask,how,thr)=>{const c=IMG.largest(mask,w,h);if(!c)return;const frac=c.area/(w*h),fill=c.area/Math.max(1,IMG.quadArea(c.quad));
  const edge={left:c.x0<=1,right:c.x1>=w-2,top:c.y0<=1,bottom:c.y1>=h-2};const touch=edge.left+edge.right+edge.top+edge.bottom;
  const present=frac>0.07&&fill>0.55&&touch<3;/* touching 3+ sides of the view is the counter, not an invoice */const score=present?(fill*2-touch*0.6+(frac<0.92?0.3:0)):-9;cands.push({present,frac,fill,edge,quad:c.quad,box:[c.x0,c.y0,c.x1,c.y1],how,thr,score})};
 const gb=IMG.blur(g,w,h,2);
 if(chroma){const cb=IMG.blur(chroma,w,h,2),oc=IMG.otsu(cb);
  if(oc.hi-oc.lo>=10){colourRan=true;const og=IMG.otsu(gb);const t=Math.min(oc.t,28);const m=new Uint8Array(w*h);for(let i=0;i<m.length;i++)m[i]=cb[i]<=t&&gb[i]>Math.min(og.t,150)?1:0;
   judge(IMG.morph(IMG.morph(m,w,h,2,false),w,h,3,true),'colour',t)}}
 // A coloured counter with no neutral (paper-like) patch means no invoice is down: don't fall back to brightness,
 // which would outline the whole counter and keep saying "outside the frame".
 // v44zh: coloured paper (yellow / pink / blue carbon copies) isn't neutral, so look for whatever wasn't on the empty counter.
 // It must sit fully inside the picture: an arm or hand always comes in from an edge.
 if(ref&&ref.length===gb.length&&!cands.some(c=>c.present)){const rb=IMG.blur(ref,w,h,2),m=new Uint8Array(w*h);for(let i=0;i<m.length;i++)m[i]=Math.abs(gb[i]-rb[i])>26?1:0;
  const before=cands.length;judge(IMG.morph(IMG.morph(m,w,h,2,false),w,h,3,true),'background',26);
  const c=cands[before];if(c&&c.present&&(c.edge.left||c.edge.right||c.edge.top||c.edge.bottom)){c.present=false;c.score=-9}
  if(c&&c.present)return c}
 if(colourRan&&!cands.some(c=>c.present))return {present:false,reason:'no_paper'};
 {const ob=IMG.otsu(gb);if(ob.hi-ob.lo>=35){const m=new Uint8Array(w*h);for(let i=0;i<m.length;i++)m[i]=gb[i]>ob.t?1:0;judge(IMG.morph(IMG.morph(m,w,h,2,false),w,h,3,true),'contrast',ob.t)}}
 const best=cands.filter(c=>c.present).sort((a,b)=>b.score-a.score)[0];if(best)return best;
 const o=IMG.otsu(g);let mask=null,how='';
 if(o.hi-o.lo>=35){mask=new Uint8Array(w*h);for(let i=0;i<g.length;i++)mask[i]=g[i]>o.t?1:0;how='contrast'}
 else if(ref){mask=new Uint8Array(w*h);for(let i=0;i<g.length;i++)mask[i]=Math.abs(g[i]-ref[i])>28?1:0;how='background'}
 if(!mask)return {present:false,reason:'low_contrast'};
 // close small holes from text: dilate once
 const m2=new Uint8Array(w*h);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const p=y*w+x;m2[p]=mask[p]|mask[p-1]|mask[p+1]|mask[p-w]|mask[p+w]}
 const c=IMG.largest(m2,w,h);if(!c)return {present:false};
 const frac=c.area/(w*h),fill=c.area/Math.max(1,IMG.quadArea(c.quad));
 const edge={left:c.x0<=1,right:c.x1>=w-2,top:c.y0<=1,bottom:c.y1>=h-2};
 return {present:frac>0.07&&fill>0.55&&(edge.left+edge.right+edge.top+edge.bottom)<3,frac,fill,edge,quad:c.quad,box:[c.x0,c.y0,c.x1,c.y1],how,thr:o.t}};
// Sharpness: variance of the Laplacian (higher = sharper).
IMG.sharp=(g,w,h)=>{let s=0,s2=0,n=0;for(let y=1;y<h-1;y+=1)for(let x=1;x<w-1;x+=1){const p=y*w+x;const v=4*g[p]-g[p-1]-g[p+1]-g[p-w]-g[p+w];s+=v;s2+=v*v;n++}return n?s2/n-(s/n)**2:0};
IMG.glare=(g,w,box)=>{const [x0,y0,x1,y1]=box;let sat=0,n=0,vals=[];for(let y=y0;y<=y1;y+=2)for(let x=x0;x<=x1;x+=2){const v=g[y*w+x];n++;if(v>=250)sat++;vals.push(v)}vals.sort((a,b)=>a-b);return {frac:n?sat/n:0,median:vals[vals.length>>1]||0}};
IMG.shadow=(g,w,box,thr)=>{const [x0,y0,x1,y1]=box;const cells=[];const cw=(x1-x0+1)/3,ch=(y1-y0+1)/3;
 for(let cy=0;cy<3;cy++)for(let cx=0;cx<3;cx++){let s=0,n=0;for(let y=Math.floor(y0+cy*ch);y<y0+(cy+1)*ch;y+=2)for(let x=Math.floor(x0+cx*cw);x<x0+(cx+1)*cw;x+=2){const v=g[y*w+x];if(v>thr){s+=v;n++}}if(n>8)cells.push(s/n)}
 if(cells.length<5)return 1;return Math.min(...cells)/Math.max(...cells)};
// Signature of the document area (16x16) to tell "same invoice still there" from "a new one".
IMG.sig=(g,w,box)=>{const [x0,y0,x1,y1]=box;const out=new Uint8Array(256);for(let j=0;j<16;j++)for(let i=0;i<16;i++){const x=Math.min(x1,Math.round(x0+(x1-x0)*(i+.5)/16)),y=Math.min(y1,Math.round(y0+(y1-y0)*(j+.5)/16));out[j*16+i]=g[y*w+x]}return out};
IMG.sigDiff=(a,b)=>{if(!a||!b)return 255;let s=0;for(let i=0;i<256;i++)s+=Math.abs(a[i]-b[i]);return s/256};
// Long invoices: column-binned row profile of the document strip, and the vertical shift between two of them.
IMG.strip=(g,w,h,x0,x1,bins=24)=>{const out=new Float32Array(h*bins);const bw=Math.max(1,(x1-x0+1)/bins);for(let y=0;y<h;y++)for(let b=0;b<bins;b++){let s=0,n=0;const xa=Math.floor(x0+b*bw),xb=Math.min(x1,Math.floor(x0+(b+1)*bw));for(let x=xa;x<=xb;x++){s+=g[y*w+x];n++}out[y*bins+b]=n?s/n:0}return {d:out,h,bins}};
IMG.shift=(A,B)=>{if(!A||!B||A.bins!==B.bins||A.h!==B.h)return {conf:0,d:0};const h=A.h,bins=A.bins,minOv=Math.round(h*0.08);let best={conf:-1,d:0};
 for(let d=-(h-minOv);d<=h-minOv;d+=1){ // B row r  ~  A row r+d
  const r0=Math.max(0,-d),r1=Math.min(h,h-d);if(r1-r0<minOv)continue;let sa=0,sb=0,saa=0,sbb=0,sab=0,n=0;
  for(let r=r0;r<r1;r+=2){const ia=(r+d)*bins,ib=r*bins;for(let b=0;b<bins;b++){const a=A.d[ia+b],c=B.d[ib+b];sa+=a;sb+=c;saa+=a*a;sbb+=c*c;sab+=a*c;n++}}
  const cov=sab/n-(sa/n)*(sb/n),va=saa/n-(sa/n)**2,vb=sbb/n-(sb/n)**2;const corr=va>4&&vb>4?cov/Math.sqrt(va*vb):0;
  if(corr>best.conf)best={conf:corr,d}}
 return {conf:best.conf,d:best.d,overlap:(h-Math.abs(best.d))/h}};
IMG.dhash=(g,w,h)=>{let bits='';for(let y=0;y<8;y++)for(let x=0;x<8;x++){const a=g[Math.floor((y+.5)*h/8)*w+Math.floor((x+.5)*w/9)],b=g[Math.floor((y+.5)*h/8)*w+Math.floor((x+1.5)*w/9)];bits+=a>b?'1':'0'}let hex='';for(let i=0;i<64;i+=4)hex+=parseInt(bits.slice(i,i+4),2).toString(16);return hex};
// Perspective: homography mapping the unit square to a quad.
IMG.homography=q=>{const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=q;const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3;let a13=0,a23=0;
 if(dx3||dy3){const den=dx1*dy2-dx2*dy1;a13=(dx3*dy2-dx2*dy3)/den;a23=(dx1*dy3-dx3*dy1)/den}
 return [x1-x0+a13*x1,x3-x0+a23*x3,x0,y1-y0+a13*y1,y3-y0+a23*y3,y0,a13,a23]};
IMG.warp=(src,sw,sh,quad,ow,oh)=>{const H=IMG.homography(quad);const out=new ImageData(ow,oh);const o=out.data,s=src;
 for(let y=0;y<oh;y++){const v=(y+.5)/oh;for(let x=0;x<ow;x++){const u=(x+.5)/ow;const z=H[6]*u+H[7]*v+1;let sx=(H[0]*u+H[1]*v+H[2])/z,sy=(H[3]*u+H[4]*v+H[5])/z;
  if(sx<0)sx=0;if(sy<0)sy=0;if(sx>sw-1.001)sx=sw-1.001;if(sy>sh-1.001)sy=sh-1.001;const ix=sx|0,iy=sy|0,fx=sx-ix,fy=sy-iy,p=(iy*sw+ix)*4,q=p+sw*4,k=(y*ow+x)*4;
  for(let c=0;c<3;c++)o[k+c]=(s[p+c]*(1-fx)+s[p+4+c]*fx)*(1-fy)+(s[q+c]*(1-fx)+s[q+4+c]*fx)*fy;o[k+3]=255}}
 return out};
// Contrast: stretch the 2nd-98th percentile, darker mid-tones for faded thermal paper.
IMG.enhance=img=>{const d=img.data,n=d.length/4,h=new Uint32Array(256);for(let i=0;i<d.length;i+=16)h[(d[i]*77+d[i+1]*150+d[i+2]*29)>>8]++;let tot=0;for(const v of h)tot+=v;
 let c=0,lo=0,hi=255;for(let i=0;i<256;i++){c+=h[i];if(c>=tot*0.02){lo=i;break}}c=0;for(let i=255;i>=0;i--){c+=h[i];if(c>=tot*0.02){hi=i;break}}
 const range=hi-lo;if(range<40)return {lo,hi,changed:false};const gamma=range<150?1.35:range<200?1.15:1;if(range>=230&&gamma===1)return {lo,hi,changed:false};
 const lut=new Uint8Array(256);for(let i=0;i<256;i++){let v=(i-lo)/range;v=v<0?0:v>1?1:v;lut[i]=Math.round(255*Math.pow(v,gamma))}
 for(let i=0;i<d.length;i+=4){d[i]=lut[d[i]];d[i+1]=lut[d[i+1]];d[i+2]=lut[d[i+2]]}return {lo,hi,gamma,changed:true}};
// Orientation: text lines make the row profile much more varied than the column profile.
IMG.sideways=(g,w,h)=>{const o=IMG.otsu(g);const rows=new Float32Array(h),cols=new Float32Array(w);for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(g[y*w+x]<o.t){rows[y]++;cols[x]++}
 const v=a=>{let s=0,s2=0;for(const x of a){s+=x;s2+=x*x}const m=s/a.length;return s2/a.length-m*m};const vr=v(rows)/(w*w),vc=v(cols)/(h*h);return vc>vr*1.8&&vc>0.0005};
// v44zh: hand-aware capture. Motion is measured per cell (a resting hand still twitches in its own cells), and anything
// that differs from the learned empty counter OUTSIDE the paper (an arm reaching in) means a hand is still in view.
IMG.cellMotion=(a,b,w,h,n=8)=>{if(!a||!b||a.length!==b.length)return 255;const cw=w/n,ch=h/n;let mx=0;
 for(let cy=0;cy<n;cy++)for(let cx=0;cx<n;cx++){let s=0,k=0;for(let y=Math.floor(cy*ch);y<Math.floor((cy+1)*ch);y+=2)for(let x=Math.floor(cx*cw);x<Math.floor((cx+1)*cw);x+=2){const p=y*w+x;s+=Math.abs(a[p]-b[p]);k++}if(k&&s/k>mx)mx=s/k}return mx};
IMG.changed=(g,ref,w,h,box,pad)=>{if(!ref||ref.length!==g.length)return null;let x0=-1,y0=-1,x1=-1,y1=-1;
 if(box){const pw=(box[2]-box[0])*pad,ph=(box[3]-box[1])*pad;x0=box[0]-pw;x1=box[2]+pw;y0=box[1]-ph;y1=box[3]+ph}
 let c=0,n=0;for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=2){if(box&&x>=x0&&x<=x1&&y>=y0&&y<=y1)continue;n++;if(Math.abs(g[y*w+x]-ref[y*w+x])>34)c++}return n?c/n:0};
window.BatchImg=IMG;

// ---------------------------------------------------------------- sound + wake lock
let audio=null;
function beep(kind){try{if(!audio)return;const t=audio.currentTime;const tones=kind==='invoice'?[[880,0],[1320,.12]]:kind==='section'?[[1040,0]]:kind==='warn'?[[300,0],[260,.18]]:[[660,0]];
 for(const [f,dt] of tones){const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=f;o.type='sine';g.gain.setValueAtTime(0.0001,t+dt);g.gain.exponentialRampToValueAtTime(0.35,t+dt+0.01);g.gain.exponentialRampToValueAtTime(0.0001,t+dt+0.11);o.connect(g).connect(audio.destination);o.start(t+dt);o.stop(t+dt+0.13)}}catch(e){}}
let wake=null;async function keepAwake(on){try{if(on&&'wakeLock' in navigator){wake=await navigator.wakeLock.request('screen');}else if(!on&&wake){await wake.release();wake=null}}catch(e){wake=null}}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&BS.open)keepAwake(true)});

// ---------------------------------------------------------------- state
const BS=window.BS={open:false,session:null,mode:'standard',auto:true,shutter:false,stream:null,video:null,timer:null,busy:false,
 a:{prev:null,still:0,stillSince:0,settledSince:0,absentSince:0,ref:null,refStill:0,armed:true,lastSig:null,absent:0,best:0,blurWarned:false,lastStrip:null,lastBox:null,ov:null,quadHist:[]},
 queue:{running:false,scanRunning:0}};
const MODES={standard:'Standard',long:'Long invoice',multi:'Multi-page'};
const PAID=[['unsure','Not sure'],['on_account','On account'],['cash','Cash'],['credit_card','Credit card'],['cheque','Cheque']];
function S(){return BS.session}
function openInvoice(){return S()?.invoices.find(i=>!i.finished)}
function save(){if(S())sessPut(S()).catch(e=>console.warn('save session',e))}
function counts(){const inv=S()?.invoices||[];return {total:inv.filter(i=>i.finished).length,uploaded:inv.filter(i=>['uploaded','processing','processed','scan_failed'].includes(i.state)).length,processed:inv.filter(i=>i.state==='processed').length,failed:inv.filter(i=>i.state==='upload_failed').length,local:inv.filter(i=>i.finished&&['local','uploading','upload_failed'].includes(i.state)).length}}

// ---------------------------------------------------------------- UI
function storeOptions(){const sel=$('invoiceStore');if(sel)return [...sel.options].map(o=>[o.value,o.textContent]);return stores.filter(s=>isMgr()||s.id===profile.store_id).map(s=>[s.id,s.name])}
async function startBatchScan(resumeId){
 if(BS.open)return;let sess=null;
 if(resumeId){sess=(await sessAll()).find(s=>s.id===resumeId);if(!sess)return toast('That scan session is no longer saved on this phone')}
 const opts=storeOptions();if(!opts.length)return toast('You do not have invoice upload permission');
 const html=`<div id="bsWrap" class="bs-wrap">
 <div class="bs-top"><button class="bs-x" onclick="BS_close()" title="Close">✕</button>
  <select id="bsStore" ${sess?'disabled':''}>${opts.map(([v,t])=>`<option value="${v}" ${(sess?sess.store:(selectedStoreId!=='ALL'?selectedStoreId:''))===v?'selected':''}>${esc(t)}</option>`).join('')}</select>
  <select id="bsPaid" ${sess?'disabled':''} title="How these invoices were paid">${PAID.map(([v,t])=>`<option value="${v}" ${(sess?.paid||'unsure')===v?'selected':''}>Paid: ${t}</option>`).join('')}</select>
  <div class="bs-modes">${Object.entries(MODES).map(([k,t])=>`<button data-m="${k}" class="${k===BS.mode?'on':''}" onclick="BS_mode('${k}')">${t}</button>`).join('')}</div>
  <label class="bs-auto"><input type="checkbox" id="bsAuto" ${BS.auto?'checked':''} onchange="BS_setAuto(this.checked)"> Auto</label><label class="bs-auto" title="Use the Bluetooth shutter remote that came with the stand"><input type="checkbox" id="bsShutter" ${BS.shutter?'checked':''} onchange="BS_setShutter(this.checked)"> 🔘 Shutter button</label></div>
 <div class="bs-stage"><video id="bsVideo" playsinline muted autoplay></video><canvas id="bsOverlay"></canvas>
  <div id="bsGuide" class="bs-guide" style="display:none"><div class="bs-guide-band"></div><div id="bsOvText"></div></div>
  <div id="bsMsg" class="bs-msg">Starting camera…</div><div id="bsFlash" class="bs-flash"></div></div>
 <div class="bs-bottom">
  <div class="bs-left"><img id="bsThumb" class="bs-thumb" alt="" onclick="BS_pages()"><div><div class="bs-count"><b id="bsN">0</b> invoices</div><div id="bsCur" class="bs-sub"></div><div id="bsUp" class="bs-sub"></div></div></div>
  <button class="bs-shutter" onclick="BS_capture(true)" title="Capture now">●</button>
  <div class="bs-right"><button class="btn small" onclick="BS_undo()">↶ Undo</button><button class="btn small" id="bsFinishInv" onclick="BS_finishInvoice()">Finish invoice</button><button class="btn small primary" onclick="BS_done()">Finish &amp; upload</button></div>
 </div></div>`;
 document.body.insertAdjacentHTML('beforeend',html);BS.open=true;document.body.classList.add('bs-on');
 audio=audio||new (window.AudioContext||window.webkitAudioContext)();try{await audio.resume()}catch(e){}
 BS.session=sess||{id:uid(),store:$('bsStore').value,paid:'unsure',created:new Date().toISOString(),invoices:[],seq:0};
 if(!sess){$('bsStore').onchange=()=>{if(S().invoices.length)return;S().store=$('bsStore').value;save()};$('bsPaid').onchange=()=>{S().paid=$('bsPaid').value;save()}}
 save();keepAwake(true);BS_ui();
 BS.video=$('bsVideo');
 try{BS.stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:3840},height:{ideal:2160},frameRate:{ideal:30,max:30}}});
  BS.video.srcObject=BS.stream;await BS.video.play().catch(()=>{});
  const tr=BS.stream.getVideoTracks()[0];try{const caps=tr.getCapabilities?.()||{};const adv={};if(caps.focusMode?.includes?.('continuous'))adv.focusMode='continuous';if(Object.keys(adv).length)await tr.applyConstraints({advanced:[adv]})}catch(e){}
 }catch(e){msg(`Camera unavailable: ${e.message}. You can still close this and upload photos with the normal invoice upload.`,'bad');return}
 await new Promise(r=>{if(BS.video.videoWidth)r();else BS.video.onloadedmetadata=()=>r()});
 msg(`Ready · camera ${BS.video.videoWidth}×${BS.video.videoHeight}. Place an invoice under the phone.`);
 BS.timer=setInterval(tick,120);BS_pump();
}
function msg(t,cls){const el=$('bsMsg');if(el){el.textContent=t;el.className='bs-msg'+(cls?' '+cls:'')}}
function BS_ui(){if(!BS.open)return;const c=counts(),cur=openInvoice();$('bsN').textContent=c.total;
 $('bsCur').textContent=cur?`${BS.mode==='long'?'Sections':'Pages'} in this invoice: ${cur.pages.length}`:BS.mode==='standard'?'One photo per invoice':BS.mode==='long'?'Slide the invoice through; each section beeps':'Add each page; Finish invoice when done';
 $('bsUp').innerHTML=`${c.uploaded} uploaded${c.local?` · ${c.local} waiting`:''}${c.failed?` · <span style="color:#fca5a5">${c.failed} retrying</span>`:''}${c.processed?` · ${c.processed} read`:''}`;
 $('bsFinishInv').style.display=BS.mode==='standard'?'none':'';
 const last=cur?.pages[cur.pages.length-1]||[...(S()?.invoices||[])].reverse().find(i=>i.pages.length)?.pages.slice(-1)[0];const th=$('bsThumb');if(last?.thumb){th.src=last.thumb;th.style.display=''}else th.style.display='none';
 document.querySelectorAll('.bs-modes button').forEach(b=>b.classList.toggle('on',b.dataset.m===BS.mode));$('bsGuide').style.display=BS.mode==='long'?'':'none'}
window.BS_status=()=>BS_ui();
window.BS_mode=m=>{const cur=openInvoice();if(cur&&cur.pages.length&&m!==BS.mode){if(!confirm(`Finish the current ${BS.mode==='long'?'long':'multi-page'} invoice (${cur.pages.length} ${BS.mode==='long'?'sections':'pages'}) first?`))return;finishInvoice()}
 else if(cur&&!cur.pages.length){S().invoices=S().invoices.filter(i=>i!==cur)}
 BS.mode=m;BS.a.armed=true;BS.a.lastStrip=null;BS_ui()};

// ---------------------------------------------------------------- analysis loop
const AW=240;let acv=null,actx=null;
function frameGray(){const v=BS.video;if(!v||!v.videoWidth)return null;const ah=Math.round(AW*v.videoHeight/v.videoWidth);if(!acv){acv=document.createElement('canvas');actx=acv.getContext('2d',{willReadFrequently:true})}
 if(acv.width!==AW||acv.height!==ah){acv.width=AW;acv.height=ah}actx.drawImage(v,0,0,AW,ah);const px=actx.getImageData(0,0,AW,ah).data;return {g:IMG.gray(px,AW*ah),c:IMG.chroma(px,AW*ah),w:AW,h:ah}}
let mcv=null,mctx=null;
function sharpness(box,w){const v=BS.video;const k=v.videoWidth/w;const [x0,y0,x1,y1]=box;const sw=(x1-x0+1)*k,sh=(y1-y0+1)*k;const tw=560,th=Math.max(20,Math.round(tw*sh/sw));
 if(!mcv){mcv=document.createElement('canvas');mctx=mcv.getContext('2d',{willReadFrequently:true})}mcv.width=tw;mcv.height=Math.min(th,1200);mctx.drawImage(v,x0*k,y0*k,sw,sh,0,0,tw,mcv.height);
 return IMG.sharp(IMG.gray(mctx.getImageData(0,0,tw,mcv.height).data,tw*mcv.height),tw,mcv.height)}
function drawOverlay(d,w,h,color){const c=$('bsOverlay'),v=BS.video;if(!c||!v)return;const r=v.getBoundingClientRect();if(c.width!==Math.round(r.width)||c.height!==Math.round(r.height)){c.width=Math.round(r.width);c.height=Math.round(r.height)}
 const x=c.getContext('2d');x.clearRect(0,0,c.width,c.height);if(!d||!d.quad)return;
 // video is object-fit:contain inside the stage
 const s=Math.min(c.width/v.videoWidth,c.height/v.videoHeight),ox=(c.width-v.videoWidth*s)/2,oy=(c.height-v.videoHeight*s)/2,k=v.videoWidth/w*s;
 x.lineWidth=5;x.strokeStyle=color;x.fillStyle=color.replace('1)','0.12)');x.beginPath();d.quad.forEach(([qx,qy],i)=>{const px=ox+qx*k,py=oy+qy*k;i?x.lineTo(px,py):x.moveTo(px,py)});x.closePath();x.fill();x.stroke()}
function tick(){if(!BS.open||BS.busy||document.hidden||$('bsSheet')||BS.shutterTest||(BS.shutterTestUntil&&Date.now()<BS.shutterTestUntil))return;const f=frameGray();if(!f)return;const A=BS.a,now=performance.now();
 const mo=IMG.motion(f.g,A.prev),cm=IMG.cellMotion(f.g,A.prev,f.w,f.h);A.prev=f.g;if(mo<2.6){if(!A.still)A.stillSince=now;A.still++}else{A.still=0;A.best=0;A.blurWarned=false}
 // settled = no part of the picture moving (a hand twitching on the invoice counts as moving)
 if(cm>6){A.settledSince=0}else if(!A.settledSince)A.settledSince=now;const settledMs=A.settledSince?now-A.settledSince:0;
 const d=IMG.detect(f.g,f.w,f.h,A.ref,f.c);
 const stillMs=A.still?now-A.stillSince:0,longMode=BS.mode==='long';
 // learn the empty counter only once nothing has moved for a while (a hand held still over the counter isn't learned on a glance)
 if(!d.present&&settledMs>1200&&(longMode||!A.ref||IMG.changed(f.g,A.ref,f.w,f.h)<0.04||settledMs>2500)){A.ref=f.g}
 const emptyNow=!d.present&&A.ref?IMG.changed(f.g,A.ref,f.w,f.h)<0.025:false;
 if(!d.present){BS.det=null;A.absent++;if(!A.absentSince)A.absentSince=now;const goneMs=now-A.absentSince;
  // ready for the next invoice only once the counter is clear again (or, if the empty counter isn't known, after a longer gap)
  if(!A.armed&&(longMode?A.absent>=3:(emptyNow&&goneMs>=400)||(!A.ref&&goneMs>=1500)||(goneMs>=3000&&settledMs>=1500)))A.armed=true;
  drawOverlay(null);
  const handOverCounter=!longMode&&A.ref&&!emptyNow&&settledMs<1500;
  msg(d.reason==='low_contrast'&&!A.ref?'Can\'t see the invoice edges — a dark mat under the invoice works best. Manual ● capture still works.':(!A.armed?(BS.mode==='multi'?'Captured ✓ — remove the page and place the next one':'Captured ✓ — remove it and place the next invoice'):handOverCounter?'Place an invoice, then move your hand away':(openInvoice()?.pages.length?(longMode?'Slide the next part of the invoice under the camera':'Place the next page'):'Place an invoice under the phone')));if(longMode)ovShow(null);return}
 A.absent=0;A.absentSince=0;
 const outside=longMode?(d.edge.left||d.edge.right):(d.edge.left||d.edge.right||d.edge.top||d.edge.bottom);
 const sig=IMG.sig(f.g,f.w,d.box);
 // something other than the paper differs from the empty counter: an arm/hand is still in the picture
 const handIn=!longMode&&A.ref?IMG.changed(f.g,A.ref,f.w,f.h,d.box,0.06)>0.012:false;
 // a different invoice swapped in without fully clearing the counter: only once the hand is gone and everything is still
 if(!A.armed&&!longMode&&A.lastSig&&!handIn&&settledMs>=900&&IMG.sigDiff(sig,A.lastSig)>22)A.armed=true;
 const gl=IMG.glare(f.g,f.w,d.box),sh=IMG.shadow(f.g,f.w,d.box,d.thr||128);
 let warn=[];if(outside)warn.push(longMode?'Keep the left and right edges inside the frame':'Part of the invoice is outside the frame');
 if(handIn)warn.push('Waiting for your hand to move away…');
 if(gl.frac>0.02&&gl.median<240)warn.push('Glare on the invoice — tilt the light');
 if(sh<0.62&&!handIn)warn.push('Shadow across the invoice');
 let ov=null;
 if(longMode&&A.lastStrip&&openInvoice()?.pages.length){const st=IMG.strip(f.g,f.w,f.h,d.box[0],d.box[2]);ov=IMG.shift(A.lastStrip,st);A.ov=ov;ovShow(ov)}else if(longMode)ovShow(null);
 // standard / multi-page: the hand has to be out of the picture and everything still for about half a second (owner's choice)
 let ready=!outside&&!handIn&&stillMs>=450&&(longMode||settledMs>=500)&&!(gl.frac>0.08&&gl.median<240);
 if(ready){const sp=sharpness(d.box,f.w);A.best=Math.max(A.best,sp);A.lastSharp=sp;
  if(sp<10){ready=false;if(stillMs>2500&&!A.blurWarned){A.blurWarned=true;beep('warn')}warn.push('Blurry or blank — check focus, or flip the invoice over')}
  else if(sp<A.best*0.85)ready=false}
 if(longMode&&ov&&A.lastStrip){if(ov.conf>=0.45){if(ov.overlap>0.42){ready=false;warn.unshift(`Slide the invoice further (${Math.round(ov.overlap*100)}% overlap)`)}else if(ov.overlap<0.15){ready=false;warn.unshift(`Too far — slide back a little (${Math.round(ov.overlap*100)}% overlap)`)}}
  else if(A.lastSig&&IMG.sigDiff(sig,A.lastSig)<15){ready=false;warn.unshift('Slide the invoice to the next part')}}
 BS.det={d,w:f.w,h:f.h,sig,quality:{sharp:Math.round(A.lastSharp||0),glare:+gl.frac.toFixed(3),shadow:+sh.toFixed(2),outside,how:d.how},ov};BS.detAt=now;
 const armed=longMode?true:A.armed;
 const color=!armed?'rgba(148,163,184,1)':ready&&!outside?'rgba(34,197,94,1)':outside?'rgba(239,68,68,1)':'rgba(250,204,21,1)';drawOverlay(d,f.w,f.h,color);
 if(!armed){msg(BS.mode==='multi'?'Captured ✓ — remove the page and place the next one':'Captured ✓ — remove it and place the next invoice');return}
 msg(warn[0]||(ready?(BS.auto?'Hold still… capturing':(BS.shutter?'Ready — press your shutter button':'Ready — tap ● to capture')):stillMs<450||settledMs<500?'Hold still…':'Focusing…'),warn.length?'warn':ready?'good':'');
 if(ready&&BS.auto)BS_capture(false)}
function ovShow(ov){const el=$('bsOvText');if(!el)return;if(!ov){el.innerHTML=openInvoice()?.pages.length?'Slide up so about <b>¼</b> of the last section is still visible':'First section: place the top of the invoice in view';return}
 const p=Math.round(ov.overlap*100);el.innerHTML=ov.conf<0.45?'Overlap: can\'t measure — keep about a quarter overlapping':`Overlap <b style="color:${p>=20&&p<=30?'#4ade80':p>=15&&p<=42?'#facc15':'#f87171'}">${p}%</b> (aim 20–30%)`}

// ---------------------------------------------------------------- capture + processing
let fcv=null;
async function grabFull(){const v=BS.video;if(!fcv)fcv=document.createElement('canvas');const sc=Math.min(1,2600/Math.max(v.videoWidth,v.videoHeight));fcv.width=Math.round(v.videoWidth*sc);fcv.height=Math.round(v.videoHeight*sc);const x=fcv.getContext('2d',{willReadFrequently:true});x.drawImage(v,0,0,fcv.width,fcv.height);return {cv:fcv,x}}
const toBlob=(cv,q)=>new Promise(r=>cv.toBlob(r,'image/jpeg',q));
async function sha256(b){const h=await crypto.subtle.digest('SHA-256',await b.arrayBuffer());return [...new Uint8Array(h)].map(x=>x.toString(16).padStart(2,'0')).join('')}
window.BS_capture=async function(manual){
 if(!BS.open||BS.busy||!BS.video?.videoWidth)return;const A=BS.a;const det=BS.det&&!manual?BS.det:null;
 if(!manual&&(!det||!A.armed&&BS.mode!=='long'))return;
 BS.busy=true;$('bsFlash').classList.add('on');setTimeout(()=>$('bsFlash')?.classList.remove('on'),180);
 try{
  // manual capture uses the latest detection if there is one, otherwise the whole frame
  const fresh=BS.det&&performance.now()-(BS.detAt||0)<800?BS.det:null;const D=(manual?fresh:det)||null;
  const {cv,x}=await grabFull();const W=cv.width,H=cv.height;
  const osc=Math.min(1,2400/Math.max(W,H));let ocv=cv;if(osc<1){ocv=document.createElement('canvas');ocv.width=Math.round(W*osc);ocv.height=Math.round(H*osc);ocv.getContext('2d').drawImage(cv,0,0,ocv.width,ocv.height)}
  const original=await toBlob(ocv,0.72);ocv=null;
  let out;const k=D?W/D.w:1;
  if(D&&D.d.present&&BS.mode!=='long'&&!D.quality.outside){
   const q=D.d.quad.map(([a,b])=>[a*k,b*k]);const cx=q.reduce((s,p)=>s+p[0],0)/4,cy=q.reduce((s,p)=>s+p[1],0)/4;const qe=q.map(([a,b])=>[Math.max(0,Math.min(W-1,cx+(a-cx)*1.03)),Math.max(0,Math.min(H-1,cy+(b-cy)*1.03))]);
   const len=(p,r)=>Math.hypot(p[0]-r[0],p[1]-r[1]);let ow=Math.max(len(qe[0],qe[1]),len(qe[3],qe[2])),oh=Math.max(len(qe[0],qe[3]),len(qe[1],qe[2]));const sc=Math.min(1,2000/Math.max(ow,oh));ow=Math.round(ow*sc);oh=Math.round(oh*sc);
   const src=x.getImageData(0,0,W,H);out=IMG.warp(src.data,W,H,qe,ow,oh)}
  else{let x0=0,x1=W-1;if(D&&D.d.present){x0=Math.max(0,Math.round((D.d.box[0]-2)*k));x1=Math.min(W-1,Math.round((D.d.box[2]+2)*k))}const cw=x1-x0+1;const sc=Math.min(1,(BS.mode==='long'?1600:2000)/Math.max(cw,H));
   const t=document.createElement('canvas');t.width=Math.round(cw*sc);t.height=Math.round(H*sc);t.getContext('2d').drawImage(cv,x0,0,cw,H,0,0,t.width,t.height);out=t.getContext('2d').getImageData(0,0,t.width,t.height)}
  const en=IMG.enhance(out);
  let pc=document.createElement('canvas');pc.width=out.width;pc.height=out.height;pc.getContext('2d').putImageData(out,0,0);
  // orientation (standard / multi-page): turn sideways pages upright
  let rotated=false;if(BS.mode!=='long'){const sm=document.createElement('canvas');const ss=Math.min(1,320/Math.max(pc.width,pc.height));sm.width=Math.max(8,Math.round(pc.width*ss));sm.height=Math.max(8,Math.round(pc.height*ss));const smx=sm.getContext('2d',{willReadFrequently:true});smx.drawImage(pc,0,0,sm.width,sm.height);
   if(IMG.sideways(IMG.gray(smx.getImageData(0,0,sm.width,sm.height).data,sm.width*sm.height),sm.width,sm.height)){const r=document.createElement('canvas');r.width=pc.height;r.height=pc.width;const rx=r.getContext('2d');rx.translate(r.width,0);rx.rotate(Math.PI/2);rx.drawImage(pc,0,0);pc=r;rotated=true}}
  const processed=await toBlob(pc,0.8);
  const tcv=document.createElement('canvas');const ts=120/Math.max(pc.width,pc.height);tcv.width=Math.max(8,Math.round(pc.width*ts));tcv.height=Math.max(8,Math.round(pc.height*ts));const tx=tcv.getContext('2d',{willReadFrequently:true});tx.drawImage(pc,0,0,tcv.width,tcv.height);
  const thumb=tcv.toDataURL('image/jpeg',0.6);const dh=IMG.dhash(IMG.gray(tx.getImageData(0,0,tcv.width,tcv.height).data,tcv.width*tcv.height),tcv.width,tcv.height);
  const key='p_'+uid(),okey='o_'+uid();await blobPut(key,processed);await blobPut(okey,original);
  const page={key,okey,thumb,w:pc.width,h:pc.height,dhash:dh,sha:await sha256(processed),quality:{...(D?.quality||{}),manual:!!manual,rotated,contrast:en.changed},shift:null};
  if(BS.mode==='long'&&D?.ov&&A.lastStrip){page.shift={d:D.ov.d,conf:+D.ov.conf.toFixed(2),overlap:+D.ov.overlap.toFixed(2),rows:D.h}}
  let inv=openInvoice();
  if(!inv||inv.mode!==BS.mode){if(inv)finishInvoice();S().seq++;inv={id:uid(),seq:S().seq,mode:BS.mode,pages:[],finished:false,state:'capturing',created:new Date().toISOString()};S().invoices.push(inv)}
  if(BS.retake!=null&&inv.pages[BS.retake]){const old=inv.pages[BS.retake];inv.pages[BS.retake]=page;blobDel(old.key);blobDel(old.okey);BS.retake=null}else inv.pages.push(page);
  if(D){A.lastSig=D.sig;if(D.d.present)A.lastStrip=IMG.strip(BS.a.prev||frameGray().g,D.w,D.h,D.d.box[0],D.d.box[2])}
  A.armed=false;A.still=0;A.best=0;
  if(BS.mode==='standard'){finishInvoice();beep('invoice')}else beep('section');
  save();BS_ui();
 }catch(e){console.error(e);msg('Capture failed: '+e.message,'bad');beep('warn')}finally{BS.busy=false}}
function finishInvoice(){const inv=openInvoice();if(!inv)return;if(!inv.pages.length){S().invoices=S().invoices.filter(i=>i!==inv);return}inv.finished=true;inv.state='local';
 if(inv.mode==='long'&&inv.pages.length>1)stitch(inv).catch(e=>console.warn('stitch',e)).finally(()=>{save();BS_pump()});else BS_pump();BS.a.lastStrip=null;save();BS_ui()}
window.BS_finishInvoice=()=>{const inv=openInvoice();if(!inv||!inv.pages.length)return toast('Nothing captured for this invoice yet');finishInvoice();beep('invoice');toast(`Invoice ${inv.seq} finished (${inv.pages.length} ${inv.mode==='long'?'sections':'pages'})`)};
window.BS_undo=async()=>{const inv=openInvoice();
 if(inv&&inv.pages.length){const p=inv.pages.pop();blobDel(p.key);blobDel(p.okey);if(!inv.pages.length)S().invoices=S().invoices.filter(i=>i!==inv);BS.a.armed=true;BS.a.lastStrip=null;save();BS_ui();return toast('Last capture removed')}
 const last=[...S().invoices].reverse().find(i=>i.finished);if(!last)return toast('Nothing to undo');
 if(!['local','upload_failed'].includes(last.state)||last.submission)return toast('That invoice has already been uploaded — delete it from the review list instead');
 S().invoices=S().invoices.filter(i=>i!==last);for(const p of last.pages){blobDel(p.key);blobDel(p.okey)}if(last.stitchedKey)blobDel(last.stitchedKey);BS.a.armed=true;save();BS_ui();toast(`Invoice ${last.seq} removed`)};
// Long invoices: join sections using the measured overlaps (viewing copy only — the AI always reads the ordered sections).
async function stitch(inv){const shifts=inv.pages.slice(1).map(p=>p.shift);if(shifts.some(s=>!s||s.conf<0.6))return;
 const imgs=[];for(const p of inv.pages){const b=await blobGet(p.key);imgs.push(await createImageBitmap(b))}
 const W=Math.min(900,...imgs.map(i=>i.width));const scaled=imgs.map(i=>({i,h:Math.round(i.height*W/i.width)}));
 const parts=[{img:scaled[0],from:0}];let total=scaled[0].h;
 for(let n=1;n<scaled.length;n++){const s=shifts[n-1];const newRows=Math.round(Math.abs(s.d)/s.rows*scaled[n].h);if(s.d<=0)return; // only support sliding the invoice up through the frame
  parts.push({img:scaled[n],from:scaled[n].h-newRows});total+=newRows;if(total>16000)return}
 const c=document.createElement('canvas');c.width=W;c.height=total;const x=c.getContext('2d');let y=0;
 for(const p of parts){const sh=p.img.h-p.from;x.drawImage(p.img.i,0,p.from*p.img.i.height/p.img.h,p.img.i.width,sh*p.img.i.height/p.img.h,0,y,W,sh);y+=sh}
 const b=await toBlob(c,0.75);inv.stitchedKey='s_'+uid();await blobPut(inv.stitchedKey,b);inv.stitched=true}

// ---------------------------------------------------------------- page review (multi-page / long)
window.BS_pages=()=>{const inv=openInvoice()||[...S().invoices].reverse()[0];if(!inv)return;const editable=!inv.finished;
 const box=document.createElement('div');box.className='bs-sheet';box.id='bsSheet';
 box.innerHTML=`<div class="bs-sheet-in"><div class="row between"><b>Invoice ${inv.seq} · ${inv.pages.length} ${inv.mode==='long'?'sections':'pages'}${inv.finished?' (finished)':''}</b><button class="btn small" onclick="document.getElementById('bsSheet').remove()">Close</button></div>
 <div class="bs-pages">${inv.pages.map((p,i)=>`<div class="bs-pg"><img src="${p.thumb}"><div class="smalltext">${i+1}${p.quality?.sharp?` · sharp ${p.quality.sharp}`:''}${p.shift?` · ${Math.round(p.shift.overlap*100)}% overlap`:''}</div>
  ${editable?`<div class="row" style="gap:4px;justify-content:center"><button class="btn small" ${i?'':'disabled'} onclick="BS_movePage(${i},-1)">◀</button><button class="btn small" ${i<inv.pages.length-1?'':'disabled'} onclick="BS_movePage(${i},1)">▶</button><button class="btn small" onclick="BS_retake(${i})">↻</button><button class="btn small danger" onclick="BS_delPage(${i})">✕</button></div>`:''}</div>`).join('')}</div>
 ${editable?'<div class="smalltext">◀ ▶ reorder · ↻ retake (the next capture replaces that page) · ✕ delete</div>':''}</div>`;
 $('bsSheet')?.remove();$('bsWrap').appendChild(box)};
window.BS_movePage=(i,d)=>{const inv=openInvoice();const a=inv.pages;[a[i],a[i+d]]=[a[i+d],a[i]];save();BS_pages();BS_ui()};
window.BS_delPage=i=>{const inv=openInvoice();const [p]=inv.pages.splice(i,1);blobDel(p.key);blobDel(p.okey);save();BS_pages();BS_ui()};
window.BS_retake=i=>{BS.retake=i;BS.a.armed=true;$('bsSheet')?.remove();toast(`Place page ${i+1} again — the next capture replaces it`)};

// ---------------------------------------------------------------- upload queue (idempotent, resumable) + AI reading
function pathFor(base,kind,i){return `${base}_${kind}${i}.jpg`}
async function uploadOne(inv,sess){
 inv.state='uploading';inv.error=null;
 if(!inv.submission){const {data,error}=await client.rpc('storeops_create_invoice_upload',{p_store_id:sess.store,p_file_name:`Batch ${sess.created.slice(0,10)} #${inv.seq}${inv.pages.length>1?` (${inv.pages.length} ${inv.mode==='long'?'sections':'pages'})`:''}.jpg`,p_mime_type:'image/jpeg',p_payment_method:sess.paid});if(error)throw error;
  const s=Array.isArray(data)?data[0]:data;inv.submission={id:s.id,path:s.storage_path};await sessPut(sess)}
 const main=inv.submission.path,base=main.replace(/\.[a-z]+$/,'');
 const pages=inv.pages.map((p,i)=>i===0?main:pathFor(base,'p',i+1)),origs=inv.pages.map((p,i)=>pathFor(base,'o',i+1)),stitched=inv.stitchedKey?`${base}_stitched.jpg`:null;
 const put=async(path,key)=>{const b=await blobGet(key);if(!b)return 'gone';const {error}=await client.storage.from('storeops-invoices').upload(path,b,{contentType:'image/jpeg',upsert:false});if(error&&!/exist|duplicate/i.test(error.message))throw error;return 'ok'};
 for(let i=0;i<inv.pages.length;i++){const r=await put(pages[i],inv.pages[i].key);if(r==='gone'&&!inv.blobsGone)throw new Error('Local image missing');await put(origs[i],inv.pages[i].okey)}
 if(stitched)await put(stitched,inv.stitchedKey);
 const capture={mode:inv.mode,pages:inv.pages.map(p=>({w:p.w,h:p.h,quality:p.quality,shift:p.shift})),stitched:!!inv.stitchedKey,session:sess.id,captured:inv.created};
 let {error:pe}=await client.rpc('storeops_set_invoice_pages',{p_id:inv.submission.id,p_pages:pages,p_originals:origs,p_stitched:stitched,p_capture:capture,p_sha256:inv.pages[0].sha,p_dhash:inv.pages[0].dhash,p_batch:sess.id});
 if(pe&&!/not uploading/i.test(pe.message))throw pe;
 const {error:me}=await client.rpc('storeops_mark_invoice_uploaded',{p_id:inv.submission.id});
 if(me){const {data:chk}=await client.from('invoice_submissions').select('status').eq('id',inv.submission.id).maybeSingle();if(!chk||chk.status==='uploading')throw me}
 inv.state='uploaded';await sessPut(sess);
 // server has the files: free the phone's copies (thumbnails stay for the summary)
 for(const p of inv.pages){await blobDel(p.key);await blobDel(p.okey)}if(inv.stitchedKey)await blobDel(inv.stitchedKey);inv.blobsGone=true;await sessPut(sess)}
async function BS_pump(){const q=BS.queue;if(q.running)return;q.running=true;
 try{while(true){const sess=S();if(!sess)break;
  const now=Date.now();const inv=sess.invoices.find(i=>i.finished&&(i.state==='local'||i.state==='uploading'||(i.state==='upload_failed'&&(i.retryAt||0)<=now)));
  if(!inv)break;
  try{await uploadOne(inv,sess);scanLater(inv,sess)}
  catch(e){inv.tries=(inv.tries||0)+1;inv.state='upload_failed';inv.error=e.message;inv.retryAt=Date.now()+Math.min(120000,5000*2**Math.min(5,inv.tries-1));await sessPut(sess);setTimeout(BS_pump,Math.min(120000,5000*2**Math.min(5,inv.tries-1))+200)}
  if(BS.open)BS_ui();refreshSummary()}}
 finally{q.running=false}}
window.addEventListener('online',()=>{if(S())BS_pump()});
async function scanLater(inv,sess){const q=BS.queue;if(q.scanRunning>=2){(q.wait=q.wait||[]).push([inv,sess]);return}q.scanRunning++;
 try{inv.state='processing';await sessPut(sess);if(BS.open)BS_ui();refreshSummary();
  const r=await scanInvoiceQuiet(inv.submission.id);inv.state=r.ok?'processed':'scan_failed';inv.error=r.ok?null:r.msg;await sessPut(sess)}
 catch(e){inv.state='scan_failed';inv.error=e.message}
 finally{q.scanRunning--;if(BS.open)BS_ui();refreshSummary();const n=q.wait?.shift();if(n)scanLater(...n);else maybeFinishSession(sess)}}
async function maybeFinishSession(sess){if(sess.closed&&sess.invoices.every(i=>['processed','scan_failed','uploaded'].includes(i.state)&&i.blobsGone)){sess.done=true;await sessPut(sess)}}

// ---------------------------------------------------------------- finish / close
window.BS_done=async()=>{const cur=openInvoice();if(cur&&cur.pages.length)finishInvoice();
 const sess=S();sess.closed=true;await sessPut(sess);stopCamera();$('bsWrap')?.remove();BS.open=false;document.body.classList.remove('bs-on');
 BS_pump();showBatchSummary(sess.id)};
// v44zf: Bluetooth shutter remote (the stand's button). Most send "volume up" or Enter; Android passes those to the page,
// iPhones often keep the volume key for themselves (then tap ● instead). Shutter mode turns Auto off; the choice is remembered.
try{BS.shutter=localStorage.getItem('storeops_bs_shutter')==='1';if(BS.shutter)BS.auto=false}catch(e){}
window.BS_setAuto=on=>{BS.auto=!!on;if(on&&BS.shutter){BS.shutter=false;const c=$('bsShutter');if(c)c.checked=false;try{localStorage.setItem('storeops_bs_shutter','0')}catch(e){}}BS_status()};
// v44zh: turning the shutter on starts a short test: press the remote once. Whatever key it sends is remembered and used from
// then on. If nothing reaches the page, the phone is keeping the button for volume (it can't be read by a web page), so say so.
let BS_learnedKey=null;try{BS_learnedKey=localStorage.getItem('storeops_bs_shutter_key')}catch(e){}
window.BS_setShutter=on=>{BS.shutter=!!on;BS.auto=!on;const a=$('bsAuto');if(a)a.checked=BS.auto;try{localStorage.setItem('storeops_bs_shutter',on?'1':'0')}catch(e){}
 clearTimeout(BS.shutterTestTimer);BS.shutterTest=null;
 if(on){BS.shutterTest=Date.now();document.activeElement?.blur?.();msg('Shutter test: press the button on your remote once now…','good');
  BS.shutterTestTimer=setTimeout(()=>{if(!BS.shutterTest)return;BS.shutterTest=null;beep('warn');
   msg('No press reached StoreOps — your phone is keeping that button for the volume. Try the remote’s other button (often marked “Android”), switch the remote to Android / keyboard mode, or use Auto, which waits for your hand to move away.','warn');
   BS.shutterTestUntil=Date.now()+9000},9000)}
 BS_status()};
const BS_SHUTTER_KEYS=new Set(['AudioVolumeUp','VolumeUp','AudioVolumeDown','VolumeDown','Enter',' ','Spacebar','MediaPlayPause','Camera','MediaTrackNext']);
const BS_keyName=e=>e.key&&e.key!=='Unidentified'?e.key:'code'+e.keyCode;
document.addEventListener('keydown',e=>{if(!BS.open||!BS.shutter||e.repeat)return;if(e.target&&/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)&&e.target.id!=='bsShutter'&&e.target.id!=='bsAuto')return;
 if(BS.shutterTest){if(['Shift','Control','Alt','Meta','Tab'].includes(e.key))return;e.preventDefault();e.stopPropagation();clearTimeout(BS.shutterTestTimer);BS.shutterTest=null;
  BS_learnedKey=BS_keyName(e);try{localStorage.setItem('storeops_bs_shutter_key',BS_learnedKey)}catch(x){}beep('section');
  msg('✓ Your remote works with StoreOps. Press it to take each photo.','good');BS.shutterTestUntil=Date.now()+4000;return}
 if(BS_SHUTTER_KEYS.has(e.key)||BS_keyName(e)===BS_learnedKey||[13,32,174,175,182,183,24,25].includes(e.keyCode)){e.preventDefault();e.stopPropagation();BS.lastShutterAt=Date.now();BS_capture(true)}},true);
window.BS_close=async()=>{const cur=openInvoice();const c=counts();
 if(cur&&cur.pages.length&&!confirm(`Finish the open invoice (${cur.pages.length} ${cur.mode==='long'?'sections':'pages'}) and close?`))return;if(cur&&cur.pages.length)finishInvoice();
 const sess=S();if(sess&&!sess.invoices.length){await sessDel(sess.id);BS.session=null}else if(sess){sess.closed=true;await sessPut(sess)}
 stopCamera();$('bsWrap')?.remove();BS.open=false;document.body.classList.remove('bs-on');if(sess&&sess.invoices.length){BS_pump();showBatchSummary(sess.id)}};
function stopCamera(){clearInterval(BS.timer);BS.timer=null;try{BS.stream?.getTracks().forEach(t=>t.stop())}catch(e){}BS.stream=null;keepAwake(false);BS.a={prev:null,still:0,stillSince:0,settledSince:0,absentSince:0,ref:null,armed:true,lastSig:null,absent:0,best:0,lastStrip:null,quadHist:[]};BS.det=null}
window.addEventListener('beforeunload',e=>{const s=S();if(s&&s.invoices.some(i=>i.finished&&!i.blobsGone)){e.preventDefault();e.returnValue=''}});

// ---------------------------------------------------------------- batch review summary
const FLAG_LABEL={duplicate:'Possible duplicate',not_reconciled:'Totals don\'t add up',missing_amounts:'Amounts missing',low_confidence:'Hard to read',other_store:'Other store?',store_check:'Which store?',both_stores:'At both stores'};
async function loadBatchRows(id){const {data,error}=await client.from('invoice_submissions').select('*').eq('batch_id',id).order('created_at');if(error)throw error;return data||[]}
let summaryOpen=null;
async function showBatchSummary(id,filter){summaryOpen={id,filter:filter||summaryOpen?.filter||'all'};
 const sess=(await sessAll()).find(s=>s.id===id);let rows=[];try{rows=await loadBatchRows(id)}catch(e){}
 const byId=new Map(rows.map(r=>[r.id,r]));const local=(sess?.invoices||[]).filter(i=>i.finished&&(!i.submission||!byId.has(i.submission.id)));
 const n=v=>v==null||v===''?null:Number(v);
 const status=r=>{if(r.status==='approved')return 'approved';if(r.status==='failed')return 'failed';if(['uploading','ready','processing'].includes(r.status))return 'waiting';const x=r.extracted_data||{};if((r.review_flags||[]).includes('duplicate'))return 'duplicate';if((r.review_flags||[]).length||(x.warnings||[]).length)return 'review';return 'ok'};
 const st=rows.map(r=>[r,status(r)]);
 const tot=rows.reduce((s,r)=>s+(n(r.extracted_data?.total)||0),0),hst=rows.reduce((s,r)=>s+(n(r.extracted_data?.hst)||0),0);
 const c={scanned:(sess?.invoices||[]).filter(i=>i.finished).length||rows.length,processed:st.filter(([,s])=>['ok','review','duplicate','approved'].includes(s)).length,review:st.filter(([,s])=>s==='review').length,dup:st.filter(([,s])=>s==='duplicate').length,
  failed:st.filter(([,s])=>s==='failed').length,upfail:local.filter(i=>i.state==='upload_failed').length,local:local.length,waiting:st.filter(([,s])=>s==='waiting').length,ok:st.filter(([,s])=>s==='ok').length,approved:st.filter(([,s])=>s==='approved').length};
 const f=summaryOpen.filter;const show=st.filter(([,s])=>f==='all'||f===s||(f==='problems'&&['review','duplicate','failed'].includes(s)));
 const money=v=>v==null?'—':'$'+Number(v).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});const owner=profile.role==='owner'||leadCan('invoices');
 const chip=(k,t,v)=>`<button class="cal-filter ${f===k?'on':''}" onclick="BS_filter('${k}')">${t} (${v})</button>`;
 modal(`<h2>Batch scan summary</h2><div class="smalltext">${esc(sess?invoiceStoreName(sess.store):'')} · started ${esc((sess?.created||rows[0]?.created_at||'').slice(0,16).replace('T',' '))}</div>
 <div class="bs-stats"><div><b>${c.scanned}</b><span>scanned</span></div><div><b>${c.processed}</b><span>read by AI</span></div><div><b>${c.review}</b><span>need review</span></div><div><b>${c.dup}</b><span>possible duplicates</span></div><div><b>${c.upfail+c.failed}</b><span>failed</span></div><div><b>${money(tot)}</b><span>invoice total</span></div><div><b>${money(hst)}</b><span>HST</span></div></div>
 ${(window._bsLeft||[]).length?`<div class="notice">Left for your review: ${window._bsLeft.map(esc).join('<br>')}</div>`:''}
 ${c.local||c.waiting?`<div class="notice">${c.local?`${c.local} still on this phone (uploading${c.upfail?`, ${c.upfail} retrying automatically`:''}). Keep StoreOps open until they upload.`:''}${c.waiting?` ${c.waiting} uploaded and waiting to be read.`:''}</div>`:''}
 <div class="cal-filters">${chip('all','All',rows.length)}${chip('ok','Ready to approve',c.ok)}${chip('review','Needs review',c.review)}${chip('duplicate','Duplicates',c.dup)}${chip('failed','Failed',c.failed)}${chip('waiting','Waiting',c.waiting)}${chip('approved','Approved',c.approved)}</div>
 <div class="table-wrap" style="max-height:48vh;overflow:auto"><table class="table"><thead><tr><th>#</th><th>Supplier</th><th>Invoice</th><th>Date</th><th>Total</th><th>HST</th><th>Status</th><th></th></tr></thead><tbody>
 ${local.filter(()=>f==='all'||f==='failed').map(i=>`<tr><td>${i.seq}</td><td colspan="5"><img src="${i.pages[0]?.thumb||''}" style="height:34px;vertical-align:middle;border-radius:4px"> ${i.pages.length} ${i.mode==='long'?'sections':'pages'} · on this phone</td><td>${i.state==='upload_failed'?`<span class="badge bad" title="${esc(i.error||'')}">Upload failed — retrying</span>`:'<span class="badge warn">Uploading…</span>'}</td><td>${i.state==='upload_failed'?`<button class="btn small" onclick="BS_retryUploads('${id}')">Retry now</button>`:''}</td></tr>`).join('')}
 ${show.map(([r,s])=>{const x=r.extracted_data||{};const flags=(r.review_flags||[]).map(k=>`<span class="badge ${k==='duplicate'?'bad':'warn'}">${FLAG_LABEL[k]||k}</span>`).join(' ');
  return `<tr><td>${esc((r.file_name.match(/#(\d+)/)||[])[1]||'')}</td><td>${esc(x.supplier||'—')}</td><td>${esc(x.invoice_number||'—')}</td><td>${esc(x.invoice_date||'—')}</td><td>${money(x.total)}</td><td>${money(x.hst)}</td>
  <td>${s==='approved'?'<span class="badge good">Approved</span>':s==='failed'?`<span class="badge bad" title="${esc(r.scan_error||'')}">Read failed</span>`:s==='waiting'?'<span class="badge">Waiting</span>':s==='ok'?'<span class="badge good">Ready</span>':''} ${flags}${(x.review_notes||[]).length?`<div class="smalltext">${x.review_notes.map(esc).join('<br>')}</div>`:''}</td>
  <td style="white-space:nowrap"><button class="btn small" onclick="BS_images('${r.id}')">Images</button>${owner&&['review','failed','ready'].includes(r.status)?` <button class="btn small primary" onclick="BS_review('${r.id}')">Review</button>`:''}${['failed','ready'].includes(r.status)?` <button class="btn small" onclick="BS_rescan('${r.id}')">Retry</button>`:''}</td></tr>`}).join('')||(!local.length?'<tr><td colspan="8">Nothing here.</td></tr>':'')}
 </tbody></table></div>
 <div class="modal-actions">${owner&&c.dup?`<button class="btn danger" onclick="BS_removeDups('${id}')">🗑 Remove ${c.dup} duplicate${c.dup>1?'s':''}</button>`:''}${owner&&c.ok?`<button class="btn primary" onclick="BS_approveClean('${id}')">Approve ${c.ok} ready invoice${c.ok>1?'s':''}</button>`:''}<button class="btn" onclick="showBatchSummary('${id}')">Refresh</button><button class="btn" onclick="closeModal();summaryClosed()">Close</button></div>`)}
function summaryClosed(){summaryOpen=null;if(page==='invoices')renderInvoices()}
let refreshT=null;function refreshSummary(){if(!summaryOpen||!$('modal')||!/Batch scan summary/.test($('modal').innerText||''))return;clearTimeout(refreshT);refreshT=setTimeout(()=>showBatchSummary(summaryOpen.id),1500)}
window.showBatchSummary=showBatchSummary;window.summaryClosed=summaryClosed;
window.BS_filter=k=>{summaryOpen.filter=k;showBatchSummary(summaryOpen.id,k)};
window.BS_retryUploads=async id=>{const sess=(await sessAll()).find(s=>s.id===id);if(!sess)return;if(!BS.session||BS.session.id!==id)BS.session=sess;sess.invoices.forEach(i=>{if(i.state==='upload_failed')i.retryAt=0});await sessPut(sess);BS_pump();toast('Retrying uploads…')};
// v44zo: delete every scan in this batch flagged as a duplicate, always keeping one copy: a scan is kept when the scan it
// copies is gone, rejected, or is itself being removed (two copies flagging each other keep the older one).
window.BS_removeDups=async id=>{let rows=[];try{rows=await loadBatchRows(id)}catch(e){return toast(e.message)}
 const cand=rows.filter(r=>r.status!=='approved'&&(r.review_flags||[]).includes('duplicate')).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
 if(!cand.length)return toast('No duplicates to remove.');
 const origIds=[...new Set(cand.map(r=>r.duplicate_of).filter(Boolean))];let orig=new Map();
 if(origIds.length){const {data,error}=await client.from('invoice_submissions').select('id,status').in('id',origIds);if(error)return toast(error.message);orig=new Map((data||[]).map(o=>[o.id,o]))}
 const del=new Set(),keep=[];
 for(const r of cand){if(!r.duplicate_of){del.add(r.id);continue}   // matches an invoice that's already approved
  const o=orig.get(r.duplicate_of);if(!o||o.status==='rejected'||del.has(o.id)){keep.push(r);continue}del.add(r.id)}
 if(!del.size)return toast('Each flagged scan is the only copy left, so nothing was removed. Review them instead.');
 if(!confirm(`Delete ${del.size} duplicate scan${del.size>1?'s':''} and their photos?${keep.length?`\n\n${keep.length} flagged scan${keep.length>1?'s are':' is'} kept because ${keep.length>1?'they are':'it is'} the only copy.`:''}\n\nThe originals they copy are not touched. This can't be undone.`))return;
 let ok=0;const fails=[];
 for(const sid of del){try{let all=[];try{const r=await client.rpc('storeops_invoice_files',{p_id:sid});all=r.data||[]}catch(e){}
   const {data:path,error}=await client.rpc('storeops_delete_invoice',{p_id:sid});if(error)throw error;
   const files=[...new Set([path,...all].filter(Boolean))];if(files.length)await client.storage.from('storeops-invoices').remove(files);ok++}
  catch(e){fails.push(e.message||String(e))}}
 toast(`Removed ${ok} duplicate${ok===1?'':'s'}${fails.length?` · ${fails.length} couldn't be removed: ${fails[0]}`:''}`);showBatchSummary(id)};
window.BS_rescan=async id=>{toast('Reading invoice again…');const r=await scanInvoiceQuiet(id);toast(r.ok?'Read':r.msg);showBatchSummary(summaryOpen.id)};
window.BS_review=async id=>{const all=await invoiceRowsAll('invoice_submissions');invoiceSubmissions=all;window._bsReturn=summaryOpen?.id;await reviewSavedInvoice(id)};
window.BS_images=async id=>{const {data:r}=await client.from('invoice_submissions').select('*').eq('id',id).single();if(!r)return;const paths=[...(r.page_paths?.length?r.page_paths:[r.storage_path])];
 const sign=async p=>{const {data}=await client.storage.from('storeops-invoices').createSignedUrl(p,900);return data?.signedUrl};
 const pg=await Promise.all(paths.map(sign)),og=await Promise.all((r.original_paths||[]).map(sign)),stc=r.stitched_path?await sign(r.stitched_path):null;
 const back=summaryOpen?`showBatchSummary('${summaryOpen.id}')`:'closeModal()';
 modal(`<h2>${esc(r.file_name)}</h2>${(r.extracted_data?.review_notes||[]).length?`<div class="notice">${r.extracted_data.review_notes.map(esc).join('<br>')}</div>`:''}
 <div class="smalltext">${paths.length} ${r.capture?.mode==='long'?'section':'page'}${paths.length>1?'s':''} as read by the AI (cropped &amp; enhanced). Originals are kept unchanged below.</div>
 <div class="bs-imgs">${pg.map((u,i)=>u?`<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}"><span>${i+1}</span></a>`:'').join('')}</div>
 ${stc?`<div class="smalltext" style="margin-top:8px">Joined long invoice (viewing copy):</div><a class="btn small" href="${esc(stc)}" target="_blank" rel="noopener">Open joined image</a>`:''}
 ${og.length?`<details style="margin-top:10px"><summary>Original camera photos (${og.length})</summary><div class="bs-imgs">${og.map((u,i)=>u?`<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}"><span>${i+1}</span></a>`:'').join('')}</div></details>`:''}
 <div class="modal-actions"><button class="btn" onclick="${back}">Back</button></div>`)};
window.BS_approveClean=async id=>{const rows=(await loadBatchRows(id)).filter(r=>r.status==='review'&&!(r.review_flags||[]).length&&!((r.extracted_data?.warnings)||[]).length);
 if(!rows.length)return toast('Nothing ready to approve');if(!confirm(`Approve ${rows.length} invoice${rows.length>1?'s':''} with no flags or warnings?`))return;let ok=0;const left=[];
 for(const s of rows){const a=invoiceAutoApproval(s);if(a.reason){left.push(`${s.file_name}: ${a.reason}`);continue}const {error}=await client.rpc('storeops_review_invoice',{p_id:s.id,p_data:a.data,p_items:a.items});if(error)left.push(`${s.file_name}: ${error.message}`);else ok++}
 window._bsLeft=left;toast(`${ok} approved${left.length?`, ${left.length} left for review`:''}`);showBatchSummary(id)};

// ---------------------------------------------------------------- unfinished sessions on this phone (crash recovery)
async function pendingSessions(){try{return (await sessAll()).filter(s=>!s.done&&s.invoices.some(i=>i.finished&&!i.blobsGone||!i.finished&&i.pages.length))}catch(e){return []}}
async function recentSessions(){try{return (await sessAll()).sort((a,b)=>String(b.created).localeCompare(String(a.created))).slice(0,8)}catch(e){return []}}
window.BS_resume=async id=>{const sess=(await sessAll()).find(s=>s.id===id);if(!sess)return;BS.session=sess;sess.closed=false;
 // anything left mid-upload is retried; open invoices can be continued in the camera
 sess.invoices.forEach(i=>{if(i.state==='uploading')i.state='local';if(i.state==='upload_failed')i.retryAt=0});await sessPut(sess);
 if(sess.invoices.some(i=>!i.finished&&i.pages.length)){BS.session=null;return startBatchScan(id)}BS_pump();showBatchSummary(id)};
window.BS_discard=async id=>{if(!confirm('Discard the photos from this session that have not uploaded? This cannot be undone.'))return;const sess=(await sessAll()).find(s=>s.id===id);if(!sess)return;
 for(const i of sess.invoices)if(!i.blobsGone){for(const p of i.pages){await blobDel(p.key);await blobDel(p.okey)}if(i.stitchedKey)await blobDel(i.stitchedKey)}await sessDel(id);if(BS.session?.id===id)BS.session=null;renderInvoices()};
async function batchCardHtml(){const pend=await pendingSessions();const recent=(await recentSessions()).filter(s=>!pend.includes(s));
 return `<div class="card" style="margin-top:16px" id="bsCard"><div class="row between" style="flex-wrap:wrap;gap:8px"><div><div class="section-title" style="margin:0">📷 Batch Scan Invoices</div><div class="smalltext">For a phone on an overhead stand: place invoices one after another — StoreOps finds the page, waits until it's still and sharp, captures and beeps. Standard, long (Coke/Pepsi) and multi-page invoices.</div></div>
 <button class="btn primary" onclick="startBatchScan()">Start batch scan</button></div>
 ${pend.map(s=>{const left=s.invoices.filter(i=>i.finished&&!i.blobsGone).length,open=s.invoices.filter(i=>!i.finished&&i.pages.length).length;return `<div class="notice" style="margin-top:10px">⚠ Unfinished scan from ${esc(String(s.created).slice(0,16).replace('T',' '))} (${esc(invoiceStoreName(s.store))}): ${left} invoice${left===1?'':'s'} not uploaded yet${open?' and 1 open invoice':''}. <button class="btn small primary" onclick="BS_resume('${s.id}')">Resume</button> <button class="btn small danger" onclick="BS_discard('${s.id}')">Discard</button></div>`}).join('')}
 ${recent.length?`<div class="smalltext" style="margin-top:8px">Recent batches on this phone: ${recent.map(s=>`<a href="#" onclick="showBatchSummary('${s.id}');return false">${esc(String(s.created).slice(5,16).replace('T',' '))} (${s.invoices.filter(i=>i.finished).length})</a>`).join(' · ')}</div>`:''}</div>`}
window.batchCardFill=async()=>{const el=$('bsCardSlot');if(!el)return;el.innerHTML=await batchCardHtml();
 // keep uploading anything left from an earlier session while the app is open
 const pend=await pendingSessions();const up=pend.find(s=>s.invoices.some(i=>i.finished&&!i.blobsGone));if(up&&!BS.open&&!BS.queue.running&&(!BS.session||BS.session.id===up.id)){BS.session=up;BS_pump()}};
window.startBatchScan=startBatchScan;window.BS_pump=BS_pump;window.BS_ui=BS_ui;
})();
