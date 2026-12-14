import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const response = (body: unknown, status = 200) => Response.json(body, { status, headers: cors });
const url = Deno.env.get('SUPABASE_URL') || '';
let secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
if (!secret) {
  try { secret = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default || ''; } catch { /* checked below */ }
}
const admin = url && secret ? createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
const validEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const validId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);
  if (!admin) return response({ error: 'Supabase server credentials are not configured.' }, 500);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return response({ error: 'Sign in as the owner first.' }, 401);
  const { data: auth, error: authError } = await admin.auth.getUser(token);
  if (authError || !auth.user) return response({ error: 'Your sign-in has expired.' }, 401);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return response({ error: 'Invalid request.' }, 400); }
  const action = String(body.action || '');

  // v44zh: anyone signed in can change their OWN password, if the owner allows it for them. The current password is checked first.
  if (action === 'change_own_password') {
    const { data: me } = await admin.from('profiles').select('id,role,active,full_name,store_id,can_change_password').eq('id', auth.user.id).maybeSingle();
    if (!me || !me.active) return response({ error: 'Your account is not active.' }, 403);
    if (me.role !== 'owner' && me.can_change_password === false) return response({ error: 'Your password is set by the owner. Ask the owner to change it.' }, 403);
    const current = String(body.current_password || ''), next = String(body.new_password || '');
    if (next.length < 8 || next.length > 72) return response({ error: 'The new password needs 8 to 72 characters.' }, 400);
    if (next === current) return response({ error: 'The new password must be different from the current one.' }, 400);
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!anonKey || !auth.user.email) return response({ error: 'Password change is not available right now.' }, 500);
    const check = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signed = await check.auth.signInWithPassword({ email: auth.user.email, password: current });
    if (signed.error || signed.data.user?.id !== me.id) return response({ error: 'Your current password is not right.' }, 400);
    await check.auth.signOut({ scope: 'local' });   // drop only the check's own session
    const upd = await admin.auth.admin.updateUserById(me.id, { password: next });
    if (upd.error) return response({ error: upd.error.message }, 400);
    await admin.from('profiles').update({ password_changed_at: new Date().toISOString(), password_changed_by: 'self' }).eq('id', me.id);
    if (me.role !== 'owner') {
      const { data: owners } = await admin.from('profiles').select('id').eq('role', 'owner').eq('active', true);
      if (owners?.length) await admin.from('notifications').insert(owners.map((o: { id: string }) => ({ store_id: me.store_id, employee_id: o.id, title: 'Password changed', body: `${me.full_name || 'A staff member'} changed their StoreOps password.`, notification_type: 'staff' })));
    }
    return response({ ok: true });
  }

  const { data: owner, error: ownerError } = await admin.from('profiles').select('id,role,active').eq('id', auth.user.id).maybeSingle();
  if (ownerError || !owner || owner.role !== 'owner' || !owner.active) return response({ error: 'Only the active owner can manage staff.' }, 403);

  if (action === 'create') {
    const full_name = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const store_id = String(body.store_id || '');
    if (!full_name || full_name.length > 120 || !validEmail(email) || password.length < 8 || !validId(store_id))
      return response({ error: 'Enter a name, valid email, store and password of at least 8 characters.' }, 400);
    const { data: store } = await admin.from('stores').select('id').eq('id', store_id).maybeSingle();
    if (!store) return response({ error: 'Store not found.' }, 400);
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name } });
    if (created.error || !created.data.user) return response({ error: created.error?.message || 'Could not create login.' }, 400);
    const id = created.data.user.id;
    const saved = await admin.from('profiles').upsert({ id, full_name, email, store_id, role: 'employee', active: true }, { onConflict: 'id' });
    if (saved.error) {
      await admin.auth.admin.deleteUser(id);
      return response({ error: 'Profile could not be created: ' + saved.error.message }, 500);
    }
    return response({ ok: true, id });
  }

  if (!['update', 'remove', 'restore'].includes(action)) return response({ error: 'Unknown staff action.' }, 400);
  const id = String(body.id || '');
  if (!validId(id) || id === owner.id) return response({ error: 'Select an employee account.' }, 400);
  const { data: target, error: targetError } = await admin.from('profiles')
    .select('id,role,full_name,email,store_id,active,can_change_password').eq('id', id).maybeSingle();
  if (targetError || !target || target.role !== 'employee') return response({ error: 'Employee not found.' }, 404);

  const full_name = action === 'update' ? String(body.full_name || '').trim() : target.full_name;
  const email = action === 'update' ? String(body.email || '').trim().toLowerCase() : target.email;
  const store_id = action === 'update' ? String(body.store_id || '') : target.store_id;
  const active = action === 'remove' ? false : action === 'restore' ? true : body.active === true;
  const password = action === 'update' ? String(body.password || '') : '';
  if (!full_name || full_name.length > 120 || !validEmail(email) || !validId(store_id) || (password && password.length < 8))
    return response({ error: 'Enter valid employee details. New passwords need at least 8 characters.' }, 400);
  const { data: store } = await admin.from('stores').select('id').eq('id', store_id).maybeSingle();
  if (!store) return response({ error: 'Store not found.' }, 400);

  // Save the profile first. If Auth rejects the email/password/ban change, restore its prior values.
  const profileChanges: Record<string, unknown> = { full_name, email, store_id, active };
  if (action === 'update' && typeof body.can_change_password === 'boolean') profileChanges.can_change_password = body.can_change_password;
  const changed = await admin.from('profiles').update(profileChanges).eq('id', id);
  if (changed.error) return response({ error: changed.error.message }, 400);
  const authChanges: { ban_duration: string; user_metadata: { full_name: string }; email?: string; email_confirm?: boolean; password?: string } = { ban_duration: active ? 'none' : '876000h', user_metadata: { full_name } };
  if (email !== String(target.email || '').toLowerCase()) { authChanges.email = email; authChanges.email_confirm = true; }
  if (password) authChanges.password = password;
  const updated = await admin.auth.admin.updateUserById(id, authChanges);
  if (updated.error) {
    const rollback = await admin.from('profiles').update({ full_name: target.full_name, email: target.email, store_id: target.store_id, active: target.active, can_change_password: target.can_change_password }).eq('id', id);
    return response({ error: updated.error.message + (rollback.error ? ' Profile rollback also failed; inspect this account in Supabase.' : '') }, 400);
  }
  if (password) await admin.from('profiles').update({ password_changed_at: new Date().toISOString(), password_changed_by: 'owner' }).eq('id', id);
  return response({ ok: true, id, active });
});
