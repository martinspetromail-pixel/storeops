-- StoreOps v44zn: staff correct their own start or end time when nobody hands over to them (e.g. the opener came in late,
-- or the closer left early, or someone stayed late). Staff can move their own start or end either way; the owner is
-- notified every time and can Undo it from the schedule page. Same limits as the handover fix (v44ze): today or up to 14 days back, not overnight shifts,
-- not a pay period already sent or a week whose final schedule was uploaded. Logged in schedule_changes (owner can Undo),
-- posted in the store chat, the owner is notified. Additive only.
begin;

create or replace function public.storeops_adjust_own_shift(p_shift uuid, p_field text, p_time time, p_reason text default 'late', p_note text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare a public.schedules%rowtype; me uuid:=auth.uid(); boss boolean; today date:=(now() at time zone 'America/Toronto')::date;
 batch uuid:=gen_random_uuid(); old_t time; reason text:=coalesce(nullif(p_reason,''),'late'); who text; whose text; channel uuid; msg text;
begin
 if me is null then raise exception 'Sign in first'; end if;
 if p_field not in ('start_time','end_time') then raise exception 'Pick the start or the end time'; end if;
 if reason not in ('late','early','other') then raise exception 'Unknown reason'; end if;
 select * into a from public.schedules where id=p_shift for update;
 if a.id is null then raise exception 'Shift not found'; end if;
 boss:=public.is_owner() or public.storeops_is_lead();
 if not boss then
  if a.employee_id<>me then raise exception 'You can only change your own shift'; end if;
  if not exists(select 1 from public.profiles where id=me and active and store_id=a.store_id) then raise exception 'Only staff at this store can change its shifts'; end if;
 end if;
 if a.work_date>today then raise exception 'You can only change today''s or past shifts'; end if;
 if a.work_date<today-14 and not boss then raise exception 'That''s more than 2 weeks ago — ask the owner'; end if;
 if a.end_time<=a.start_time then raise exception 'Overnight shifts can''t be changed here — ask the owner'; end if;
 if exists(select 1 from public.payroll_periods p where p.submitted_at is not null and a.work_date between p.period_start and p.period_start+13) then
  raise exception 'Payroll for that day was already sent — ask the owner'; end if;
 if exists(select 1 from public.payroll_final_weeks w where w.store_id=a.store_id and a.work_date between w.week_start and w.week_start+6) then
  raise exception 'That week''s final schedule was already uploaded for payroll — ask the owner'; end if;
 if p_time is null then raise exception 'Enter the actual time'; end if;
 old_t:=case when p_field='start_time' then a.start_time else a.end_time end;
 if p_time=old_t then raise exception 'That''s the time already on the schedule'; end if;
 if p_field='start_time' and p_time>=a.end_time-interval '30 minutes' then raise exception 'That start time doesn''t fit this shift'; end if;
 if p_field='end_time' and p_time<=a.start_time+interval '30 minutes' then raise exception 'That end time doesn''t fit this shift'; end if;
 if abs(extract(epoch from (p_time-old_t)))>4*3600 and not boss then raise exception 'Changes of more than 4 hours need the owner'; end if;
 insert into public.schedule_changes(batch_id,store_id,schedule_id,employee_id,work_date,field,old_value,new_value,reason,note,changed_by)
  values(batch,a.store_id,a.id,a.employee_id,a.work_date,p_field,old_t,p_time,reason,nullif(trim(p_note),''),me);
 if p_field='start_time' then update public.schedules set start_time=p_time where id=a.id;
 else update public.schedules set end_time=p_time where id=a.id; end if;
 select full_name into who from public.profiles where id=me;
 select full_name into whose from public.profiles where id=a.employee_id;
 msg:=coalesce(whose,'Staff')||case when p_field='start_time' then ' started at ' else ' finished at ' end||to_char(p_time,'FMHH12:MI am')
  ||' on '||to_char(a.work_date,'Mon FMDD')||' (schedule said '||to_char(old_t,'FMHH12:MI am')||')'
  ||coalesce(' — '||nullif(trim(p_note),''),'')||'. Changed by '||coalesce(who,'staff')||'.';
 select id into channel from public.chat_channels where store_id=a.store_id order by id limit 1;
 if channel is not null then insert into public.chat_messages(channel_id,sender_id,message) values(channel,me,'⏱ '||msg); end if;
 insert into public.notifications(store_id,employee_id,title,body,notification_type)
  select a.store_id,p.id,'Shift time changed',msg,'schedule_change' from public.profiles p
  where p.active is not false and p.id<>me and (p.id=a.employee_id or p.role='owner');
 return batch;
end $$;
revoke execute on function public.storeops_adjust_own_shift(uuid,text,time,text,text) from public, anon;
grant execute on function public.storeops_adjust_own_shift(uuid,text,time,text,text) to authenticated;

commit;
