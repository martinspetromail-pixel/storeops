// StoreOps v68: weekly price check from the work PC (migration v44zz). verify_jwt = false: the work PC has no StoreOps
// login; it uses the same revocable device key as the Sales Mix collector (X-StoreOps-Device, only its SHA-256 is stored).
// The key can only fetch the list of product links due for a check and report what it found. It can't read sales,
// costs or anything else, and it can't create or change links.
//
// POST ?action=due    {limit?}                     → {status:'ok', run_id, items:[{id,source,url,sku,name_seen,gtin_seen,units}]}
// POST ?action=report {run_id, results:[...], note} → {status:'ok', ok, failed, blocked}
//   result: {id, status:'ok'|'not_found'|'changed'|'blocked'|'error', regular_price?, sale_price?, multibuy_qty?,
//            multibuy_price?, limit_qty?, in_stock?:'yes'|'no'|'unknown', sale_ends?:'YYYY-MM-DD', evidence?}
//   not_found / changed → that link is marked broken for the owner to check again (nothing similar is swapped in).
//   blocked → that store is marked blocked and skipped until the owner clears it.
import { createClient } from 'npm:@supabase/supabase-js@2';
type Deps = { rpc: (fn: string, args: Record<string, unknown>) => Promise<any> };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
function tokenOf(req: Request) {
  const h = (req.headers.get('x-storeops-device') || '').trim();
  return /^smx_[0-9a-f]{64}$/.test(h) ? h : null;
}
const CODE: Record<string, number> = { ok: 200, unauthorized: 401, invalid: 400 };
const MAX_RESULTS = 500;

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { status: 'invalid', error: 'Method not allowed' });
  const token = tokenOf(req);
  if (!token) return json(401, { status: 'unauthorized', error: 'Missing or malformed device key' });
  const th = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  const action = new URL(req.url).searchParams.get('action') || '';
  if (Number(req.headers.get('content-length') || 0) > 1_000_000) return json(413, { status: 'invalid', error: 'Too big' });
  const body = await req.json().catch(() => ({}));
  try {
    if (action === 'due') {
      const limit = Math.min(Math.max(Number(body?.limit) || 200, 1), 500);
      const r = await deps.rpc('storeops_pc_device_due', { p_token_hash: th, p_limit: limit });
      return json(CODE[r?.status] ?? 500, r);
    }
    if (action === 'report') {
      const run = String(body?.run_id || '');
      if (!/^[0-9a-f-]{36}$/i.test(run)) return json(400, { status: 'invalid', error: 'run_id missing' });
      if (!Array.isArray(body?.results) || body.results.length > MAX_RESULTS) return json(400, { status: 'invalid', error: 'results must be a list (500 at most)' });
      const r = await deps.rpc('storeops_pc_device_report', { p_token_hash: th, p_run: run, p_results: body.results, p_note: body?.note ? String(body.note).slice(0, 300) : null });
      return json(CODE[r?.status] ?? 500, r);
    }
    return json(400, { status: 'invalid', error: 'Unknown action' });
  } catch (e) {
    return json(503, { status: 'retry', error: 'Server busy: ' + (e instanceof Error ? e.message : 'error') });
  }
}

if (!Deno.env.get('PRICECHECK_TEST')) {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const deps: Deps = { rpc: async (fn, args) => { const { data, error } = await admin.rpc(fn, args); if (error) throw new Error(error.message); return data; } };
  Deno.serve((req: Request) => handle(req, deps));
}
