// StoreOps: daily Bulloch Sales Mix PDFs from the Pricebook collector on the work PC (v63, migration v44zx).
// verify_jwt = false: the collector has no StoreOps login. It sends a revocable device key in the
// X-StoreOps-Device header; only the key's SHA-256 is stored (salesmix_devices). The key can only upload and
// read back upload receipts: it can't open reports, stock, or anything else.
//
// POST ?action=ping                 → {status:'ok', device, stores:[{business_unit,name}]}
// POST ?action=receipts {from,to}   → {status:'ok', receipts:[{business_unit,business_date,sha256,report_id,status}]}
// POST (multipart) report_type=sales_mix, business_unit, business_date=YYYY-MM-DD, sha256, file=<application/pdf>
//   201 {status:'stored', report_id,...}    first copy for that store + day, saved privately
//   200 {status:'duplicate', report_id,...} same file again (e.g. the first reply was lost): same receipt
//   409 {status:'review', report_id, original_report_id,...} a different file for a day already received: kept for
//       the owner to look at, never replaces or adds to the first one
//   400 invalid · 401 bad key · 403 store not set up · 413 too big · 422 the PDF's own header shows another
//   store or date (or isn't a Sales Mix Report) · 429/503 try later (Retry-After)
// This function only stores the file. The owner's app imports waiting reports automatically when the owner opens
// StoreOps, reading the whole report again in the browser.
import { createClient } from 'npm:@supabase/supabase-js@2';
import * as pdfjs from 'npm:pdfjs-dist@4.10.38/legacy/build/pdf.mjs';
const MAX_BYTES = 10 * 1024 * 1024;
type Deps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<any>;
  upload: (path: string, bytes: Uint8Array) => Promise<void>;
};
const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...extra } });
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
async function sha256(bytes: BufferSource) { return hex(await crypto.subtle.digest('SHA-256', bytes)); }
const busy = (msg: string, secs = 60) => json(503, { status: 'retry', error: msg }, { 'Retry-After': String(secs) });

function tokenOf(req: Request) {
  const h = req.headers.get('x-storeops-device') || (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return /^smx_[0-9a-f]{64}$/.test(h.trim()) ? h.trim() : null;
}
function realDate(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z');
  return !isNaN(+d) && d.toISOString().slice(0, 10) === s;
}
// A whole PDF: header at the start, end-of-file marker near the end (a cut-off download fails this).
function wholePdf(b: Uint8Array) {
  if (b.length < 200) return false;
  if (new TextDecoder('latin1').decode(b.subarray(0, 5)) !== '%PDF-') return false;
  return new TextDecoder('latin1').decode(b.subarray(Math.max(0, b.length - 2048))).includes('%%EOF');
}
// Page 1 of a Bulloch Sales Mix: "Sales Mix Report  Business Unit: 1053 - Kincardine  Start Business Date: 12/14/2026
// End Business Date: 12/14/2026". Same rule as core.check() on the work PC. Only page 1 is read (fast).
async function headerProblem(bytes: Uint8Array, bu: string, day: string): Promise<string | null> {
  let text = '';
  try {
    const doc = await pdfjs.getDocument({ data: bytes.slice(), disableFontFace: true, isEvalSupported: false, useSystemFonts: false }).promise;
    text = (await (await doc.getPage(1)).getTextContent()).items.map((i: any) => i.str || '').join(' ');
    await doc.destroy();
  } catch (_) { return 'The PDF could not be opened'; }
  const t = text.replace(/\s+/g, ' ');
  if (!/sales\s*mix\s*report/i.test(t)) return 'Not a Sales Mix Report';
  const units = new Set([...t.matchAll(/business\s*unit\s*:?\s*(\d+)/gi)].map((m) => m[1]));
  if (units.size !== 1 || !units.has(bu)) return `The report is for business unit ${[...units].join(', ') || '(none)'}, not ${bu}`;
  const [y, m, d] = day.split('-');
  for (const label of ['Start', 'End']) {
    const dates = new Set([...t.matchAll(new RegExp(label + '\\s*business\\s*date\\s*:?\\s*(\\d{1,2})/(\\d{1,2})/(\\d{4})', 'gi'))]
      .map((x) => `${x[3]}-${x[1].padStart(2, '0')}-${x[2].padStart(2, '0')}`));
    if (dates.size !== 1 || !dates.has(`${y}-${m}-${d}`)) return `${label} business date is ${[...dates].join(', ') || 'missing'}, not ${day}`;
  }
  return null;
}
const CODE: Record<string, number> = { ok: 200, stored: 201, duplicate: 200, review: 409, unauthorized: 401, unknown_store: 403, invalid: 400, rejected: 422, rate_limited: 429 };
function reply(r: any) {
  const code = CODE[r?.status] ?? 500;
  return json(code, r || { status: 'error' }, r?.status === 'rate_limited' ? { 'Retry-After': '3600' } : {});
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json(405, { status: 'invalid', error: 'Method not allowed' });
  const token = tokenOf(req);
  if (!token) return json(401, { status: 'unauthorized', error: 'Missing or malformed device key' });
  const th = await sha256(new TextEncoder().encode(token));
  const action = new URL(req.url).searchParams.get('action') || 'upload';
  const fail = async (code: number, error: string) => {
    try { await deps.rpc('storeops_salesmix_note_error', { p_token_hash: th, p_error: error }); } catch (_) { /* best effort */ }
    return json(code, { status: code === 413 ? 'too_large' : code === 422 ? 'rejected' : 'invalid', error });
  };
  try {
    if (action === 'ping') return reply(await deps.rpc('storeops_salesmix_ping', { p_token_hash: th }));
    if (action === 'receipts') {
      const b = await req.json().catch(() => ({}));
      if (!realDate(String(b?.from || '')) || !realDate(String(b?.to || ''))) return json(400, { status: 'invalid', error: 'from and to must be YYYY-MM-DD' });
      const r = await deps.rpc('storeops_salesmix_receipts', { p_token_hash: th, p_from: b.from, p_to: b.to });
      return r?.status === 'ok' ? json(200, r) : reply(r);
    }
    if (action !== 'upload') return json(400, { status: 'invalid', error: 'Unknown action' });
    // Unknown or turned-off key: answer before reading or opening the file.
    const who = await deps.rpc('storeops_salesmix_ping', { p_token_hash: th });
    if (who?.status !== 'ok') return reply(who);

    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX_BYTES + 65536) return fail(413, 'File over 10 MB');
    if (!/multipart\/form-data/i.test(req.headers.get('content-type') || '')) return fail(400, 'Send multipart/form-data');
    let form: FormData;
    try { form = await req.formData(); } catch (_) { return fail(400, 'Could not read the upload'); }
    const reportType = String(form.get('report_type') || '');
    const bu = String(form.get('business_unit') || '').trim();
    const day = String(form.get('business_date') || '').trim();
    const claimed = String(form.get('sha256') || '').trim().toLowerCase();
    const file = form.get('file');
    if (reportType !== 'sales_mix') return fail(400, 'report_type must be sales_mix');
    if (!/^\d{3,6}$/.test(bu)) return fail(400, 'business_unit must be the store number, e.g. 1053');
    if (!realDate(day)) return fail(400, 'business_date must be YYYY-MM-DD');
    if (!/^[0-9a-f]{64}$/.test(claimed)) return fail(400, 'sha256 must be 64 hex characters');
    if (!file || typeof file === 'string') return fail(400, 'Attach the PDF as "file"');
    const bytes = new Uint8Array(await (file as File).arrayBuffer());
    if (bytes.length > MAX_BYTES) return fail(413, 'File over 10 MB');
    if (!wholePdf(bytes)) return fail(400, 'Not a complete PDF');
    const sha = await sha256(bytes);
    if (sha !== claimed) return fail(400, 'sha256 does not match the file (damaged in transfer?)');
    const problem = await headerProblem(bytes, bu, day);
    if (problem) return fail(422, problem);

    const c = await deps.rpc('storeops_salesmix_claim', { p_token_hash: th, p_business_unit: bu, p_report_type: reportType, p_business_date: day, p_sha256: sha, p_size: bytes.length });
    if (c?.status === 'invalid' || c?.status === 'unknown_store') { await fail(CODE[c.status], c.error || c.status); return reply(c); }
    if (c?.status !== 'new' && c?.status !== 'conflict') return reply(c);   // duplicate / review receipt, unauthorized, rate limited
    // Same bytes always go to the same private path, so a retry after a half-finished upload just overwrites it.
    try { await deps.upload(c.path, bytes); } catch (e) { return busy('Could not save the file yet: ' + (e instanceof Error ? e.message : 'storage error')); }
    const name = String((file as File).name || '').replace(/[^\w .()-]/g, '').slice(0, 150) || `SalesMix_${bu}_${day}.pdf`;
    return reply(await deps.rpc('storeops_salesmix_record', { p_token_hash: th, p_business_unit: bu, p_report_type: reportType, p_business_date: day, p_sha256: sha, p_size: bytes.length, p_path: c.path, p_file_name: name }));
  } catch (e) {
    return busy('Server busy: ' + (e instanceof Error ? e.message : 'error'));
  }
}

// tests/salesmix sets SALESMIX_TEST=1 and calls handle() with a test database instead.
if (!Deno.env.get('SALESMIX_TEST')) {
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const deps: Deps = {
    rpc: async (fn, args) => { const { data, error } = await admin.rpc(fn, args); if (error) throw new Error(error.message); return data; },
    upload: async (path, bytes) => {
      const { error } = await admin.storage.from('storeops-salesmix').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
      if (error) throw new Error(error.message);
    },
  };
  Deno.serve((req: Request) => handle(req, deps));
}
