// Test server for the salesmix-upload edge function: runs the real handle() from
// build/app/supabase/functions/salesmix-upload/index.ts against the e2e Postgres database (same SQL functions as
// production), with in-memory storage. Start: deno run -A tests/salesmix/harness.ts 8765
//   POST /functions/v1/salesmix-upload   → the edge function
//   POST /__ctl {dropReplies, failUploads, failReceipts} → fault injection: process the next N uploads but drop the
//        connection before replying (lost acknowledgment), make the next N storage writes fail, or N receipt checks
//   POST /__device {name}                 → new device key, made the way the owner's app makes it
//   GET  /__files                         → stored paths
// FAKE_URL=http://localhost:54321 also copies each stored file into the fake Supabase used by the browser tests.
Deno.env.set('SALESMIX_TEST', '1');
import http from 'node:http';
import pg from 'npm:pg@8';
const { handle } = await import('../../build/app/supabase/functions/salesmix-upload/index.ts');

const pool = new pg.Pool({ host: '127.0.0.1', port: 5499, user: 'postgres', database: Deno.env.get('DB') || 'e2e', max: 4 });
const files = new Map<string, Uint8Array>();
const ctl = { dropReplies: 0, failUploads: 0, failReceipts: 0 };
const FAKE = Deno.env.get('FAKE_URL');
const OWNER = '00000000-0000-0000-0000-00000000000a';

const deps = {
  rpc: async (fn: string, args: Record<string, unknown>) => {
    const ks = Object.keys(args);
    const r = await pool.query(`select public.${fn}(${ks.map((k, i) => `${k}=>$${i + 1}`).join(',')}) as r`, ks.map((k) => args[k]));
    return r.rows[0]?.r ?? null;
  },
  upload: async (path: string, bytes: Uint8Array) => {
    if (ctl.failUploads > 0) { ctl.failUploads--; throw new Error('storage unavailable (test)'); }
    files.set(path, bytes);
    if (FAKE) {
      await fetch(`${FAKE}/__putfile?key=${encodeURIComponent('storeops-salesmix/' + path)}`, { method: 'POST', body: bytes as unknown as BodyInit });
      await pool.query('insert into storage.objects(bucket_id,name) values ($1,$2) on conflict do nothing', ['storeops-salesmix', path]);
    }
  },
};

async function newDevice(name: string) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('request.jwt.claim.sub',$1,true)", [OWNER]);
    await c.query('set local role authenticated');
    const r = await c.query('select public.storeops_salesmix_add_device($1) r', [name]);
    await c.query('commit');
    return r.rows[0].r;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}

const port = Number(Deno.args[0] || 8765);
http.createServer(async (req, res) => {
  const chunks: Uint8Array[] = [];
  for await (const ch of req) chunks.push(ch as Uint8Array);
  const body = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  { let o = 0; for (const c of chunks) { body.set(c, o); o += c.length; } }
  const url = new URL(req.url || '/', `http://localhost:${port}`);
  const send = (code: number, obj: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  try {
    if (url.pathname === '/__ctl') { Object.assign(ctl, JSON.parse(new TextDecoder().decode(body) || '{}')); return send(200, ctl); }
    if (url.pathname === '/__device') { const b = JSON.parse(new TextDecoder().decode(body) || '{}'); return send(200, await newDevice(b.name || 'Test PC')); }
    if (url.pathname === '/__files') return send(200, [...files.keys()]);
    if (url.pathname !== '/functions/v1/salesmix-upload') return send(404, { error: 'not found' });
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const r = await handle(new Request(url, { method: req.method, headers, body: req.method === 'POST' ? body : undefined }), deps);
    const isUpload = (url.searchParams.get('action') || 'upload') === 'upload';
    if (url.searchParams.get('action') === 'receipts' && ctl.failReceipts > 0) { ctl.failReceipts--; return send(503, { status: 'retry', error: 'test' }); }
    if (isUpload && ctl.dropReplies > 0) { ctl.dropReplies--; res.destroy(); return; }   // work done, reply lost
    const out = new Uint8Array(await r.arrayBuffer());
    const h: Record<string, string> = {}; r.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(r.status, h); res.end(out);
  } catch (e) { send(500, { error: String(e) }); }
}).listen(port, '127.0.0.1', () => console.log('salesmix harness on ' + port));
