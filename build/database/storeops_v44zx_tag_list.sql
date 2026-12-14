-- StoreOps v44zx (app v63): Shelf tag list. Staff scan or search items that need a new shelf tag; the owner or a
-- team lead downloads the UPCs as a text file (one per line) for the tag printer, then clears the list.
-- Owner asked 14 Dec 2026. Additive only.
-- Staff add to and see their own store's list and can take off a line they added by mistake.
-- The owner and team leads see both stores, take off any line and mark the list printed (cleared).
begin;

create table if not exists public.tag_requests(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 upc text not null check (upc ~ '^[0-9]{4,14}$'),
 name text,
 added_by uuid default auth.uid(),
 added_name text,
 created_at timestamptz not null default now(),
 printed_at timestamptz,
 printed_by uuid);
create index if not exists tag_requests_store_open on public.tag_requests(store_id) where printed_at is null;

alter table public.tag_requests enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='tag_requests' and policyname='tag_requests_read') then
  create policy tag_requests_read on public.tag_requests for select to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()));
 end if;
 if not exists(select 1 from pg_policies where tablename='tag_requests' and policyname='tag_requests_insert') then
  create policy tag_requests_insert on public.tag_requests for insert to authenticated
   with check (printed_at is null and added_by=(select auth.uid())
    and ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id())));
 end if;
 if not exists(select 1 from pg_policies where tablename='tag_requests' and policyname='tag_requests_update') then
  create policy tag_requests_update on public.tag_requests for update to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()))
   with check ((select public.is_owner()) or (select public.storeops_is_lead()));
 end if;
 if not exists(select 1 from pg_policies where tablename='tag_requests' and policyname='tag_requests_delete') then
  create policy tag_requests_delete on public.tag_requests for delete to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or (printed_at is null and added_by=(select auth.uid())));
 end if;
end $$;
grant select, insert, update, delete on public.tag_requests to authenticated;

commit;
select 'v44zx installed' as status;
