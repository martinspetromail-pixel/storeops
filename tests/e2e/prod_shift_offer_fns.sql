-- Copied from production (5 Dec 2026) so tests exercise the real shift offer functions.
CREATE OR REPLACE FUNCTION public.request_shift_offer(p_schedule_id uuid, p_to_employee_id uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.respond_shift_offer(p_offer_id uuid, p_accept boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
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
end $function$;
grant execute on function public.request_shift_offer(uuid,uuid,text) to authenticated;
grant execute on function public.respond_shift_offer(uuid,boolean) to authenticated;
-- shift_offers access rules as in production: read only for the owner, team leads and the two people involved; changes go through the functions above.
alter table public.shift_offers enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='shift_offers' and policyname='shift_offers_read') then
  create policy shift_offers_read on public.shift_offers for select to authenticated using (public.is_owner() or from_employee_id = auth.uid() or to_employee_id = auth.uid());
 end if;
 if not exists(select 1 from pg_policies where tablename='shift_offers' and policyname='shift_offers_lead_read') then
  create policy shift_offers_lead_read on public.shift_offers for select to authenticated using (public.storeops_is_lead());
 end if;
end $$;
grant select on public.shift_offers to authenticated;
