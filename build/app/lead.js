/* StoreOps v44v – Team Lead settings (owner, on the Employees page). */
const LEAD_PERMS=[['payroll','Prepare payroll','Hours, daily fixes, schedule photos, final schedules and marking payroll sent — without pay rates or pay amounts.'],
 ['see_pay','See pay','Pay rates, stat pay in dollars and pay amounts on the Payroll page.'],
 ['tabs','Staff tabs','Staff tab totals, item prices and your costs on those items.'],
 ['orders','Ordering','Weekly sales reports and suggested Core-Mark, Walmart and other orders — this shows your costs.'],
 ['invoices','Invoices','Upload, review and approve invoices — this shows your costs. HST exports, royalties and deleting stay yours.']];
function openLeadModal(id){const e=employees.find(x=>x.id===id);if(!e||profile.role!=='owner')return;const perms=e.lead_perms||['payroll'];
 modal(`<h2>Team lead · ${esc(e.full_name)}</h2>
 <label class="row" style="gap:8px;font-weight:700"><input type="checkbox" id="ldOn" style="width:auto" ${e.team_lead?'checked':''} onchange="$('ldPerms').style.opacity=this.checked?1:.4"> Make ${esc(e.full_name)} a team lead</label>
 <div class="smalltext" style="margin:6px 0 10px">A team lead helps run <b>both stores</b>: schedules, the store calendar, orders and deliveries, alcohol counts and receiving, tasks, time-off requests, follow-ups and chat for both stores, and the weekly summary. They keep their own My Hours, My Pay Stubs and My Tab.</div>
 <div id="ldPerms" style="opacity:${e.team_lead?1:.4}"><div class="section-title" style="font-size:15px">Also allow</div>
 ${LEAD_PERMS.map(([k,l,d])=>`<label class="row" style="gap:8px;align-items:flex-start;margin:8px 0"><input type="checkbox" class="ldPerm" value="${k}" style="width:auto;margin-top:3px" ${perms.includes(k)?'checked':''}><span><b>${l}</b><div class="smalltext">${d}</div></span></label>`).join('')}</div>
 <div class="notice" style="margin-top:8px">Always yours only: Employees and logins, pay stubs for everyone, royalties, margin check, HST exports, training setup and rewards.</div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="saveLead('${id}')">Save</button></div>`)}
async function saveLead(id){const on=$('ldOn').checked;const perms=[...document.querySelectorAll('.ldPerm:checked')].map(x=>x.value);
 const {error}=await client.from('profiles').update({team_lead:on,lead_perms:perms}).eq('id',id);if(error)return toast(error.message);
 const e=employees.find(x=>x.id===id);if(e){e.team_lead=on;e.lead_perms=perms}
 if(on)await client.from('notifications').insert({employee_id:id,store_id:null,title:'You are now a team lead',body:'Sign out and back in (or reopen StoreOps) to see the team lead pages for both stores.',notification_type:'team_lead'});
 closeModal();toast(on?'Team lead saved':'Team lead removed');renderEmployees()}
