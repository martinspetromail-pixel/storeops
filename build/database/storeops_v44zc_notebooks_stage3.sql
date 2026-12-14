-- StoreOps v44zc: Notebooks stage 3. Additive only.
-- PIN lock per notebook (a privacy screen on the owner's own device; the data stays protected by the owner's login and row-level security),
-- links from a page to suppliers and invoices, and read-only sharing of single pages with team leads (pages, their attachments and photos).
begin;

alter table public.note_notebooks add column if not exists pin_hash text;
alter table public.note_notebooks add column if not exists pin_salt text;

create table if not exists public.note_links(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 page_id uuid not null references public.note_pages(id) on delete cascade,
 kind text not null check (kind in ('supplier','invoice')),
 ref text not null,
 label text,
 created_at timestamptz not null default now(),
 unique(page_id, kind, ref));
create index if not exists note_links_ref on public.note_links(kind, ref);

create table if not exists public.note_shares(
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 page_id uuid not null references public.note_pages(id) on delete cascade,
 shared_with uuid not null references public.profiles(id) on delete cascade,
 created_at timestamptz not null default now(),
 unique(page_id, shared_with));
create index if not exists note_shares_with on public.note_shares(shared_with);

do $$ declare t text; begin
 foreach t in array array['note_links','note_shares'] loop
  execute format('alter table public.%I enable row level security', t);
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_own') then
   execute format('create policy %I on public.%I for all to authenticated using (owner_id = (select auth.uid()) and (select public.is_owner())) with check (owner_id = (select auth.uid()) and (select public.is_owner()))', t||'_own', t);
  end if;
  execute format('grant select, insert, update, delete on public.%I to authenticated', t);
 end loop;
end $$;

-- A team lead reads only what is shared with them, and only while they are a team lead.
create or replace function public.storeops_note_shared(p_page uuid) returns boolean language sql stable security definer set search_path=public as $$
 select public.storeops_is_lead() and exists(select 1 from public.note_shares s where s.page_id = p_page and s.shared_with = auth.uid()) $$;
revoke execute on function public.storeops_note_shared(uuid) from public, anon;
grant execute on function public.storeops_note_shared(uuid) to authenticated;

do $$ begin
 if not exists(select 1 from pg_policies where tablename='note_shares' and policyname='note_shares_mine') then
  create policy note_shares_mine on public.note_shares for select to authenticated using (shared_with = (select auth.uid()) and (select public.storeops_is_lead()));
 end if;
 if not exists(select 1 from pg_policies where tablename='note_pages' and policyname='note_pages_shared_read') then
  create policy note_pages_shared_read on public.note_pages for select to authenticated using (public.storeops_note_shared(id));
 end if;
 if not exists(select 1 from pg_policies where tablename='note_attachments' and policyname='note_attachments_shared_read') then
  create policy note_attachments_shared_read on public.note_attachments for select to authenticated using (public.storeops_note_shared(page_id));
 end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='notes_shared_read') then
  create policy notes_shared_read on storage.objects for select to authenticated
   using (bucket_id='storeops-notes' and public.storeops_note_shared(case when (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then ((storage.foldername(name))[2])::uuid end));
 end if;
end $$;

commit;
select 'v44zc installed' as status;
