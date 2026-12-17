-- StoreOps v63 (migration v44zx): daily Bulloch Sales Mix PDFs sent by the Pricebook collector on the work PC.
-- Additive only. The collector authenticates with a revocable device key (only its SHA-256 is stored here).
-- Edge function `salesmix-upload` (service role) calls the storeops_salesmix_* device functions below; the owner
-- app imports waiting reports automatically when the owner opens StoreOps (no review step) and logs missing days.
-- The edge function only stores files; the import itself runs in the owner's app.
begin;

-- ---------- Store business unit numbers (Canadian Tire / Bulloch "Business Unit") ----------
alter table public.stores add column if not exists business_unit text;
create unique index if not exists stores_business_unit_key on public.stores(business_unit) where business_unit is not null;
update public.stores set business_unit='1053' where business_unit is null and lower(regexp_replace(name,'[^A-Za-z]','','g'))='kincardine'
 and not exists (select 1 from public.stores where business_unit='1053');
update public.stores set business_unit='1083' where business_unit is null and lower(regexp_replace(name,'[^A-Za-z]','','g'))='portelgin'
 and not exists (select 1 from public.stores where business_unit='1083');

-- ---------- Collector devices ----------
create table if not exists public.salesmix_devices (
 id uuid primary key default gen_random_uuid(),
 name text not null check (length(trim(name)) between 1 and 60),
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 revoked_at timestamptz,
 last_seen_at timestamptz,
 last_error text,
 last_error_at timestamptz
);
alter table public.salesmix_devices enable row level security;
drop policy if exists salesmix_devices_owner on public.salesmix_devices;
create policy salesmix_devices_owner on public.salesmix_devices for select to authenticated using (public.is_owner());
revoke all on public.salesmix_devices from anon;
revoke insert, update, delete on public.salesmix_devices from authenticated;
grant select on public.salesmix_devices to authenticated;

-- ---------- Received reports ----------
-- One "main" row per store + report type + business date (review_of is null). Another file for the same day with a
-- different hash is kept as a review row (review_of = the main row) and never replaces or adds to the first by itself.
create table if not exists public.sales_reports (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 business_unit text not null,
 report_type text not null default 'sales_mix' check (report_type in ('sales_mix')),
 business_date date not null,
 sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
 size_bytes integer not null check (size_bytes > 0),
 file_path text not null,
 file_name text not null,
 device_id uuid references public.salesmix_devices(id),
 source text not null default 'collector',
 status text not null default 'stored' check (status in ('stored','review','imported','ignored')),
 review_of uuid references public.sales_reports(id),
 received_at timestamptz not null default now(),
 last_received_at timestamptz not null default now(),
 receive_count integer not null default 1,
 import_id uuid references public.alcohol_imports(id),
 imported_at timestamptz,
 check_error text,
 import_note text,
 unique (store_id, report_type, business_date, sha256)
);
create unique index if not exists sales_reports_main_key on public.sales_reports(store_id, report_type, business_date) where review_of is null;
create index if not exists sales_reports_date_idx on public.sales_reports(business_date desc);
alter table public.sales_reports enable row level security;
drop policy if exists sales_reports_owner on public.sales_reports;
create policy sales_reports_owner on public.sales_reports for select to authenticated using (public.is_owner());
revoke all on public.sales_reports from anon;
revoke insert, update, delete on public.sales_reports from authenticated;
grant select on public.sales_reports to authenticated;

-- ---------- Private storage: <store_id>/<business_date>/<sha256>.pdf (owner reads; only the edge function writes) ----------
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('storeops-salesmix','storeops-salesmix',false,10485760,array['application/pdf'])
on conflict (id) do nothing;
drop policy if exists storeops_salesmix_owner_read on storage.objects;
create policy storeops_salesmix_owner_read on storage.objects for select to authenticated
 using (bucket_id='storeops-salesmix' and public.is_owner());

-- ---------- Device functions (service role only; called by the salesmix-upload edge function) ----------
create or replace function public.storeops_salesmix_device_of(p_token_hash text) returns public.salesmix_devices
language sql stable security definer set search_path=public,pg_temp as $$
 select * from public.salesmix_devices where token_hash=p_token_hash and revoked_at is null limit 1 $$;

-- ping: who am I and which stores can I send for
create or replace function public.storeops_salesmix_ping(p_token_hash text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.salesmix_devices;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 update public.salesmix_devices set last_seen_at=now() where id=d.id;
 return jsonb_build_object('status','ok','device',d.name,'stores',
  coalesce((select jsonb_agg(jsonb_build_object('business_unit',business_unit,'name',name) order by business_unit) from public.stores where business_unit is not null),'[]'::jsonb));
end $$;

-- claim: decide what to do with an upload before the file is stored. Never inserts.
create or replace function public.storeops_salesmix_claim(p_token_hash text, p_business_unit text, p_report_type text, p_business_date date, p_sha256 text, p_size integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.salesmix_devices; s record; m record; same record; v_recent integer;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 update public.salesmix_devices set last_seen_at=now() where id=d.id;
 if p_report_type is distinct from 'sales_mix' then return jsonb_build_object('status','invalid','error','Unknown report type'); end if;
 if p_sha256 !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid','error','Bad sha256'); end if;
 if p_business_date is null or p_business_date > (now() at time zone 'America/Toronto')::date - 1 or p_business_date < date '2024-01-01' then
  return jsonb_build_object('status','invalid','error','Business date must be yesterday or earlier'); end if;
 select id,name into s from public.stores where business_unit=p_business_unit;
 if s.id is null then return jsonb_build_object('status','unknown_store','error','Business unit '||coalesce(p_business_unit,'?')||' is not set up in StoreOps'); end if;
 select * into same from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and sha256=p_sha256;
 if same.id is not null then
  update public.sales_reports set last_received_at=now(), receive_count=receive_count+1 where id=same.id;
  return jsonb_build_object('status',case when same.review_of is null then 'duplicate' else 'review' end,'report_id',same.id,'original_report_id',same.review_of,
   'store',s.name,'business_unit',p_business_unit,'business_date',p_business_date,'sha256',p_sha256);
 end if;
 select count(*) into v_recent from public.sales_reports where device_id=d.id and received_at > now()-interval '1 day';
 if v_recent >= 40 then return jsonb_build_object('status','rate_limited','error','Too many new reports from this device today'); end if;
 select id into m from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and review_of is null;
 return jsonb_build_object('status',case when m.id is null then 'new' else 'conflict' end,'original_report_id',m.id,'store_id',s.id,'store',s.name,
  'path',s.id::text||'/'||p_business_date::text||'/'||p_sha256||'.pdf');
end $$;

-- record: after the file is stored. Returns the durable receipt. Safe to repeat (same hash = same receipt).
create or replace function public.storeops_salesmix_record(p_token_hash text, p_business_unit text, p_report_type text, p_business_date date, p_sha256 text, p_size integer, p_path text, p_file_name text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.salesmix_devices; s record; m record; same record; v_id uuid; v_status text;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 select id,name into s from public.stores where business_unit=p_business_unit;
 if s.id is null then return jsonb_build_object('status','unknown_store'); end if;
 if p_path is distinct from s.id::text||'/'||p_business_date::text||'/'||p_sha256||'.pdf' then return jsonb_build_object('status','invalid','error','Bad storage path'); end if;
 for attempt in 1..3 loop
  select * into same from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and sha256=p_sha256;
  if same.id is not null then
   return jsonb_build_object('status',case when same.review_of is null then 'duplicate' else 'review' end,'report_id',same.id,'original_report_id',same.review_of,
    'store',s.name,'business_unit',p_business_unit,'business_date',p_business_date,'sha256',p_sha256);
  end if;
  select id into m from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and review_of is null;
  v_status := case when m.id is null then 'stored' else 'review' end;
  begin
   insert into public.sales_reports(store_id,business_unit,report_type,business_date,sha256,size_bytes,file_path,file_name,device_id,status,review_of)
   values (s.id,p_business_unit,p_report_type,p_business_date,p_sha256,p_size,p_path,left(coalesce(nullif(trim(p_file_name),''),'sales_mix.pdf'),150),d.id,v_status,m.id)
   returning id into v_id;
   if v_status='review' then
    insert into public.notifications(store_id,employee_id,title,body,notification_type)
    select s.id,id,'Sales report needs a look',s.name||' sent a second, different Sales Mix for '||to_char(p_business_date,'Mon DD')||'. The first one was kept.','salesmix'
    from public.profiles where role='owner' and active;
   end if;
   return jsonb_build_object('status',v_status,'report_id',v_id,'original_report_id',m.id,'store',s.name,'business_unit',p_business_unit,'business_date',p_business_date,'sha256',p_sha256);
  exception when unique_violation then null;  -- another upload of the same day landed at the same moment: look again
  end;
 end loop;
 raise exception 'Could not record the report, try again';
end $$;

-- receipts: what the server already has (for the collector to reconcile before sending)
create or replace function public.storeops_salesmix_receipts(p_token_hash text, p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare d public.salesmix_devices;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 if p_to - p_from > 400 then return jsonb_build_object('status','invalid','error','Range too long'); end if;
 return jsonb_build_object('status','ok','receipts',coalesce((select jsonb_agg(jsonb_build_object('business_unit',business_unit,'report_type',report_type,
   'business_date',business_date,'sha256',sha256,'report_id',id,'status',case when review_of is null then 'stored' else 'review' end) order by business_date,business_unit)
  from public.sales_reports where business_date between p_from and p_to),'[]'::jsonb));
end $$;

create or replace function public.storeops_salesmix_note_error(p_token_hash text, p_error text) returns void
language sql security definer set search_path=public,pg_temp as $$
 update public.salesmix_devices set last_error=left(p_error,300), last_error_at=now() where token_hash=p_token_hash and revoked_at is null $$;

revoke execute on function public.storeops_salesmix_device_of(text), public.storeops_salesmix_ping(text),
 public.storeops_salesmix_claim(text,text,text,date,text,integer), public.storeops_salesmix_record(text,text,text,date,text,integer,text,text),
 public.storeops_salesmix_receipts(text,date,date), public.storeops_salesmix_note_error(text,text) from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname='service_role') then
 execute 'grant execute on function public.storeops_salesmix_ping(text), public.storeops_salesmix_claim(text,text,text,date,text,integer),
  public.storeops_salesmix_record(text,text,text,date,text,integer,text,text), public.storeops_salesmix_receipts(text,date,date),
  public.storeops_salesmix_note_error(text,text) to service_role';
end if; end $$;

-- ---------- Owner functions (in the app) ----------
-- New device key: shown once to the owner, only its hash is kept.
create or replace function public.storeops_salesmix_add_device(p_name text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_token text; v_id uuid;
begin
 if not public.is_owner() then raise exception 'Only the owner can add a sales report sender'; end if;
 v_token := 'smx_'||replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.salesmix_devices(name,token_hash,created_by) values (left(coalesce(nullif(trim(p_name),''),'Work PC'),60),encode(sha256(convert_to(v_token,'UTF8')),'hex'),auth.uid())
 returning id into v_id;
 return jsonb_build_object('id',v_id,'token',v_token);
end $$;

create or replace function public.storeops_salesmix_revoke_device(p_id uuid) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'Only the owner can turn off a sales report sender'; end if;
 update public.salesmix_devices set revoked_at=now() where id=p_id and revoked_at is null;
end $$;

-- Mark reports imported once the same file (same hash, same store) was imported on the Alcohol page.
create or replace function public.storeops_salesmix_sync_imported() returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare n integer;
begin
 if not public.is_owner() then return 0; end if;
 update public.sales_reports r set status='imported', import_id=i.id, imported_at=i.created_at, check_error=null
 from public.alcohol_imports i where i.store_id=r.store_id and i.file_sha256=r.sha256 and i.kind='sales_mix' and r.status in ('stored','review') and r.review_of is null;
 get diagnostics n = row_count;
 return n;
end $$;

-- A report the owner opened but whose contents don't match what the collector said (other store or date): keep the note.
create or replace function public.storeops_salesmix_set_check(p_id uuid, p_error text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 update public.sales_reports set check_error=nullif(left(p_error,300),'') where id=p_id;
end $$;

-- What the automatic import did (products taken off stock, best guesses, items not matched, Ordering).
-- p_done: nothing to take off stock (no beer/wine/liquor matched that day) but the day is handled.
create or replace function public.storeops_salesmix_set_note(p_id uuid, p_note text, p_done boolean default false) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 update public.sales_reports set import_note=left(p_note,4000) where id=p_id;
 if p_done then update public.sales_reports set status='imported', imported_at=now(), check_error=null where id=p_id and status='stored' and review_of is null; end if;
end $$;

-- Second copy for the same day: ignore it, or use it instead of the first (only while the first isn't imported).
create or replace function public.storeops_salesmix_resolve(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare r public.sales_reports; o public.sales_reports;
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 select * into r from public.sales_reports where id=p_id;
 if r.id is null then raise exception 'Report not found'; end if;
 if p_action='ignore' then
  if r.status='imported' then raise exception 'This report is already imported'; end if;
  update public.sales_reports set status='ignored' where id=p_id;
 elsif p_action='use_instead' then
  if r.review_of is null then raise exception 'This is already the main report for that day'; end if;
  select * into o from public.sales_reports where id=r.review_of;
  if o.status='imported' then raise exception 'The first report for that day is already imported, so it stays'; end if;
  update public.sales_reports set review_of=r.id, status='ignored' where id=o.id;
  update public.sales_reports set review_of=null, status='stored' where id=r.id;
  update public.sales_reports set review_of=r.id where review_of=o.id and id<>r.id;
 else raise exception 'Unknown action'; end if;
end $$;

revoke execute on function public.storeops_salesmix_add_device(text), public.storeops_salesmix_revoke_device(uuid), public.storeops_salesmix_sync_imported(),
 public.storeops_salesmix_set_check(uuid,text), public.storeops_salesmix_set_note(uuid,text,boolean), public.storeops_salesmix_resolve(uuid,text) from public, anon;
grant execute on function public.storeops_salesmix_add_device(text), public.storeops_salesmix_revoke_device(uuid), public.storeops_salesmix_sync_imported(),
 public.storeops_salesmix_set_check(uuid,text), public.storeops_salesmix_set_note(uuid,text,boolean), public.storeops_salesmix_resolve(uuid,text) to authenticated;

commit;
