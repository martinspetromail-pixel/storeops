// StoreOps: Monday morning "weekly summary is ready" notification for the owner and team leads.
// Called by a scheduled database job (pg_cron) with a private token; never by browsers.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push';
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY'), vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
if (vapidPublic && vapidPrivate) webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:storeops@example.com', vapidPublic, vapidPrivate);
const same = (a: string, b: string) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const { data: tok } = await admin.from('storeops_settings').select('value').eq('key', 'cron_token').maybeSingle();
  const given = req.headers.get('x-storeops-cron') || '';
  if (!tok?.value || !same(given, tok.value)) return new Response('Unauthorized', { status: 401 });
  try {
    const head = (q: any) => q.then((r: any) => r.count || 0);
    const [inv, off, fu] = await Promise.all([
      head(admin.from('invoice_submissions').select('id', { count: 'exact', head: true }).in('status', ['review', 'ready', 'failed'])),
      head(admin.from('time_off_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
      head(admin.from('follow_up_issues').select('id', { count: 'exact', head: true }).eq('status', 'open'))]);
    const { data: people } = await admin.from('profiles').select('id,role,team_lead,lead_perms').eq('active', true).or('role.eq.owner,team_lead.eq.true');
    let sent = 0, notified = 0;
    for (const p of people || []) {
      const owner = p.role === 'owner', perms: string[] = p.lead_perms || [];
      const bits = [(owner || perms.includes('invoices')) && inv ? `${inv} invoice${inv > 1 ? 's' : ''} to review` : '', off ? `${off} time-off request${off > 1 ? 's' : ''}` : '', fu ? `${fu} open follow-up${fu > 1 ? 's' : ''}` : ''].filter(Boolean);
      const body = 'Payroll, orders, costs and stock for both stores' + (bits.length ? ' · ' + bits.join(' · ') : '') + '. Open StoreOps → Dashboard → Weekly summary.';
      await admin.from('notifications').insert({ employee_id: p.id, store_id: null, title: '📋 Your weekly summary is ready', body, notification_type: 'weekly_summary' });
      notified++;
      if (!vapidPublic || !vapidPrivate) continue;
      const { data: subs } = await admin.from('push_subscriptions').select('endpoint,p256dh,auth').eq('user_id', p.id);
      for (const s of subs || []) {
        try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ title: '📋 Weekly summary ready', body, url: './', tag: 'storeops-weekly-summary' })); sent++; } catch (_) { /* expired subscription */ }
      }
    }
    return Response.json({ ok: true, notified, pushed: sent });
  } catch (e) { return Response.json({ ok: false, error: e instanceof Error ? e.message : 'failed' }, { status: 500 }); }
});
