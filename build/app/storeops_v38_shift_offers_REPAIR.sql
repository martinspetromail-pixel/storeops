-- Run after the previous StoreOps migrations. Existing chat and schedule RLS remains enabled.
create table if not exists public.shift_offers (
 id uuid primary key default gen_random_uuid(),
 schedule_id uuid not null references public.schedules(id) on delete cascade,
 store_id uuid not null references public.stores(id),
 from_employee_id uuid not null references public.profiles(id),
 to_employee_id uuid not null references public.profiles(id),
 note text,
 status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
 created_at timestamptz not null default now(),
 responded_at timestamptz,
 constraint distinct_offer_employees check (from_employee_id <> to_employee_id)
);
create unique index if not exists one_pending_shift_offer on public.shift_offers(schedule_id) where status='pending';
alter table public.shift_offers enable row level security;
-- Keep an existing read policy. Create it only on installations that lack one.
do $storeops_policy$
begin
 if not exists (
  select 1 from pg_policies where schemaname='public' and tablename='shift_offers' and policyname='shift_offers_read'
 ) then
  create policy shift_offers_read on public.shift_offers for select to authenticated
   using (public.is_owner() or from_employee_id=auth.uid() or to_employee_id=auth.uid());
 end if;
end
$storeops_policy$;
alter table public.chat_messages add column if not exists shift_offer_id uuid references public.shift_offers(id) on delete set null;
create index if not exists chat_messages_shift_offer_idx on public.chat_messages(shift_offer_id) where shift_offer_id is not null;

create or replace function public.request_shift_offer(p_schedule_id uuid,p_to_employee_id uuid,p_note text default null)
returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare sh public.schedules%rowtype; target public.profiles%rowtype; offer_id uuid; channel_id uuid; sender_name text; target_name text;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select * into sh from public.schedules where id=p_schedule_id for update;
 if not found then raise exception 'Shift not found'; end if;
 if not public.is_owner() and sh.employee_id<>auth.uid() then raise exception 'You can only offer your own shift'; end if;
 if sh.work_date < (now() at time zone 'America/Toronto')::date then raise exception 'Past shifts cannot be offered'; end if;
 select * into target from public.profiles where id=p_to_employee_id and store_id=sh.store_id and role='employee' and active=true;
 if not found or p_to_employee_id=sh.employee_id then raise exception 'Choose another active staff member at this store'; end if;
 if exists(select 1 from public.shift_offers where schedule_id=sh.id and status='pending') then raise exception 'This shift already has a pending offer'; end if;
 select id into channel_id from public.chat_channels where store_id=sh.store_id order by id limit 1;
 if channel_id is null then raise exception 'Store chat channel is missing'; end if;
 select full_name into sender_name from public.profiles where id=sh.employee_id;
 target_name:=target.full_name;
 insert into public.shift_offers(schedule_id,store_id,from_employee_id,to_employee_id,note)
 values(sh.id,sh.store_id,sh.employee_id,p_to_employee_id,nullif(trim(p_note),'')) returning id into offer_id;
 insert into public.chat_messages(channel_id,sender_id,message,shift_offer_id)
 values(channel_id,auth.uid(),coalesce(sender_name,'A coworker')||' offered '||coalesce(target_name,'a coworker')||' the '||sh.shift_name||' shift on '||sh.work_date||' ('||left(sh.start_time::text,5)||'–'||left(sh.end_time::text,5)||').',offer_id);
 return offer_id;
end $$;

create or replace function public.respond_shift_offer(p_offer_id uuid,p_accept boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare offer public.shift_offers%rowtype; sh public.schedules%rowtype; channel_id uuid; name text;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select * into offer from public.shift_offers where id=p_offer_id for update;
 if not found or offer.status<>'pending' then raise exception 'This offer is no longer pending'; end if;
 if offer.to_employee_id<>auth.uid() then raise exception 'Only the invited employee can respond'; end if;
 select * into sh from public.schedules where id=offer.schedule_id for update;
 if not found or sh.employee_id<>offer.from_employee_id then raise exception 'The shift has changed'; end if;
 if sh.work_date < (now() at time zone 'America/Toronto')::date then raise exception 'This shift has passed'; end if;
 if not exists(select 1 from public.profiles where id=auth.uid() and active=true and store_id=offer.store_id) then raise exception 'Your account is no longer active at this store'; end if;
 if p_accept then
   if exists(select 1 from public.task_assignments a join public.tasks t on t.id=a.task_id where a.employee_id=offer.from_employee_id and a.work_date=sh.work_date and a.status<>'pending' and (t.target_schedule_id=sh.id or (t.target_schedule_id is null and (lower(t.shift_name)='all' or lower(t.shift_name)=lower(sh.shift_name))))) then
     raise exception 'This shift has tasks already completed or reported; ask your manager to review it';
   end if;
   if exists(select 1 from public.schedules s where s.employee_id=auth.uid() and s.work_date=sh.work_date and s.id<>sh.id and s.start_time<sh.end_time and s.end_time>sh.start_time) then
     raise exception 'This shift overlaps one already on your schedule';
   end if;
   update public.schedules set employee_id=auth.uid() where id=sh.id;
   -- Existing assignments for another shift on the same date remain with the original worker.
   delete from public.task_assignments a using public.tasks t
    where a.task_id=t.id and a.employee_id=offer.from_employee_id and a.work_date=sh.work_date
      and a.status='pending' and (t.target_schedule_id=sh.id or (t.target_schedule_id is null and (lower(t.shift_name)='all' or lower(t.shift_name)=lower(sh.shift_name))))
      and exists(select 1 from public.task_assignments b where b.task_id=a.task_id and b.employee_id=auth.uid() and b.work_date=a.work_date);
   update public.task_assignments a set employee_id=auth.uid() from public.tasks t
    where a.task_id=t.id and a.employee_id=offer.from_employee_id and a.work_date=sh.work_date
      and a.status='pending' and (t.target_schedule_id=sh.id or (t.target_schedule_id is null and (lower(t.shift_name)='all' or lower(t.shift_name)=lower(sh.shift_name))));
   insert into public.shift_transfers(schedule_id,from_employee_id,to_employee_id,note)
    values(sh.id,offer.from_employee_id,offer.to_employee_id,offer.note);
 end if;
 update public.shift_offers set status=case when p_accept then 'accepted' else 'declined' end,responded_at=now() where id=offer.id;
 select id into channel_id from public.chat_channels where store_id=offer.store_id order by id limit 1;
 select full_name into name from public.profiles where id=auth.uid();
 if channel_id is not null then
  insert into public.chat_messages(channel_id,sender_id,message,shift_offer_id)
  values(channel_id,auth.uid(),coalesce(name,'A coworker')||case when p_accept then ' accepted the shift offer.' else ' declined the shift offer.' end,offer.id);
 end if;
end $$;
revoke all on function public.request_shift_offer(uuid,uuid,text) from public;
revoke all on function public.respond_shift_offer(uuid,boolean) from public;
grant execute on function public.request_shift_offer(uuid,uuid,text) to authenticated;
grant execute on function public.respond_shift_offer(uuid,boolean) to authenticated;
