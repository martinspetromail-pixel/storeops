-- StoreOps v69 follow-up: past weeks brought in from the owner's workbook are marked 'excel' and are not printed.
-- (The first v44zz_fuel_shrink was applied before this column was added.) Additive only.
begin;
alter table public.fuel_shrink_uploads add column if not exists source text not null default 'photo';
do $$ begin
 if not exists(select 1 from pg_constraint where conname='fuel_shrink_uploads_source_check') then
  alter table public.fuel_shrink_uploads add constraint fuel_shrink_uploads_source_check check (source in ('photo','excel'));
 end if;
end $$;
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
   new.uploaded_by := old.uploaded_by; new.uploaded_name := old.uploaded_name; new.created_at := old.created_at; new.source := old.source;
   if new.printed_at is not null and old.printed_at is null then new.printed_at := now(); new.printed_by := auth.uid(); end if;
  end if;
 end if;
 return new;
end $$;
revoke execute on function public.storeops_fuel_shrink_guard() from public, anon, authenticated;
commit;
select 'v44zz fuel shrink source installed' as status;
