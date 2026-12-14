-- StoreOps v24: rewards fix
-- Run after the existing StoreOps migrations.

create table if not exists public.employee_rewards (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  reward_date date not null default current_date,
  title text not null,
  description text,
  points integer not null default 0,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.employee_rewards enable row level security;

drop policy if exists employee_rewards_select on public.employee_rewards;
create policy employee_rewards_select on public.employee_rewards
for select to authenticated
using (public.is_owner() or employee_id=auth.uid());

drop policy if exists employee_rewards_insert on public.employee_rewards;
create policy employee_rewards_insert on public.employee_rewards
for insert to authenticated
with check (public.is_owner() and created_by=auth.uid());

create or replace function public.owner_give_reward(
  p_employee_id uuid,
  p_title text,
  p_description text default null,
  p_points integer default 0,
  p_reward_date date default current_date
)
returns public.employee_rewards
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.employee_rewards;
  s uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not public.is_owner() then raise exception 'Only the owner can give rewards'; end if;

  select store_id into s
  from public.profiles
  where id=p_employee_id and role='employee' and active=true;

  if s is null then raise exception 'Employee not found or inactive'; end if;
  if nullif(trim(coalesce(p_title,'')),'') is null then raise exception 'Reward title is required'; end if;

  insert into public.employee_rewards(
    store_id, employee_id, reward_date, title, description, points, created_by
  ) values (
    s, p_employee_id, coalesce(p_reward_date,current_date), trim(p_title),
    nullif(trim(coalesce(p_description,'')),''), greatest(coalesce(p_points,0),0), auth.uid()
  ) returning * into r;

  -- Notification is optional: a reward should still save if notification delivery is unavailable.
  begin
    insert into public.notifications(store_id,employee_id,title,body,notification_type)
    values(
      s,p_employee_id,'You received a reward',
      trim(p_title)||case when coalesce(p_points,0)>0 then ' • +'||p_points||' points' else '' end,
      'reward'
    );
  exception when others then
    null;
  end;

  return r;
end;
$$;

revoke all on function public.owner_give_reward(uuid,text,text,integer,date) from public;
grant execute on function public.owner_give_reward(uuid,text,text,integer,date) to authenticated;
