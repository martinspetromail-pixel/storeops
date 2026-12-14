do $$ begin create role anon nologin; exception when others then null; end $$; do $$ begin create role authenticated nologin; exception when others then null; end $$;
create schema auth; create schema storage;
grant usage on schema public, auth, storage to anon, authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant execute on function auth.uid() to authenticated, anon;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
grant select,insert on storage.objects to authenticated;
create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name,'/') $$;
create table public.stores(id uuid primary key,name text,timezone text default 'America/Toronto',created_at timestamptz default now());
create table public.profiles(id uuid primary key,full_name text,role text,store_id uuid,active boolean default true,created_at timestamptz default now(),email text);
grant select on public.stores, public.profiles to authenticated;
insert into public.stores values ('da554270-3212-4283-be5a-ea7b8ef0c577','Port Elgin'),('c1cfa576-5087-4a37-ac64-45384cba9a6a','Kincardine');
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),('00000000-0000-0000-0000-00000000000d');
insert into public.profiles(id,full_name,role,store_id,active) values
 ('00000000-0000-0000-0000-00000000000a','Owner','owner',null,true),
 ('00000000-0000-0000-0000-00000000000b','PE staff','employee','da554270-3212-4283-be5a-ea7b8ef0c577',true),
 ('00000000-0000-0000-0000-00000000000c','KC staff','employee','c1cfa576-5087-4a37-ac64-45384cba9a6a',true),
 ('00000000-0000-0000-0000-00000000000d','Inactive','employee','c1cfa576-5087-4a37-ac64-45384cba9a6a',false);
