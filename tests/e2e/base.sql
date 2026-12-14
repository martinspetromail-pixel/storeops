do $$ begin create role anon nologin; exception when others then null; end $$; do $$ begin create role authenticated nologin; exception when others then null; end $$;
create schema auth; create schema storage;
grant usage on schema public, auth, storage to anon, authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub'))::uuid $$;
grant execute on function auth.uid() to authenticated, anon;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text, unique(bucket_id,name));
alter table storage.objects enable row level security;
grant select,insert,delete on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name,'/') $$;
\i prod_tables.sql
create function public.is_owner() returns boolean language sql stable security definer set search_path=public as $$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner' and active); $$;
create function public.my_store_id() returns uuid language sql stable security definer set search_path=public as $$ select store_id from public.profiles where id = auth.uid() and active limit 1; $$;
grant select,insert,update,delete on all tables in schema public to authenticated;
insert into public.stores(id,name) values ('da554270-3212-4283-be5a-ea7b8ef0c577','Port Elgin'),('c1cfa576-5087-4a37-ac64-45384cba9a6a','Kincardine');
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c');
insert into public.profiles(id,full_name,role,store_id,email) values
 ('00000000-0000-0000-0000-00000000000a','Store Owner','owner',null,'owner@test'),
 ('00000000-0000-0000-0000-00000000000b','Pat PE','employee','da554270-3212-4283-be5a-ea7b8ef0c577','pe@test'),
 ('00000000-0000-0000-0000-00000000000c','Kim KC','employee','c1cfa576-5087-4a37-ac64-45384cba9a6a','kc@test');
insert into public.chat_channels(name,store_id) values ('All Stores',null),('Port Elgin','da554270-3212-4283-be5a-ea7b8ef0c577'),('Kincardine','c1cfa576-5087-4a37-ac64-45384cba9a6a');
insert into public.tasks(store_id,name,shift_name) values ('c1cfa576-5087-4a37-ac64-45384cba9a6a','Clean washroom','Morning'),('da554270-3212-4283-be5a-ea7b8ef0c577','Face cooler','Afternoon');
insert into public.schedules(store_id,employee_id,work_date,shift_name,start_time,end_time) values ('c1cfa576-5087-4a37-ac64-45384cba9a6a','00000000-0000-0000-0000-00000000000c',current_date,'6am-2pm','06:00','14:00');
create unique index if not exists schedules_employee_date_time_uq on public.schedules(employee_id, work_date, start_time, end_time);  -- same as production (schedule upload upserts on it)
