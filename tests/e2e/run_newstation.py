"""A second station's own StoreOps copy (setup/new-station): the setup files build a working database,
the owner and Martin (second owner) and staff can use it, nothing from Martin's stores is in it, and
the website's address picks that station's database (STOREOPS_SITES in index.html)."""
import os, re, shutil, subprocess
exec(open('run_e2e.py').read().split('def main():')[0])
PSQL[PSQL.index('e2e')] = 'newstation'
os.environ['DB'] = 'newstation'
REPO = '/home/claude'
OUT = '/tmp/newstation_test'
OWNER, ADMIN, STAFF = 'owner@station.test', 'martin@station.test', 'sam@station.test'


def build_db():
    subprocess.run(['bash', f'{REPO}/tests/newstation/check_setup.sh'], check=True, capture_output=True, text=True)
    subprocess.run(['python3', f'{REPO}/setup/new-station/make_setup.py', '--ref', 'testref000000000000', '--store', 'Test Station', '--number', '2001',
                    '--owner-email', OWNER, '--owner-name', 'Brother Owner', '--admin-email', ADMIN, '--admin-name', 'Martin', '--out', OUT], check=True, capture_output=True)
    for e in (OWNER, ADMIN, STAFF):
        sql(f"insert into auth.users(email) values ('{e}')")
    subprocess.run(['psql', '-h', '/tmp/pg', '-p', '5499', '-U', 'postgres', '-d', 'newstation', '-q', '-v', 'ON_ERROR_STOP=1', '-f', f'{OUT}/03_owners.sql'], check=True, capture_output=True)
    st = sql("select id from stores")
    sql(f"insert into profiles(id,full_name,role,store_id,email) select id,'Sam Staff','employee','{st}',email from auth.users where email='{STAFF}'")
    return st


def site_copy(port):
    """The app as it would be on the station's own website: its address is listed in STOREOPS_SITES."""
    d = '/tmp/newstation_site'
    shutil.rmtree(d, ignore_errors=True); shutil.copytree(f'{REPO}/build/app', d)
    p = f'{d}/index.html'; s = open(p).read()
    entry = f"window.STOREOPS_SITES = {{\n  'station.test': {{url:'http://station.test:{port}', key:'test-key', vapid:'BTestVapidKey', subtitle:'Staff management for Test Station'}},"
    s2 = s.replace('window.STOREOPS_SITES = {', entry, 1)
    assert s2 != s
    open(p, 'w').write(s2)
    return d


def main():
    st = build_db()
    ok('setup files build the database', sql("select count(*) from pg_tables where schemaname='public'") == '91' and sql("select count(*) from pg_policies") == '220')
    ok('only the new station, none of Martin\'s data', sql("select string_agg(name,',') from stores") == 'Test Station' and sql("select count(*) from smoke_products") == '0' and sql("select count(*) from tab_items") == '0')
    ok('two owners: the station owner and Martin', sql("select string_agg(full_name,',' order by full_name) from profiles where role='owner'") == 'Brother Owner,Martin')
    ok('fresh private tokens made in the new database', sql("select count(*) from storeops_settings where key in ('cron_token','email_ingest_token') and length(value)=48") == '2' and sql("select count(*) from vault.decrypted_secrets where name='storeops_push_webhook_secret'") == '1')
    ok('timed jobs point at the new project', 'testref000000000000.supabase.co' in sql("select command from cron.job where jobname='storeops-weekly-summary'"))
    port = 54391
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--host-resolver-rules=MAP station.test 127.0.0.1']); errs = []
        srv = server(site_copy(port), port)
        try:
            ctx = b.new_context(viewport={'width': 1280, 'height': 900})
            ctx.route(lambda u: not u.startswith(f'http://station.test:{port}') and not u.startswith('data:') and not u.startswith('blob:'), lambda r: r.abort())
            ctx.route('**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2*', lambda r: r.fulfill(body=SUPA_JS, content_type='text/javascript'))
            ctx.route('**/unpkg.com/@supabase/supabase-js@2*', lambda r: r.fulfill(body=SUPA_JS, content_type='text/javascript'))
            ctx.route('**/cdn.jsdelivr.net/npm/xlsx*', lambda r: r.fulfill(body=XLSX_JS, content_type='text/javascript'))
            page = ctx.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(f'http://station.test:{port}/index.html'); page.wait_for_selector('#loginForm')
            ok('the station\'s web address uses its own database and name', page.evaluate("window.STOREOPS_SUPABASE_URL") == f'http://station.test:{port}' and page.inner_text('#loginSub') == 'Staff management for Test Station')
            ok('push uses the station\'s own key', page.evaluate("STOREOPS_VAPID_PUBLIC_KEY") == 'BTestVapidKey')
            login(page, OWNER); page.wait_for_timeout(1500)
            opts = page.eval_on_selector_all('#storeSelect option', 'o=>o.map(x=>x.textContent.trim())')
            ok('owner sees only the station', any('Test Station' in o for o in opts) and not any('Kincardine' in o or 'Port Elgin' in o for o in opts), str(opts))
            for pg in ['dashboard', 'schedule', 'payroll', 'invoices', 'alcohol', 'employees', 'calendar', 'hours']:
                page.evaluate(f"go('{pg}')"); page.wait_for_timeout(1200)
            page.evaluate("go('chat')"); page.wait_for_timeout(1500)
            c = page.inner_text('#content')
            ok('chat names the station, not Martin\'s stores', 'Test Station' in c and 'Kincardine' not in c, c[:150])
            page.evaluate("go('notes')"); page.wait_for_timeout(1500)
            page.evaluate("nbStarter()"); page.wait_for_timeout(2500)
            ok('starter notebook uses the station name', sql("select string_agg(s.title,',' order by s.sort) from note_sections s join note_notebooks n on n.id=s.notebook_id where n.title='Stores'") == 'Test Station')
            sql(f"insert into schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) select '{st}',id,current_date,'6am-2pm','06:00','14:00' from profiles where email='{STAFF}'")
            sql(f"insert into chat_messages(channel_id,sender_id,message) select c.id,p.id,'Hello from the owner' from chat_channels c, profiles p where p.email='{OWNER}'")
            ctx.close()
            ctx2 = b.new_context(viewport={'width': 1280, 'height': 900})
            ctx2.route(lambda u: not u.startswith(f'http://station.test:{port}') and not u.startswith('data:') and not u.startswith('blob:'), lambda r: r.abort())
            ctx2.route('**/cdn.jsdelivr.net/npm/@supabase/supabase-js@2*', lambda r: r.fulfill(body=SUPA_JS, content_type='text/javascript'))
            ctx2.route('**/unpkg.com/@supabase/supabase-js@2*', lambda r: r.fulfill(body=SUPA_JS, content_type='text/javascript'))
            ctx2.route('**/cdn.jsdelivr.net/npm/xlsx*', lambda r: r.fulfill(body=XLSX_JS, content_type='text/javascript'))
            page = ctx2.new_page(); page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(f'http://station.test:{port}/index.html'); login(page, STAFF); page.wait_for_timeout(1500)
            page.evaluate("go('schedule')"); page.wait_for_timeout(2500)
            ok('staff log in and see their shift', '6' in page.inner_text('#content') and 'Sam' in page.inner_text('body'))
            page.evaluate("go('chat')"); page.wait_for_timeout(2500)
            ok('staff see the owner\'s chat message', 'Hello from the owner' in page.inner_text('#content'))
            ok('staff cannot see payroll settings or other staff pay', sql("set role authenticated; select set_config('request.jwt.claim.sub',(select id::text from public.profiles where email='sam@station.test'),false); select count(*) from payroll_employees") .splitlines()[-1] == '0')
            ctx2.close()
            ok('no browser errors', not [e for e in errs if not any(x in e for x in ['WebSocket', 'net::', 'status of 4'])], str(errs)[:400])
        finally:
            srv.terminate()
    print(f"{sum(r[1] for r in results)}/{len(results)} passed")


main()
