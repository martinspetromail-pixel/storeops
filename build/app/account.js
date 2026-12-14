/* StoreOps v44zh – staff change their own password; the owner keeps control.
   Staff: "🔑 Password" button beside Sign out → current password + new password twice → manage-staff 'change_own_password'
   (checks the current password and the owner's per-person switch, records the change, notifies the owner).
   Owner: Edit employee gets "Can change their own password" and a "Password last changed" line; the owner's reset still works.
   Passwords are never visible to anyone, the owner included. */
// Hidden until the v44zh database change is live (profiles has no can_change_password column before it).
function acctCanChange(){return !!profile&&('can_change_password' in profile)&&(profile.role==='owner'||profile.can_change_password!==false)}
function acctButton(){const b=document.getElementById('acctPwBtn');if(b)b.classList.toggle('hidden',!acctCanChange())}
(function(){const so=document.querySelector('header button[onclick="signOut()"]');if(so&&!document.getElementById('acctPwBtn')){
 const b=document.createElement('button');b.id='acctPwBtn';b.className='btn small hidden';b.textContent='🔑 Password';b.title='Change your password';b.onclick=()=>openChangePassword();
 so.parentNode.insertBefore(b,so)}})();
{const _acRender=render;render=function(){const r=_acRender();acctButton();return r}}

function openChangePassword(){if(!acctCanChange())return toast('Your password is set by the owner. Ask the owner to change it.');
 modal(`<h2>🔑 Change your password</h2>
 <div class="field"><label>Current password</label><input id="acctCur" type="password" autocomplete="current-password"></div>
 <div class="field"><label>New password</label><input id="acctNew" type="password" autocomplete="new-password" minlength="8"><div class="smalltext">At least 8 characters.</div></div>
 <div class="field"><label>New password again</label><input id="acctNew2" type="password" autocomplete="new-password" minlength="8"></div>
 <label class="smalltext" style="display:flex;gap:6px;align-items:center;margin:4px 0 8px"><input type="checkbox" onchange="['acctCur','acctNew','acctNew2'].forEach(i=>document.getElementById(i).type=this.checked?'text':'password')"> Show passwords</label>
 ${profile.role==='owner'?'':'<div class="notice">The owner is told when you change your password and can still reset it if you forget it.</div>'}
 <div id="acctErr" class="smalltext" style="color:#b91c1c;min-height:1em"></div>
 <div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" id="acctSave" onclick="saveOwnPassword()">Change password</button></div>`);
 setTimeout(()=>document.getElementById('acctCur')?.focus(),50)}

async function saveOwnPassword(){const cur=$('acctCur').value,n1=$('acctNew').value,n2=$('acctNew2').value,err=$('acctErr'),btn=$('acctSave');
 err.textContent='';
 if(!cur)return err.textContent='Enter your current password.';
 if(n1.length<8)return err.textContent='The new password needs at least 8 characters.';
 if(n1.length>72)return err.textContent='The new password is too long (72 characters at most).';
 if(n1!==n2)return err.textContent="The two new passwords don't match.";
 if(n1===cur)return err.textContent='The new password must be different from the current one.';
 btn.disabled=true;btn.textContent='Saving…';
 try{const {data,error}=await client.functions.invoke('manage-staff',{body:{action:'change_own_password',current_password:cur,new_password:n1}});
  if(error){let m=error.message||'Could not change the password.';try{const d=await error.context?.json();if(d?.error)m=d.error}catch(e){}throw new Error(m)}
  if(data?.error)throw new Error(data.error);
  closeModal();toast('Password changed ✓ — use it next time you sign in')}
 catch(e){err.textContent=e.message||String(e);btn.disabled=false;btn.textContent='Change password'}}

// Owner: switch + last-changed line in Edit employee
{const _acEdit=openEditEmployeeModal;openEditEmployeeModal=function(id){_acEdit(id);const e=employees.find(x=>x.id===id&&x.role==='employee');const m=$('modal');if(!e||!m||!('can_change_password' in e))return;
 const notice=m.querySelector('.notice');if(!notice||m.querySelector('#editEmpCanPw'))return;
 const when=e.password_changed_at?new Date(e.password_changed_at).toLocaleString('en-CA',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):null;
 const d=document.createElement('div');d.className='field';d.innerHTML=`<label style="display:flex;gap:8px;align-items:center;font-weight:700"><input id="editEmpCanPw" type="checkbox" ${e.can_change_password!==false?'checked':''}> Can change their own password</label>
  <div class="smalltext">Turn off to keep their password set only by you. You can always set a new one above, even when this is on.${when?` <br>Password last changed ${esc(when)} by ${e.password_changed_by==='self'?'them':'you'}.`:''}</div>`;
 notice.parentNode.insertBefore(d,notice)}}
saveEmployee=async function(id){const full_name=$('editEmpName').value.trim(),email=$('editEmpEmail').value.trim(),store_id=$('editEmpStore').value,active=$('editEmpActive').value==='true',password=$('editEmpPassword').value;
 const can=$('editEmpCanPw');if(!full_name||!email||password&&password.length<8)return toast('Enter valid details; a new password needs at least 8 characters.');
 try{await staffRequest({action:'update',id,full_name,email,store_id,active,password,...(can?{can_change_password:can.checked}:{})});closeModal();await refresh();toast('Staff login updated')}catch(e){toast(e.message)}};
Object.assign(window,{openChangePassword,saveOwnPassword,saveEmployee,openEditEmployeeModal});
