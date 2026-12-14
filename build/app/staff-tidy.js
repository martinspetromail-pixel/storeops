/* StoreOps v44x – staff pages tidy-up.
   My Tasks and Shift History are hidden for staff for now (set STAFF_TASKS_ON = true to bring My Tasks back;
   also put ['tasks','✓','My Tasks'] back in employeeNav). Time Off is reached from a button on My Schedule. */
const STAFF_TASKS_ON=false;
(function(){if(document.getElementById('staffTidyStyle'))return;const s=document.createElement('style');s.id='staffTidyStyle';s.textContent=`
.sched-who{display:inline-flex;border:1px solid #d6dbe4;border-radius:12px;overflow:hidden;background:#fff}
.sched-who button{border:0;background:#fff;padding:7px 12px;font-weight:700;cursor:pointer;border-right:1px solid #e5e7eb}
.sched-who button:last-child{border-right:0}
.sched-who button.on{background:#0f172a;color:#fff}
.schedule-chip.schedule-mine{outline:2px solid var(--brand,#2563eb);outline-offset:-2px}
.schedule-detail.schedule-mine{border-left:4px solid var(--brand,#2563eb);padding-left:10px}
@media (max-width:700px){.schedule-nav{flex-wrap:wrap;gap:8px}.sched-who{width:100%}.sched-who button{flex:1}}`;document.head.appendChild(s)})();
{const _stRender=render;render=function(){
  if(!STAFF_TASKS_ON&&profile&&!isMgr()&&(page==='tasks'||page==='history'))page='schedule';
  const r=_stRender();
  if(!STAFF_TASKS_ON&&page==='dashboard'&&profile&&!isMgr()){
   for(const t of document.querySelectorAll('#content .section-title'))if(/Today's progress|Your shift checklist/.test(t.textContent))t.closest('.card')?.remove();
   for(const l of document.querySelectorAll('#content .metric-label'))if(/Tasks today|Overall completion/.test(l.textContent))l.closest('.card')?.remove();
   for(const b of document.querySelectorAll(`#content [onclick="go('tasks')"]`))b.remove()}
  return r}}
Object.assign(window,{STAFF_TASKS_ON});
