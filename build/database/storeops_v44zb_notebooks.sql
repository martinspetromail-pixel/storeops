-- StoreOps v44zb: Notebooks (OneNote-style) for the owner. Additive only.
-- notebooks > sections > pages; page templates (pages with no section); attachments; a private storage bucket for photos and files.
-- Private to the owner who wrote them, like the planner: team leads and staff cannot read or write any of it.
begin;

create table if not exists public.note_notebooks(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 title text not null check (length(trim(title))>0),
 area text not null default 'work' check (area in ('work','personal')),
 color text not null default '#2563eb',
 icon text,
 sort integer not null default 0,
 created_at timestamptz not null default now());

create table if not exists public.note_sections(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 notebook_id uuid not null references public.note_notebooks(id) on delete cascade,
 title text not null check (length(trim(title))>0),
 sort integer not null default 0,
 created_at timestamptz not null default now());

create table if not exists public.note_pages(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 section_id uuid references public.note_sections(id) on delete cascade,   -- null for a template
 title text not null default '',
 body_html text not null default '',
 body_text text not null default '',
 goal_id uuid references public.planner_goals(id) on delete set null,
 favourite boolean not null default false,
 is_template boolean not null default false,
 sort integer not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());

create table if not exists public.note_attachments(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 page_id uuid not null references public.note_pages(id) on delete cascade,
 path text not null,
 name text not null,
 mime text,
 size bigint,
 created_at timestamptz not null default now());

create index if not exists note_sections_nb on public.note_sections(notebook_id);
create index if not exists note_pages_section on public.note_pages(section_id);
create index if not exists note_pages_goal on public.note_pages(goal_id);
create index if not exists note_attachments_page on public.note_attachments(page_id);

do $$ declare t text; begin
 foreach t in array array['note_notebooks','note_sections','note_pages','note_attachments'] loop
  execute format('alter table public.%I enable row level security', t);
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_own') then
   execute format('create policy %I on public.%I for all to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner())) with check (owner_id = (select auth.uid()) and (select public.is_owner()))', t||'_own', t);
  end if;
  execute format('grant select, insert, update, delete on public.%I to authenticated', t);
 end loop;
end $$;

-- Private bucket: photos and attached files, stored under <owner id>/...
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
 values ('storeops-notes','storeops-notes',false,26214400,null)
 on conflict (id) do nothing;
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='notes_owner_all') then
  create policy notes_owner_all on storage.objects for all to authenticated
   using (bucket_id='storeops-notes' and public.is_owner() and (storage.foldername(name))[1] = auth.uid()::text)
   with check (bucket_id='storeops-notes' and public.is_owner() and (storage.foldername(name))[1] = auth.uid()::text);
 end if;
end $$;

commit;
select 'v44zb installed' as status;
