-- StoreOps v44u (database): Team Lead role — a staff member who helps run both stores.
-- Additive: new columns, new helper functions, extra policies for team leads (existing policies are unchanged).
-- Widened helpers: storeops_alcohol_staff (leads count/receive at both stores), storeops_invoice_owner (leads with the "invoices" permission).
begin;
alter table public.profiles add column if not exists team_lead boolean not null default false;
alter table public.profiles add column if not exists lead_perms text[] not null default '{payroll}';

-- Only the owner can make someone a team lead or change what they can do.
create or replace function public.storeops_profile_guard() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if public.is_owner() or auth.uid() is null then return new; end if;   -- owner, or server-side admin work
 if tg_op='INSERT' then
  if new.team_lead then raise exception 'Only the owner can make someone a team lead'; end if;
 elsif new.team_lead is distinct from old.team_lead or new.lead_perms is distinct from old.lead_perms then
  raise exception 'Only the owner can change team lead settings';
 end if;
 return new;
end $$;
do $$ begin if not exists(select 1 from pg_trigger where tgname='profiles_lead_guard') then
 create trigger profiles_lead_guard before insert or update on public.profiles for each row execute function public.storeops_profile_guard(); end if; end $$;

create or replace function public.storeops_is_lead() returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles where id=auth.uid() and active and team_lead and role<>'owner') $$;
create or replace function public.storeops_lead_can(p text) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles where id=auth.uid() and active and team_lead and role<>'owner' and p = any(lead_perms)) $$;
grant execute on function public.storeops_is_lead() to authenticated;
grant execute on function public.storeops_lead_can(text) to authenticated;

-- extra policies: team leads work across both stores
do $$ declare t text; begin
 foreach t in array array['schedules','calendar_events','calendar_event_done','store_hours','shift_templates','tasks'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_lead') then
   execute format('create policy %I on public.%I for all to authenticated using (public.storeops_is_lead()) with check (public.storeops_is_lead())', t||'_lead', t); end if;
 end loop;
 foreach t in array array['shift_categories','task_proof','profiles','stores','staff_availability','shift_notes','shift_offers','training_articles','training_signoffs','time_entries','chat_channels'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_lead_read') then
   execute format('create policy %I on public.%I for select to authenticated using (public.storeops_is_lead())', t||'_lead_read', t); end if;
 end loop;
 if not exists(select 1 from pg_policies where tablename='shift_template_tasks' and policyname='shift_template_tasks_lead') then
  create policy shift_template_tasks_lead on public.shift_template_tasks for all to authenticated using (public.storeops_is_lead()) with check (public.storeops_is_lead()); end if;
 if not exists(select 1 from pg_policies where tablename='training_steps' and policyname='training_steps_lead_read') then
  create policy training_steps_lead_read on public.training_steps for select to authenticated using (public.storeops_is_lead()); end if;
 if not exists(select 1 from pg_policies where tablename='task_assignments' and policyname='task_assignments_lead') then
  create policy task_assignments_lead on public.task_assignments for all to authenticated using (public.storeops_is_lead()) with check (public.storeops_is_lead()); end if;
 if not exists(select 1 from pg_policies where tablename='time_off_requests' and policyname='time_off_lead_read') then
  create policy time_off_lead_read on public.time_off_requests for select to authenticated using (public.storeops_is_lead());
  create policy time_off_lead_update on public.time_off_requests for update to authenticated using (public.storeops_is_lead()) with check (public.storeops_is_lead()); end if;
 if not exists(select 1 from pg_policies where tablename='follow_up_issues' and policyname='follow_up_lead_read') then
  create policy follow_up_lead_read on public.follow_up_issues for select to authenticated using (public.storeops_is_lead());
  create policy follow_up_lead_update on public.follow_up_issues for update to authenticated using (public.storeops_is_lead()) with check (public.storeops_is_lead()); end if;
 -- store-wide notifications from both stores (not other people's private ones, e.g. pay stubs)
 if not exists(select 1 from pg_policies where tablename='notifications' and policyname='notifications_lead_read') then
  create policy notifications_lead_read on public.notifications for select to authenticated using (public.storeops_is_lead() and store_id is not null); end if;
 if not exists(select 1 from pg_policies where tablename='notifications' and policyname='notifications_lead_insert') then
  create policy notifications_lead_insert on public.notifications for insert to authenticated with check (public.storeops_is_lead()); end if;
 if not exists(select 1 from pg_policies where tablename='chat_messages' and policyname='chat_messages_lead_read') then
  create policy chat_messages_lead_read on public.chat_messages for select to authenticated using (public.storeops_is_lead());
  create policy chat_messages_lead_insert on public.chat_messages for insert to authenticated with check (public.storeops_is_lead() and sender_id=auth.uid()); end if;
 -- payroll preparation (permission "payroll"); pay rates only with "see_pay"; staff tabs with "tabs"
 foreach t in array array['payroll_hours','payroll_fixes','payroll_final_weeks','payroll_periods'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_lead') then
   execute format('create policy %I on public.%I for all to authenticated using (public.storeops_lead_can(''payroll'')) with check (public.storeops_lead_can(''payroll''))', t||'_lead', t); end if;
 end loop;
 foreach t in array array['payroll_settings','stat_holidays'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_lead_read') then
   execute format('create policy %I on public.%I for select to authenticated using (public.storeops_lead_can(''payroll''))', t||'_lead_read', t); end if;
 end loop;
 if not exists(select 1 from pg_policies where tablename='payroll_employees' and policyname='payroll_employees_lead_read') then
  create policy payroll_employees_lead_read on public.payroll_employees for select to authenticated using (public.storeops_lead_can('see_pay')); end if;
 foreach t in array array['staff_tab_entries','tab_items'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_lead') then
   execute format('create policy %I on public.%I for all to authenticated using (public.storeops_lead_can(''tabs'')) with check (public.storeops_lead_can(''tabs''))', t||'_lead', t); end if;
 end loop;
 foreach t in array array['purchase_invoices','purchase_invoice_items'] loop
  if not exists(select 1 from pg_policies where tablename=t and policyname=t||'_lead_read') then
   execute format('create policy %I on public.%I for select to authenticated using (public.storeops_lead_can(''invoices''))', t||'_lead_read', t); end if;
 end loop;
 if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='payroll_photos_lead') then
  create policy payroll_photos_lead on storage.objects for all to authenticated
   using (bucket_id='storeops-payroll' and public.storeops_lead_can('payroll')) with check (bucket_id='storeops-payroll' and public.storeops_lead_can('payroll')); end if;
end $$;

-- leads count and receive alcohol at both stores
create or replace function public.storeops_alcohol_staff(p_store uuid) returns boolean language sql stable security definer set search_path to 'public','pg_temp' as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and (p.role='owner' or (p.role='employee' and (p.store_id=p_store or p.team_lead))))
$$;
-- leads with the "invoices" permission can upload, review and approve invoices
create or replace function public.storeops_invoice_owner() returns boolean language sql stable security definer set search_path to 'public','pg_temp' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role='owner') or public.storeops_lead_can('invoices') $$;

-- staff-tab pricing tools: owner, or a lead with the "tabs" permission
create or replace function public.storeops_tab_manager() returns boolean language sql stable security definer set search_path=public as $$ select public.is_owner() or public.storeops_lead_can('tabs') $$;
grant execute on function public.storeops_tab_manager() to authenticated;
-- schedule photo reading: owner, or a lead with the "payroll" permission
create or replace function public.storeops_payroll_manager() returns boolean language sql stable security definer set search_path=public as $$ select public.is_owner() or public.storeops_lead_can('payroll') $$;
grant execute on function public.storeops_payroll_manager() to authenticated;


-- staff-tab tools open to leads with the "tabs" permission
create or replace function public.storeops_tab_reprice(p_barcode text)
returns integer language plpgsql volatile security definer set search_path=public as $$
declare v_name text; v_cost numeric; v_src text; n integer;
begin
 if not public.storeops_tab_manager() then raise exception 'Owner only'; end if;
 select pr.name, pr.unit_cost, pr.source into v_name, v_cost, v_src from public.storeops_tab_price(p_barcode) pr;
 if v_cost is null then return 0; end if;
 update public.staff_tab_entries set unit_cost=v_cost, cost_source=v_src, item_name=coalesce(v_name,item_name)
  where barcode=p_barcode and unit_cost is null and deducted_period is null;
 get diagnostics n=row_count; return n;
end $$;

create or replace function public.storeops_tab_automatch(p_after text default '', p_limit int default 300)
returns json language plpgsql volatile security definer set search_path=public, extensions as $$
declare t record; m record; n int:=0; done int:=0; last text:=p_after;
begin
 if not public.storeops_tab_manager() then raise exception 'Owner only'; end if;
 for t in select * from public.tab_items where match_status in ('none','auto') and manual_cost is null and public.storeops_codekey(vendor_code) is null and barcode>p_after order by barcode limit p_limit loop
  done:=done+1; last:=t.barcode;
  select * into m from public.storeops_tab_match(t.name, t.vendor_code, t.supplier) limit 1;
  if m.description is not null then
   update public.tab_items set supplier=coalesce(supplier,m.supplier), product_code=m.product_code, invoice_desc=case when m.product_code is null then m.description end,
     match_status='auto', match_score=m.score, updated_at=now() where barcode=t.barcode
     and (supplier is distinct from m.supplier or product_code is distinct from m.product_code or match_status<>'auto');
   n:=n+1;
  end if;
 end loop;
 return json_build_object('checked',done,'matched',n,'last',last,'more',done=p_limit);
end $$;

create or replace function public.storeops_tab_invoice_products()
returns table(supplier text, product_code text, description text, unit_cost numeric, last_date date)
language sql stable security definer set search_path=public as $$
 select distinct on (lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))))
   pi.supplier, nullif(trim(i.product_code),''), i.description, round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4), pi.invoice_date
 from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
 where public.storeops_tab_manager() and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null and coalesce(i.description,'')<>''
 order by lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))), pi.invoice_date desc, pi.created_at desc $$;

create or replace function public.storeops_tab_reprice_all()
returns integer language plpgsql volatile security definer set search_path=public, extensions as $$
declare b text; pr record; n int:=0; c int;
begin
 if not public.storeops_tab_manager() then raise exception 'Owner only'; end if;
 for b in select distinct barcode from public.staff_tab_entries where unit_cost is null and deducted_period is null and barcode is not null loop
  select * into pr from public.storeops_tab_price(b) limit 1;
  if pr.unit_cost is not null then
   update public.staff_tab_entries set unit_cost=pr.unit_cost, cost_source=pr.source, item_name=coalesce(pr.name,item_name)
    where barcode=b and unit_cost is null and deducted_period is null;
   get diagnostics c=row_count; n:=n+c;
  end if;
 end loop;
 return n;
end $$;
commit;
select 'v44u db installed' as status;
