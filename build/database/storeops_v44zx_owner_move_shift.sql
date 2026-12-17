-- StoreOps v63: the owner moves a shift to someone else right away (Martin asked 17 Dec 2026:
-- "when I make schedule changes staff shouldn't need to approve it, only between themselves").
-- Staff-to-staff offers still need the coworker to accept (request_shift_offer / respond_shift_offer, unchanged).
-- Additive only: one new function.
create or replace function public.owner_move_shift(p_schedule_id uuid, p_to_employee_id uuid, p_note text default null)
 returns void language plpgsql security definer set search_path to 'public','pg_temp'
as $function$
declare sh public.schedules%rowtype; target public.profiles%rowtype; channel_id uuid; from_name text;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 if not public.is_owner() then raise exception 'Only the owner can move a shift without the staff member accepting'; end if;
 select * into sh from public.schedules where id=p_schedule_id for update;
 if not found then raise exception 'Shift not found'; end if;
 select * into target from public.profiles where id=p_to_employee_id and active=true;
 if not found then raise exception 'Choose an active staff member'; end if;
 if p_to_employee_id=sh.employee_id then return; end if;
 -- move the shift's pending tasks (completed or reported ones stay with whoever did them)
 delete from public.task_assignments a using public.tasks t
  where a.task_id=t.id and a.employee_id=sh.employee_id and a.work_date=sh.work_date
    and a.status='pending' and (t.target_schedule_id=sh.id or (t.target_schedule_id is null and (lower(t.shift_name)='all' or lower(t.shift_name)=lower(sh.shift_name))))
    and exists(select 1 from public.task_assignments b where b.task_id=a.task_id and b.employee_id=p_to_employee_id and b.work_date=a.work_date);
 update public.task_assignments a set employee_id=p_to_employee_id from public.tasks t
  where a.task_id=t.id and a.employee_id=sh.employee_id and a.work_date=sh.work_date
    and a.status='pending' and (t.target_schedule_id=sh.id or (t.target_schedule_id is null and (lower(t.shift_name)='all' or lower(t.shift_name)=lower(sh.shift_name))));
 update public.schedules set employee_id=p_to_employee_id where id=sh.id;
 insert into public.shift_transfers(schedule_id,from_employee_id,to_employee_id,note)
  values(sh.id,sh.employee_id,p_to_employee_id,coalesce(nullif(trim(p_note),''),'Moved by owner'));
 -- any coworker offer still waiting on this shift no longer applies
 update public.shift_offers set status='cancelled',responded_at=now() where schedule_id=sh.id and status='pending';
 select full_name into from_name from public.profiles where id=sh.employee_id;
 select id into channel_id from public.chat_channels where store_id=sh.store_id order by id limit 1;
 -- tell the store chat about upcoming shifts only (fixing past shifts for payroll stays quiet)
 if channel_id is not null and sh.work_date >= (now() at time zone 'America/Toronto')::date then
  insert into public.chat_messages(channel_id,sender_id,message)
  values(channel_id,auth.uid(),'Schedule change: '||coalesce(target.full_name,'a coworker')||' now has the '||sh.shift_name||' shift on '||sh.work_date
   ||' ('||left(sh.start_time::text,5)||'–'||left(sh.end_time::text,5)||')'||coalesce(', instead of '||from_name,'')||'.');
 end if;
end $function$;
revoke all on function public.owner_move_shift(uuid,uuid,text) from public;
grant execute on function public.owner_move_shift(uuid,uuid,text) to authenticated;
