-- StoreOps v44ze: staff fix handover times when someone comes in late (or leaves early), like editing the printed schedule.
-- One step moves the earlier shift's end and the next shift's start to the same new time. It applies right away
-- (owner's choice), is logged in schedule_changes, posted in the store chat, and the other person and the owner are notified.
-- The owner or a team lead can undo it. Payroll uses the live schedule, so the hours change with it.
-- Limits: either of the two people (or the owner / a team lead) can do it; same store and day; up to 14 days back, not future days;
-- not for a pay period already marked sent or a week whose final schedule was uploaded for payroll. Additive only.
begin;

create table if not exists public.schedule_changes(
 id uuid primary key default gen_random_uuid(),
 batch_id uuid not null,
 store_id uuid not null references public.stores(id),
 schedule_id uuid references public.schedules(id) on delete set null,
 employee_id uuid references public.profiles(id) on delete set null,
 work_date date not null,
 field text not null check (field in ('start_time','end_time')),
 old_value time not null,
 new_value time not null,
 reason text not null default 'late' check (reason in ('late','early','other')),
 note text,
 changed_by uuid not null default auth.uid() references public.profiles(id),
 created_at timestamptz not null default now(),
 undone_at timestamptz,
 undone_by uuid references public.profiles(id));
create index if not exists schedule_changes_store_when on public.schedule_changes(store_id, created_at desc);
create index if not exists schedule_changes_batch on public.schedule_changes(batch_id);
alter table public.schedule_changes enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='schedule_changes' and policyname='schedule_changes_read') then
  create policy schedule_changes_read on public.schedule_changes for select to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id = (select public.my_store_id()));
 end if;
end $$;
grant select on public.schedule_changes to authenticated;

create or replace function public.storeops_adjust_handover(p_shift uuid, p_other uuid, p_time time, p_reason text default 'late', p_note text default null)
returns uuid language plpgsql security definer set search_path=public as $$
declare a public.schedules%rowtype; b public.schedules%rowtype; first public.schedules%rowtype; second public.schedules%rowtype;
 me uuid:=auth.uid(); boss boolean; today date:=(now() at time zone 'America/Toronto')::date; batch uuid:=gen_random_uuid();
 who text; other_name text; first_name text; second_name text; channel uuid; reason text:=coalesce(nullif(p_reason,''),'late'); msg text;
begin
 if me is null then raise exception 'Sign in first'; end if;
 if reason not in ('late','early','other') then raise exception 'Unknown reason'; end if;
 if p_shift = p_other then raise exception 'Pick two different shifts'; end if;
 select * into a from public.schedules where id=p_shift for update;
 select * into b from public.schedules where id=p_other for update;
 if a.id is null or b.id is null then raise exception 'Shift not found'; end if;
 boss:=public.is_owner() or public.storeops_is_lead();
 if not boss then
  if me not in (a.employee_id, b.employee_id) then raise exception 'You can only change a handover that includes your own shift'; end if;
  if not exists(select 1 from public.profiles where id=me and active and store_id=a.store_id) then raise exception 'Only staff at this store can change its shifts'; end if;
 end if;
 if a.store_id<>b.store_id or a.work_date<>b.work_date then raise exception 'Both shifts must be at the same store on the same day'; end if;
 if a.employee_id=b.employee_id then raise exception 'Pick a coworker''s shift'; end if;
 if a.work_date>today then raise exception 'You can only change today''s or past shifts'; end if;
 if a.work_date<today-14 and not boss then raise exception 'That''s more than 2 weeks ago — ask the owner'; end if;
 if a.end_time<=a.start_time or b.end_time<=b.start_time then raise exception 'Overnight shifts can''t be changed here — ask the owner'; end if;
 if exists(select 1 from public.payroll_periods p where p.submitted_at is not null and a.work_date between p.period_start and p.period_start+13) then
  raise exception 'Payroll for that day was already sent — ask the owner'; end if;
 if exists(select 1 from public.payroll_final_weeks w where w.store_id=a.store_id and a.work_date between w.week_start and w.week_start+6) then
  raise exception 'That week''s final schedule was already uploaded for payroll — ask the owner'; end if;
 if a.start_time<=b.start_time then first:=a; second:=b; else first:=b; second:=a; end if;
 if abs(extract(epoch from (second.start_time-first.end_time)))>3600 then raise exception 'These two shifts don''t hand over to each other'; end if;
 if p_time is null or p_time<=first.start_time+interval '30 minutes' or p_time>=second.end_time-interval '30 minutes' then raise exception 'That time doesn''t fit these shifts'; end if;
 if abs(extract(epoch from (p_time-first.end_time)))>4*3600 or abs(extract(epoch from (p_time-second.start_time)))>4*3600 then raise exception 'Changes of more than 4 hours need the owner'; end if;
 if p_time=first.end_time and p_time=second.start_time then raise exception 'That''s the time already on the schedule'; end if;
 insert into public.schedule_changes(batch_id,store_id,schedule_id,employee_id,work_date,field,old_value,new_value,reason,note,changed_by) values
  (batch,first.store_id,first.id,first.employee_id,first.work_date,'end_time',first.end_time,p_time,reason,nullif(trim(p_note),''),me),
  (batch,second.store_id,second.id,second.employee_id,second.work_date,'start_time',second.start_time,p_time,reason,nullif(trim(p_note),''),me);
 update public.schedules set end_time=p_time where id=first.id;
 update public.schedules set start_time=p_time where id=second.id;
 select full_name into who from public.profiles where id=me;
 select full_name into first_name from public.profiles where id=first.employee_id;
 select full_name into second_name from public.profiles where id=second.employee_id;
 msg:=coalesce(first_name,'Staff')||' worked until '||to_char(p_time,'FMHH12:MI am')||' and '||coalesce(second_name,'staff')||' started at '||to_char(p_time,'FMHH12:MI am')||' on '||to_char(first.work_date,'Mon FMDD')
  ||case reason when 'late' then ' ('||coalesce(second_name,'they')||' came in late)' when 'early' then ' (handover moved earlier)' else '' end
  ||coalesce(' — '||nullif(trim(p_note),''),'')||'. Changed by '||coalesce(who,'staff')||'.';
 select id into channel from public.chat_channels where store_id=first.store_id order by id limit 1;
 if channel is not null then insert into public.chat_messages(channel_id,sender_id,message) values(channel,me,'⏱ '||msg); end if;
 insert into public.notifications(store_id,employee_id,title,body,notification_type)
  select first.store_id,p.id,'Shift times changed',msg,'schedule_change' from public.profiles p
  where p.active is not false and p.id<>me and (p.id in (first.employee_id,second.employee_id) or p.role='owner');
 return batch;
end $$;
revoke execute on function public.storeops_adjust_handover(uuid,uuid,time,text,text) from public, anon;
grant execute on function public.storeops_adjust_handover(uuid,uuid,time,text,text) to authenticated;

create or replace function public.storeops_undo_schedule_change(p_batch uuid) returns integer language plpgsql security definer set search_path=public as $$
declare r record; n integer:=0;
begin
 if not (public.is_owner() or public.storeops_is_lead()) then raise exception 'Only the owner or a team lead can undo shift changes'; end if;
 for r in select * from public.schedule_changes where batch_id=p_batch and undone_at is null for update loop
  if r.field='end_time' then update public.schedules set end_time=r.old_value where id=r.schedule_id and end_time=r.new_value;
  else update public.schedules set start_time=r.old_value where id=r.schedule_id and start_time=r.new_value; end if;
  if found then n:=n+1; end if;
 end loop;
 update public.schedule_changes set undone_at=now(),undone_by=auth.uid() where batch_id=p_batch and undone_at is null;
 return n;
end $$;
revoke execute on function public.storeops_undo_schedule_change(uuid) from public, anon;
grant execute on function public.storeops_undo_schedule_change(uuid) to authenticated;

commit;
select 'v44ze installed' as status;
