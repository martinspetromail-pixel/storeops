-- StoreOps v69: Gasoline Shrinkage Control Log. Staff photograph the handwritten weekly sheet; Claude reads the day rows
-- (paperwork-read step 'shrink'); staff check them and save. The work computer prints the updated sheet.
-- Photos go in the existing storeops-paperwork bucket under <store id>/shrink/... Additive only.
begin;

-- One row per store per day: deliveries, sales and shrink in litres for regular, premium and diesel.
create table if not exists public.fuel_shrink_days(
 store_id uuid not null references public.stores(id),
 log_date date not null,
 rul_delivery numeric(10,1), rul_sales numeric(10,1), rul_shrink numeric(10,1),
 pul_delivery numeric(10,1), pul_sales numeric(10,1), pul_shrink numeric(10,1),
 dsl_delivery numeric(10,1), dsl_sales numeric(10,1), dsl_shrink numeric(10,1),
 updated_by uuid default auth.uid(),
 updated_at timestamptz not null default now(),
 primary key(store_id, log_date));

-- One row per photo upload; the work computer prints uploads that have not been printed yet.
create table if not exists public.fuel_shrink_uploads(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 station text,
 photos text[] not null default '{}',
 first_date date,
 last_date date,
 day_count integer not null default 0,
 changed_count integer not null default 0,
 source text not null default 'photo' check (source in ('photo','excel')),   -- 'excel' = past weeks brought in from the owner's workbook (not printed)
 uploaded_by uuid default auth.uid(),
 uploaded_name text,
 created_at timestamptz not null default now(),
 printed_at timestamptz,
 printed_by uuid);
create index if not exists fuel_shrink_uploads_store on public.fuel_shrink_uploads(store_id, created_at desc);

alter table public.fuel_shrink_days enable row level security;
alter table public.fuel_shrink_uploads enable row level security;
do $$ declare t text; begin
 foreach t in array array['fuel_shrink_days','fuel_shrink_uploads'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_read') then
   execute format('create policy %I on public.%I for select to authenticated using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()))',t||'_read',t);
  end if;
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_insert') then
   execute format('create policy %I on public.%I for insert to authenticated with check ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()))',t||'_insert',t);
  end if;
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_update') then
   execute format('create policy %I on public.%I for update to authenticated using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id())) with check ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()))',t||'_update',t);
  end if;
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_delete') then
   execute format('create policy %I on public.%I for delete to authenticated using ((select public.is_owner()))',t||'_delete',t);
  end if;
 end loop;
end $$;
grant select, insert, update, delete on public.fuel_shrink_days, public.fuel_shrink_uploads to authenticated;

-- Keep who/when honest, and don't let a row move to another store or date.
create or replace function public.storeops_fuel_shrink_guard() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_table_name='fuel_shrink_days' then
  if tg_op='UPDATE' and (new.store_id<>old.store_id or new.log_date<>old.log_date) then raise exception 'The store and date of a shrink log day cannot be changed.'; end if;
  new.updated_at := now(); new.updated_by := coalesce(auth.uid(), new.updated_by);
 else
  if tg_op='INSERT' then
   new.uploaded_by := coalesce(auth.uid(), new.uploaded_by); new.created_at := now(); new.printed_by := null;
   new.printed_at := case when new.source='excel' then now() else null end;
   select full_name into new.uploaded_name from public.profiles where id=new.uploaded_by;
  else
   if new.store_id<>old.store_id then raise exception 'The store of a shrink log upload cannot be changed.'; end if;
   new.uploaded_by := old.uploaded_by; new.uploaded_name := old.uploaded_name; new.created_at := old.created_at;
   if new.printed_at is not null and old.printed_at is null then new.printed_at := now(); new.printed_by := auth.uid(); end if;
  end if;
 end if;
 return new;
end $$;
drop trigger if exists fuel_shrink_days_guard on public.fuel_shrink_days;
create trigger fuel_shrink_days_guard before insert or update on public.fuel_shrink_days for each row execute function public.storeops_fuel_shrink_guard();
drop trigger if exists fuel_shrink_uploads_guard on public.fuel_shrink_uploads;
create trigger fuel_shrink_uploads_guard before insert or update on public.fuel_shrink_uploads for each row execute function public.storeops_fuel_shrink_guard();
revoke execute on function public.storeops_fuel_shrink_guard() from public, anon, authenticated;

commit;
select 'v44zz fuel shrink installed' as status;
