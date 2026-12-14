-- StoreOps v30: one-time bulk setup of Port Elgin and Kincardine shift tasks.
-- Run as one script in the Supabase SQL Editor after the existing StoreOps migrations.
-- Safe to rerun: matching task rules and assignments are skipped, not overwritten.
-- Shift labels must match imported schedules: Morning and Afternoon.
-- No photos required; all seven days; reminder 30 minutes before shift end.
-- This script creates no new tables or RLS policies.

begin;
do $$
declare
  seed record;
  matched_store_id uuid;
  matched_task_id uuid;
  task_count integer := 0;
  assignment_count integer := 0;
begin
  if (select count(*) from public.stores where lower(trim(name)) = 'port elgin') <> 1 then
    raise exception 'Expected exactly one store named Port Elgin in public.stores';
  end if;
  if (select count(*) from public.stores where lower(trim(name)) = 'kincardine') <> 1 then
    raise exception 'Expected exactly one store named Kincardine in public.stores';
  end if;

  for seed in
    select * from (values
('Port Elgin','Morning','Test all printers and replace paper as needed','Check CRIND and store printers; replace paper where needed.'),
('Port Elgin','Morning','Fill and face outside merchandisers',null),
('Port Elgin','Morning','Fill and face store',null),
('Port Elgin','Morning','Face beverage coolers and check for expired product',null),
('Port Elgin','Morning','Fill gum and chocolate bars, rotate stock',null),
('Port Elgin','Morning','Face potato chip rack',null),
('Port Elgin','Morning','Dust merchandise',null),
('Port Elgin','Morning','Remove all products from counter area and clean countertops',null),
('Port Elgin','Morning','Wipe cigarette covers',null),
('Port Elgin','Morning','Clean coffee machine, slushie machine and countertop',null),
('Port Elgin','Morning','Windex all cooler doors and ice cream freezer',null),
('Port Elgin','Morning','Clean floors as needed',null),
('Port Elgin','Morning','Clean washroom','Empty garbage; fill paper towel; clean toilet, sink and garbage bin; Windex mirror; sweep and mop floor.'),
('Port Elgin','Afternoon','Clean washroom','Empty garbage; fill paper towel; clean toilet, sink and garbage bin; Windex mirror; sweep and mop floor.'),
('Port Elgin','Afternoon','Empty, clean and refill squeegee buckets','Use antifreeze/soap; keep buckets more than half full and top up as needed.'),
('Port Elgin','Afternoon','Empty all garbages more than half full',null),
('Port Elgin','Afternoon','Check and fill paper towels',null),
('Port Elgin','Afternoon','Clean tops, sides and fronts of all pumps',null),
('Port Elgin','Afternoon','Check for tape and tape residue on pump faces','Remove tape and residue as required.'),
('Port Elgin','Afternoon','Pick up debris around lot','Check pavement, flower beds and grass.'),
('Port Elgin','Afternoon','Vacuum mats and mop floor',null),
('Port Elgin','Afternoon','Face cooler and store',null),
('Port Elgin','Afternoon','Windex all cooler doors and ice cream freezer',null),
('Port Elgin','Afternoon','Clean outside merchandisers and garbages','Clean tops, sides and fronts.'),
('Kincardine','Morning','Fill and face outside merchandisers',null),
('Kincardine','Morning','Fill and face store',null),
('Kincardine','Morning','Face beverage coolers and check for expired product',null),
('Kincardine','Morning','Fill gum and chocolate bars, rotate stock',null),
('Kincardine','Morning','Face potato chip rack',null),
('Kincardine','Morning','Dust merchandise',null),
('Kincardine','Morning','Remove all products from counter area and clean countertops',null),
('Kincardine','Morning','Wipe cigarette covers',null),
('Kincardine','Morning','Windex front and cooler doors',null),
('Kincardine','Morning','Clean floors',null),
('Kincardine','Morning','Clean washroom','Empty garbage; fill paper towel; clean toilet, sink and garbage bin; Windex mirror; sweep and mop floor.'),
('Kincardine','Afternoon','Clean washroom','Empty garbage; fill paper towel; clean toilet, sink and garbage bin; Windex mirror; sweep and mop floor.'),
('Kincardine','Afternoon','Empty, clean and refill squeegee buckets','Use antifreeze/soap.'),
('Kincardine','Afternoon','Empty all garbages more than half full',null),
('Kincardine','Afternoon','Check and fill paper towels',null),
('Kincardine','Afternoon','Clean tops, sides and fronts of all pumps',null),
('Kincardine','Afternoon','Check for tape and tape residue on pump faces','Remove tape and residue as required.'),
('Kincardine','Afternoon','Pick up debris around lot','Check pavement, flower beds and grass.'),
('Kincardine','Afternoon','Vacuum mats and mop floor',null),
('Kincardine','Afternoon','Face cooler and store',null),
('Kincardine','Afternoon','Windex front and cooler doors',null),
('Kincardine','Afternoon','Clean outside merchandisers and garbages','Clean tops, sides and fronts.')
    ) as v(store_name, shift_name, name, instruction_description)
  loop
    select id into strict matched_store_id from public.stores
      where lower(trim(name)) = lower(seed.store_name);
    select id into matched_task_id from public.tasks
      where store_id = matched_store_id
        and lower(trim(shift_name)) = lower(seed.shift_name)
        and lower(trim(name)) = lower(seed.name)
      order by id limit 1;
    if matched_task_id is null then
      insert into public.tasks
        (id, store_id, name, shift_name, reminder_minutes, due_time,
         days_of_week, photo_required, instruction_description, active, source)
      values (gen_random_uuid(), matched_store_id, seed.name, seed.shift_name,
              30, null, array[0,1,2,3,4,5,6], false,
              seed.instruction_description, true, 'manual')
      returning id into matched_task_id;
      task_count := task_count + 1;
    end if;

    -- Fill matching upcoming schedules already imported. Future schedule imports
    -- generate assignments through the existing StoreOps flow.
    insert into public.task_assignments (task_id, employee_id, work_date, status)
    select distinct matched_task_id, sh.employee_id, sh.work_date, 'pending'
    from public.schedules sh
    where sh.store_id = matched_store_id
      and lower(trim(sh.shift_name)) = lower(seed.shift_name)
      and sh.work_date >= (now() at time zone 'America/Toronto')::date
      and exists (
        select 1 from public.tasks t where t.id = matched_task_id
          and (t.days_of_week is null or extract(dow from sh.work_date)::integer = any(t.days_of_week))
      )
      and not exists (
        select 1 from public.task_assignments a
        where a.task_id = matched_task_id
          and a.employee_id = sh.employee_id
          and a.work_date = sh.work_date
      );
    get diagnostics assignment_count = row_count;
    raise notice '% / % / %: assigned to % upcoming shift(s)',
      seed.store_name, seed.shift_name, seed.name, assignment_count;
  end loop;
  raise notice 'Created % new task rules. Existing matching rules were kept.', task_count;
end $$;

-- If this query returns rows, the current schedule has other shift labels.
-- Rules labeled Morning/Afternoon will not be assigned to those shifts.
select st.name as store, sh.shift_name as existing_schedule_label,
       count(*) as upcoming_shifts
from public.schedules sh join public.stores st on st.id = sh.store_id
where lower(trim(st.name)) in ('port elgin','kincardine')
  and sh.work_date >= (now() at time zone 'America/Toronto')::date
  and lower(trim(sh.shift_name)) not in ('morning','afternoon')
group by st.name, sh.shift_name
order by st.name, sh.shift_name;
commit;
