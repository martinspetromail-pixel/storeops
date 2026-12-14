-- StoreOps v44zf: Daily Paperwork. Each morning staff photograph the count sheet, the OLG lotto sales report
-- (plus any invoices paid from the till), the POS cash report, and the POS Item Sales screens for cigarettes and lottery.
-- Claude reads the numbers, staff check them, and the app balances smokes, lotto tickets, lotto money, payouts and cash.
-- One record per store per day. Additive only.
begin;

create table if not exists public.daily_paperwork(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 business_date date not null,
 status text not null default 'draft' check (status in ('draft','submitted','reviewed')),
 step integer not null default 1,
 data jsonb not null default '{}'::jsonb,      -- numbers per step (read by Claude, checked by staff)
 photos jsonb not null default '{}'::jsonb,    -- photo paths per step
 results jsonb not null default '[]'::jsonb,   -- balance checks worked out at submit
 issue_count integer not null default 0,
 cash_over_short numeric(10,2),
 staff_note text,
 owner_note text,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 submitted_by uuid,
 submitted_name text,
 submitted_at timestamptz,
 reviewed_by uuid,
 reviewed_at timestamptz,
 unique(store_id, business_date));
create index if not exists daily_paperwork_store_date on public.daily_paperwork(store_id, business_date desc);

alter table public.daily_paperwork enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='daily_paperwork' and policyname='daily_paperwork_read') then
  create policy daily_paperwork_read on public.daily_paperwork for select to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()));
 end if;
 if not exists(select 1 from pg_policies where tablename='daily_paperwork' and policyname='daily_paperwork_insert') then
  create policy daily_paperwork_insert on public.daily_paperwork for insert to authenticated
   with check ((select public.is_owner()) or (select public.storeops_is_lead()) or (store_id=(select public.my_store_id()) and status='draft'));
 end if;
 -- Staff can work on their store's paperwork until it is submitted; after that only the owner or a team lead can change it.
 if not exists(select 1 from pg_policies where tablename='daily_paperwork' and policyname='daily_paperwork_update') then
  create policy daily_paperwork_update on public.daily_paperwork for update to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or (store_id=(select public.my_store_id()) and status='draft'))
   with check ((select public.is_owner()) or (select public.storeops_is_lead()) or (store_id=(select public.my_store_id()) and status in ('draft','submitted')));
 end if;
 if not exists(select 1 from pg_policies where tablename='daily_paperwork' and policyname='daily_paperwork_delete') then
  create policy daily_paperwork_delete on public.daily_paperwork for delete to authenticated using ((select public.is_owner()));
 end if;
end $$;
grant select, insert, update, delete on public.daily_paperwork to authenticated;

-- Staff can't mark their own paperwork reviewed, and can't change the store or date once it exists.
create or replace function public.storeops_paperwork_guard() returns trigger language plpgsql security definer set search_path=public as $$
declare mgr boolean := public.is_owner() or public.storeops_is_lead() or auth.uid() is null;
begin
 new.updated_at := now();
 if tg_op='UPDATE' then
  if new.store_id<>old.store_id or new.business_date<>old.business_date then raise exception 'The store and date of a paperwork day cannot be changed.'; end if;
  if not mgr and new.status='reviewed' then raise exception 'Only the owner or a team lead can mark paperwork reviewed.'; end if;
  if not mgr then new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.owner_note := old.owner_note; end if;
  if new.status='submitted' and old.status='draft' then
   new.submitted_by := coalesce(auth.uid(), new.submitted_by); new.submitted_at := now();
   select full_name into new.submitted_name from public.profiles where id=auth.uid();
  end if;
  if new.status='reviewed' and old.status<>'reviewed' then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
  if new.status<>'reviewed' then new.reviewed_by := null; new.reviewed_at := null; end if;
 else
  if not mgr and new.status<>'draft' then raise exception 'New paperwork starts as a draft.'; end if;
 end if;
 return new;
end $$;
drop trigger if exists daily_paperwork_guard on public.daily_paperwork;
create trigger daily_paperwork_guard before insert or update on public.daily_paperwork for each row execute function public.storeops_paperwork_guard();

-- Tell the owner (and team leads) when a day is submitted: balanced, or how many things need a look.
create or replace function public.storeops_paperwork_notify() returns trigger language plpgsql security definer set search_path=public as $$
declare s text; t text; b text;
begin
 if new.status<>'submitted' or old.status<>'draft' then return new; end if;
 select name into s from public.stores where id=new.store_id;
 t := coalesce(s,'Store')||' paperwork '||to_char(new.business_date,'Mon FMDD')||': '||
      case when new.issue_count=0 then 'all balanced ✓' when new.issue_count=1 then '1 thing to check' else new.issue_count||' things to check' end;
 b := 'Submitted by '||coalesce(new.submitted_name,'staff')||
      coalesce(case when new.cash_over_short is null then null
                    when new.cash_over_short>0 then ' · cash over $'||to_char(new.cash_over_short,'FM999990.00')
                    when new.cash_over_short<0 then ' · cash short $'||to_char(-new.cash_over_short,'FM999990.00')
                    else ' · cash even' end,'')||
      coalesce(' — '||nullif(trim(new.staff_note),''),'');
 insert into public.notifications(store_id, employee_id, title, body, notification_type)
 select new.store_id, p.id, t, b, 'paperwork' from public.profiles p
 where p.active is not false and (p.role='owner' or coalesce(p.team_lead,false)) and p.id is distinct from new.submitted_by;
 return new;
end $$;
drop trigger if exists daily_paperwork_notify on public.daily_paperwork;
create trigger daily_paperwork_notify after update on public.daily_paperwork for each row execute function public.storeops_paperwork_notify();
revoke execute on function public.storeops_paperwork_notify() from public, anon, authenticated;
revoke execute on function public.storeops_paperwork_guard() from public, anon, authenticated;

-- Private bucket for the photos, stored under <store id>/<date>/...
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
 values ('storeops-paperwork','storeops-paperwork',false,10485760,array['image/jpeg','image/png','image/webp','image/heic'])
 on conflict (id) do nothing;
create or replace function public.storeops_paperwork_photo_ok(p_name text) returns boolean language sql stable security definer set search_path=public as $$
 select public.is_owner() or public.storeops_is_lead() or (storage.foldername(p_name))[1] = public.my_store_id()::text $$;
grant execute on function public.storeops_paperwork_photo_ok(text) to authenticated;
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='paperwork_read') then
  create policy paperwork_read on storage.objects for select to authenticated using (bucket_id='storeops-paperwork' and public.storeops_paperwork_photo_ok(name));
 end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='paperwork_insert') then
  create policy paperwork_insert on storage.objects for insert to authenticated with check (bucket_id='storeops-paperwork' and public.storeops_paperwork_photo_ok(name));
 end if;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='paperwork_delete') then
  create policy paperwork_delete on storage.objects for delete to authenticated using (bucket_id='storeops-paperwork' and public.storeops_paperwork_photo_ok(name));
 end if;
end $$;

commit;
select 'v44zf installed' as status;
