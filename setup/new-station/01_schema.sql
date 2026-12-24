-- StoreOps: database structure for a new station's own Supabase project.
-- Copied from the live StoreOps database on 18 Dec 2026 (structure only: no rows, no staff, no sales, no secrets).
-- Run once on a NEW, EMPTY project, in the Supabase SQL editor (or through the connector), before 02_starter_data.sql.
-- __PROJECT_REF__ is replaced with the new project's id by setup/new-station/make_setup.py.

set check_function_bodies = off;
set search_path = public, extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ===== Sequences =====
create sequence if not exists public.grocery_sales_id_seq;
create sequence if not exists public.price_checks_id_seq;

-- ===== Tables =====
create table if not exists public.alcohol_delivery_checks (
  id uuid not null,
  store_id uuid not null,
  supplier text not null,
  import_id uuid,
  doc_ref text,
  order_id uuid,
  lines jsonb not null,
  credits jsonb not null,
  issues integer not null,
  resolved boolean not null,
  notes text,
  created_by uuid,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.alcohol_imports (
  id uuid not null,
  store_id uuid not null,
  kind text not null,
  file_sha256 text not null,
  file_name text,
  file_path text,
  doc_ref text,
  period_start date,
  period_end date,
  line_count integer not null,
  skipped jsonb not null,
  created_by uuid not null,
  created_at timestamp with time zone not null,
  affects_stock boolean not null
);
create table if not exists public.alcohol_orders (
  id uuid not null,
  store_id uuid not null,
  supplier text not null,
  order_date date not null,
  lines jsonb not null,
  total_cases integer not null,
  est_cost numeric(12,2),
  status text not null,
  created_by uuid,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.alcohol_product_aliases (
  id uuid not null,
  store_id uuid not null,
  product_id uuid not null,
  source text not null,
  alias_key text not null,
  packs_per_unit numeric(12,6) not null,
  created_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.alcohol_products (
  id uuid not null,
  store_id uuid not null,
  name text not null,
  upc text,
  supplier_code text,
  retail_units_per_pack integer not null,
  supplier_packs_per_case integer not null,
  target_weeks numeric(5,2) not null,
  weekly_sales_packs numeric(12,3) not null,
  active boolean not null,
  created_at timestamp with time zone not null,
  supplier text not null,
  category text,
  unit_cost numeric(12,4),
  use_manual_sales boolean not null,
  updated_at timestamp with time zone not null,
  brand text,
  parent_product_id uuid,
  target_packs numeric
);
create table if not exists public.alcohol_sales_lines (
  import_id uuid not null,
  store_id uuid not null,
  product_id uuid not null,
  packs numeric(12,3) not null
);
create table if not exists public.alcohol_stock_events (
  id uuid not null,
  store_id uuid not null,
  product_id uuid not null,
  event_type text not null,
  quantity_packs numeric(12,3) not null,
  source_ref text,
  notes text,
  created_by uuid not null,
  created_at timestamp with time zone not null,
  import_id uuid,
  reason text
);
create table if not exists public.buy_sources (
  id uuid not null,
  key text not null,
  name text not null,
  kind text not null,
  branch text,
  address text,
  url_base text,
  delivery text not null,
  order_weekday integer,
  pickup_weekday integer,
  order_minimum numeric(10,2),
  minimum_note text,
  fee_flat numeric(10,2) not null,
  fee_note text,
  trip_threshold numeric(10,2) not null,
  price_method text not null,
  is_baseline boolean not null,
  active boolean not null,
  sort integer not null,
  blocked_note text,
  blocked_at timestamp with time zone,
  updated_at timestamp with time zone not null
);
create table if not exists public.calendar_event_done (
  event_id uuid not null,
  occurrence_date date not null,
  store_id uuid not null,
  done_by uuid,
  done_at timestamp with time zone not null,
  note text
);
create table if not exists public.calendar_events (
  id uuid not null,
  store_id uuid not null,
  title text not null,
  description text,
  event_date date,
  event_time time without time zone,
  recurring boolean not null,
  recurring_days integer[],
  assignment_rule text not null,
  assignment_shift text,
  photo_required boolean not null,
  active boolean not null,
  created_at timestamp with time zone not null,
  event_type text not null,
  supplier text,
  repeat_weeks integer not null,
  starts_on date,
  ends_on date,
  group_id uuid,
  staff_task boolean not null
);
create table if not exists public.chat_channels (
  id uuid not null,
  store_id uuid,
  name text not null,
  channel_type text not null,
  created_at timestamp with time zone not null
);
create table if not exists public.chat_messages (
  id uuid not null,
  channel_id uuid not null,
  sender_id uuid not null,
  message text not null,
  attachment_path text,
  created_at timestamp with time zone not null,
  image_path text,
  shift_offer_id uuid
);
create table if not exists public.ct_charge_summaries (
  id uuid not null,
  store_id uuid not null,
  location_code text,
  customer_no text,
  summary_no integer not null,
  statement_date date,
  period_start date,
  period_end date not null,
  week_no integer,
  allowances numeric(12,2) not null,
  allowances_hst numeric(12,2) not null,
  allowances_pst numeric(12,2) not null,
  royalties numeric(12,2) not null,
  royalties_hst numeric(12,2) not null,
  royalties_pst numeric(12,2) not null,
  adjustments numeric(12,2) not null,
  adjustments_hst numeric(12,2) not null,
  adjustments_pst numeric(12,2) not null,
  lines jsonb not null,
  warnings text[] not null,
  file_path text,
  file_name text,
  uploaded_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.ct_statement_inbox (
  id uuid not null,
  file_path text not null,
  file_name text,
  sender text,
  sha256 text not null,
  received_at timestamp with time zone not null,
  imported_at timestamp with time zone,
  ct_summary_id uuid,
  note text
);
create table if not exists public.daily_paperwork (
  id uuid not null,
  store_id uuid not null,
  business_date date not null,
  status text not null,
  step integer not null,
  data jsonb not null,
  photos jsonb not null,
  results jsonb not null,
  issue_count integer not null,
  cash_over_short numeric(10,2),
  staff_note text,
  owner_note text,
  created_by uuid,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  submitted_by uuid,
  submitted_name text,
  submitted_at timestamp with time zone,
  reviewed_by uuid,
  reviewed_at timestamp with time zone
);
create table if not exists public.employee_rewards (
  id uuid not null,
  store_id uuid not null,
  employee_id uuid not null,
  reward_date date not null,
  title text not null,
  description text,
  points integer not null,
  created_by uuid not null,
  created_at timestamp with time zone not null
);
create table if not exists public.follow_up_issues (
  id uuid not null,
  store_id uuid not null,
  reported_by uuid not null,
  category text not null,
  description text not null,
  status text not null,
  resolution text,
  assigned_to uuid,
  target_date date,
  resolved_by uuid,
  resolved_at timestamp with time zone,
  created_at timestamp with time zone not null
);
create table if not exists public.follow_up_reviews (
  assignment_id uuid not null,
  reviewed_by uuid not null,
  note text,
  reviewed_at timestamp with time zone not null
);
create table if not exists public.fuel_shrink_days (
  store_id uuid not null,
  log_date date not null,
  rul_delivery numeric(10,1),
  rul_sales numeric(10,1),
  rul_shrink numeric(10,1),
  pul_delivery numeric(10,1),
  pul_sales numeric(10,1),
  pul_shrink numeric(10,1),
  dsl_delivery numeric(10,1),
  dsl_sales numeric(10,1),
  dsl_shrink numeric(10,1),
  updated_by uuid,
  updated_at timestamp with time zone not null
);
create table if not exists public.fuel_shrink_uploads (
  id uuid not null,
  store_id uuid not null,
  station text,
  photos text[] not null,
  first_date date,
  last_date date,
  day_count integer not null,
  changed_count integer not null,
  uploaded_by uuid,
  uploaded_name text,
  created_at timestamp with time zone not null,
  printed_at timestamp with time zone,
  printed_by uuid,
  source text not null
);
create table if not exists public.grocery_item_links (
  id uuid not null,
  supkey text not null,
  line_key text not null,
  barcode text not null,
  created_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.grocery_orders (
  id uuid not null,
  store_id uuid not null,
  supkey text not null,
  supplier text not null,
  kind text not null,
  source text not null,
  placed_on date not null,
  sales_through date not null,
  lines jsonb not null,
  total_packs numeric not null,
  est_cost numeric(12,2),
  invoice_id uuid,
  created_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.grocery_sales (
  id bigint not null,
  import_id uuid not null,
  store_id uuid not null,
  pos_key text not null,
  name text,
  department text,
  units numeric not null,
  net numeric
);
create table if not exists public.grocery_sales_imports (
  id uuid not null,
  store_id uuid not null,
  file_sha256 text not null,
  file_name text,
  period_start date not null,
  period_end date not null,
  line_count integer not null,
  units numeric not null,
  created_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.invoice_email_log (
  id uuid not null,
  message_id text not null,
  attachment_sha256 text not null,
  file_name text,
  sender text,
  store_id uuid,
  submission_id uuid,
  created_at timestamp with time zone not null,
  trusted boolean not null
);
create table if not exists public.invoice_submissions (
  id uuid not null,
  store_id uuid not null,
  uploaded_by uuid not null,
  file_name text not null,
  mime_type text not null,
  storage_path text not null,
  status text not null,
  extracted_data jsonb,
  scan_error text,
  scan_started_at timestamp with time zone,
  approved_invoice_id uuid,
  created_at timestamp with time zone not null,
  reviewed_at timestamp with time zone,
  reviewed_by uuid,
  payment_method text,
  page_paths text[] not null,
  original_paths text[] not null,
  stitched_path text,
  capture jsonb,
  image_sha256 text,
  image_dhash text,
  batch_id uuid,
  review_flags text[] not null,
  duplicate_of uuid,
  charges_seen_at timestamp with time zone
);
create table if not exists public.invoice_upload_permissions (
  employee_id uuid not null
);
create table if not exists public.lotto_games (
  game_no text not null,
  name text,
  price numeric not null,
  pack_value numeric,
  created_by uuid,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.note_attachments (
  id uuid not null,
  owner_id uuid not null,
  page_id uuid not null,
  path text not null,
  name text not null,
  mime text,
  size bigint,
  created_at timestamp with time zone not null
);
create table if not exists public.note_links (
  id uuid not null,
  owner_id uuid not null,
  page_id uuid not null,
  kind text not null,
  ref text not null,
  label text,
  created_at timestamp with time zone not null
);
create table if not exists public.note_notebooks (
  id uuid not null,
  owner_id uuid not null,
  title text not null,
  area text not null,
  color text not null,
  icon text,
  sort integer not null,
  created_at timestamp with time zone not null,
  pin_hash text,
  pin_salt text
);
create table if not exists public.note_pages (
  id uuid not null,
  owner_id uuid not null,
  section_id uuid,
  title text not null,
  body_html text not null,
  body_text text not null,
  goal_id uuid,
  favourite boolean not null,
  is_template boolean not null,
  sort integer not null,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.note_sections (
  id uuid not null,
  owner_id uuid not null,
  notebook_id uuid not null,
  title text not null,
  sort integer not null,
  created_at timestamp with time zone not null
);
create table if not exists public.note_shares (
  id uuid not null,
  owner_id uuid not null,
  page_id uuid not null,
  shared_with uuid not null,
  created_at timestamp with time zone not null
);
create table if not exists public.notifications (
  id uuid not null,
  store_id uuid,
  employee_id uuid,
  title text not null,
  body text not null,
  notification_type text not null,
  read_at timestamp with time zone,
  created_at timestamp with time zone not null
);
create table if not exists public.pay_stubs (
  id uuid not null,
  sequence_no text not null,
  employee_no text not null,
  profile_id uuid,
  full_name text,
  period_start date not null,
  period_end date not null,
  payday date not null,
  reg_hours numeric(10,2) not null,
  reg_amount numeric(12,2) not null,
  vac_amount numeric(12,2) not null,
  stat_amount numeric(12,2) not null,
  gross numeric(12,2),
  net numeric(12,2),
  lines jsonb not null,
  file_path text not null,
  uploaded_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.payroll_employees (
  employee_no text not null,
  full_name text not null,
  profile_id uuid,
  hourly_rate numeric(10,3),
  salaried boolean not null,
  no_login boolean not null,
  vac_mode text not null,
  vac_pct numeric(5,2) not null,
  stub_payday date,
  updated_at timestamp with time zone not null
);
create table if not exists public.payroll_final_weeks (
  store_id uuid not null,
  week_start date not null,
  file_name text,
  uploaded_at timestamp with time zone not null,
  photo_paths text[]
);
create table if not exists public.payroll_fixes (
  employee_id uuid not null,
  work_date date not null,
  minutes integer not null,
  missed boolean not null,
  note text,
  updated_at timestamp with time zone not null,
  uncertain boolean not null
);
create table if not exists public.payroll_hours (
  id uuid not null,
  store_id uuid not null,
  week_start date not null,
  employee_id uuid not null,
  work_date date not null,
  start_time time without time zone not null,
  end_time time without time zone not null,
  label text,
  created_at timestamp with time zone not null
);
create table if not exists public.payroll_periods (
  period_start date not null,
  submitted_at timestamp with time zone,
  submitted_by uuid,
  note text,
  sent_summary jsonb
);
create table if not exists public.payroll_settings (
  key text not null,
  value text not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.pc_items (
  barcode text not null,
  shelf_life_days integer,
  note text,
  added_by uuid,
  added_at timestamp with time zone not null
);
create table if not exists public.planner_days (
  owner_id uuid not null,
  day date not null,
  skipped boolean not null,
  answered_at timestamp with time zone not null
);
create table if not exists public.planner_events (
  id uuid not null,
  owner_id uuid not null,
  title text not null,
  event_date date not null,
  start_time time without time zone,
  end_time time without time zone,
  notes text,
  created_at timestamp with time zone not null,
  area text not null
);
create table if not exists public.planner_goals (
  id uuid not null,
  owner_id uuid not null,
  title text not null,
  notes text,
  horizon text not null,
  target_date date,
  progress integer not null,
  status text not null,
  done_at timestamp with time zone,
  created_at timestamp with time zone not null,
  area text not null
);
create table if not exists public.planner_todos (
  id uuid not null,
  owner_id uuid not null,
  title text not null,
  notes text,
  horizon text not null,
  due_date date,
  goal_id uuid,
  status text not null,
  done_at timestamp with time zone,
  from_checkin date,
  created_at timestamp with time zone not null,
  area text not null
);
create table if not exists public.price_check_runs (
  id uuid not null,
  device_id uuid,
  started_at timestamp with time zone not null,
  finished_at timestamp with time zone,
  planned integer not null,
  ok integer not null,
  failed integer not null,
  blocked integer not null,
  note text
);
create table if not exists public.price_checks (
  id bigint not null,
  source_item_id uuid not null,
  checked_at timestamp with time zone not null,
  price_date date not null,
  method text not null,
  regular_price numeric(10,2),
  sale_price numeric(10,2),
  multibuy_qty integer,
  multibuy_price numeric(10,2),
  limit_qty integer,
  in_stock text not null,
  sale_starts date,
  sale_ends date,
  status text not null,
  evidence text,
  run_id uuid,
  created_by uuid
);
create table if not exists public.profiles (
  id uuid not null,
  full_name text not null,
  role text not null,
  store_id uuid,
  active boolean not null,
  created_at timestamp with time zone not null,
  email text,
  team_lead boolean not null,
  lead_perms text[] not null,
  can_change_password boolean not null,
  password_changed_at timestamp with time zone,
  password_changed_by text
);
create table if not exists public.purchase_invoice_items (
  id uuid not null,
  invoice_id uuid not null,
  line_number integer not null,
  product_code text,
  description text not null,
  pack_size text,
  units_per_case integer,
  quantity_cases numeric not null,
  case_cost numeric(12,2),
  unit_cost numeric generated always as (round((case_cost / (units_per_case)::numeric), 4)) stored
);
create table if not exists public.purchase_invoices (
  id uuid not null,
  store_id uuid not null,
  supplier text not null,
  invoice_number text not null,
  invoice_date date not null,
  created_by uuid not null,
  created_at timestamp with time zone not null,
  subtotal numeric(12,2),
  hst numeric(12,2),
  gst numeric(12,2),
  other_tax numeric(12,2),
  total numeric(12,2),
  tax_registration text,
  expense_category text,
  source_path text,
  payment_method text,
  deposits numeric,
  discounts numeric
);
create table if not exists public.push_subscriptions (
  id uuid not null,
  user_id uuid not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  subscription jsonb not null,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.sales_reports (
  id uuid not null,
  store_id uuid not null,
  business_unit text not null,
  report_type text not null,
  business_date date not null,
  sha256 text not null,
  size_bytes integer not null,
  file_path text not null,
  file_name text not null,
  device_id uuid,
  source text not null,
  status text not null,
  review_of uuid,
  received_at timestamp with time zone not null,
  last_received_at timestamp with time zone not null,
  receive_count integer not null,
  import_id uuid,
  imported_at timestamp with time zone,
  check_error text,
  import_note text
);
create table if not exists public.salesmix_devices (
  id uuid not null,
  name text not null,
  token_hash text not null,
  created_by uuid,
  created_at timestamp with time zone not null,
  revoked_at timestamp with time zone,
  last_seen_at timestamp with time zone,
  last_error text,
  last_error_at timestamp with time zone
);
create table if not exists public.schedule_changes (
  id uuid not null,
  batch_id uuid not null,
  store_id uuid not null,
  schedule_id uuid,
  employee_id uuid,
  work_date date not null,
  field text not null,
  old_value time without time zone not null,
  new_value time without time zone not null,
  reason text not null,
  note text,
  changed_by uuid not null,
  created_at timestamp with time zone not null,
  undone_at timestamp with time zone,
  undone_by uuid
);
create table if not exists public.schedules (
  id uuid not null,
  store_id uuid not null,
  employee_id uuid not null,
  work_date date not null,
  shift_name text not null,
  start_time time without time zone not null,
  end_time time without time zone not null,
  created_at timestamp with time zone not null
);
create table if not exists public.shift_categories (
  id uuid not null,
  store_id uuid not null,
  label text not null,
  start_from time without time zone not null,
  start_to time without time zone not null,
  created_at timestamp with time zone not null
);
create table if not exists public.shift_notes (
  id uuid not null,
  store_id uuid not null,
  employee_id uuid not null,
  work_date date not null,
  note text not null,
  created_at timestamp with time zone not null
);
create table if not exists public.shift_offers (
  id uuid not null,
  schedule_id uuid not null,
  store_id uuid not null,
  from_employee_id uuid not null,
  to_employee_id uuid not null,
  note text,
  status text not null,
  created_at timestamp with time zone not null,
  responded_at timestamp with time zone
);
create table if not exists public.shift_template_tasks (
  id uuid not null,
  template_id uuid not null,
  name text not null,
  due_offset_minutes integer,
  photo_required boolean not null,
  active boolean not null,
  sort_order integer not null
);
create table if not exists public.shift_templates (
  id uuid not null,
  store_id uuid not null,
  name text not null,
  created_at timestamp with time zone not null
);
create table if not exists public.shift_transfers (
  id uuid not null,
  schedule_id uuid,
  from_employee_id uuid,
  to_employee_id uuid,
  note text,
  transferred_at timestamp with time zone not null
);
create table if not exists public.smoke_orders (
  id uuid not null,
  store_id uuid not null,
  supplier text not null,
  status text not null,
  weeks integer,
  lines jsonb not null,
  cartons integer not null,
  est_cost numeric,
  created_by uuid,
  created_at timestamp with time zone not null,
  received_at timestamp with time zone
);
create table if not exists public.smoke_products (
  id uuid not null,
  store_id uuid not null,
  name text not null,
  size integer,
  sku text,
  supplier text,
  aliases text[] not null,
  active boolean not null,
  sort integer not null,
  created_at timestamp with time zone not null,
  per_carton integer,
  kind text not null,
  pack_upcs text[] not null,
  carton_upcs text[] not null,
  form_page integer,
  ideal_cartons numeric,
  carton_cost numeric,
  catalog_cost numeric,
  catalog_date date,
  cm_sku text,
  cm_uom text
);
create table if not exists public.smoke_transfers (
  id uuid not null,
  from_store uuid not null,
  to_store uuid not null,
  move_date date not null,
  from_product uuid,
  to_product uuid,
  product_name text not null,
  size integer,
  sku text,
  packs numeric not null,
  note text,
  created_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.smoke_weekly (
  id uuid not null,
  store_id uuid not null,
  count_date date not null,
  week_col integer,
  status text not null,
  photos jsonb not null,
  counts jsonb not null,
  sales jsonb not null,
  results jsonb not null,
  staff_note text,
  owner_note text,
  created_by uuid,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null,
  submitted_by uuid,
  submitted_name text,
  submitted_at timestamp with time zone
);
create table if not exists public.source_items (
  id uuid not null,
  source_id uuid not null,
  barcode text not null,
  store_sku text,
  product_url text,
  name_seen text,
  size_seen text,
  gtin_seen text,
  units_per_pack numeric not null,
  status text not null,
  proposed_by text,
  verified_by uuid,
  verified_at timestamp with time zone,
  broken_reason text,
  broken_at timestamp with time zone,
  note text,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.staff_availability (
  id uuid not null,
  store_id uuid not null,
  employee_id uuid not null,
  day_of_week integer not null,
  available boolean not null,
  start_time time without time zone,
  end_time time without time zone,
  updated_at timestamp with time zone not null
);
create table if not exists public.staff_notes (
  employee_id uuid not null,
  birthday date,
  coffee text,
  hobbies text,
  notes text,
  updated_at timestamp with time zone not null
);
create table if not exists public.staff_shift_moves (
  id uuid not null,
  schedule_id uuid,
  store_id uuid,
  work_date date not null,
  start_time time without time zone,
  end_time time without time zone,
  from_employee_id uuid,
  to_employee_id uuid,
  kind text not null,
  moved_by uuid,
  moved_at timestamp with time zone not null
);
create table if not exists public.staff_sick_calls (
  id uuid not null,
  employee_id uuid not null,
  store_id uuid,
  sick_date date not null,
  until_date date,
  reason text not null,
  note text,
  created_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.staff_tab_entries (
  id uuid not null,
  employee_id uuid not null,
  store_id uuid,
  barcode text,
  item_name text not null,
  qty numeric(8,2) not null,
  unit_cost numeric(10,4),
  cost_source text,
  taken_on date not null,
  deducted_period date,
  created_at timestamp with time zone not null
);
create table if not exists public.stat_holidays (
  holiday_date date not null,
  name text not null
);
create table if not exists public.store_hours (
  id uuid not null,
  store_id uuid not null,
  day_of_week integer not null,
  open_time time without time zone not null,
  close_time time without time zone not null
);
create table if not exists public.storeops_settings (
  key text not null,
  value text not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.stores (
  id uuid not null,
  name text not null,
  timezone text not null,
  created_at timestamp with time zone not null,
  business_unit text
);
create table if not exists public.supply_reports (
  id uuid not null,
  store_id uuid not null,
  item text not null,
  urgency text not null,
  note text,
  status text not null,
  reported_by uuid,
  reporter_name text,
  created_at timestamp with time zone not null,
  ordered_at timestamp with time zone,
  closed_at timestamp with time zone,
  handled_by uuid,
  owner_note text,
  kind text not null
);
create table if not exists public.tab_barcode_links (
  id uuid not null,
  scanned text not null,
  scanned_key text not null,
  item_barcode text not null,
  item_name text,
  status text not null,
  suggested_by uuid,
  suggested_at timestamp with time zone not null,
  decided_by uuid,
  decided_at timestamp with time zone
);
create table if not exists public.tab_items (
  barcode text not null,
  name text not null,
  supplier text,
  product_code text,
  invoice_desc text,
  manual_cost numeric(10,4),
  updated_at timestamp with time zone not null,
  barcode_key text,
  retail_price numeric(10,2),
  pb_cost numeric(10,4),
  department text,
  vendor_code text,
  match_status text not null,
  match_score numeric(5,3),
  from_pricebook boolean not null,
  pos_key text,
  pb_pack numeric,
  pb_case_cost numeric,
  pb_supplier text,
  order_from text,
  order_mult numeric,
  order_skip boolean not null
);
create table if not exists public.tag_requests (
  id uuid not null,
  store_id uuid not null,
  upc text not null,
  name text,
  added_by uuid,
  added_name text,
  created_at timestamp with time zone not null,
  printed_at timestamp with time zone,
  printed_by uuid
);
create table if not exists public.task_assignments (
  id uuid not null,
  task_id uuid not null,
  employee_id uuid not null,
  work_date date not null,
  status text not null,
  completed_at timestamp with time zone,
  proof_path text,
  not_completed_reason text,
  not_completed_note text,
  not_completed_at timestamp with time zone
);
create table if not exists public.task_proof (
  id uuid not null,
  assignment_id uuid not null,
  employee_id uuid not null,
  storage_path text not null,
  captured_at timestamp with time zone not null,
  created_at timestamp with time zone not null
);
create table if not exists public.tasks (
  id uuid not null,
  store_id uuid not null,
  name text not null,
  shift_name text not null,
  due_time time without time zone,
  photo_required boolean not null,
  active boolean not null,
  source text not null,
  calendar_event_id uuid,
  created_at timestamp with time zone not null,
  days_of_week smallint[] not null,
  reminder_minutes integer,
  instruction_description text,
  instruction_notes text,
  instruction_image_path text,
  priority text not null,
  one_off_date date,
  target_schedule_id uuid
);
create table if not exists public.time_entries (
  id uuid not null,
  store_id uuid not null,
  employee_id uuid not null,
  schedule_id uuid,
  clock_in timestamp with time zone not null,
  clock_out timestamp with time zone,
  break_minutes integer not null,
  status text not null,
  manager_note text,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone not null,
  work_date date,
  shift_name text,
  outside_operating_hours boolean not null,
  deleted_at timestamp with time zone,
  deleted_by uuid,
  deletion_reason text
);
create table if not exists public.time_off_requests (
  id uuid not null,
  store_id uuid not null,
  employee_id uuid not null,
  start_date date not null,
  end_date date not null,
  reason text,
  status text not null,
  manager_note text,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone not null
);
create table if not exists public.tobacco_programs (
  id uuid not null,
  province text not null,
  file_name text,
  title text,
  programs jsonb not null,
  uploaded_by uuid,
  created_at timestamp with time zone not null
);
create table if not exists public.training_articles (
  id uuid not null,
  store_id uuid,
  title text not null,
  category text not null,
  summary text,
  answer text,
  faq boolean not null,
  tags text[],
  active boolean not null,
  created_by uuid,
  created_at timestamp with time zone not null,
  updated_at timestamp with time zone not null
);
create table if not exists public.training_signoffs (
  id uuid not null,
  article_id uuid not null,
  employee_id uuid not null,
  assigned_at timestamp with time zone not null,
  due_date date,
  signed_at timestamp with time zone
);
create table if not exists public.training_steps (
  id uuid not null,
  article_id uuid not null,
  step_number integer not null,
  title text not null,
  body text,
  image_path text
);
create table if not exists public.trend_snapshots (
  store_id uuid not null,
  day date not null,
  alcohol_value numeric(12,2),
  alcohol_packs numeric(12,1),
  alcohol_no_cost integer,
  tobacco_value numeric(12,2),
  tobacco_count_date date,
  updated_at timestamp with time zone not null
);

-- ===== Functions =====
CREATE OR REPLACE FUNCTION public.add_time_entry_for_shift(p_schedule_id uuid, p_clock_in timestamp with time zone, p_clock_out timestamp with time zone, p_break_minutes integer, p_note text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare sh public.schedules%rowtype; sid uuid; open_in boolean; open_out boolean;
begin
 if not public.is_owner() then raise exception 'Owner access required';end if;
 select * into sh from public.schedules where id=p_schedule_id;
 if not found then raise exception 'Scheduled shift not found';end if;
 if p_clock_in is null or p_clock_out is null or p_clock_out<=p_clock_in or p_break_minutes is null or p_break_minutes<0 or p_break_minutes>720 or extract(epoch from p_clock_out-p_clock_in)/60<=p_break_minutes then raise exception 'Enter valid times and break minutes';end if;
 if p_clock_in < ((sh.work_date+sh.start_time) at time zone 'America/Toronto')-interval '1 day'
    or p_clock_in > ((sh.work_date+sh.start_time) at time zone 'America/Toronto')+interval '1 day'
    or p_clock_out>p_clock_in+interval '24 hours' then raise exception 'Times must be close to the selected shift and less than 24 hours apart';end if;
 if nullif(trim(p_note),'') is null then raise exception 'Enter a correction note';end if;
 open_in:=public.store_operating_at(sh.store_id,p_clock_in);open_out:=public.store_operating_at(sh.store_id,p_clock_out);
 insert into public.time_entries(employee_id,store_id,schedule_id,work_date,shift_name,clock_in,clock_out,break_minutes,status,manager_note,reviewed_by,reviewed_at,outside_operating_hours)
 values(sh.employee_id,sh.store_id,sh.id,sh.work_date,sh.shift_name,p_clock_in,p_clock_out,p_break_minutes,'approved',trim(p_note),auth.uid(),now(),open_in is false or open_out is false)
 returning id into sid;
 return sid;
end $function$
;
CREATE OR REPLACE FUNCTION public.bootstrap_owner(p_full_name text)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  result public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if exists (select 1 from public.profiles where role='owner' and active) then
    raise exception 'An owner already exists';
  end if;

  insert into public.profiles(id, full_name, email, role, store_id, active)
  values (auth.uid(), coalesce(nullif(trim(p_full_name), ''), 'Store Owner'), (select email from auth.users where id=auth.uid()), 'owner', null, true)
  on conflict (id) do update
    set full_name = excluded.full_name, role='owner', active=true, store_id=null
  returning * into result;

  return result;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.clock_shift(p_schedule_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare entry public.time_entries%rowtype; sh public.schedules%rowtype; sid uuid;
 shift_start timestamptz;shift_end timestamptz;at_time timestamptz:=now();open_now boolean;
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 select * into entry from public.time_entries where employee_id=auth.uid() and status='open' and deleted_at is null for update;
 if found then
  if p_schedule_id is not null and entry.schedule_id is distinct from p_schedule_id then raise exception 'Clock out of the shift you clocked into';end if;
  open_now:=public.store_operating_at(entry.store_id,at_time);
  update public.time_entries set clock_out=at_time,status='pending',outside_operating_hours=outside_operating_hours or open_now is false where id=entry.id;
  return entry.id;
 end if;
 if p_schedule_id is null then raise exception 'Select one of your scheduled shifts to clock in';end if;
 if not exists(select 1 from public.profiles where id=auth.uid() and role='employee' and active=true) then raise exception 'Only active staff can clock in';end if;
 select * into sh from public.schedules where id=p_schedule_id and employee_id=auth.uid();
 if not found then raise exception 'This shift is no longer assigned to you';end if;
 shift_start:=(sh.work_date+sh.start_time) at time zone 'America/Toronto';
 shift_end:=((sh.work_date+sh.end_time)+case when sh.end_time<=sh.start_time then interval '1 day' else interval '0 days' end) at time zone 'America/Toronto';
 if at_time<shift_start-interval '90 minutes' or at_time>shift_end then raise exception 'You can clock into this shift from 90 minutes before its start until it ends; ask your manager to correct a missed punch';end if;
 open_now:=public.store_operating_at(sh.store_id,at_time);
 insert into public.time_entries(employee_id,store_id,schedule_id,work_date,shift_name,clock_in,outside_operating_hours)
 values(auth.uid(),sh.store_id,sh.id,sh.work_date,sh.shift_name,at_time,open_now is false) returning id into sid;
 return sid;
end $function$
;
CREATE OR REPLACE FUNCTION public.is_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner' and active); $function$
;
CREATE OR REPLACE FUNCTION public.my_store_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select store_id from public.profiles where id = auth.uid() and active limit 1; $function$
;
CREATE OR REPLACE FUNCTION public.owner_give_reward(p_employee_id uuid, p_title text, p_description text DEFAULT NULL::text, p_points integer DEFAULT 0, p_reward_date date DEFAULT CURRENT_DATE)
 RETURNS employee_rewards
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION public.owner_move_shift(p_schedule_id uuid, p_to_employee_id uuid, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare sh public.schedules%rowtype; target public.profiles%rowtype; channel_id uuid; from_name text;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 if not public.is_owner() then raise exception 'Only the owner can move a shift without the staff member accepting'; end if;
 select * into sh from public.schedules where id=p_schedule_id for update;
 if not found then raise exception 'Shift not found'; end if;
 select * into target from public.profiles where id=p_to_employee_id and active=true;
 if not found then raise exception 'Choose an active staff member'; end if;
 if p_to_employee_id=sh.employee_id then return; end if;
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
 update public.shift_offers set status='cancelled',responded_at=now() where schedule_id=sh.id and status='pending';
 select full_name into from_name from public.profiles where id=sh.employee_id;
 select id into channel_id from public.chat_channels where store_id=sh.store_id order by id limit 1;
 if channel_id is not null and sh.work_date >= (now() at time zone 'America/Toronto')::date then
  insert into public.chat_messages(channel_id,sender_id,message)
  values(channel_id,auth.uid(),'Schedule change: '||coalesce(target.full_name,'a coworker')||' now has the '||sh.shift_name||' shift on '||sh.work_date
   ||' ('||left(sh.start_time::text,5)||'–'||left(sh.end_time::text,5)||')'||coalesce(', instead of '||from_name,'')||'.');
 end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.owner_update_employee(p_user_id uuid, p_full_name text, p_email text, p_store_id uuid, p_active boolean)
 RETURNS profiles
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  result public.profiles;
begin
  if not public.is_owner() then
    raise exception 'Only the owner can edit employees';
  end if;

  if not exists (select 1 from public.stores where id = p_store_id) then
    raise exception 'Selected store does not exist';
  end if;

  if p_full_name is null or trim(p_full_name) = '' then
    raise exception 'Employee name is required';
  end if;

  if p_email is null or trim(p_email) = '' then
    raise exception 'Employee email is required';
  end if;

  update auth.users
  set email = lower(trim(p_email)),
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('full_name', trim(p_full_name)),
      updated_at = now()
  where id = p_user_id;

  if not found then
    raise exception 'Employee login account not found';
  end if;

  update public.profiles
  set full_name = trim(p_full_name),
      email = lower(trim(p_email)),
      store_id = p_store_id,
      active = p_active,
      updated_at = now()
  where id = p_user_id
    and role = 'employee'
  returning * into result;

  if not found then
    raise exception 'Employee profile not found';
  end if;

  return result;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.remove_time_entry(p_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare entry public.time_entries%rowtype;
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 select * into entry from public.time_entries where id=p_id for update;
 if not found or entry.deleted_at is not null then raise exception 'Punch no longer available';end if;
 if not public.is_owner() and (entry.employee_id<>auth.uid() or entry.status='approved') then
  raise exception 'Only a manager can remove an approved punch or another staff member''s punch';
 end if;
 if nullif(trim(p_reason),'') is null then raise exception 'Enter a reason for removing the punch';end if;
 update public.time_entries set deleted_at=now(),deleted_by=auth.uid(),deletion_reason=trim(p_reason) where id=p_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.request_shift_offer(p_schedule_id uuid, p_to_employee_id uuid, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
end $function$
;
CREATE OR REPLACE FUNCTION public.respond_shift_offer(p_offer_id uuid, p_accept boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
end $function$
;
CREATE OR REPLACE FUNCTION public.review_time_entry(p_id uuid, p_clock_in timestamp with time zone, p_clock_out timestamp with time zone, p_break_minutes integer, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if not public.is_owner() then raise exception 'Owner access required';end if;
 if p_clock_in is null or p_clock_out is null or p_clock_out<=p_clock_in or p_break_minutes is null or p_break_minutes<0 or p_break_minutes>720 or extract(epoch from p_clock_out-p_clock_in)/60<=p_break_minutes then raise exception 'Enter valid times and break minutes';end if;
 update public.time_entries set clock_in=p_clock_in,clock_out=p_clock_out,break_minutes=p_break_minutes,status='approved',manager_note=nullif(trim(p_note),''),reviewed_by=auth.uid(),reviewed_at=now()
 where id=p_id and status='pending' and deleted_at is null;
 if not found then raise exception 'Entry is no longer awaiting approval';end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.sign_training(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and active=true) then raise exception 'Active account required';end if;
 update public.training_signoffs set signed_at=now() where id=p_id and employee_id=auth.uid() and signed_at is null;
 if not found then raise exception 'Training assignment is not available';end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.store_operating_at(p_store_id uuid, p_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 with local_clock as (
  select (p_at at time zone 'America/Toronto')::time as local_time,
    extract(dow from (p_at at time zone 'America/Toronto'))::int as weekday
 ), matched as (
  select h.*,c.local_time,c.weekday from public.store_hours h cross join local_clock c
  where h.store_id=p_store_id and h.day_of_week in (c.weekday,(c.weekday+6)%7)
 )
 select case when count(*)=0 then null else bool_or(
  (day_of_week=weekday and (open_time=close_time or
     (open_time<close_time and local_time>=open_time and local_time<close_time) or
     (open_time>close_time and local_time>=open_time)))
  or (day_of_week=(weekday+6)%7 and open_time>close_time and local_time<close_time)
 ) end from matched
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_adjust_handover(p_shift uuid, p_other uuid, p_time time without time zone, p_reason text DEFAULT 'late'::text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_adjust_own_shift(p_shift uuid, p_field text, p_time time without time zone, p_reason text DEFAULT 'late'::text, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_add_to_count(p_product uuid, p_add numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_store uuid; v_last_count timestamptz; v_after boolean; v_stock numeric;
begin
 select store_id into v_store from public.alcohol_products where id=p_product and active;
 if v_store is null then raise exception 'Product not found'; end if;
 if not public.storeops_alcohol_staff(v_store) then raise exception 'Not allowed for this store'; end if;
 if p_add is null or p_add<=0 then raise exception 'Enter how many you are adding'; end if;
 p_add := round(p_add,3);
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select max(created_at) into v_last_count from public.alcohol_stock_events
  where product_id=p_product and event_type in ('opening','adjustment') and reason is null;
 if v_last_count is null then raise exception 'This product has not been counted yet. Enter it as a new count.'; end if;
 if not public.storeops_alcohol_owner() then
  select exists(select 1 from public.alcohol_stock_events where product_id=p_product and created_at>v_last_count
                and (event_type in ('sale','receipt') or reason is not null)) into v_after;
  if v_last_count < now()-interval '12 hours' or v_after then
   raise exception 'This count is finished (it was done earlier or sales/deliveries have since been applied). Ask the owner to record a correction.';
  end if;
 end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,'adjustment',p_add,coalesce(nullif(trim(p_note),''),'Added to count'),auth.uid());
 select coalesce(sum(quantity_packs),0) into v_stock from public.alcohol_stock_events where product_id=p_product;
 return jsonb_build_object('changed',true,'added',p_add,'stock',v_stock);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_apply_import(p_store uuid, p_kind text, p_sha text, p_file_name text, p_file_path text, p_doc_ref text, p_period_start date, p_period_end date, p_lines jsonb, p_skipped jsonb DEFAULT '[]'::jsonb, p_affects_stock boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_import uuid; v_owner boolean := public.storeops_alcohol_owner(); r record; v_first timestamptz;
 v_tz text; v_applied int := 0; v_late jsonb := '[]'::jsonb; v_src text; v_dupe record;
begin
 if p_kind not in ('sales_mix','beer_store','lcbo') then raise exception 'Unknown import type'; end if;
 if not public.storeops_alcohol_staff(p_store) then raise exception 'Not allowed for this store'; end if;
 if p_kind='sales_mix' and not v_owner then raise exception 'Only the owner can import sales reports'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Nothing to import'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol-import:'||p_store::text,0));

 select * into v_dupe from public.alcohol_imports where store_id=p_store and file_sha256=lower(p_sha);
 if found then raise exception 'DUPLICATE: this exact file was already imported on % (%).', to_char(v_dupe.created_at at time zone 'America/Toronto','YYYY-MM-DD'), coalesce(v_dupe.doc_ref, v_dupe.period_start||' to '||v_dupe.period_end); end if;
 if p_kind<>'sales_mix' then
  if p_doc_ref is null or length(trim(p_doc_ref))=0 then raise exception 'Delivery/invoice number is required'; end if;
  select * into v_dupe from public.alcohol_imports where store_id=p_store and kind=p_kind and upper(trim(doc_ref))=upper(trim(p_doc_ref));
  if found then raise exception 'DUPLICATE: delivery % was already received on %.', p_doc_ref, to_char(v_dupe.created_at at time zone 'America/Toronto','YYYY-MM-DD'); end if;
  if exists(select 1 from public.alcohol_stock_events where store_id=p_store and event_type='receipt' and upper(trim(source_ref))=upper(trim(p_doc_ref))) then
   raise exception 'DUPLICATE: delivery % was already entered manually.', p_doc_ref; end if;
 else
  if p_period_start is null or p_period_end is null or p_period_end<p_period_start then raise exception 'Report dates are missing or invalid'; end if;
  if p_period_end>=(now() at time zone 'America/Toronto')::date + 1 then raise exception 'Report period ends in the future'; end if;
  if p_affects_stock then select * into v_dupe from public.alcohol_imports where store_id=p_store and kind='sales_mix' and affects_stock
   and daterange(period_start,period_end,'[]') && daterange(p_period_start,p_period_end,'[]') limit 1;
  if found then raise exception 'DUPLICATE: sales for % to % overlap a report already imported (% to %).', p_period_start, p_period_end, v_dupe.period_start, v_dupe.period_end; end if; end if;
 end if;

 if p_kind<>'sales_mix' and not p_affects_stock then raise exception 'Deliveries always add to stock'; end if;
 insert into public.alcohol_imports(store_id,kind,file_sha256,file_name,file_path,doc_ref,period_start,period_end,skipped,created_by,affects_stock)
 values (p_store,p_kind,lower(p_sha),p_file_name,p_file_path,nullif(trim(p_doc_ref),''),p_period_start,p_period_end,coalesce(p_skipped,'[]'::jsonb),auth.uid(),p_affects_stock)
 returning id into v_import;
 select coalesce(timezone,'America/Toronto') into v_tz from public.stores where id=p_store;
 v_src := case when p_kind='sales_mix' then 'sales:'||p_period_start||':'||p_period_end else trim(p_doc_ref) end;

 for r in
  select (l->>'product_id')::uuid product_id, sum((l->>'packs')::numeric) packs
  from jsonb_array_elements(p_lines) l group by 1
 loop
  if r.packs is null or r.packs<=0 then raise exception 'Invalid quantity in import'; end if;
  if not exists(select 1 from public.alcohol_products where id=r.product_id and store_id=p_store) then raise exception 'Product does not belong to this store'; end if;
  if p_kind='sales_mix' then
   insert into public.alcohol_sales_lines(import_id,store_id,product_id,packs) values (v_import,p_store,r.product_id,round(r.packs,3));
   if not p_affects_stock then continue; end if;
   -- Only subtract sales after the product's latest count (opening, recount or fix; not a transfer or write-off).
   select max(created_at) into v_first from public.alcohol_stock_events
    where product_id=r.product_id and event_type in ('opening','adjustment') and reason is null;
   if v_first is null or (v_first at time zone v_tz)::date >= p_period_start then
    v_late := v_late || jsonb_build_object('product_id',r.product_id,'packs',r.packs,'reason',case when v_first is null then 'not counted yet' else 'counted during or after this report period' end);
    continue;
   end if;
   insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,import_id)
   values (p_store,r.product_id,'sale',-round(r.packs,3),v_src,'Bulloch sales '||p_period_start||' to '||p_period_end,auth.uid(),v_import);
  else
   insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,import_id)
   values (p_store,r.product_id,'receipt',round(r.packs,3),v_src,case p_kind when 'lcbo' then 'LCBO delivery' else 'Beer Store delivery' end,auth.uid(),v_import);
  end if;
  v_applied := v_applied+1;
 end loop;

 if v_owner then
  insert into public.alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit,created_by)
  select distinct on (l->>'alias_key') p_store,(l->>'product_id')::uuid,case when p_kind='sales_mix' then 'pos' else p_kind end,
         l->>'alias_key',coalesce(nullif(l->>'packs_per_unit','')::numeric,1),auth.uid()
  from jsonb_array_elements(p_lines) l where coalesce(l->>'alias_key','')<>''
  on conflict (store_id,source,alias_key) do update set product_id=excluded.product_id, packs_per_unit=excluded.packs_per_unit;
 end if;

 update public.alcohol_imports set line_count=v_applied, skipped=skipped || v_late where id=v_import;
 return jsonb_build_object('import_id',v_import,'applied',v_applied,'not_applied',v_late,'affects_stock',p_affects_stock);
end $function$
;

create or replace function public.storeops_alcohol_delivery_product(
 p_store uuid, p_kind text, p_name text, p_code text, p_code_is_alias boolean, p_units integer, p_case integer)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.alcohol_products; v_twin public.alcohol_products; v_code text := nullif(ltrim(regexp_replace(coalesce(p_code,''),'\D','','g'),'0'),''); v_name text := left(trim(regexp_replace(coalesce(p_name,''),'\s+',' ','g')),120); v_was text;
begin
 if auth.uid() is null or not public.storeops_alcohol_staff(p_store) then raise exception 'Not allowed for this store'; end if;
 if p_kind is null or p_kind not in ('beer_store','lcbo') then raise exception 'Unknown supplier'; end if;
 if length(v_name)<3 then raise exception 'The new product needs a name'; end if;
 if p_units is null or p_units not between 1 and 48 or p_case is null or p_case not between 1 and 200 then raise exception 'Check the pack and case size of %', v_name; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol-new-product:'||p_store::text,0));
 if v_code is not null then
  select * into v from public.alcohol_products where store_id=p_store and ltrim(supplier_code,'0')=v_code order by active desc, (supplier=p_kind) desc limit 1;
  if not found then
   select p.* into v from public.alcohol_product_aliases a join public.alcohol_products p on p.id=a.product_id
    where a.store_id=p_store and a.source<>'pos' and ltrim(a.alias_key,'0')=v_code order by p.active desc limit 1;
  end if;
 end if;
 if v.id is null then select * into v from public.alcohol_products where store_id=p_store and lower(trim(name))=lower(v_name) order by active desc limit 1; end if;
 if v.id is not null then
  v_was := case when v.active then 'existing' else 'reactivated' end;
  if not v.active then update public.alcohol_products set active=true where id=v.id returning * into v; end if;
 else
  -- the other store may already carry it: take its UPC, cost, brand and category
  if v_code is not null and not coalesce(p_code_is_alias,false) then
   select * into v_twin from public.alcohol_products where store_id<>p_store and ltrim(supplier_code,'0')=v_code order by active desc limit 1;
  end if;
  insert into public.alcohol_products(store_id,name,supplier,supplier_code,retail_units_per_pack,supplier_packs_per_case,category,brand,unit_cost,upc)
  values (p_store,v_name,p_kind,case when coalesce(p_code_is_alias,false) then null else v_code end,p_units,p_case,
   coalesce(v_twin.category,case when p_kind='beer_store' then 'Beer' end),v_twin.brand,v_twin.unit_cost,
   case when v_twin.upc is not null and not exists(select 1 from public.alcohol_products where store_id=p_store and upc=v_twin.upc) then v_twin.upc end)
  returning * into v;
  insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
  values (p_store,v.id,'opening',0,'New product on a delivery',auth.uid());
  v_was := 'added';
 end if;
 if v_code is not null and ltrim(coalesce(v.supplier_code,''),'0')<>v_code then
  insert into public.alcohol_product_aliases(store_id,product_id,source,alias_key,packs_per_unit,created_by)
  values (p_store,v.id,p_kind,v_code,1,auth.uid()) on conflict (store_id,source,alias_key) do nothing;
 end if;
 return jsonb_build_object('status',v_was,'product',to_jsonb(v));
end $$;
revoke execute on function public.storeops_alcohol_delivery_product(uuid,text,text,text,boolean,integer,integer) from public, anon;
grant execute on function public.storeops_alcohol_delivery_product(uuid,text,text,text,boolean,integer,integer) to authenticated;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_check_issues(p_check uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 with c as (select * from public.alcohol_delivery_checks where id=p_check),
 doc as (select exists(select 1 from c, jsonb_array_elements(c.lines) l where l->>'product_id' is not null and l->>'billed' is not null) has_doc),
 o as (select (l->>'product_id') pid, sum((l->>'packs')::numeric) packs from c join public.alcohol_orders ord on ord.id=c.order_id, jsonb_array_elements(ord.lines) l group by 1),
 d as (select (l->>'product_id') pid, sum(coalesce((l->>'billed')::numeric,0)) billed, sum(coalesce((l->>'received')::numeric,0)) received
       from c, jsonb_array_elements(c.lines) l where l->>'product_id' is not null group by 1),
 x as (select coalesce(o.pid,d.pid) pid, coalesce(o.packs,0) ordered, coalesce(d.billed,0) billed, coalesce(d.received,0) received from o full join d on o.pid=d.pid)
 select count(*) filter (where ((select has_doc from doc) and billed<>received)
   or ((select order_id from c) is not null and ordered<>(case when (select has_doc from doc) then billed else received end)))::int
 from x $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_check_link(p_check uuid, p_order uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_c record; v_n int;
begin
 if not public.storeops_order_checker() then raise exception 'Owner or team lead only'; end if;
 select * into v_c from public.alcohol_delivery_checks where id=p_check; if not found then raise exception 'Check not found'; end if;
 if p_order is not null and not exists(select 1 from public.alcohol_orders where id=p_order and store_id=v_c.store_id and supplier=v_c.supplier) then raise exception 'Order is for another store or supplier'; end if;
 if v_c.order_id is not null and v_c.order_id is distinct from p_order and not exists(select 1 from public.alcohol_delivery_checks where order_id=v_c.order_id and id<>p_check) then
  update public.alcohol_orders set status='open',updated_at=now() where id=v_c.order_id and status='received'; end if;
 update public.alcohol_delivery_checks set order_id=p_order,updated_at=now() where id=p_check;
 if p_order is not null then update public.alcohol_orders set status='received',updated_at=now() where id=p_order; end if;
 v_n := public.storeops_alcohol_check_issues(p_check);
 update public.alcohol_delivery_checks set issues=v_n where id=p_check;
 return v_n;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_count_new(p_product uuid, p_counted numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_store uuid; v_has boolean; v_stock numeric;
begin
 select store_id into v_store from public.alcohol_products where id=p_product and active;
 if v_store is null then raise exception 'Product not found'; end if;
 if not public.storeops_alcohol_staff(v_store) then raise exception 'Not allowed for this store'; end if;
 if p_counted is null or p_counted<0 then raise exception 'Enter the count'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select exists(select 1 from public.alcohol_stock_events where product_id=p_product and event_type in ('opening','adjustment') and reason is null) into v_has;
 if not v_has then
  return public.storeops_alcohol_record_count(p_product,p_counted,p_note) || jsonb_build_object('merged',false);
 end if;
 if not public.storeops_alcohol_owner() and not public.storeops_alcohol_count_session_open(p_product) then
  raise exception 'This product already has a count. Ask the owner to record a correction.';
 end if;
 if round(p_counted,3)>0 then
  insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
  values (v_store,p_product,'adjustment',round(p_counted,3),coalesce(nullif(trim(p_note),''),'Added to count (counted at the same time)'),auth.uid());
 end if;
 select coalesce(sum(quantity_packs),0) into v_stock from public.alcohol_stock_events where product_id=p_product;
 return jsonb_build_object('changed',true,'merged',true,'added',round(p_counted,3),'stock',v_stock);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_count_session_open(p_product uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 with last as (select max(created_at) t from public.alcohol_stock_events
               where product_id=p_product and event_type in ('opening','adjustment') and reason is null)
 select coalesce((select t>=now()-interval '12 hours' from last),false)
    and not exists(select 1 from public.alcohol_stock_events e, last where e.product_id=p_product and e.created_at>last.t
                   and (e.event_type in ('sale','receipt') or e.reason is not null))
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_doc_ok(p_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin return public.storeops_alcohol_staff((split_part(p_name,'/',1))::uuid); exception when others then return false; end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_guard_opening()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if new.event_type='opening' and exists(select 1 from public.alcohol_stock_events where product_id=new.product_id and event_type in ('opening','adjustment') and reason is null) then
   raise exception 'An opening count already exists for this product; ask the owner to correct stock';
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='owner' and p.active)
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_record_check(p_import uuid, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_imp record; v_order uuid; v_check uuid; v_issues int; v_store text;
begin
 select * into v_imp from public.alcohol_imports where id=p_import;
 if not found or v_imp.kind not in ('beer_store','lcbo') then raise exception 'Delivery not found'; end if;
 if not public.storeops_alcohol_staff(v_imp.store_id) then raise exception 'Not allowed for this store'; end if;
 if jsonb_typeof(p_lines)<>'array' then raise exception 'Lines must be a list'; end if;
 if exists(select 1 from public.alcohol_delivery_checks where import_id=p_import) then raise exception 'This delivery was already checked'; end if;
 if exists(select 1 from jsonb_array_elements(p_lines) l where l->>'product_id' is not null and not exists(
   select 1 from public.alcohol_products p where p.id=(l->>'product_id')::uuid and p.store_id=v_imp.store_id)) then raise exception 'Product does not belong to this store'; end if;
 select id into v_order from public.alcohol_orders where store_id=v_imp.store_id and supplier=v_imp.kind and status='open'
  and created_at<=v_imp.created_at and created_at>=v_imp.created_at-interval '30 days' order by created_at desc limit 1;
 insert into public.alcohol_delivery_checks(store_id,supplier,import_id,doc_ref,order_id,lines,created_by)
 values (v_imp.store_id,v_imp.kind,p_import,v_imp.doc_ref,v_order,p_lines,auth.uid()) returning id into v_check;
 if v_order is not null then update public.alcohol_orders set status='received',updated_at=now() where id=v_order; end if;
 v_issues := public.storeops_alcohol_check_issues(v_check);
 update public.alcohol_delivery_checks set issues=v_issues, resolved=(v_issues=0) where id=v_check;
 if v_issues>0 then
  select name into v_store from public.stores where id=v_imp.store_id;
  insert into public.notifications(employee_id,store_id,title,body,notification_type)
  select p.id,null,'🚚 Delivery doesn''t match',
   format('%s %s delivery %s: %s item%s differ from %s. Open Alcohol → Order check.',v_store,case v_imp.kind when 'lcbo' then 'LCBO' else 'Beer Store' end,
    coalesce(v_imp.doc_ref,''),v_issues,case when v_issues=1 then '' else 's' end,case when v_order is null then 'the document' else 'the order' end),'order_check'
  from public.profiles p where p.active and (p.role='owner' or (p.team_lead and 'invoices'=any(coalesce(p.lead_perms,'{}'))));
 end if;
 return jsonb_build_object('check_id',v_check,'order_id',v_order,'issues',v_issues);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_record_count(p_product uuid, p_counted numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_store uuid; v_current numeric; v_has boolean; v_delta numeric; v_type text;
begin
 select store_id into v_store from public.alcohol_products where id=p_product and active;
 if v_store is null then raise exception 'Product not found'; end if;
 if not public.storeops_alcohol_staff(v_store) then raise exception 'Not allowed for this store'; end if;
 if p_counted is null or p_counted<0 then raise exception 'Enter the count'; end if;
 p_counted := round(p_counted,3);
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select coalesce(sum(quantity_packs),0) into v_current from public.alcohol_stock_events where product_id=p_product;
 select exists(select 1 from public.alcohol_stock_events where product_id=p_product and event_type in ('opening','adjustment') and reason is null) into v_has;
 if v_has and not public.storeops_alcohol_owner() and not public.storeops_alcohol_count_session_open(p_product) then
  raise exception 'This product already has a count. Ask the owner to record a correction.';
 end if;
 v_type := case when v_has then 'adjustment' else 'opening' end;
 v_delta := p_counted - v_current;
 if v_has and v_delta=0 then return jsonb_build_object('changed',false,'stock',v_current); end if;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by)
 values (v_store,p_product,v_type,v_delta,coalesce(nullif(trim(p_note),''),case when v_has then 'Count fixed' else 'Physical count' end),auth.uid());
 return jsonb_build_object('changed',true,'type',v_type,'delta',v_delta,'stock',p_counted);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_set_count(p_product uuid, p_counted numeric, p_expected numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_current numeric;
begin
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 select coalesce(sum(quantity_packs),0) into v_current from public.alcohol_stock_events where product_id=p_product;
 if p_expected is not null and abs(v_current-p_expected)>0.0005 then
  raise exception 'Someone else changed this count just now. Close this and open the item again to see the latest count.';
 end if;
 return public.storeops_alcohol_record_count(p_product,p_counted,p_note);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_staff(p_store uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.active and (p.role='owner' or (p.role='employee' and (p.store_id=p_store or p.team_lead))))
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin new.updated_at=now(); new.store_id=old.store_id; return new; end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_transfer(p_product uuid, p_to_store uuid, p_packs numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare p public.alcohol_products; v_to uuid; v_ref text := 'transfer:'||gen_random_uuid()::text; v_created boolean := false;
 v_from_name text; v_to_name text; v_from_stock numeric; v_to_stock numeric;
begin
 if not public.storeops_alcohol_owner() then raise exception 'Only the owner can transfer stock'; end if;
 select * into p from public.alcohol_products where id=p_product and active and parent_product_id is null;
 if p.id is null then raise exception 'Product not found'; end if;
 if p_to_store is null or p_to_store=p.store_id then raise exception 'Choose the other store'; end if;
 if not exists(select 1 from public.stores where id=p_to_store) then raise exception 'Store not found'; end if;
 if p_packs is null or p_packs<=0 then raise exception 'Enter how many to transfer'; end if;
 select id into v_to from public.alcohol_products where store_id=p_to_store and nullif(p.upc,'') is not null and upc=p.upc limit 1;
 if v_to is null then
  select id into v_to from public.alcohol_products where store_id=p_to_store and nullif(p.supplier_code,'') is not null and supplier=p.supplier and supplier_code=p.supplier_code limit 1;
 end if;
 if v_to is null then
  insert into public.alcohol_products(store_id,name,upc,supplier_code,supplier,retail_units_per_pack,supplier_packs_per_case,target_weeks,category,unit_cost,brand)
  values (p_to_store,p.name,p.upc,p.supplier_code,p.supplier,p.retail_units_per_pack,p.supplier_packs_per_case,p.target_weeks,p.category,p.unit_cost,p.brand)
  returning id into v_to; v_created := true;
 else
  update public.alcohol_products set active=true where id=v_to and not active;
 end if;
 if (select retail_units_per_pack from public.alcohol_products where id=v_to)<>p.retail_units_per_pack then
  raise exception 'Pack sizes differ between stores for this product. Fix the product first.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||least(p.id,v_to)::text,0));
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||greatest(p.id,v_to)::text,0));
 select name into v_from_name from public.stores where id=p.store_id;
 select name into v_to_name from public.stores where id=p_to_store;
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,source_ref,notes,created_by,reason)
 values (p.store_id,p.id,'adjustment',-round(p_packs,3),v_ref,coalesce(nullif(trim(p_note),''),'Transfer to '||v_to_name),auth.uid(),'transfer_out'),
        (p_to_store,v_to,'adjustment',round(p_packs,3),v_ref,coalesce(nullif(trim(p_note),''),'Transfer from '||v_from_name),auth.uid(),'transfer_in');
 select coalesce(sum(quantity_packs),0) into v_from_stock from public.alcohol_stock_events where product_id=p.id;
 select coalesce(sum(quantity_packs),0) into v_to_stock from public.alcohol_stock_events where product_id=v_to;
 return jsonb_build_object('moved',round(p_packs,3),'to_product',v_to,'created',v_created,'from_stock',v_from_stock,'to_stock',v_to_stock,'to_store',v_to_name);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_alcohol_write_off(p_product uuid, p_packs numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_store uuid; v_stock numeric;
begin
 if not public.storeops_alcohol_owner() then raise exception 'Only the owner can remove damaged stock'; end if;
 select store_id into v_store from public.alcohol_products where id=p_product and active and parent_product_id is null;
 if v_store is null then raise exception 'Product not found'; end if;
 if p_packs is null or p_packs<=0 then raise exception 'Enter how many to remove'; end if;
 perform pg_advisory_xact_lock(hashtextextended('alcohol:'||p_product::text,0));
 insert into public.alcohol_stock_events(store_id,product_id,event_type,quantity_packs,notes,created_by,reason)
 values (v_store,p_product,'adjustment',-round(p_packs,3),coalesce(nullif(trim(p_note),''),'Damaged'),auth.uid(),'damaged');
 select coalesce(sum(quantity_packs),0) into v_stock from public.alcohol_stock_events where product_id=p_product;
 return jsonb_build_object('removed',round(p_packs,3),'stock',v_stock);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_approve_invoice(p_store_id uuid, p_supplier text, p_invoice_number text, p_invoice_date date, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_id uuid; v_item jsonb; v_n integer:=0;
begin
 if not exists(select 1 from public.profiles where id=auth.uid() and role='owner') then raise exception 'Owner access required';end if;
 if not exists(select 1 from public.stores where id=p_store_id) then raise exception 'Unknown store';end if;
 if nullif(trim(p_supplier),'') is null or nullif(trim(p_invoice_number),'') is null or p_invoice_date is null or p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 300 then raise exception 'Invalid invoice';end if;
 insert into public.purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by)
 values(p_store_id,trim(p_supplier),trim(p_invoice_number),p_invoice_date,auth.uid()) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_n:=v_n+1;
  insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost)
  values(v_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),nullif(trim(v_item->>'pack_size'),''),(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_can_upload_invoice(p_store uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ select exists(select 1 from public.profiles p where p.id=auth.uid() and (p.role='owner' or (p.active and p.store_id=p_store and exists(select 1 from public.invoice_upload_permissions a where a.employee_id=p.id)))) $function$
;
CREATE OR REPLACE FUNCTION public.storeops_codekey(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$ select nullif(ltrim(upper(trim(coalesce(p,''))),'0'),'') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_cost_check(p_code text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare c text:=trim(coalesce(p_code,'')); k text; pr record; t public.tab_items; code text; hist json; sp record; alc json;
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 if c='' then return json_build_object('known',false); end if;
 k:=case when c like 'tob:%' then '' else ltrim(regexp_replace(c,'\D','','g'),'0') end;
 select * into pr from public.storeops_tab_price(c) limit 1;
 if not found or pr.name is null then return json_build_object('known',false,'code',c); end if;
 if c not like 'tob:%' then
  select * into t from public.tab_items where barcode=c;
  if not found and k<>'' then select * into t from public.tab_items where barcode_key=k order by from_pricebook desc limit 1; end if;
  if not found and length(k)>1 then select * into t from public.tab_items where barcode_key=left(k,length(k)-1) and length(barcode_key)>=6 order by from_pricebook desc limit 1; end if;
 end if;
 if t.barcode is not null then
  code:=coalesce(public.storeops_codekey(t.product_code), public.storeops_codekey(t.vendor_code));
  if code is not null or t.invoice_desc is not null then
   select coalesce(json_agg(h order by h.invoice_date desc, h.created_at desc),'[]'::json) into hist from (
    select pi.invoice_date, pi.created_at, pi.supplier, i.description, i.units_per_case, i.case_cost,
           round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4) as unit_cost
      from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
     where (t.supplier is null or public.storeops_supkey(pi.supplier)=public.storeops_supkey(t.supplier))
       and (case when code is not null then public.storeops_codekey(i.product_code)=code else lower(trim(coalesce(i.description,'')))=lower(trim(t.invoice_desc)) end)
     order by pi.invoice_date desc, pi.created_at desc limit 6) h;
  end if;
 end if;
 if c like 'tob:%' then
  select s.name, s.size, s.per_carton, coalesce(s.carton_cost,s.catalog_cost) cc into sp from public.smoke_products s where s.id::text=split_part(c,':',2);
 else
  select s.name, s.size, s.per_carton, coalesce(s.carton_cost,s.catalog_cost) cc into sp from public.smoke_products s
   where k<>'' and k=any(select ltrim(x,'0') from unnest(coalesce(s.pack_upcs,'{}')||coalesce(s.carton_upcs,'{}')) x)
   order by s.active desc limit 1;
 end if;
 if k<>'' then
  select coalesce(json_agg(json_build_object('store_id',x.store_id,'store',st.name,'name',x.name,'stock',coalesce(ev.s,0),'units',x.retail_units_per_pack,
          'counted',coalesce(ev.counted,false),'target',x.target_packs) order by st.name),'[]'::json) into alc
   from (select distinct on (q.store_id) q.* from public.alcohol_products a join public.alcohol_products q on q.id=coalesce(a.parent_product_id,a.id)
          where a.active and a.upc is not null and ltrim(regexp_replace(a.upc,'\D','','g'),'0')=k order by q.store_id, (a.parent_product_id is null) desc) x
   join public.stores st on st.id=x.store_id
   left join lateral (select sum(e.quantity_packs) s, bool_or(e.event_type in ('opening','adjustment') and coalesce(e.reason,'')='') counted
                        from public.alcohol_stock_events e where e.product_id=x.id) ev on true;
 end if;
 return json_build_object('known',true,'code',c,'name',pr.name,'unit_cost',pr.unit_cost,'source',pr.source,
  'barcode',t.barcode,'retail_price',t.retail_price,'department',t.department,'supplier',coalesce(t.supplier,t.pb_supplier),
  'pack',t.pb_pack,'case_cost',t.pb_case_cost,'manual_cost',t.manual_cost,
  'carton_cost',sp.cc,'per_carton',sp.per_carton,'tob_name',sp.name,'tob_size',sp.size,'alcohol',coalesce(alc,'[]'::json),
  'history',coalesce(hist,'[]'::json));
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_create_invoice_upload(p_store_id uuid, p_file_name text, p_mime_type text)
 RETURNS invoice_submissions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_id uuid:=gen_random_uuid();v_row public.invoice_submissions;v_ext text;
begin
 if not public.storeops_can_upload_invoice(p_store_id) then raise exception 'Invoice upload permission required';end if;
 v_ext:=case p_mime_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'application/pdf' then 'pdf' end;
 if v_ext is null or nullif(trim(p_file_name),'') is null then raise exception 'Unsupported file';end if;
 insert into public.invoice_submissions(id,store_id,uploaded_by,file_name,mime_type,storage_path) values(v_id,p_store_id,auth.uid(),left(p_file_name,255),p_mime_type,p_store_id::text||'/'||v_id::text||'.'||v_ext) returning * into v_row;
 return v_row;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_create_invoice_upload(p_store_id uuid, p_file_name text, p_mime_type text, p_payment_method text)
 RETURNS invoice_submissions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_id uuid:=gen_random_uuid();v_row public.invoice_submissions;v_ext text;
begin
 if not public.storeops_can_upload_invoice(p_store_id) then raise exception 'Invoice upload permission required';end if;
 if p_payment_method is null or p_payment_method not in ('cash','on_account','credit_card','cheque','unsure') then raise exception 'Choose how the invoice was paid';end if;
 v_ext:=case p_mime_type when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'application/pdf' then 'pdf' end;
 if v_ext is null or nullif(trim(p_file_name),'') is null then raise exception 'Unsupported file';end if;
 insert into public.invoice_submissions(id,store_id,uploaded_by,file_name,mime_type,storage_path,payment_method) values(v_id,p_store_id,auth.uid(),left(p_file_name,255),p_mime_type,p_store_id::text||'/'||v_id::text||'.'||v_ext,p_payment_method) returning * into v_row;
 return v_row;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_delete_invoice(p_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare s public.invoice_submissions; v_inv uuid;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required'; end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null then raise exception 'Invoice not found'; end if;
 v_inv:=s.approved_invoice_id;
 update public.invoice_submissions set approved_invoice_id=null where id=p_id;
 if v_inv is not null then delete from public.purchase_invoices where id=v_inv; end if;
 delete from public.invoice_email_log where submission_id=p_id;
 delete from public.invoice_submissions where id=p_id;
 return s.storage_path;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_fuel_shrink_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_grocery_import(p_store uuid, p_sha text, p_file text, p_start date, p_end date, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_id uuid; v_dupe record; v_n int; v_u numeric;
begin
 if not (public.storeops_orders_manager() or public.is_owner()) then raise exception 'Owner or team lead with ordering only'; end if;
 if not public.storeops_alcohol_staff(p_store) then raise exception 'Not allowed for this store'; end if;
 if p_start is null or p_end is null or p_end<p_start then raise exception 'Report dates are missing or invalid'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'No items in the report'; end if;
 perform pg_advisory_xact_lock(hashtextextended('grocery-sales:'||p_store::text,0));
 select * into v_dupe from public.grocery_sales_imports where store_id=p_store and file_sha256=lower(p_sha);
 if found then return jsonb_build_object('import_id',v_dupe.id,'duplicate',true); end if;
 select * into v_dupe from public.grocery_sales_imports where store_id=p_store and daterange(period_start,period_end,'[]') && daterange(p_start,p_end,'[]') limit 1;
 if found then raise exception 'OVERLAP: sales for % to % overlap a report already saved for ordering (% to %).', p_start, p_end, v_dupe.period_start, v_dupe.period_end; end if;
 insert into public.grocery_sales_imports(store_id,file_sha256,file_name,period_start,period_end) values (p_store,lower(p_sha),left(p_file,200),p_start,p_end) returning id into v_id;
 insert into public.grocery_sales(import_id,store_id,pos_key,name,department,units,net)
 select v_id,p_store,public.storeops_poskey(coalesce(l->>'key',l->>'name')),left(l->>'name',160),left(l->>'department',80),(l->>'units')::numeric,nullif(l->>'net','')::numeric
 from jsonb_array_elements(p_lines) l where public.storeops_poskey(coalesce(l->>'key',l->>'name')) is not null and coalesce((l->>'units')::numeric,0)<>0;
 select count(*),coalesce(sum(units),0) into v_n,v_u from public.grocery_sales where import_id=v_id;
 update public.grocery_sales_imports set line_count=v_n,units=v_u where id=v_id;
 return jsonb_build_object('import_id',v_id,'lines',v_n,'units',v_u);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_grocery_item_set(p_barcode text, p_order_from text, p_mult numeric, p_skip boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if not public.storeops_orders_manager() then raise exception 'Owner or team lead with ordering only'; end if;
 if p_mult is not null and (p_mult<=0 or p_mult>10000) then raise exception 'Pack size must be a positive number'; end if;
 update public.tab_items set order_from=nullif(trim(p_order_from),''), order_mult=p_mult, order_skip=coalesce(p_skip,false), updated_at=now() where barcode=p_barcode;
 if not found then raise exception 'Item not found'; end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_grocery_sold(p_store uuid, p_since date)
 RETURNS TABLE(pos_key text, name text, department text, units numeric, sales_through date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 with imp as (select i.*, greatest(0,(i.period_end-greatest(i.period_start-1,p_since)))::numeric / (i.period_end-i.period_start+1) frac
              from public.grocery_sales_imports i where i.store_id=p_store and i.period_end>p_since and public.storeops_orders_manager()),
 thru as (select max(period_end) d from imp)
 select s.pos_key, max(s.name), max(s.department), round(sum(s.units*imp.frac),3), (select d from thru)
 from public.grocery_sales s join imp on imp.id=s.import_id group by s.pos_key $function$
;
CREATE OR REPLACE FUNCTION public.storeops_grocery_sources(p_days integer DEFAULT 180)
 RETURNS TABLE(barcode text, supkey text, supplier text, product_code text, description text, units_per_case numeric, quantity numeric, unit_cost numeric, invoice_date date, store_id uuid, invoice_id uuid, line_key text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select coalesce(lk.barcode, pbc.barcode, tm.barcode), public.storeops_supkey(pi.supplier), pi.supplier, nullif(trim(i.product_code),''), i.description,
        nullif(i.units_per_case,0)::numeric, i.quantity_cases::numeric,
        round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4), pi.invoice_date, pi.store_id, pi.id,
        coalesce(public.storeops_codekey(i.product_code), public.storeops_norm(i.description))
 from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
 left join lateral (select l.barcode from public.grocery_item_links l where l.supkey=public.storeops_supkey(pi.supplier)
   and l.line_key in (public.storeops_codekey(i.product_code), public.storeops_norm(i.description)) limit 1) lk on true
 left join lateral (select t.barcode from public.tab_items t where public.storeops_codekey(i.product_code) is not null
   and public.storeops_codekey(t.vendor_code)=public.storeops_codekey(i.product_code)
   and public.storeops_supkey(coalesce(t.pb_supplier,t.supplier))=public.storeops_supkey(pi.supplier) limit 1) pbc on lk.barcode is null
 left join lateral (select t.barcode from public.tab_items t where t.product_code is not null and public.storeops_codekey(i.product_code)=public.storeops_codekey(t.product_code)
   and public.storeops_supkey(t.supplier)=public.storeops_supkey(pi.supplier) limit 1) tm on lk.barcode is null and pbc.barcode is null
 where public.storeops_orders_manager() and pi.invoice_date >= current_date - p_days and coalesce(i.description,'')<>''
   and public.storeops_supkey(pi.supplier) not in ('lcbo','beer','nowp','anth','open') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_grocery_suggest(p_desc text)
 RETURNS TABLE(barcode text, name text, supplier text, score real)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
 select t.barcode, t.name, coalesce(t.pb_supplier,t.supplier), word_similarity(public.storeops_norm(t.name), public.storeops_norm(p_desc))
 from public.tab_items t
 where public.storeops_orders_manager()
   and (cardinality(public.storeops_sizes(p_desc))=0 or public.storeops_sizes(t.name) && public.storeops_sizes(p_desc))
 order by word_similarity(public.storeops_norm(t.name), public.storeops_norm(p_desc)) desc limit 8 $function$
;
CREATE OR REPLACE FUNCTION public.storeops_invoice_charge_alerts()
 RETURNS TABLE(id uuid, store_id uuid, status text, file_name text, created_at timestamp with time zone, extracted_data jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select s.id, s.store_id, s.status, s.file_name, s.created_at, s.extracted_data
 from public.invoice_submissions s
 where public.is_owner()
   and s.charges_seen_at is null
   and s.status in ('review','approved')
   and s.created_at > now() - interval '120 days'
   and jsonb_typeof(s.extracted_data->'charges')='array'
   and jsonb_array_length(s.extracted_data->'charges')>0
   and (coalesce(s.extracted_data->>'supplier','') ~* 'core.?mark' or s.file_name ilike 'BLOP%')
 order by s.created_at desc
 limit 50
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_invoice_charges_seen(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if not public.is_owner() then raise exception 'Only the owner can do this'; end if;
 update public.invoice_submissions set charges_seen_at=now() where id=p_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_invoice_files(p_id uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select array(select distinct x from unnest(array[s.storage_path,s.stitched_path]||s.page_paths||s.original_paths) x where x is not null)
 from public.invoice_submissions s where s.id=p_id and public.storeops_invoice_owner()
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_invoice_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select exists(select 1 from public.profiles where id=auth.uid() and role='owner') or public.storeops_lead_can('invoices') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_is_lead()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select exists(select 1 from public.profiles where id=auth.uid() and active and team_lead and role<>'owner') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_lead_can(p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select exists(select 1 from public.profiles where id=auth.uid() and active and team_lead and role<>'owner' and p = any(lead_perms)) $function$
;
CREATE OR REPLACE FUNCTION public.storeops_log_shift_move()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if new.employee_id is distinct from old.employee_id then
  insert into public.staff_shift_moves(schedule_id,store_id,work_date,start_time,end_time,from_employee_id,to_employee_id,kind,moved_by)
  values(new.id,new.store_id,new.work_date,new.start_time,new.end_time,old.employee_id,new.employee_id,
         case when auth.uid() is not null and auth.uid()=new.employee_id then 'swap' else 'moved' end, auth.uid());
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_margin_report()
 RETURNS TABLE(barcode text, name text, department text, supplier text, vendor_code text, retail numeric, pb_cost numeric, inv_cost numeric, inv_date date, prev_cost numeric, prev_date date, manual_cost numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 with lines as (
  select public.storeops_codekey(i.product_code) k, public.storeops_supkey(pi.supplier) s,
         round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4) c, pi.invoice_date d,
         row_number() over (partition by public.storeops_codekey(i.product_code), public.storeops_supkey(pi.supplier) order by pi.invoice_date desc, pi.created_at desc, i.line_number) rn
  from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
  where public.storeops_codekey(i.product_code) is not null and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null),
 dated as (select k,s,c,d, dense_rank() over (partition by k,s order by d desc) dr from (select distinct on (k,s,d) k,s,c,d from lines order by k,s,d,rn) x)
 select t.barcode, t.name, t.department, t.supplier, t.vendor_code, t.retail_price, t.pb_cost,
        n.c, n.d, p.c, p.d, t.manual_cost
 from public.tab_items t
 left join dated n on n.k=public.storeops_codekey(coalesce(t.product_code,t.vendor_code)) and n.s=public.storeops_supkey(t.supplier) and n.dr=1
 left join dated p on p.k=n.k and p.s=n.s and p.dr=2
 where public.is_owner() and t.from_pricebook
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_mark_invoice_uploaded(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 update public.invoice_submissions s set status='ready' where s.id=p_id and s.status='uploading' and (s.uploaded_by=auth.uid() or public.storeops_invoice_owner()) and public.storeops_can_upload_invoice(s.store_id) and exists(select 1 from storage.objects o where o.bucket_id='storeops-invoices' and o.name=s.storage_path);
 if not found then raise exception 'Saved invoice file not found or access denied';end if;
end $function$
;
create or replace function public.storeops_move_invoice_store(p_id uuid, p_store uuid) returns void
 language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare s public.invoice_submissions; v_data jsonb;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required'; end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null then raise exception 'Invoice not found'; end if;
 if s.status not in ('ready','failed','review') then raise exception 'Only invoices that are not approved yet can be moved'; end if;
 if not exists(select 1 from public.stores where id=p_store) then raise exception 'Unknown store'; end if;
 v_data:=s.extracted_data;
 if jsonb_typeof(v_data->'review_notes')='array' then
  v_data:=jsonb_set(v_data,'{review_notes}',coalesce((select jsonb_agg(n) from jsonb_array_elements_text(v_data->'review_notes') n where n not like 'Store:%' and n not like 'The invoice looks like it is for %'),'[]'::jsonb));
 end if;
 update public.invoice_submissions set store_id=p_store, extracted_data=v_data,
  review_flags=array(select f from unnest(coalesce(review_flags,'{}')) f where f not in ('other_store','store_check','both_stores')) where id=p_id;
 update public.invoice_email_log set store_id=p_store where submission_id=p_id;
end $function$;
revoke execute on function public.storeops_move_invoice_store(uuid,uuid) from public, anon;
grant execute on function public.storeops_move_invoice_store(uuid,uuid) to authenticated;
create or replace function public.storeops_move_invoices_store(p_ids uuid[], p_store uuid) returns jsonb
 language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare s public.invoice_submissions; p public.purchase_invoices; v_id uuid; v_moved uuid[]:='{}'; v_skip jsonb:='[]';
begin
 if not public.is_owner() then raise exception 'Owner access required'; end if;
 if not exists(select 1 from public.stores where id=p_store) then raise exception 'Unknown store'; end if;
 if coalesce(array_length(p_ids,1),0) not between 1 and 500 then raise exception 'Choose 1 to 500 invoices'; end if;
 foreach v_id in array p_ids loop
  select * into s from public.invoice_submissions where id=v_id for update;
  if s.id is null then v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','not found'); continue; end if;
  if s.store_id=p_store then v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','already under that store'); continue; end if;
  if s.status in ('ready','failed','review') then perform public.storeops_move_invoice_store(v_id,p_store); v_moved:=v_moved||v_id; continue; end if;
  if s.status<>'approved' or s.approved_invoice_id is null then v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','cannot be moved ('||s.status||')'); continue; end if;
  select * into p from public.purchase_invoices where id=s.approved_invoice_id for update;
  if exists(select 1 from public.purchase_invoices x where x.store_id=p_store and x.id<>p.id and lower(trim(x.supplier))=lower(trim(p.supplier)) and lower(trim(x.invoice_number))=lower(trim(p.invoice_number))) then
   v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','the other store already has this invoice'); continue; end if;
  update public.purchase_invoices set store_id=p_store where id=p.id;
  update public.invoice_submissions set store_id=p_store where id=v_id;
  update public.invoice_email_log set store_id=p_store where submission_id=v_id;
  v_moved:=v_moved||v_id;
 end loop;
 return jsonb_build_object('moved',to_jsonb(v_moved),'skipped',v_skip);
end $function$;
revoke execute on function public.storeops_move_invoices_store(uuid[],uuid) from public, anon;
grant execute on function public.storeops_move_invoices_store(uuid[],uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.storeops_norm(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
 select trim(regexp_replace(regexp_replace(lower(coalesce(p,'')),'[^a-z0-9.]+',' ','g'),'\s+',' ','g')) $function$
;
CREATE OR REPLACE FUNCTION public.storeops_note_shared(p_page uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select public.storeops_is_lead() and exists(select 1 from public.note_shares s where s.page_id = p_page and s.shared_with = auth.uid()) $function$
;
CREATE OR REPLACE FUNCTION public.storeops_notify_chat_push()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_secret text;
begin
 select decrypted_secret into v_secret from vault.decrypted_secrets where name='storeops_push_webhook_secret';
 if v_secret is null then return new; end if;
 perform net.http_post(
  url := 'https://__PROJECT_REF__.supabase.co/functions/v1/send-chat-push',
  body := jsonb_build_object('type','INSERT','table','chat_messages','record',to_jsonb(new)),
  headers := jsonb_build_object('Content-Type','application/json','x-storeops-webhook-secret',v_secret),
  timeout_milliseconds := 8000);
 return new;
exception when others then
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_order_checker()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select exists(select 1 from public.profiles where id=auth.uid() and role='owner' and active) or public.storeops_lead_can('invoices') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_orders_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select public.is_owner() or public.storeops_lead_can('orders') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_paperwork_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_paperwork_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_paperwork_photo_ok(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select public.is_owner() or public.storeops_is_lead() or (storage.foldername(p_name))[1] = public.my_store_id()::text $function$
;
CREATE OR REPLACE FUNCTION public.storeops_password_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if public.is_owner() or auth.uid() is null then return new; end if;
 if tg_op='INSERT' then
  if new.can_change_password is false or new.password_changed_at is not null or new.password_changed_by is not null then raise exception 'Only the owner can set password settings'; end if;
 elsif new.can_change_password is distinct from old.can_change_password or new.password_changed_at is distinct from old.password_changed_at or new.password_changed_by is distinct from old.password_changed_by then
  raise exception 'Only the owner can change password settings';
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_payroll_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.is_owner() or public.storeops_lead_can('payroll') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_pc_candidates(p_from date)
 RETURNS TABLE(barcode text, name text, department text, supplier text, retail_price numeric, units numeric, net numeric, cost_each numeric, spend numeric, days integer, compared boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_days int;
begin
 if not public.storeops_orders_manager() then raise exception 'Owner or team lead with ordering only'; end if;
 select greatest(1, max(period_end) - greatest(p_from, min(period_start)) + 1) into v_days
   from public.grocery_sales_imports where period_end >= p_from;
 return query
 with s as (select gs.pos_key, sum(gs.units) u, sum(gs.net) n, max(gs.department) dept
              from public.grocery_sales gs join public.grocery_sales_imports i on i.id=gs.import_id
             where i.period_end >= p_from group by gs.pos_key),
      t as (select distinct on (ti.pos_key) ti.* from public.tab_items ti where ti.pos_key is not null
             order by ti.pos_key, ti.from_pricebook desc, ti.updated_at desc nulls last),
      j as (select t.barcode, t.name, coalesce(t.department, s.dept) dep, coalesce(t.pb_supplier, t.supplier) sup, t.retail_price rp, s.u, s.n,
                   coalesce(t.manual_cost, case when t.pb_pack > 0 and t.pb_case_cost > 0 then t.pb_case_cost / t.pb_pack end, t.pb_cost) ce
              from s join t on t.pos_key = s.pos_key
             where s.u > 0
               and coalesce(t.pb_supplier, t.supplier, '') !~* '(coca|pepsi|red ?bull|jack ?link|great canadian meat|krispy)'
               and coalesce(t.department, '') || ' ' || coalesce(s.dept, '') !~* '(cig|tobac|vape|vuse|cigar|nicotine|liquor|alcool|beer|bi[eè]re|wine|vin |cooler|cider|lott|scratch|on-line|ticket)'
               and t.name !~* ',\s*carton')
 select j.barcode, j.name, j.dep, j.sup, j.rp, j.u, j.n, round(j.ce, 4), round(j.u * j.ce, 2), v_days,
        exists(select 1 from public.pc_items p where p.barcode = j.barcode)
   from j order by j.u * coalesce(j.ce, 0) desc nulls last, j.n desc;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_pc_device_due(p_token_hash text, p_limit integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.salesmix_devices; v_run uuid; v_items jsonb;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 update public.salesmix_devices set last_seen_at=now() where id=d.id;
 select coalesce(jsonb_agg(x order by x->>'source', x->>'id'), '[]'::jsonb) into v_items from (
  select jsonb_build_object('id', si.id, 'source', b.key, 'url', si.product_url, 'sku', si.store_sku, 'name_seen', si.name_seen,
                            'gtin_seen', si.gtin_seen, 'units', si.units_per_pack) x
    from public.source_items si join public.buy_sources b on b.id=si.source_id
   where si.status='verified' and b.active and b.price_method='web' and b.blocked_at is null
     and si.product_url is not null and b.url_base is not null and position(b.url_base in si.product_url)=1
     and exists (select 1 from public.pc_items p where p.barcode=si.barcode)
     and not exists (select 1 from public.price_checks c where c.source_item_id=si.id and c.method='web' and c.checked_at > now() - interval '6 days')
   limit least(greatest(coalesce(p_limit,200),1),500)) q;
 if jsonb_array_length(v_items) > 0 then
  insert into public.price_check_runs(device_id, planned) values (d.id, jsonb_array_length(v_items)) returning id into v_run;
 end if;
 return jsonb_build_object('status','ok','run_id',v_run,'items',v_items);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_pc_device_report(p_token_hash text, p_run uuid, p_results jsonb, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.salesmix_devices; r jsonb; v_si record; v_status text; v_ok int := 0; v_failed int := 0; v_blocked int := 0;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 if not exists (select 1 from public.price_check_runs where id=p_run and device_id=d.id and finished_at is null) then
  return jsonb_build_object('status','invalid','error','Unknown or finished run'); end if;
 if jsonb_typeof(p_results) <> 'array' then return jsonb_build_object('status','invalid','error','results must be a list'); end if;
 for r in select * from jsonb_array_elements(p_results) loop
  select x.id, x.source_id into v_si from public.source_items x where x.id = (r->>'id')::uuid and x.status='verified';
  continue when v_si.id is null;
  v_status := coalesce(r->>'status','error');
  if v_status not in ('ok','not_found','changed','blocked','error') then v_status := 'error'; end if;
  if v_status='ok' and coalesce(r->>'regular_price', r->>'sale_price', r->>'multibuy_price') is null then v_status := 'error'; end if;
  insert into public.price_checks(source_item_id, method, regular_price, sale_price, multibuy_qty, multibuy_price, limit_qty, in_stock,
                                  sale_ends, status, evidence, run_id, created_by)
  values (v_si.id, 'web',
          case when v_status='ok' then nullif(r->>'regular_price','')::numeric end,
          case when v_status='ok' then nullif(r->>'sale_price','')::numeric end,
          case when v_status='ok' and nullif(r->>'multibuy_price','') is not null then nullif(r->>'multibuy_qty','')::int end,
          case when v_status='ok' and nullif(r->>'multibuy_qty','') is not null then nullif(r->>'multibuy_price','')::numeric end,
          case when v_status='ok' then nullif(r->>'limit_qty','')::int end,
          coalesce(nullif(r->>'in_stock',''),'unknown'),
          case when v_status='ok' then nullif(r->>'sale_ends','')::date end,
          v_status, left(r->>'evidence', 300), p_run, null);
  if v_status='ok' then v_ok := v_ok + 1;
  elsif v_status='blocked' then
   v_blocked := v_blocked + 1;
   update public.buy_sources set blocked_at=coalesce(blocked_at, now()), blocked_note=left(coalesce(r->>'evidence','The website refused the check'),300)
    where id=v_si.source_id;
  else
   v_failed := v_failed + 1;
   if v_status in ('not_found','changed') then
    update public.source_items set status='broken', broken_reason=left(coalesce(r->>'evidence', v_status),300) where id=v_si.id;
   end if;
  end if;
 end loop;
 update public.price_check_runs set ok=ok+v_ok, failed=failed+v_failed, blocked=blocked+v_blocked, finished_at=now(), note=left(p_note,300) where id=p_run;
 return jsonb_build_object('status','ok','ok',v_ok,'failed',v_failed,'blocked',v_blocked);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_pc_propose_coremark()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_src uuid; v_n int;
begin
 if not public.storeops_orders_manager() then raise exception 'Owner or team lead with ordering only'; end if;
 select id into v_src from public.buy_sources where key='coremark';
 insert into public.source_items(source_id, barcode, store_sku, name_seen, units_per_pack, status, proposed_by)
 select v_src, t.barcode, t.vendor_code,
        coalesce((select i.description from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
                   where pi.supplier ~* 'core.?mark' and i.product_code=t.vendor_code order by pi.invoice_date desc limit 1), t.name),
        coalesce(nullif(t.pb_pack,0),
                 (select i.units_per_case from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
                   where pi.supplier ~* 'core.?mark' and i.product_code=t.vendor_code and i.units_per_case>0 order by pi.invoice_date desc limit 1), 1),
        'proposed', 'pricebook_upc'
   from public.pc_items p join public.tab_items t on t.barcode=p.barcode
  where coalesce(t.pb_supplier, t.supplier, '') ~* 'core.?mark' and coalesce(t.vendor_code,'') <> ''
    and not exists (select 1 from public.source_items x where x.source_id=v_src and x.barcode=t.barcode)
 on conflict do nothing;
 get diagnostics v_n = row_count;
 return v_n;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_pc_refresh_coremark()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r record; inv record; v_price numeric; v_date date; v_method text; v_ev text; last record; v_n int := 0;
begin
 if not (public.storeops_orders_manager() or session_user in ('postgres','supabase_admin')) then raise exception 'Owner or team lead with ordering only'; end if;
 for r in select si.id, si.store_sku, si.units_per_pack, t.pb_case_cost, t.pb_pack, t.updated_at
            from public.source_items si join public.buy_sources b on b.id=si.source_id and b.key='coremark'
            join public.tab_items t on t.barcode=si.barcode
           where si.status='verified' loop
  v_price := null;
  select pi.invoice_date, pi.invoice_number, i.case_cost, i.units_per_case into inv
    from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
   where pi.supplier ~* 'core.?mark' and i.product_code=r.store_sku and i.case_cost > 0
     and (i.units_per_case is null or i.units_per_case = r.units_per_pack)
   order by pi.invoice_date desc, pi.created_at desc limit 1;
  if inv.case_cost is not null and inv.invoice_date >= current_date - 120 then
   v_price := inv.case_cost; v_date := inv.invoice_date; v_method := 'invoice'; v_ev := 'Core-Mark invoice '||coalesce(inv.invoice_number,'')||' '||inv.invoice_date;
  elsif r.pb_case_cost > 0 and coalesce(r.pb_pack, r.units_per_pack) = r.units_per_pack then
   v_price := r.pb_case_cost; v_date := coalesce(r.updated_at::date, current_date); v_method := 'pricebook'; v_ev := 'Pricebook (Retail Item Report)';
  end if;
  continue when v_price is null;
  select * into last from public.price_checks where source_item_id=r.id order by checked_at desc, id desc limit 1;
  if last.id is null or last.regular_price is distinct from v_price or last.method is distinct from v_method or last.price_date is distinct from v_date then
   insert into public.price_checks(source_item_id, price_date, method, regular_price, in_stock, status, evidence)
   values (r.id, v_date, v_method, v_price, 'unknown', 'ok', v_ev);
   v_n := v_n + 1;
  end if;
 end loop;
 return v_n;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_poskey(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select nullif(upper(regexp_replace(regexp_replace(coalesce(p,''),',\s*Each\s*$','','i'),'[^A-Za-z0-9%]','','g')),'') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_profile_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if public.is_owner() or auth.uid() is null then return new; end if;
 if tg_op='INSERT' then
  if new.team_lead then raise exception 'Only the owner can make someone a team lead'; end if;
 elsif new.team_lead is distinct from old.team_lead or new.lead_perms is distinct from old.lead_perms then
  raise exception 'Only the owner can change team lead settings';
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_push_config()
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select json_build_object(
  'public_key',(select decrypted_secret from vault.decrypted_secrets where name='storeops_vapid_public'),
  'private_key',(select decrypted_secret from vault.decrypted_secrets where name='storeops_vapid_private'),
  'subject',(select decrypted_secret from vault.decrypted_secrets where name='storeops_vapid_subject'),
  'webhook_secret',(select decrypted_secret from vault.decrypted_secrets where name='storeops_push_webhook_secret'))
$function$
;
CREATE OR REPLACE FUNCTION public.storeops_reject_invoice(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required';end if;
 update public.invoice_submissions set status='rejected',reviewed_at=now(),reviewed_by=auth.uid() where id=p_id and status in ('review','failed','ready');
 if not found then raise exception 'Invoice cannot be rejected in its current state';end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_review_invoice(p_id uuid, p_data jsonb, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare s public.invoice_submissions;v_id uuid;v_item jsonb;v_n integer:=0;v_sub numeric;v_hst numeric;v_gst numeric;v_other numeric;v_total numeric;v_pay text;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required';end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status not in ('review','failed','ready') then raise exception 'Invoice is not ready for approval';end if;
 if upper(coalesce(p_data->>'currency',''))<>'CAD' then raise exception 'Only CAD invoice totals supported';end if;
 if nullif(trim(p_data->>'supplier'),'') is null or nullif(trim(p_data->>'invoice_number'),'') is null or nullif(p_data->>'invoice_date','') is null then raise exception 'Supplier, invoice number and date required';end if;
 v_pay:=coalesce(nullif(p_data->>'payment_method',''),s.payment_method);
 if v_pay is not null and v_pay not in ('cash','on_account','credit_card','cheque','unsure') then raise exception 'Invalid payment method';end if;
 v_sub:=(p_data->>'subtotal')::numeric;v_hst:=(p_data->>'hst')::numeric;v_gst:=(p_data->>'gst')::numeric;v_other:=(p_data->>'other_tax')::numeric;v_total:=(p_data->>'total')::numeric;
 if v_sub is null or v_hst is null or v_gst is null or v_other is null or v_total is null or abs(v_total-v_sub-v_hst-v_gst-v_other)>0.02 then raise exception 'Enter all totals and reconcile subtotal plus taxes to total (within $0.02)';end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>300 then raise exception 'Invalid line items';end if;
 perform pg_advisory_xact_lock(hashtextextended(s.store_id::text||'|'||lower(trim(p_data->>'supplier'))||'|'||lower(trim(p_data->>'invoice_number')),0));
 if exists(select 1 from public.purchase_invoices where store_id=s.store_id and lower(trim(supplier))=lower(trim(p_data->>'supplier')) and lower(trim(invoice_number))=lower(trim(p_data->>'invoice_number'))) then raise exception 'Duplicate invoice number for this supplier and store';end if;
 insert into public.purchase_invoices(store_id,supplier,invoice_number,invoice_date,created_by,subtotal,hst,gst,other_tax,total,tax_registration,expense_category,source_path,payment_method,deposits,discounts)
 values(s.store_id,trim(p_data->>'supplier'),trim(p_data->>'invoice_number'),(p_data->>'invoice_date')::date,auth.uid(),v_sub,v_hst,v_gst,v_other,v_total,p_data->>'tax_registration',p_data->>'expense_category',s.storage_path,v_pay,
        nullif(p_data->>'deposits','')::numeric,nullif(p_data->>'discounts','')::numeric) returning id into v_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
 v_n:=v_n+1;
 insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost) values(v_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),v_item->>'pack_size',(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 update public.invoice_submissions set status='approved',approved_invoice_id=v_id,reviewed_at=now(),reviewed_by=auth.uid(),payment_method=v_pay where id=p_id;
 return v_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_add_device(p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_token text; v_id uuid;
begin
 if not public.is_owner() then raise exception 'Only the owner can add a sales report sender'; end if;
 v_token := 'smx_'||replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into public.salesmix_devices(name,token_hash,created_by) values (left(coalesce(nullif(trim(p_name),''),'Work PC'),60),encode(sha256(convert_to(v_token,'UTF8')),'hex'),auth.uid())
 returning id into v_id;
 return jsonb_build_object('id',v_id,'token',v_token);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_claim(p_token_hash text, p_business_unit text, p_report_type text, p_business_date date, p_sha256 text, p_size integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.salesmix_devices; s record; m record; same record; v_recent integer;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 update public.salesmix_devices set last_seen_at=now() where id=d.id;
 if p_report_type is distinct from 'sales_mix' then return jsonb_build_object('status','invalid','error','Unknown report type'); end if;
 if p_sha256 !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','invalid','error','Bad sha256'); end if;
 if p_business_date is null or p_business_date > (now() at time zone 'America/Toronto')::date - 1 or p_business_date < date '2024-01-01' then
  return jsonb_build_object('status','invalid','error','Business date must be yesterday or earlier'); end if;
 select id,name into s from public.stores where business_unit=p_business_unit;
 if s.id is null then return jsonb_build_object('status','unknown_store','error','Business unit '||coalesce(p_business_unit,'?')||' is not set up in StoreOps'); end if;
 select * into same from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and sha256=p_sha256;
 if same.id is not null then
  update public.sales_reports set last_received_at=now(), receive_count=receive_count+1 where id=same.id;
  return jsonb_build_object('status',case when same.review_of is null then 'duplicate' else 'review' end,'report_id',same.id,'original_report_id',same.review_of,
   'store',s.name,'business_unit',p_business_unit,'business_date',p_business_date,'sha256',p_sha256);
 end if;
 select count(*) into v_recent from public.sales_reports where device_id=d.id and received_at > now()-interval '1 day';
 if v_recent >= 120 then return jsonb_build_object('status','rate_limited','error','Too many new reports from this device today'); end if;
 select id into m from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and review_of is null;
 return jsonb_build_object('status',case when m.id is null then 'new' else 'conflict' end,'original_report_id',m.id,'store_id',s.id,'store',s.name,
  'path',s.id::text||'/'||p_business_date::text||'/'||p_sha256||'.pdf');
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_device_of(p_token_hash text)
 RETURNS salesmix_devices
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 select * from public.salesmix_devices where token_hash=p_token_hash and revoked_at is null limit 1 $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_note_error(p_token_hash text, p_error text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 update public.salesmix_devices set last_error=left(p_error,300), last_error_at=now() where token_hash=p_token_hash and revoked_at is null $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_ping(p_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.salesmix_devices;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 update public.salesmix_devices set last_seen_at=now() where id=d.id;
 return jsonb_build_object('status','ok','device',d.name,'stores',
  coalesce((select jsonb_agg(jsonb_build_object('business_unit',business_unit,'name',name) order by business_unit) from public.stores where business_unit is not null),'[]'::jsonb));
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_receipts(p_token_hash text, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.salesmix_devices;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 if p_to - p_from > 400 then return jsonb_build_object('status','invalid','error','Range too long'); end if;
 return jsonb_build_object('status','ok','receipts',coalesce((select jsonb_agg(jsonb_build_object('business_unit',business_unit,'report_type',report_type,
   'business_date',business_date,'sha256',sha256,'report_id',id,'status',case when review_of is null then 'stored' else 'review' end) order by business_date,business_unit)
  from public.sales_reports where business_date between p_from and p_to),'[]'::jsonb));
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_record(p_token_hash text, p_business_unit text, p_report_type text, p_business_date date, p_sha256 text, p_size integer, p_path text, p_file_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare d public.salesmix_devices; s record; m record; same record; v_id uuid; v_status text;
begin
 d := public.storeops_salesmix_device_of(p_token_hash);
 if d.id is null then return jsonb_build_object('status','unauthorized'); end if;
 select id,name into s from public.stores where business_unit=p_business_unit;
 if s.id is null then return jsonb_build_object('status','unknown_store'); end if;
 if p_path is distinct from s.id::text||'/'||p_business_date::text||'/'||p_sha256||'.pdf' then return jsonb_build_object('status','invalid','error','Bad storage path'); end if;
 for attempt in 1..3 loop
  select * into same from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and sha256=p_sha256;
  if same.id is not null then
   return jsonb_build_object('status',case when same.review_of is null then 'duplicate' else 'review' end,'report_id',same.id,'original_report_id',same.review_of,
    'store',s.name,'business_unit',p_business_unit,'business_date',p_business_date,'sha256',p_sha256);
  end if;
  select id into m from public.sales_reports where store_id=s.id and report_type=p_report_type and business_date=p_business_date and review_of is null;
  v_status := case when m.id is null then 'stored' else 'review' end;
  begin
   insert into public.sales_reports(store_id,business_unit,report_type,business_date,sha256,size_bytes,file_path,file_name,device_id,status,review_of)
   values (s.id,p_business_unit,p_report_type,p_business_date,p_sha256,p_size,p_path,left(coalesce(nullif(trim(p_file_name),''),'sales_mix.pdf'),150),d.id,v_status,m.id)
   returning id into v_id;
   if v_status='review' then
    insert into public.notifications(store_id,employee_id,title,body,notification_type)
    select s.id,id,'Sales report needs a look',s.name||' sent a second, different Sales Mix for '||to_char(p_business_date,'Mon DD')||'. The first one was kept.','salesmix'
    from public.profiles where role='owner' and active;
   end if;
   return jsonb_build_object('status',v_status,'report_id',v_id,'original_report_id',m.id,'store',s.name,'business_unit',p_business_unit,'business_date',p_business_date,'sha256',p_sha256);
  exception when unique_violation then null;
  end;
 end loop;
 raise exception 'Could not record the report, try again';
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_resolve(p_id uuid, p_action text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r public.sales_reports; o public.sales_reports;
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 select * into r from public.sales_reports where id=p_id;
 if r.id is null then raise exception 'Report not found'; end if;
 if p_action='ignore' then
  if r.status='imported' then raise exception 'This report is already imported'; end if;
  update public.sales_reports set status='ignored' where id=p_id;
 elsif p_action='use_instead' then
  if r.review_of is null then raise exception 'This is already the main report for that day'; end if;
  select * into o from public.sales_reports where id=r.review_of;
  if o.status='imported' then raise exception 'The first report for that day is already imported, so it stays'; end if;
  update public.sales_reports set review_of=r.id, status='ignored' where id=o.id;
  update public.sales_reports set review_of=null, status='stored' where id=r.id;
  update public.sales_reports set review_of=r.id where review_of=o.id and id<>r.id;
 else raise exception 'Unknown action'; end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_revoke_device(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if not public.is_owner() then raise exception 'Only the owner can turn off a sales report sender'; end if;
 update public.salesmix_devices set revoked_at=now() where id=p_id and revoked_at is null;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_set_check(p_id uuid, p_error text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 update public.sales_reports set check_error=nullif(left(p_error,300),'') where id=p_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_set_note(p_id uuid, p_note text, p_done boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 if not public.is_owner() then raise exception 'Owner only'; end if;
 update public.sales_reports set import_note=left(p_note,4000) where id=p_id;
 if p_done then update public.sales_reports set status='imported', imported_at=now(), check_error=null where id=p_id and status='stored' and review_of is null; end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_salesmix_sync_imported()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n integer;
begin
 if not public.is_owner() then return 0; end if;
 update public.sales_reports r set status='imported', import_id=i.id, imported_at=i.created_at, check_error=null
 from public.alcohol_imports i where i.store_id=r.store_id and i.file_sha256=r.sha256 and i.kind='sales_mix' and r.status in ('stored','review') and r.review_of is null;
 get diagnostics n = row_count;
 return n;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_set_invoice_pages(p_id uuid, p_pages text[], p_originals text[], p_stitched text, p_capture jsonb, p_sha256 text, p_dhash text, p_batch uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare s public.invoice_submissions; v_base text; v_p text;
begin
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status<>'uploading' or not (s.uploaded_by=auth.uid() or public.storeops_invoice_owner()) or not public.storeops_can_upload_invoice(s.store_id) then
  raise exception 'Invoice not found or not uploading';
 end if;
 v_base:=regexp_replace(s.storage_path,'\.[a-z]+$','');
 if coalesce(array_length(p_pages,1),0)<1 or p_pages[1]<>s.storage_path then raise exception 'Page 1 must be the main invoice file'; end if;
 if coalesce(array_length(p_pages,1),0)>40 or coalesce(array_length(p_originals,1),0)>40 then raise exception 'Too many pages (40 max)'; end if;
 foreach v_p in array (p_pages||coalesce(p_originals,'{}')||case when p_stitched is null then '{}'::text[] else array[p_stitched] end) loop
  if v_p<>s.storage_path and v_p not like v_base||'\_%' escape '\' then raise exception 'Invalid page path'; end if;
 end loop;
 update public.invoice_submissions set page_paths=p_pages, original_paths=coalesce(p_originals,'{}'), stitched_path=p_stitched, capture=p_capture,
  image_sha256=nullif(p_sha256,''), image_dhash=nullif(p_dhash,''), batch_id=p_batch where id=p_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_sizes(p text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$
 select coalesce(array_agg(distinct trim_scale(m[1]::numeric * case lower(m[2]) when 'l' then 1000 when 'kg' then 1000 else 1 end)::text || case when lower(m[2]) in ('l','ml') then 'ml' when lower(m[2]) in ('g','kg') then 'g' else lower(m[2]) end),'{}')
 from regexp_matches(coalesce(p,''),'(\d+(?:\.\d+)?)\s*(ml|l|g|kg|oz|lb)\y','gi') m $function$
;
CREATE OR REPLACE FUNCTION public.storeops_smoke_learn_barcode(p_product uuid, p_code text, p_carton boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_store uuid; v_sku text; v_name text; v_size int; v_code text:=regexp_replace(coalesce(p_code,''),'\D','','g'); r record;
begin
 select store_id,sku,name,size into v_store,v_sku,v_name,v_size from public.smoke_products where id=p_product;
 if v_store is null then raise exception 'Product not found'; end if;
 if not (public.is_owner() or public.storeops_is_lead() or v_store=public.my_store_id()) then raise exception 'Not allowed'; end if;
 if length(v_code)<6 or length(v_code)>14 then raise exception 'That does not look like a barcode'; end if;
 for r in select id,store_id from public.smoke_products
   where id=p_product or (store_id<>v_store and ((v_sku is not null and sku=v_sku) or (v_sku is null and sku is null and name=v_name and size is not distinct from v_size)))
 loop
  update public.smoke_products set pack_upcs=array_remove(pack_upcs,v_code),carton_upcs=array_remove(carton_upcs,v_code)
   where store_id=r.store_id and id<>r.id and (v_code=any(pack_upcs) or v_code=any(carton_upcs));
  update public.smoke_products set
   pack_upcs=case when p_carton then array_remove(pack_upcs,v_code) when v_code=any(pack_upcs) then pack_upcs else pack_upcs||v_code end,
   carton_upcs=case when not p_carton then array_remove(carton_upcs,v_code) when v_code=any(carton_upcs) then carton_upcs else carton_upcs||v_code end
  where id=r.id;
 end loop;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_smoke_weekly_stamp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 new.updated_at:=now();
 if new.status='submitted' and (tg_op='INSERT' or old.status='draft') then
  new.submitted_by:=auth.uid();new.submitted_at:=now();
  new.submitted_name:=coalesce((select full_name from public.profiles where id=auth.uid()),'staff');
 end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_source_items_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
 new.updated_at := now();
 if tg_op='UPDATE' and old.status='verified' and new.status='verified' and
    (new.product_url is distinct from old.product_url or new.store_sku is distinct from old.store_sku or new.units_per_pack is distinct from old.units_per_pack) then
  new.status := 'proposed'; new.verified_at := null; new.verified_by := null;
 end if;
 if new.status='verified' and (tg_op='INSERT' or old.status is distinct from 'verified') then new.verified_at := now(); new.verified_by := auth.uid(); new.broken_reason := null; new.broken_at := null; end if;
 if new.status='broken' and (tg_op='INSERT' or old.status is distinct from 'broken') then new.broken_at := now(); end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_supkey(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$ select left(regexp_replace(lower(coalesce(p,'')),'[^a-z]','','g'),4) $function$
;
CREATE OR REPLACE FUNCTION public.storeops_supply_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s text;
begin
 select name into s from public.stores where id=new.store_id;
 insert into public.notifications(store_id, employee_id, title, body, notification_type)
 select new.store_id, p.id,
  case when new.kind='request' then 'Customer request: ' when new.urgency='out' then 'Out of: ' else 'Running low: ' end || new.item,
  coalesce(s,'Store') || ' · reported by ' || coalesce(new.reporter_name,'staff') || coalesce(' — ' || nullif(trim(new.note),''), ''),
  'supply'
 from public.profiles p
 where p.active is not false and (p.role='owner' or coalesce(p.team_lead,false)) and p.id is distinct from new.reported_by;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_add(p_barcode text, p_qty numeric, p_name text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me public.profiles; v_id uuid; v_name text; v_cost numeric; v_src text; b text:=nullif(trim(coalesce(p_barcode,'')),'');
begin
 select * into me from public.profiles where id=auth.uid() and active;
 if not found then raise exception 'Sign in required'; end if;
 if p_qty is null or p_qty<=0 or p_qty>100 then raise exception 'Quantity must be between 1 and 100'; end if;
 if b is not null then select pr.name, pr.unit_cost, pr.source into v_name, v_cost, v_src from public.storeops_tab_price(b) pr; end if;
 if v_name is null then v_name:=left(coalesce(nullif(trim(p_name),''),'Item '||coalesce(b,'without barcode')),120); end if;
 insert into public.staff_tab_entries(employee_id,store_id,barcode,item_name,qty,unit_cost,cost_source)
  values (me.id, me.store_id, b, v_name, p_qty, v_cost, v_src) returning id into v_id;
 return json_build_object('id',v_id,'name',v_name,'unit_cost',v_cost);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_add_linked(p_scanned text, p_item text, p_qty numeric)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me public.profiles; v_id uuid; pr record; b text:=regexp_replace(coalesce(p_scanned,''),'\D','','g'); k text; mgr boolean:=public.storeops_tab_manager();
begin
 select * into me from public.profiles where id=auth.uid() and active;
 if not found then raise exception 'Sign in required'; end if;
 if p_qty is null or p_qty<=0 or p_qty>100 then raise exception 'Quantity must be between 1 and 100'; end if;
 if length(b)<6 or length(b)>14 then raise exception 'That does not look like a barcode'; end if;
 if coalesce(p_item,'') !~ '^(tob:[0-9a-f-]{36}:[pc]|[0-9]{6,14})$' then raise exception 'Pick an item from the list'; end if;
 select * into pr from public.storeops_tab_price(p_item) limit 1;
 if pr.name is null then raise exception 'Pick an item from the list'; end if;
 insert into public.staff_tab_entries(employee_id,store_id,barcode,item_name,qty,unit_cost,cost_source)
  values (me.id, me.store_id, b, left(pr.name,120), p_qty, pr.unit_cost, case when pr.unit_cost is null then null else left(coalesce(pr.source,'')||' · picked by name',200) end)
  returning id into v_id;
 k:=ltrim(b,'0');
 if not exists(select 1 from public.tab_items where barcode_key=k)
    and not exists(select 1 from public.tab_barcode_links where scanned_key=k and status<>'wrong') then
  insert into public.tab_barcode_links(scanned,scanned_key,item_barcode,item_name,status,suggested_by,decided_by,decided_at)
   values (b,k,p_item,left(pr.name,120),case when mgr then 'confirmed' else 'pending' end,me.id,case when mgr then me.id end,case when mgr then now() end)
   on conflict do nothing;
  if mgr and p_item like 'tob:%' then perform public.storeops_smoke_learn_barcode(split_part(p_item,':',2)::uuid, b, split_part(p_item,':',3)='c'); end if;
 end if;
 return json_build_object('id',v_id,'name',pr.name,'unit_cost',pr.unit_cost);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_alias(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
 select trim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
   regexp_replace(regexp_replace(regexp_replace(' '||coalesce(p,'')||' ',
   ' red ?bull ',' redb ','g'), ' canada dry ',' cdry ','g'), ' ginger ale ',' gale ','g'), ' coca ?cola ',' coke ','g'),
   ' sugar free ',' sf ','g'), ' mountain dew ',' mtn dew ','g'), ' (dairy milk|dm) ',' dairymilk ','g'),
   ' peanut butter ',' pb ','g'), ' mldz ',' mdlz ','g'), '\s+',' ','g')) $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_automatch(p_after text DEFAULT ''::text, p_limit integer DEFAULT 300)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_invoice_products()
 RETURNS TABLE(supplier text, product_code text, description text, unit_cost numeric, last_date date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 select distinct on (lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))))
   pi.supplier, nullif(trim(i.product_code),''), i.description, round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4), pi.invoice_date
 from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
 where public.storeops_tab_manager() and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null and coalesce(i.description,'')<>''
 order by lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))), pi.invoice_date desc, pi.created_at desc $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_items_key()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin new.barcode_key:=ltrim(regexp_replace(coalesce(new.barcode,''),'\D','','g'),'0'); return new; end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_link_decide(p_id uuid, p_ok boolean)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare l public.tab_barcode_links; n int:=0;
begin
 if not public.storeops_tab_manager() then raise exception 'Owner only'; end if;
 select * into l from public.tab_barcode_links where id=p_id for update;
 if not found then raise exception 'Not found'; end if;
 update public.tab_barcode_links set status=case when p_ok then 'confirmed' else 'wrong' end, decided_by=auth.uid(), decided_at=now() where id=p_id;
 if p_ok and l.item_barcode like 'tob:%' then perform public.storeops_smoke_learn_barcode(split_part(l.item_barcode,':',2)::uuid, l.scanned, split_part(l.item_barcode,':',3)='c'); end if;
 if not p_ok then
  update public.staff_tab_entries set unit_cost=null, cost_source=null
   where deducted_period is null and ltrim(regexp_replace(coalesce(barcode,''),'\D','','g'),'0')=l.scanned_key and cost_source like '%picked by name%';
  get diagnostics n=row_count;
 end if;
 return json_build_object('status',case when p_ok then 'confirmed' else 'wrong' end,'unpriced',n);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_lookup(p_barcode text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'Sign in required'; end if;
 select * into r from public.storeops_tab_price(trim(p_barcode));
 if not found then return json_build_object('known',false); end if;
 return json_build_object('known',true,'name',r.name,'unit_cost',r.unit_cost);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_manager()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.is_owner() or public.storeops_lead_can('tabs') $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_match(p_name text, p_vendor_code text DEFAULT NULL::text, p_supplier text DEFAULT NULL::text)
 RETURNS TABLE(supplier text, product_code text, description text, unit_cost numeric, score numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare n text:=public.storeops_norm(p_name); sz text[]:=public.storeops_sizes(p_name); best record; second numeric;
begin
 if public.storeops_codekey(p_vendor_code) is not null then
  return query select pi.supplier, i.product_code, i.description, round(coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end),4), 1.0::numeric
   from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
   where public.storeops_codekey(i.product_code)=public.storeops_codekey(p_vendor_code)
     and (p_supplier is null or public.storeops_supkey(pi.supplier)=public.storeops_supkey(p_supplier))
     and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null
   order by pi.invoice_date desc, pi.created_at desc limit 1;
  return;
 end if;
 if length(n)<3 then return; end if;
 with c as (
  select distinct on (lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))))
    pi.supplier, nullif(trim(i.product_code),'') as code, i.description,
    coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) as cost,
    similarity(public.storeops_norm(i.description), n) as sim, public.storeops_sizes(i.description) as isz
  from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
  where lower(i.description) % lower(p_name) or similarity(public.storeops_norm(i.description), n) > 0.25
  order by lower(trim(coalesce(pi.supplier,''))), coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))), pi.invoice_date desc, pi.created_at desc)
 select * into best from c where cost is not null and (cardinality(sz)=0 or cardinality(isz)=0 or sz && isz) order by sim desc limit 1;
 if not found then return; end if;
 select max(c2.sim) into second from (
  select similarity(public.storeops_norm(i.description), n) as sim, public.storeops_sizes(i.description) as isz, coalesce(nullif(trim(i.product_code),''),lower(trim(i.description))) k
  from public.purchase_invoice_items i where (lower(i.description) % lower(p_name)) and coalesce(nullif(trim(i.product_code),''),lower(trim(i.description)))<>coalesce(best.code,lower(trim(best.description)))) c2
  where cardinality(sz)=0 or cardinality(c2.isz)=0 or sz && c2.isz;
 if best.sim>=0.42 and best.sim-coalesce(second,0)>=0.06 then
  return query select best.supplier, best.code, best.description, round(best.cost,4), round(best.sim::numeric,3);
 end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_poskey_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin new.pos_key := public.storeops_poskey(new.name); return new; end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_price(p_barcode text)
 RETURNS TABLE(name text, unit_cost numeric, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare t public.tab_items; r record; a record; m record; s record; ctn int; k text:=ltrim(regexp_replace(coalesce(p_barcode,''),'\D','','g'),'0'); code text;
begin
 -- v44zu: a tobacco product picked by name ('tob:<id>:p' pack / ':c' carton)
 if p_barcode like 'tob:%' then
  select sp.name, sp.per_carton, coalesce(sp.carton_cost,sp.catalog_cost) as cc into s from public.smoke_products sp where sp.id::text=split_part(p_barcode,':',2);
  if not found then return; end if;
  if split_part(p_barcode,':',3)='c' then return query select s.name||' (carton)', round(s.cc,4), case when s.cc is null then null else 'tobacco cost' end;
  else return query select s.name, case when s.cc is null or coalesce(s.per_carton,0)<=0 then null else round(s.cc/s.per_carton,4) end, case when s.cc is null then null else 'tobacco cost' end; end if;
  return;
 end if;
 select * into t from public.tab_items where barcode=p_barcode;
 if not found and k<>'' then select * into t from public.tab_items where barcode_key=k order by from_pricebook desc limit 1; end if;
 -- some POS systems store UPCs without the check digit
 if not found and length(k)>1 then select * into t from public.tab_items where barcode_key=left(k,length(k)-1) and length(barcode_key)>=6 order by from_pricebook desc limit 1; end if;
 if found then
  if t.manual_cost is not null then return query select t.name, t.manual_cost, 'set by owner'::text; return; end if;
  code:=coalesce(public.storeops_codekey(t.product_code), public.storeops_codekey(t.vendor_code));
  if code is not null or t.invoice_desc is not null then
   select coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) as c, pi.invoice_date, pi.supplier into r
     from public.purchase_invoice_items i join public.purchase_invoices pi on pi.id=i.invoice_id
    where (t.supplier is null or public.storeops_supkey(pi.supplier)=public.storeops_supkey(t.supplier))
      and (case when code is not null then public.storeops_codekey(i.product_code)=code else lower(trim(coalesce(i.description,'')))=lower(trim(t.invoice_desc)) end)
      and coalesce(i.unit_cost, case when i.units_per_case>0 then i.case_cost/i.units_per_case end) is not null
    order by pi.invoice_date desc, pi.created_at desc limit 1;
   -- a carton barcode ("…, Carton 10") costs the whole carton: invoices are per pack
   ctn:=nullif(substring(t.name from '(?i)carton\s*(\d+)\s*$'),'')::int;
   if found then return query select t.name, round(r.c*coalesce(ctn,1),4), ('invoice '||r.supplier||' '||r.invoice_date)::text; return; end if;
   -- invoices you haven't approved yet count too (same as Tobacco Profit), until an approved one is there
   select coalesce(nullif(x->>'unit_cost','')::numeric, case when nullif(x->>'units_per_case','')::numeric>0 then nullif(x->>'case_cost','')::numeric/nullif(x->>'units_per_case','')::numeric end) as c,
          coalesce(case when (s0.extracted_data->>'invoice_date') ~ '^\d{4}-\d{2}-\d{2}$' then (s0.extracted_data->>'invoice_date')::date end, s0.created_at::date) as invoice_date, s0.extracted_data->>'supplier' as supplier into r
     from public.invoice_submissions s0, jsonb_array_elements(coalesce(s0.extracted_data->'items','[]'::jsonb)) x
    where s0.status='review'
      and (t.supplier is null or public.storeops_supkey(s0.extracted_data->>'supplier')=public.storeops_supkey(t.supplier))
      and (case when code is not null then public.storeops_codekey(x->>'product_code')=code else lower(trim(coalesce(x->>'description','')))=lower(trim(t.invoice_desc)) end)
      and coalesce(nullif(x->>'unit_cost','')::numeric, case when nullif(x->>'units_per_case','')::numeric>0 then nullif(x->>'case_cost','')::numeric/nullif(x->>'units_per_case','')::numeric end) is not null
    order by 2 desc limit 1;
   if found then return query select t.name, round(r.c*coalesce(ctn,1),4), ('invoice waiting for review '||r.supplier||' '||r.invoice_date)::text; return; end if;
  end if;
  if code is null and t.match_status in ('none','auto') then
   select * into m from public.storeops_tab_match(t.name, null, null) limit 1;
   if m.description is not null then return query select t.name, m.unit_cost, ('matched by name: '||m.supplier||' '||m.description)::text; return; end if;
  end if;
  if t.pb_cost is not null then return query select t.name, round(t.pb_cost,4), 'pricebook cost'::text; return; end if;
  return query select t.name, null::numeric, null::text; return;
 end if;
 -- tobacco: barcodes on the tobacco count list, priced from the typed carton cost, else the Retail Item Report cost
 select sp.name, sp.per_carton, coalesce(sp.carton_cost,sp.catalog_cost) as cc, (p_barcode=any(coalesce(sp.carton_upcs,'{}')) or k=any(select ltrim(x,'0') from unnest(coalesce(sp.carton_upcs,'{}')) x)) as is_carton into s
   from public.smoke_products sp
  where coalesce(sp.carton_cost,sp.catalog_cost) is not null and sp.per_carton>0
    and (p_barcode=any(coalesce(sp.pack_upcs,'{}')||coalesce(sp.carton_upcs,'{}')) or k=any(select ltrim(x,'0') from unnest(coalesce(sp.pack_upcs,'{}')||coalesce(sp.carton_upcs,'{}')) x))
  order by sp.active desc limit 1;
 if found then return query select s.name||case when s.is_carton then ' (carton)' else '' end, round(case when s.is_carton then s.cc else s.cc/s.per_carton end,4), 'tobacco cost'::text; return; end if;
 -- v44zu: a barcode staff matched to a price-list item by name (pending or confirmed by the owner; not ones marked wrong)
 select l.item_barcode, l.status into s from public.tab_barcode_links l
  where l.status<>'wrong' and (l.scanned_key=k or (length(k)>1 and l.scanned_key=left(k,length(k)-1)))
  order by (l.status='confirmed') desc, l.suggested_at desc limit 1;
 if found and s.item_barcode is distinct from p_barcode then
  select * into r from public.storeops_tab_price(s.item_barcode) limit 1;
  if r.name is not null then return query select r.name, r.unit_cost, (coalesce(r.source,'no price yet')||case when s.status='pending' then ' · matched by staff, waiting for your OK' else ' · same item as '||s.item_barcode end)::text; return; end if;
 end if;
 select ap.name, ap.unit_cost into a from public.alcohol_products ap where (ap.upc=p_barcode or ltrim(ap.upc,'0')=k) and ap.active order by ap.unit_cost nulls last limit 1;
 if found then return query select a.name, round(a.unit_cost,4), case when a.unit_cost is null then null else 'alcohol catalogue' end; return; end if;
 -- v44zu: a short UPC-E barcode typed or scanned as 8 digits → try the full 12-digit code
 if public.storeops_upce_to_upca(p_barcode) is not null then return query select * from public.storeops_tab_price(public.storeops_upce_to_upca(p_barcode)); return; end if;
 return;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_remove(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 delete from public.staff_tab_entries where id=p_id and employee_id=auth.uid() and deducted_period is null
   and taken_on=(now() at time zone 'America/Toronto')::date;
 if not found then raise exception 'Only today''s entries can be removed — ask the owner'; end if;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_reprice(p_barcode text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_name text; v_cost numeric; v_src text; n integer;
begin
 if not public.storeops_tab_manager() then raise exception 'Owner only'; end if;
 select pr.name, pr.unit_cost, pr.source into v_name, v_cost, v_src from public.storeops_tab_price(p_barcode) pr;
 if v_cost is null then return 0; end if;
 update public.staff_tab_entries set unit_cost=v_cost, cost_source=v_src, item_name=coalesce(v_name,item_name)
  where barcode=p_barcode and unit_cost is null and deducted_period is null;
 get diagnostics n=row_count; return n;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_reprice_all()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_tab_search(p_q text)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare q text; ws text[]; n int; digits text:=regexp_replace(coalesce(p_q,''),'\D','','g'); out json; my_store uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and active) then raise exception 'Sign in required'; end if;
 select store_id into my_store from public.profiles where id=auth.uid();
 q:=public.storeops_tab_alias(public.storeops_norm(p_q));
 ws:=array(select w from unnest(string_to_array(q,' ')) w where length(w)>=2);
 n:=coalesce(array_length(ws,1),0);
 if n=0 and length(digits)<4 then return '[]'::json; end if;
 with w as (
   select u.ord, u.w,
          array_remove(array[case when u.ord<n then u.w||ws[u.ord+1] end, case when u.ord>1 then ws[u.ord-1]||u.w end], null) joins,
          array[u.w] ||
          case u.w when 'gatorade' then array['gade'] when 'powerade' then array['pade']
                   when 'cadbury' then array['cadb','mdlz'] when 'hershey' then array['hers'] when 'hersheys' then array['hers']
                   when 'nestle' then array['nest'] when 'pepsi' then array['peps'] when 'dairymilk' then array['dairy']
                   when 'chocolate' then array['choc'] when 'original' then array['orig'] else '{}'::text[] end alts
     from unnest(ws) with ordinality u(w,ord)),
 it as (select t.barcode, t.name, public.storeops_tab_alias(public.storeops_norm(t.name)) n from public.tab_items t
   union all
   select 'tob:'||sp.id||':'||k.k, sp.name||case k.k when 'p' then ' — pack' else ' — carton' end, public.storeops_tab_alias(public.storeops_norm(sp.name))||case k.k when 'c' then ' carton' else ' pack' end
    from (select distinct on (lower(name), size) * from public.smoke_products
           where active and (store_id=my_store or my_store is null)
           order by lower(name), size, store_id) sp
    cross join lateral (select 'p' k union all select 'c' where coalesce(sp.per_carton,1)>1) k),
 itt as (select it.*, string_to_array(it.n,' ') toks from it),
 hit as (select itt.barcode, w.ord, coalesce(m.v,1.0) v from itt cross join w
   cross join lateral (select max(case
       when tok like a||'%' or (length(tok)>=3 and a like tok||'%') or (a ~ '^[0-9]+$' and tok like '%x'||a) then 1.0
       when length(a)>=4 and position(a in tok)>1 then 0.7
       when tok ~ '^[a-z]{3,}$' and left(tok,1)=left(a,1) and length(tok)*2>=length(a) and a ~ ('^'||regexp_replace(tok,'(.)','\1.*','g')) then 0.7
     end) v from unnest(itt.toks) tok, unnest(w.alts) a) m
   where m.v is not null or exists(select 1 from unnest(itt.toks) tok, unnest(w.joins) j where tok like j||'%')),
 df as (select ord, count(*) c from hit group by ord),
 tot as (select count(*)::numeric+1 c from it),
 sc as (select h.barcode, sum(h.v*ln((select c from tot)/df.c)) s, array_agg(h.ord) ords from hit h join df using(ord) group by h.barcode),
 top as (select itt.barcode, itt.name, coalesce(sc.s,0) s,
              (select count(*) from unnest(itt.toks) tok where length(tok)>=2 and not exists(select 1 from w where tok like w.w||'%' or (length(tok)>=3 and w.w like tok||'%'))) u,
              word_similarity(q, itt.n) sim
         from itt left join sc using(barcode)
        where sc.s>0 or (length(digits)>=4 and itt.barcode like '%'||digits||'%')
        order by 3 desc, 4, 5 desc, (itt.barcode like 'tob:%:c'), itt.name limit 30)
 select coalesce(json_agg(json_build_object('barcode',top.barcode,'name',top.name,'unit_cost',p.unit_cost) order by top.s desc, top.u, top.sim desc, (top.barcode like 'tob:%:c'), top.name),'[]'::json) into out
  from top left join lateral (select * from public.storeops_tab_price(top.barcode) limit 1) p on true;
 return out;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_trend_backfill()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d date; last date:=(now() at time zone 'America/Toronto')::date; n int:=0;
begin
 if auth.uid() is not null and not public.is_owner() then raise exception 'Only the owner can save trend figures'; end if;
 select min((created_at at time zone 'America/Toronto')::date) into d from public.alcohol_stock_events;
 while d is not null and d<=last loop n:=n+public.storeops_trend_snapshot(d); d:=d+1; end loop;
 return n;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_trend_set_tobacco(p_store uuid, p_day date, p_value numeric, p_count_date date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
 if not public.is_owner() then raise exception 'Only the owner can save trend figures'; end if;
 if p_value is null or p_value<0 then raise exception 'Bad tobacco value'; end if;
 perform public.storeops_trend_snapshot(p_day,p_store);
 insert into public.trend_snapshots(store_id,day,tobacco_value,tobacco_count_date,updated_at) values (p_store,p_day,round(p_value,2),p_count_date,now())
 on conflict (store_id,day) do update set tobacco_value=excluded.tobacco_value,tobacco_count_date=excluded.tobacco_count_date,updated_at=now();
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_trend_snapshot(p_day date DEFAULT NULL::date, p_store uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d date:=coalesce(p_day,(now() at time zone 'America/Toronto')::date); cut timestamptz; n int:=0; r record;
begin
 if auth.uid() is not null and not public.is_owner() then raise exception 'Only the owner can save trend figures'; end if;
 cut:=((d+1)::timestamp) at time zone 'America/Toronto';
 for r in
  select s.id store_id,
   coalesce(sum(greatest(x.qty,0)*p.unit_cost) filter (where p.unit_cost is not null),0) val,
   coalesce(sum(greatest(x.qty,0)),0) packs,
   count(*) filter (where x.qty>0 and p.unit_cost is null) nocost
  from public.stores s
  left join (select e.store_id, e.product_id, sum(e.quantity_packs) qty from public.alcohol_stock_events e where e.created_at<cut group by 1,2) x on x.store_id=s.id
  left join public.alcohol_products p on p.id=x.product_id
  where p_store is null or s.id=p_store
  group by s.id
 loop
  if not exists(select 1 from public.alcohol_stock_events where store_id=r.store_id and created_at<cut) then continue; end if;
  insert into public.trend_snapshots(store_id,day,alcohol_value,alcohol_packs,alcohol_no_cost,updated_at)
  values (r.store_id,d,round(r.val,2),round(r.packs,1),r.nocost,now())
  on conflict (store_id,day) do update set alcohol_value=excluded.alcohol_value,alcohol_packs=excluded.alcohol_packs,alcohol_no_cost=excluded.alcohol_no_cost,updated_at=now();
  n:=n+1;
 end loop;
 return n;
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_undo_schedule_change(p_batch uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_upce_to_upca(p text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare e text:=regexp_replace(coalesce(p,''),'\D','','g'); d text; l text; m text; pr text;
begin
 if length(e)<>8 or left(e,1) not in ('0','1') then return null; end if;
 d:=substr(e,2,6); l:=substr(d,6,1);
 if l in ('0','1','2') then m:=substr(d,1,2)||l||'00'; pr:='00'||substr(d,3,3);
 elsif l='3' then m:=substr(d,1,3)||'00'; pr:='000'||substr(d,4,2);
 elsif l='4' then m:=substr(d,1,4)||'0'; pr:='0000'||substr(d,5,1);
 else m:=substr(d,1,5); pr:='0000'||l; end if;
 return left(e,1)||m||pr||right(e,1);
end $function$
;
CREATE OR REPLACE FUNCTION public.storeops_update_approved_invoice(p_id uuid, p_data jsonb, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare s public.invoice_submissions; v_item jsonb; v_n integer:=0; v_sub numeric; v_hst numeric; v_gst numeric; v_other numeric; v_total numeric; v_pay text;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required'; end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null or s.status<>'approved' or s.approved_invoice_id is null then raise exception 'Only approved invoices can be edited here'; end if;
 if nullif(trim(p_data->>'supplier'),'') is null or nullif(trim(p_data->>'invoice_number'),'') is null or nullif(p_data->>'invoice_date','') is null then raise exception 'Supplier, invoice number and date required'; end if;
 v_pay:=coalesce(nullif(p_data->>'payment_method',''),s.payment_method);
 if v_pay is not null and v_pay not in ('cash','on_account','credit_card','cheque','unsure') then raise exception 'Invalid payment method'; end if;
 v_sub:=(p_data->>'subtotal')::numeric; v_hst:=(p_data->>'hst')::numeric; v_gst:=coalesce((p_data->>'gst')::numeric,0); v_other:=coalesce((p_data->>'other_tax')::numeric,0); v_total:=(p_data->>'total')::numeric;
 if v_sub is null or v_hst is null or v_total is null or abs(v_total-v_sub-v_hst-v_gst-v_other)>0.02 then raise exception 'Enter all totals and reconcile subtotal plus taxes to total (within $0.02)'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)>300 then raise exception 'Invalid line items'; end if;
 if exists(select 1 from public.purchase_invoices where store_id=s.store_id and id<>s.approved_invoice_id and lower(trim(supplier))=lower(trim(p_data->>'supplier')) and lower(trim(invoice_number))=lower(trim(p_data->>'invoice_number'))) then raise exception 'Duplicate invoice number for this supplier and store'; end if;
 update public.purchase_invoices set supplier=trim(p_data->>'supplier'), invoice_number=trim(p_data->>'invoice_number'), invoice_date=(p_data->>'invoice_date')::date,
  subtotal=v_sub, hst=v_hst, gst=v_gst, other_tax=v_other, total=v_total, tax_registration=p_data->>'tax_registration', expense_category=p_data->>'expense_category', payment_method=v_pay,
  deposits=nullif(p_data->>'deposits','')::numeric, discounts=nullif(p_data->>'discounts','')::numeric
 where id=s.approved_invoice_id;
 delete from public.purchase_invoice_items where invoice_id=s.approved_invoice_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_n:=v_n+1;
  insert into public.purchase_invoice_items(invoice_id,line_number,product_code,description,pack_size,units_per_case,quantity_cases,case_cost)
  values(s.approved_invoice_id,v_n,nullif(trim(v_item->>'product_code'),''),trim(v_item->>'description'),v_item->>'pack_size',(v_item->>'units_per_case')::integer,(v_item->>'quantity_cases')::numeric,(v_item->>'case_cost')::numeric);
 end loop;
 update public.invoice_submissions set payment_method=v_pay, reviewed_at=now(), reviewed_by=auth.uid() where id=p_id;
 return s.approved_invoice_id;
end $function$
;
CREATE OR REPLACE FUNCTION public.touch_push_subscription()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$
;

-- ===== Views =====
create or replace view public.invoice_cost_changes as  WITH priced AS (
         SELECT i.store_id,
            i.supplier,
            i.invoice_number,
            i.invoice_date,
            i.created_at,
            t.description,
            t.product_code,
            t.pack_size,
            t.units_per_case,
            t.unit_cost,
            lag(t.unit_cost) OVER (PARTITION BY i.store_id, (lower(i.supplier)), (COALESCE(NULLIF(t.product_code, ''::text), lower(t.description))) ORDER BY i.invoice_date, i.created_at, t.line_number) AS previous_unit_cost,
            lag(t.units_per_case) OVER (PARTITION BY i.store_id, (lower(i.supplier)), (COALESCE(NULLIF(t.product_code, ''::text), lower(t.description))) ORDER BY i.invoice_date, i.created_at, t.line_number) AS previous_pack_units
           FROM purchase_invoice_items t
             JOIN purchase_invoices i ON i.id = t.invoice_id
        )
 SELECT store_id,
    supplier,
    invoice_number,
    invoice_date,
    description,
    product_code,
    pack_size,
    units_per_case,
    unit_cost,
    previous_unit_cost,
    previous_pack_units IS DISTINCT FROM units_per_case AS pack_changed
   FROM priced
  WHERE previous_unit_cost IS NOT NULL AND (unit_cost IS DISTINCT FROM previous_unit_cost OR previous_pack_units IS DISTINCT FROM units_per_case);

-- ===== Column defaults =====
alter table public.alcohol_delivery_checks alter column created_at set default now();
alter table public.alcohol_delivery_checks alter column created_by set default auth.uid();
alter table public.alcohol_delivery_checks alter column credits set default '{}'::jsonb;
alter table public.alcohol_delivery_checks alter column id set default gen_random_uuid();
alter table public.alcohol_delivery_checks alter column issues set default 0;
alter table public.alcohol_delivery_checks alter column lines set default '[]'::jsonb;
alter table public.alcohol_delivery_checks alter column resolved set default false;
alter table public.alcohol_delivery_checks alter column updated_at set default now();
alter table public.alcohol_imports alter column affects_stock set default true;
alter table public.alcohol_imports alter column created_at set default now();
alter table public.alcohol_imports alter column id set default gen_random_uuid();
alter table public.alcohol_imports alter column line_count set default 0;
alter table public.alcohol_imports alter column skipped set default '[]'::jsonb;
alter table public.alcohol_orders alter column created_at set default now();
alter table public.alcohol_orders alter column created_by set default auth.uid();
alter table public.alcohol_orders alter column id set default gen_random_uuid();
alter table public.alcohol_orders alter column lines set default '[]'::jsonb;
alter table public.alcohol_orders alter column order_date set default ((now() AT TIME ZONE 'America/Toronto'::text))::date;
alter table public.alcohol_orders alter column status set default 'open'::text;
alter table public.alcohol_orders alter column total_cases set default 0;
alter table public.alcohol_orders alter column updated_at set default now();
alter table public.alcohol_product_aliases alter column created_at set default now();
alter table public.alcohol_product_aliases alter column id set default gen_random_uuid();
alter table public.alcohol_product_aliases alter column packs_per_unit set default 1;
alter table public.alcohol_products alter column active set default true;
alter table public.alcohol_products alter column created_at set default now();
alter table public.alcohol_products alter column id set default gen_random_uuid();
alter table public.alcohol_products alter column retail_units_per_pack set default 1;
alter table public.alcohol_products alter column supplier set default 'other'::text;
alter table public.alcohol_products alter column supplier_packs_per_case set default 1;
alter table public.alcohol_products alter column target_weeks set default 2;
alter table public.alcohol_products alter column updated_at set default now();
alter table public.alcohol_products alter column use_manual_sales set default false;
alter table public.alcohol_products alter column weekly_sales_packs set default 0;
alter table public.alcohol_stock_events alter column created_at set default now();
alter table public.alcohol_stock_events alter column id set default gen_random_uuid();
alter table public.buy_sources alter column active set default true;
alter table public.buy_sources alter column delivery set default 'pickup'::text;
alter table public.buy_sources alter column fee_flat set default 0;
alter table public.buy_sources alter column id set default gen_random_uuid();
alter table public.buy_sources alter column is_baseline set default false;
alter table public.buy_sources alter column price_method set default 'manual'::text;
alter table public.buy_sources alter column sort set default 0;
alter table public.buy_sources alter column trip_threshold set default 25;
alter table public.buy_sources alter column updated_at set default now();
alter table public.calendar_event_done alter column done_at set default now();
alter table public.calendar_event_done alter column done_by set default auth.uid();
alter table public.calendar_events alter column active set default true;
alter table public.calendar_events alter column assignment_rule set default 'next'::text;
alter table public.calendar_events alter column created_at set default now();
alter table public.calendar_events alter column event_type set default 'other'::text;
alter table public.calendar_events alter column id set default gen_random_uuid();
alter table public.calendar_events alter column photo_required set default false;
alter table public.calendar_events alter column recurring set default false;
alter table public.calendar_events alter column recurring_days set default '{}'::integer[];
alter table public.calendar_events alter column repeat_weeks set default 1;
alter table public.calendar_events alter column staff_task set default true;
alter table public.chat_channels alter column channel_type set default 'team'::text;
alter table public.chat_channels alter column created_at set default now();
alter table public.chat_channels alter column id set default gen_random_uuid();
alter table public.chat_messages alter column created_at set default now();
alter table public.chat_messages alter column id set default gen_random_uuid();
alter table public.ct_charge_summaries alter column adjustments set default 0;
alter table public.ct_charge_summaries alter column adjustments_hst set default 0;
alter table public.ct_charge_summaries alter column adjustments_pst set default 0;
alter table public.ct_charge_summaries alter column allowances set default 0;
alter table public.ct_charge_summaries alter column allowances_hst set default 0;
alter table public.ct_charge_summaries alter column allowances_pst set default 0;
alter table public.ct_charge_summaries alter column created_at set default now();
alter table public.ct_charge_summaries alter column id set default gen_random_uuid();
alter table public.ct_charge_summaries alter column lines set default '[]'::jsonb;
alter table public.ct_charge_summaries alter column royalties set default 0;
alter table public.ct_charge_summaries alter column royalties_hst set default 0;
alter table public.ct_charge_summaries alter column royalties_pst set default 0;
alter table public.ct_charge_summaries alter column uploaded_by set default auth.uid();
alter table public.ct_charge_summaries alter column warnings set default '{}'::text[];
alter table public.ct_statement_inbox alter column id set default gen_random_uuid();
alter table public.ct_statement_inbox alter column received_at set default now();
alter table public.daily_paperwork alter column created_at set default now();
alter table public.daily_paperwork alter column created_by set default auth.uid();
alter table public.daily_paperwork alter column data set default '{}'::jsonb;
alter table public.daily_paperwork alter column id set default gen_random_uuid();
alter table public.daily_paperwork alter column issue_count set default 0;
alter table public.daily_paperwork alter column photos set default '{}'::jsonb;
alter table public.daily_paperwork alter column results set default '[]'::jsonb;
alter table public.daily_paperwork alter column status set default 'draft'::text;
alter table public.daily_paperwork alter column step set default 1;
alter table public.daily_paperwork alter column updated_at set default now();
alter table public.employee_rewards alter column created_at set default now();
alter table public.employee_rewards alter column id set default gen_random_uuid();
alter table public.employee_rewards alter column points set default 0;
alter table public.employee_rewards alter column reward_date set default CURRENT_DATE;
alter table public.follow_up_issues alter column created_at set default now();
alter table public.follow_up_issues alter column id set default gen_random_uuid();
alter table public.follow_up_issues alter column status set default 'open'::text;
alter table public.follow_up_reviews alter column reviewed_at set default now();
alter table public.fuel_shrink_days alter column updated_at set default now();
alter table public.fuel_shrink_days alter column updated_by set default auth.uid();
alter table public.fuel_shrink_uploads alter column changed_count set default 0;
alter table public.fuel_shrink_uploads alter column created_at set default now();
alter table public.fuel_shrink_uploads alter column day_count set default 0;
alter table public.fuel_shrink_uploads alter column id set default gen_random_uuid();
alter table public.fuel_shrink_uploads alter column photos set default '{}'::text[];
alter table public.fuel_shrink_uploads alter column source set default 'photo'::text;
alter table public.fuel_shrink_uploads alter column uploaded_by set default auth.uid();
alter table public.grocery_item_links alter column created_at set default now();
alter table public.grocery_item_links alter column created_by set default auth.uid();
alter table public.grocery_item_links alter column id set default gen_random_uuid();
alter table public.grocery_orders alter column created_at set default now();
alter table public.grocery_orders alter column created_by set default auth.uid();
alter table public.grocery_orders alter column id set default gen_random_uuid();
alter table public.grocery_orders alter column kind set default 'placed'::text;
alter table public.grocery_orders alter column lines set default '[]'::jsonb;
alter table public.grocery_orders alter column source set default 'storeops'::text;
alter table public.grocery_orders alter column total_packs set default 0;
alter table public.grocery_sales_imports alter column created_at set default now();
alter table public.grocery_sales_imports alter column created_by set default auth.uid();
alter table public.grocery_sales_imports alter column id set default gen_random_uuid();
alter table public.grocery_sales_imports alter column line_count set default 0;
alter table public.grocery_sales_imports alter column units set default 0;
alter table public.grocery_sales alter column id set default nextval('grocery_sales_id_seq'::regclass);
alter table public.invoice_email_log alter column created_at set default now();
alter table public.invoice_email_log alter column id set default gen_random_uuid();
alter table public.invoice_email_log alter column trusted set default false;
alter table public.invoice_submissions alter column created_at set default now();
alter table public.invoice_submissions alter column id set default gen_random_uuid();
alter table public.invoice_submissions alter column original_paths set default '{}'::text[];
alter table public.invoice_submissions alter column page_paths set default '{}'::text[];
alter table public.invoice_submissions alter column review_flags set default '{}'::text[];
alter table public.invoice_submissions alter column status set default 'uploading'::text;
alter table public.lotto_games alter column created_at set default now();
alter table public.lotto_games alter column created_by set default auth.uid();
alter table public.lotto_games alter column updated_at set default now();
alter table public.note_attachments alter column created_at set default now();
alter table public.note_attachments alter column id set default gen_random_uuid();
alter table public.note_attachments alter column owner_id set default auth.uid();
alter table public.note_links alter column created_at set default now();
alter table public.note_links alter column id set default gen_random_uuid();
alter table public.note_links alter column owner_id set default auth.uid();
alter table public.note_notebooks alter column area set default 'work'::text;
alter table public.note_notebooks alter column color set default '#2563eb'::text;
alter table public.note_notebooks alter column created_at set default now();
alter table public.note_notebooks alter column id set default gen_random_uuid();
alter table public.note_notebooks alter column owner_id set default auth.uid();
alter table public.note_notebooks alter column sort set default 0;
alter table public.note_pages alter column body_html set default ''::text;
alter table public.note_pages alter column body_text set default ''::text;
alter table public.note_pages alter column created_at set default now();
alter table public.note_pages alter column favourite set default false;
alter table public.note_pages alter column id set default gen_random_uuid();
alter table public.note_pages alter column is_template set default false;
alter table public.note_pages alter column owner_id set default auth.uid();
alter table public.note_pages alter column sort set default 0;
alter table public.note_pages alter column title set default ''::text;
alter table public.note_pages alter column updated_at set default now();
alter table public.note_sections alter column created_at set default now();
alter table public.note_sections alter column id set default gen_random_uuid();
alter table public.note_sections alter column owner_id set default auth.uid();
alter table public.note_sections alter column sort set default 0;
alter table public.note_shares alter column created_at set default now();
alter table public.note_shares alter column id set default gen_random_uuid();
alter table public.note_shares alter column owner_id set default auth.uid();
alter table public.notifications alter column created_at set default now();
alter table public.notifications alter column id set default gen_random_uuid();
alter table public.notifications alter column notification_type set default 'task'::text;
alter table public.pay_stubs alter column created_at set default now();
alter table public.pay_stubs alter column id set default gen_random_uuid();
alter table public.pay_stubs alter column lines set default '[]'::jsonb;
alter table public.pay_stubs alter column reg_amount set default 0;
alter table public.pay_stubs alter column reg_hours set default 0;
alter table public.pay_stubs alter column stat_amount set default 0;
alter table public.pay_stubs alter column uploaded_by set default auth.uid();
alter table public.pay_stubs alter column vac_amount set default 0;
alter table public.payroll_employees alter column no_login set default false;
alter table public.payroll_employees alter column salaried set default false;
alter table public.payroll_employees alter column updated_at set default now();
alter table public.payroll_employees alter column vac_mode set default 'paid'::text;
alter table public.payroll_employees alter column vac_pct set default 4;
alter table public.payroll_final_weeks alter column uploaded_at set default now();
alter table public.payroll_fixes alter column missed set default false;
alter table public.payroll_fixes alter column uncertain set default false;
alter table public.payroll_fixes alter column updated_at set default now();
alter table public.payroll_hours alter column created_at set default now();
alter table public.payroll_hours alter column id set default gen_random_uuid();
alter table public.payroll_periods alter column submitted_by set default auth.uid();
alter table public.payroll_settings alter column updated_at set default now();
alter table public.pc_items alter column added_at set default now();
alter table public.pc_items alter column added_by set default auth.uid();
alter table public.planner_days alter column answered_at set default now();
alter table public.planner_days alter column owner_id set default auth.uid();
alter table public.planner_days alter column skipped set default false;
alter table public.planner_events alter column area set default 'work'::text;
alter table public.planner_events alter column created_at set default now();
alter table public.planner_events alter column id set default gen_random_uuid();
alter table public.planner_events alter column owner_id set default auth.uid();
alter table public.planner_goals alter column area set default 'work'::text;
alter table public.planner_goals alter column created_at set default now();
alter table public.planner_goals alter column horizon set default 'short'::text;
alter table public.planner_goals alter column id set default gen_random_uuid();
alter table public.planner_goals alter column owner_id set default auth.uid();
alter table public.planner_goals alter column progress set default 0;
alter table public.planner_goals alter column status set default 'active'::text;
alter table public.planner_todos alter column area set default 'work'::text;
alter table public.planner_todos alter column created_at set default now();
alter table public.planner_todos alter column horizon set default 'short'::text;
alter table public.planner_todos alter column id set default gen_random_uuid();
alter table public.planner_todos alter column owner_id set default auth.uid();
alter table public.planner_todos alter column status set default 'open'::text;
alter table public.price_check_runs alter column blocked set default 0;
alter table public.price_check_runs alter column failed set default 0;
alter table public.price_check_runs alter column id set default gen_random_uuid();
alter table public.price_check_runs alter column ok set default 0;
alter table public.price_check_runs alter column planned set default 0;
alter table public.price_check_runs alter column started_at set default now();
alter table public.price_checks alter column checked_at set default now();
alter table public.price_checks alter column created_by set default auth.uid();
alter table public.price_checks alter column id set default nextval('price_checks_id_seq'::regclass);
alter table public.price_checks alter column in_stock set default 'unknown'::text;
alter table public.price_checks alter column price_date set default ((now() AT TIME ZONE 'America/Toronto'::text))::date;
alter table public.price_checks alter column status set default 'ok'::text;
alter table public.profiles alter column active set default true;
alter table public.profiles alter column can_change_password set default true;
alter table public.profiles alter column created_at set default now();
alter table public.profiles alter column lead_perms set default '{payroll}'::text[];
alter table public.profiles alter column role set default 'employee'::text;
alter table public.profiles alter column team_lead set default false;
alter table public.purchase_invoice_items alter column id set default gen_random_uuid();
alter table public.purchase_invoices alter column created_at set default now();
alter table public.purchase_invoices alter column id set default gen_random_uuid();
alter table public.push_subscriptions alter column created_at set default now();
alter table public.push_subscriptions alter column id set default gen_random_uuid();
alter table public.push_subscriptions alter column updated_at set default now();
alter table public.sales_reports alter column id set default gen_random_uuid();
alter table public.sales_reports alter column last_received_at set default now();
alter table public.sales_reports alter column receive_count set default 1;
alter table public.sales_reports alter column received_at set default now();
alter table public.sales_reports alter column report_type set default 'sales_mix'::text;
alter table public.sales_reports alter column source set default 'collector'::text;
alter table public.sales_reports alter column status set default 'stored'::text;
alter table public.salesmix_devices alter column created_at set default now();
alter table public.salesmix_devices alter column id set default gen_random_uuid();
alter table public.schedule_changes alter column changed_by set default auth.uid();
alter table public.schedule_changes alter column created_at set default now();
alter table public.schedule_changes alter column id set default gen_random_uuid();
alter table public.schedule_changes alter column reason set default 'late'::text;
alter table public.schedules alter column created_at set default now();
alter table public.schedules alter column id set default gen_random_uuid();
alter table public.shift_categories alter column created_at set default now();
alter table public.shift_categories alter column id set default gen_random_uuid();
alter table public.shift_notes alter column created_at set default now();
alter table public.shift_notes alter column id set default gen_random_uuid();
alter table public.shift_notes alter column work_date set default CURRENT_DATE;
alter table public.shift_offers alter column created_at set default now();
alter table public.shift_offers alter column id set default gen_random_uuid();
alter table public.shift_offers alter column status set default 'pending'::text;
alter table public.shift_template_tasks alter column active set default true;
alter table public.shift_template_tasks alter column id set default gen_random_uuid();
alter table public.shift_template_tasks alter column photo_required set default false;
alter table public.shift_template_tasks alter column sort_order set default 0;
alter table public.shift_templates alter column created_at set default now();
alter table public.shift_templates alter column id set default gen_random_uuid();
alter table public.shift_transfers alter column id set default gen_random_uuid();
alter table public.shift_transfers alter column transferred_at set default now();
alter table public.smoke_orders alter column cartons set default 0;
alter table public.smoke_orders alter column created_at set default now();
alter table public.smoke_orders alter column created_by set default auth.uid();
alter table public.smoke_orders alter column id set default gen_random_uuid();
alter table public.smoke_orders alter column lines set default '[]'::jsonb;
alter table public.smoke_orders alter column status set default 'exported'::text;
alter table public.smoke_orders alter column supplier set default 'coremark'::text;
alter table public.smoke_products alter column active set default true;
alter table public.smoke_products alter column aliases set default '{}'::text[];
alter table public.smoke_products alter column carton_upcs set default '{}'::text[];
alter table public.smoke_products alter column created_at set default now();
alter table public.smoke_products alter column id set default gen_random_uuid();
alter table public.smoke_products alter column kind set default 'cigarettes'::text;
alter table public.smoke_products alter column pack_upcs set default '{}'::text[];
alter table public.smoke_products alter column sort set default 0;
alter table public.smoke_transfers alter column created_at set default now();
alter table public.smoke_transfers alter column created_by set default auth.uid();
alter table public.smoke_transfers alter column id set default gen_random_uuid();
alter table public.smoke_transfers alter column move_date set default CURRENT_DATE;
alter table public.smoke_weekly alter column counts set default '[]'::jsonb;
alter table public.smoke_weekly alter column created_at set default now();
alter table public.smoke_weekly alter column created_by set default auth.uid();
alter table public.smoke_weekly alter column id set default gen_random_uuid();
alter table public.smoke_weekly alter column photos set default '{}'::jsonb;
alter table public.smoke_weekly alter column results set default '{}'::jsonb;
alter table public.smoke_weekly alter column sales set default '{}'::jsonb;
alter table public.smoke_weekly alter column status set default 'draft'::text;
alter table public.smoke_weekly alter column updated_at set default now();
alter table public.source_items alter column created_at set default now();
alter table public.source_items alter column id set default gen_random_uuid();
alter table public.source_items alter column status set default 'proposed'::text;
alter table public.source_items alter column units_per_pack set default 1;
alter table public.source_items alter column updated_at set default now();
alter table public.staff_availability alter column available set default true;
alter table public.staff_availability alter column id set default gen_random_uuid();
alter table public.staff_availability alter column updated_at set default now();
alter table public.staff_notes alter column updated_at set default now();
alter table public.staff_shift_moves alter column id set default gen_random_uuid();
alter table public.staff_shift_moves alter column moved_at set default now();
alter table public.staff_sick_calls alter column created_at set default now();
alter table public.staff_sick_calls alter column created_by set default auth.uid();
alter table public.staff_sick_calls alter column id set default gen_random_uuid();
alter table public.staff_sick_calls alter column reason set default 'Sick'::text;
alter table public.staff_tab_entries alter column created_at set default now();
alter table public.staff_tab_entries alter column id set default gen_random_uuid();
alter table public.staff_tab_entries alter column qty set default 1;
alter table public.staff_tab_entries alter column taken_on set default ((now() AT TIME ZONE 'America/Toronto'::text))::date;
alter table public.store_hours alter column id set default gen_random_uuid();
alter table public.storeops_settings alter column updated_at set default now();
alter table public.stores alter column created_at set default now();
alter table public.stores alter column id set default gen_random_uuid();
alter table public.stores alter column timezone set default 'America/Toronto'::text;
alter table public.supply_reports alter column created_at set default now();
alter table public.supply_reports alter column id set default gen_random_uuid();
alter table public.supply_reports alter column kind set default 'supply'::text;
alter table public.supply_reports alter column reported_by set default auth.uid();
alter table public.supply_reports alter column status set default 'open'::text;
alter table public.supply_reports alter column urgency set default 'low'::text;
alter table public.tab_barcode_links alter column id set default gen_random_uuid();
alter table public.tab_barcode_links alter column status set default 'pending'::text;
alter table public.tab_barcode_links alter column suggested_at set default now();
alter table public.tab_items alter column from_pricebook set default false;
alter table public.tab_items alter column match_status set default 'none'::text;
alter table public.tab_items alter column order_skip set default false;
alter table public.tab_items alter column updated_at set default now();
alter table public.tag_requests alter column added_by set default auth.uid();
alter table public.tag_requests alter column created_at set default now();
alter table public.tag_requests alter column id set default gen_random_uuid();
alter table public.task_assignments alter column id set default gen_random_uuid();
alter table public.task_assignments alter column status set default 'pending'::text;
alter table public.task_proof alter column captured_at set default now();
alter table public.task_proof alter column created_at set default now();
alter table public.task_proof alter column id set default gen_random_uuid();
alter table public.tasks alter column active set default true;
alter table public.tasks alter column created_at set default now();
alter table public.tasks alter column days_of_week set default ARRAY[(0)::smallint, (1)::smallint, (2)::smallint, (3)::smallint, (4)::smallint, (5)::smallint, (6)::smallint];
alter table public.tasks alter column id set default gen_random_uuid();
alter table public.tasks alter column photo_required set default false;
alter table public.tasks alter column priority set default 'normal'::text;
alter table public.tasks alter column shift_name set default 'All'::text;
alter table public.tasks alter column source set default 'manual'::text;
alter table public.time_entries alter column break_minutes set default 0;
alter table public.time_entries alter column clock_in set default now();
alter table public.time_entries alter column created_at set default now();
alter table public.time_entries alter column id set default gen_random_uuid();
alter table public.time_entries alter column outside_operating_hours set default false;
alter table public.time_entries alter column status set default 'open'::text;
alter table public.time_off_requests alter column created_at set default now();
alter table public.time_off_requests alter column id set default gen_random_uuid();
alter table public.time_off_requests alter column status set default 'pending'::text;
alter table public.tobacco_programs alter column created_at set default now();
alter table public.tobacco_programs alter column id set default gen_random_uuid();
alter table public.tobacco_programs alter column programs set default '[]'::jsonb;
alter table public.tobacco_programs alter column province set default 'ON'::text;
alter table public.tobacco_programs alter column uploaded_by set default auth.uid();
alter table public.training_articles alter column active set default true;
alter table public.training_articles alter column created_at set default now();
alter table public.training_articles alter column faq set default false;
alter table public.training_articles alter column id set default gen_random_uuid();
alter table public.training_articles alter column tags set default '{}'::text[];
alter table public.training_articles alter column updated_at set default now();
alter table public.training_signoffs alter column assigned_at set default now();
alter table public.training_signoffs alter column id set default gen_random_uuid();
alter table public.training_steps alter column id set default gen_random_uuid();
alter table public.trend_snapshots alter column updated_at set default now();

-- ===== Sequence owners =====
alter sequence public.grocery_sales_id_seq owned by public.grocery_sales.id;
alter sequence public.price_checks_id_seq owned by public.price_checks.id;

-- ===== Primary keys =====
alter table public.alcohol_delivery_checks add constraint alcohol_delivery_checks_pkey PRIMARY KEY (id);
alter table public.alcohol_imports add constraint alcohol_imports_pkey PRIMARY KEY (id);
alter table public.alcohol_orders add constraint alcohol_orders_pkey PRIMARY KEY (id);
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_pkey PRIMARY KEY (id);
alter table public.alcohol_products add constraint alcohol_products_pkey PRIMARY KEY (id);
alter table public.alcohol_sales_lines add constraint alcohol_sales_lines_pkey PRIMARY KEY (import_id, product_id);
alter table public.alcohol_stock_events add constraint alcohol_stock_events_pkey PRIMARY KEY (id);
alter table public.buy_sources add constraint buy_sources_pkey PRIMARY KEY (id);
alter table public.calendar_event_done add constraint calendar_event_done_pkey PRIMARY KEY (event_id, occurrence_date);
alter table public.calendar_events add constraint calendar_events_pkey PRIMARY KEY (id);
alter table public.chat_channels add constraint chat_channels_pkey PRIMARY KEY (id);
alter table public.chat_messages add constraint chat_messages_pkey PRIMARY KEY (id);
alter table public.ct_charge_summaries add constraint ct_charge_summaries_pkey PRIMARY KEY (id);
alter table public.ct_statement_inbox add constraint ct_statement_inbox_pkey PRIMARY KEY (id);
alter table public.daily_paperwork add constraint daily_paperwork_pkey PRIMARY KEY (id);
alter table public.employee_rewards add constraint employee_rewards_pkey PRIMARY KEY (id);
alter table public.follow_up_issues add constraint follow_up_issues_pkey PRIMARY KEY (id);
alter table public.follow_up_reviews add constraint follow_up_reviews_pkey PRIMARY KEY (assignment_id);
alter table public.fuel_shrink_days add constraint fuel_shrink_days_pkey PRIMARY KEY (store_id, log_date);
alter table public.fuel_shrink_uploads add constraint fuel_shrink_uploads_pkey PRIMARY KEY (id);
alter table public.grocery_item_links add constraint grocery_item_links_pkey PRIMARY KEY (id);
alter table public.grocery_orders add constraint grocery_orders_pkey PRIMARY KEY (id);
alter table public.grocery_sales_imports add constraint grocery_sales_imports_pkey PRIMARY KEY (id);
alter table public.grocery_sales add constraint grocery_sales_pkey PRIMARY KEY (id);
alter table public.invoice_email_log add constraint invoice_email_log_pkey PRIMARY KEY (id);
alter table public.invoice_submissions add constraint invoice_submissions_pkey PRIMARY KEY (id);
alter table public.invoice_upload_permissions add constraint invoice_upload_permissions_pkey PRIMARY KEY (employee_id);
alter table public.lotto_games add constraint lotto_games_pkey PRIMARY KEY (game_no);
alter table public.note_attachments add constraint note_attachments_pkey PRIMARY KEY (id);
alter table public.note_links add constraint note_links_pkey PRIMARY KEY (id);
alter table public.note_notebooks add constraint note_notebooks_pkey PRIMARY KEY (id);
alter table public.note_pages add constraint note_pages_pkey PRIMARY KEY (id);
alter table public.note_sections add constraint note_sections_pkey PRIMARY KEY (id);
alter table public.note_shares add constraint note_shares_pkey PRIMARY KEY (id);
alter table public.notifications add constraint notifications_pkey PRIMARY KEY (id);
alter table public.pay_stubs add constraint pay_stubs_pkey PRIMARY KEY (id);
alter table public.payroll_employees add constraint payroll_employees_pkey PRIMARY KEY (employee_no);
alter table public.payroll_final_weeks add constraint payroll_final_weeks_pkey PRIMARY KEY (store_id, week_start);
alter table public.payroll_fixes add constraint payroll_fixes_pkey PRIMARY KEY (employee_id, work_date);
alter table public.payroll_hours add constraint payroll_hours_pkey PRIMARY KEY (id);
alter table public.payroll_periods add constraint payroll_periods_pkey PRIMARY KEY (period_start);
alter table public.payroll_settings add constraint payroll_settings_pkey PRIMARY KEY (key);
alter table public.pc_items add constraint pc_items_pkey PRIMARY KEY (barcode);
alter table public.planner_days add constraint planner_days_pkey PRIMARY KEY (owner_id, day);
alter table public.planner_events add constraint planner_events_pkey PRIMARY KEY (id);
alter table public.planner_goals add constraint planner_goals_pkey PRIMARY KEY (id);
alter table public.planner_todos add constraint planner_todos_pkey PRIMARY KEY (id);
alter table public.price_check_runs add constraint price_check_runs_pkey PRIMARY KEY (id);
alter table public.price_checks add constraint price_checks_pkey PRIMARY KEY (id);
alter table public.profiles add constraint profiles_pkey PRIMARY KEY (id);
alter table public.purchase_invoice_items add constraint purchase_invoice_items_pkey PRIMARY KEY (id);
alter table public.purchase_invoices add constraint purchase_invoices_pkey PRIMARY KEY (id);
alter table public.push_subscriptions add constraint push_subscriptions_pkey PRIMARY KEY (id);
alter table public.sales_reports add constraint sales_reports_pkey PRIMARY KEY (id);
alter table public.salesmix_devices add constraint salesmix_devices_pkey PRIMARY KEY (id);
alter table public.schedule_changes add constraint schedule_changes_pkey PRIMARY KEY (id);
alter table public.schedules add constraint schedules_pkey PRIMARY KEY (id);
alter table public.shift_categories add constraint shift_categories_pkey PRIMARY KEY (id);
alter table public.shift_notes add constraint shift_notes_pkey PRIMARY KEY (id);
alter table public.shift_offers add constraint shift_offers_pkey PRIMARY KEY (id);
alter table public.shift_template_tasks add constraint shift_template_tasks_pkey PRIMARY KEY (id);
alter table public.shift_templates add constraint shift_templates_pkey PRIMARY KEY (id);
alter table public.shift_transfers add constraint shift_transfers_pkey PRIMARY KEY (id);
alter table public.smoke_orders add constraint smoke_orders_pkey PRIMARY KEY (id);
alter table public.smoke_products add constraint smoke_products_pkey PRIMARY KEY (id);
alter table public.smoke_transfers add constraint smoke_transfers_pkey PRIMARY KEY (id);
alter table public.smoke_weekly add constraint smoke_weekly_pkey PRIMARY KEY (id);
alter table public.source_items add constraint source_items_pkey PRIMARY KEY (id);
alter table public.staff_availability add constraint staff_availability_pkey PRIMARY KEY (id);
alter table public.staff_notes add constraint staff_notes_pkey PRIMARY KEY (employee_id);
alter table public.staff_shift_moves add constraint staff_shift_moves_pkey PRIMARY KEY (id);
alter table public.staff_sick_calls add constraint staff_sick_calls_pkey PRIMARY KEY (id);
alter table public.staff_tab_entries add constraint staff_tab_entries_pkey PRIMARY KEY (id);
alter table public.stat_holidays add constraint stat_holidays_pkey PRIMARY KEY (holiday_date);
alter table public.store_hours add constraint store_hours_pkey PRIMARY KEY (id);
alter table public.storeops_settings add constraint storeops_settings_pkey PRIMARY KEY (key);
alter table public.stores add constraint stores_pkey PRIMARY KEY (id);
alter table public.supply_reports add constraint supply_reports_pkey PRIMARY KEY (id);
alter table public.tab_barcode_links add constraint tab_barcode_links_pkey PRIMARY KEY (id);
alter table public.tab_items add constraint tab_items_pkey PRIMARY KEY (barcode);
alter table public.tag_requests add constraint tag_requests_pkey PRIMARY KEY (id);
alter table public.task_assignments add constraint task_assignments_pkey PRIMARY KEY (id);
alter table public.task_proof add constraint task_proof_pkey PRIMARY KEY (id);
alter table public.tasks add constraint tasks_pkey PRIMARY KEY (id);
alter table public.time_entries add constraint time_entries_pkey PRIMARY KEY (id);
alter table public.time_off_requests add constraint time_off_requests_pkey PRIMARY KEY (id);
alter table public.tobacco_programs add constraint tobacco_programs_pkey PRIMARY KEY (id);
alter table public.training_articles add constraint training_articles_pkey PRIMARY KEY (id);
alter table public.training_signoffs add constraint training_signoffs_pkey PRIMARY KEY (id);
alter table public.training_steps add constraint training_steps_pkey PRIMARY KEY (id);
alter table public.trend_snapshots add constraint trend_snapshots_pkey PRIMARY KEY (store_id, day);

-- ===== Unique and check constraints =====
alter table public.alcohol_delivery_checks add constraint alcohol_delivery_checks_import_id_key UNIQUE (import_id);
alter table public.alcohol_delivery_checks add constraint alcohol_delivery_checks_supplier_check CHECK ((supplier = ANY (ARRAY['beer_store'::text, 'lcbo'::text])));
alter table public.alcohol_imports add constraint alcohol_imports_check CHECK (((kind <> 'sales_mix'::text) OR ((period_start IS NOT NULL) AND (period_end IS NOT NULL) AND (period_end >= period_start))));
alter table public.alcohol_imports add constraint alcohol_imports_check1 CHECK (((kind = 'sales_mix'::text) OR ((doc_ref IS NOT NULL) AND (length(TRIM(BOTH FROM doc_ref)) > 0))));
alter table public.alcohol_imports add constraint alcohol_imports_file_sha256_check CHECK ((file_sha256 ~ '^[0-9a-f]{64}$'::text));
alter table public.alcohol_imports add constraint alcohol_imports_kind_check CHECK ((kind = ANY (ARRAY['sales_mix'::text, 'beer_store'::text, 'lcbo'::text])));
alter table public.alcohol_imports add constraint alcohol_imports_store_id_file_sha256_key UNIQUE (store_id, file_sha256);
alter table public.alcohol_orders add constraint alcohol_orders_status_check CHECK ((status = ANY (ARRAY['open'::text, 'received'::text, 'cancelled'::text])));
alter table public.alcohol_orders add constraint alcohol_orders_supplier_check CHECK ((supplier = ANY (ARRAY['beer_store'::text, 'lcbo'::text])));
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_alias_key_check CHECK ((length(alias_key) > 0));
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_packs_per_unit_check CHECK ((packs_per_unit > (0)::numeric));
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_source_check CHECK ((source = ANY (ARRAY['pos'::text, 'beer_store'::text, 'lcbo'::text])));
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_store_id_source_alias_key_key UNIQUE (store_id, source, alias_key);
alter table public.alcohol_products add constraint alcohol_products_id_store_id_key UNIQUE (id, store_id);
alter table public.alcohol_products add constraint alcohol_products_name_check CHECK ((length(TRIM(BOTH FROM name)) > 0));
alter table public.alcohol_products add constraint alcohol_products_parent_not_self CHECK (((parent_product_id IS NULL) OR (parent_product_id <> id)));
alter table public.alcohol_products add constraint alcohol_products_retail_units_per_pack_check CHECK ((retail_units_per_pack > 0));
alter table public.alcohol_products add constraint alcohol_products_supplier_chk CHECK ((supplier = ANY (ARRAY['beer_store'::text, 'lcbo'::text, 'other'::text])));
alter table public.alcohol_products add constraint alcohol_products_supplier_packs_per_case_check CHECK ((supplier_packs_per_case > 0));
alter table public.alcohol_products add constraint alcohol_products_target_packs_check CHECK (((target_packs IS NULL) OR ((target_packs > (0)::numeric) AND (target_packs <= (100000)::numeric))));
alter table public.alcohol_products add constraint alcohol_products_target_weeks_check CHECK (((target_weeks > (0)::numeric) AND (target_weeks <= (26)::numeric)));
alter table public.alcohol_products add constraint alcohol_products_weekly_sales_packs_check CHECK ((weekly_sales_packs >= (0)::numeric));
alter table public.alcohol_sales_lines add constraint alcohol_sales_lines_packs_check CHECK ((packs >= (0)::numeric));
alter table public.alcohol_stock_events add constraint alcohol_stock_events_check CHECK (((event_type <> 'receipt'::text) OR (quantity_packs > (0)::numeric)));
alter table public.alcohol_stock_events add constraint alcohol_stock_events_check1 CHECK (((event_type <> 'sale'::text) OR (quantity_packs < (0)::numeric)));
alter table public.alcohol_stock_events add constraint alcohol_stock_events_event_type_check CHECK ((event_type = ANY (ARRAY['opening'::text, 'receipt'::text, 'sale'::text, 'adjustment'::text])));
alter table public.buy_sources add constraint buy_sources_delivery_check CHECK ((delivery = ANY (ARRAY['delivery'::text, 'pickup'::text, 'in_store'::text])));
alter table public.buy_sources add constraint buy_sources_fee_flat_check CHECK ((fee_flat >= (0)::numeric));
alter table public.buy_sources add constraint buy_sources_key_check CHECK ((key ~ '^[a-z0-9_]{2,30}$'::text));
alter table public.buy_sources add constraint buy_sources_key_key UNIQUE (key);
alter table public.buy_sources add constraint buy_sources_kind_check CHECK ((kind = ANY (ARRAY['wholesale'::text, 'retail'::text])));
alter table public.buy_sources add constraint buy_sources_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 60)));
alter table public.buy_sources add constraint buy_sources_order_weekday_check CHECK (((order_weekday >= 0) AND (order_weekday <= 6)));
alter table public.buy_sources add constraint buy_sources_pickup_weekday_check CHECK (((pickup_weekday >= 0) AND (pickup_weekday <= 6)));
alter table public.buy_sources add constraint buy_sources_price_method_check CHECK ((price_method = ANY (ARRAY['pricebook'::text, 'web'::text, 'manual'::text])));
alter table public.buy_sources add constraint buy_sources_trip_threshold_check CHECK ((trip_threshold >= (0)::numeric));
alter table public.calendar_events add constraint calendar_events_assignment_rule_check CHECK ((assignment_rule = ANY (ARRAY['next'::text, 'first'::text, 'last'::text, 'shift'::text])));
alter table public.chat_channels add constraint chat_channels_channel_type_check CHECK ((channel_type = ANY (ARRAY['team'::text, 'announcement'::text, 'management'::text, 'shift'::text])));
alter table public.ct_charge_summaries add constraint ct_charge_summaries_store_id_summary_no_key UNIQUE (store_id, summary_no);
alter table public.ct_statement_inbox add constraint ct_statement_inbox_sha256_key UNIQUE (sha256);
alter table public.daily_paperwork add constraint daily_paperwork_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'reviewed'::text])));
alter table public.daily_paperwork add constraint daily_paperwork_store_id_business_date_key UNIQUE (store_id, business_date);
alter table public.follow_up_issues add constraint follow_up_issues_status_check CHECK ((status = ANY (ARRAY['open'::text, 'resolved'::text])));
alter table public.fuel_shrink_uploads add constraint fuel_shrink_uploads_source_check CHECK ((source = ANY (ARRAY['photo'::text, 'excel'::text])));
alter table public.grocery_item_links add constraint grocery_item_links_supkey_line_key_key UNIQUE (supkey, line_key);
alter table public.grocery_orders add constraint grocery_orders_kind_check CHECK ((kind = ANY (ARRAY['placed'::text, 'start'::text])));
alter table public.grocery_orders add constraint grocery_orders_source_check CHECK ((source = ANY (ARRAY['storeops'::text, 'invoice'::text, 'start'::text])));
alter table public.grocery_sales_imports add constraint grocery_sales_imports_check CHECK ((period_end >= period_start));
alter table public.grocery_sales_imports add constraint grocery_sales_imports_store_id_file_sha256_key UNIQUE (store_id, file_sha256);
alter table public.invoice_email_log add constraint invoice_email_log_attachment_sha256_key UNIQUE (attachment_sha256);
alter table public.invoice_submissions add constraint invoice_submissions_payment_method_check CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['cash'::text, 'on_account'::text, 'credit_card'::text, 'cheque'::text, 'unsure'::text]))));
alter table public.invoice_submissions add constraint invoice_submissions_status_check CHECK ((status = ANY (ARRAY['uploading'::text, 'ready'::text, 'processing'::text, 'review'::text, 'failed'::text, 'approved'::text, 'rejected'::text])));
alter table public.invoice_submissions add constraint invoice_submissions_storage_path_key UNIQUE (storage_path);
alter table public.lotto_games add constraint lotto_games_game_no_check CHECK ((game_no ~ '^[0-9]{2,6}$'::text));
alter table public.lotto_games add constraint lotto_games_price_check CHECK ((price = ANY (ARRAY[(1)::numeric, (2)::numeric, (3)::numeric, (4)::numeric, (5)::numeric, (10)::numeric, (20)::numeric, (30)::numeric, (50)::numeric, (100)::numeric])));
alter table public.note_links add constraint note_links_kind_check CHECK ((kind = ANY (ARRAY['supplier'::text, 'invoice'::text])));
alter table public.note_links add constraint note_links_page_id_kind_ref_key UNIQUE (page_id, kind, ref);
alter table public.note_notebooks add constraint note_notebooks_area_check CHECK ((area = ANY (ARRAY['work'::text, 'personal'::text])));
alter table public.note_notebooks add constraint note_notebooks_title_check CHECK ((length(TRIM(BOTH FROM title)) > 0));
alter table public.note_sections add constraint note_sections_title_check CHECK ((length(TRIM(BOTH FROM title)) > 0));
alter table public.note_shares add constraint note_shares_page_id_shared_with_key UNIQUE (page_id, shared_with);
alter table public.pay_stubs add constraint pay_stubs_sequence_no_key UNIQUE (sequence_no);
alter table public.payroll_fixes add constraint payroll_fixes_minutes_check CHECK (((minutes >= 0) AND (minutes <= 1440)));
alter table public.pc_items add constraint pc_items_shelf_life_days_check CHECK ((shelf_life_days > 0));
alter table public.planner_events add constraint planner_events_area_check CHECK ((area = ANY (ARRAY['work'::text, 'personal'::text])));
alter table public.planner_goals add constraint planner_goals_area_check CHECK ((area = ANY (ARRAY['work'::text, 'personal'::text])));
alter table public.planner_goals add constraint planner_goals_horizon_check CHECK ((horizon = ANY (ARRAY['short'::text, 'long'::text])));
alter table public.planner_goals add constraint planner_goals_progress_check CHECK (((progress >= 0) AND (progress <= 100)));
alter table public.planner_goals add constraint planner_goals_status_check CHECK ((status = ANY (ARRAY['active'::text, 'done'::text, 'dropped'::text])));
alter table public.planner_todos add constraint planner_todos_area_check CHECK ((area = ANY (ARRAY['work'::text, 'personal'::text])));
alter table public.planner_todos add constraint planner_todos_horizon_check CHECK ((horizon = ANY (ARRAY['short'::text, 'long'::text])));
alter table public.planner_todos add constraint planner_todos_status_check CHECK ((status = ANY (ARRAY['open'::text, 'done'::text, 'dropped'::text])));
alter table public.price_checks add constraint price_checks_check CHECK (((status <> 'ok'::text) OR (regular_price IS NOT NULL) OR (sale_price IS NOT NULL) OR (multibuy_price IS NOT NULL)));
alter table public.price_checks add constraint price_checks_check1 CHECK (((multibuy_qty IS NULL) = (multibuy_price IS NULL)));
alter table public.price_checks add constraint price_checks_in_stock_check CHECK ((in_stock = ANY (ARRAY['yes'::text, 'no'::text, 'unknown'::text])));
alter table public.price_checks add constraint price_checks_limit_qty_check CHECK ((limit_qty >= 1));
alter table public.price_checks add constraint price_checks_method_check CHECK ((method = ANY (ARRAY['web'::text, 'pricebook'::text, 'invoice'::text, 'receipt'::text, 'flyer'::text, 'manual'::text])));
alter table public.price_checks add constraint price_checks_multibuy_price_check CHECK ((multibuy_price >= (0)::numeric));
alter table public.price_checks add constraint price_checks_multibuy_qty_check CHECK ((multibuy_qty >= 2));
alter table public.price_checks add constraint price_checks_regular_price_check CHECK ((regular_price >= (0)::numeric));
alter table public.price_checks add constraint price_checks_sale_price_check CHECK ((sale_price >= (0)::numeric));
alter table public.price_checks add constraint price_checks_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'not_found'::text, 'changed'::text, 'blocked'::text, 'error'::text])));
alter table public.profiles add constraint profiles_password_changed_by_check CHECK ((password_changed_by = ANY (ARRAY['owner'::text, 'self'::text])));
alter table public.profiles add constraint profiles_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'employee'::text])));
alter table public.purchase_invoice_items add constraint purchase_invoice_items_case_cost_check CHECK ((case_cost >= (0)::numeric));
alter table public.purchase_invoice_items add constraint purchase_invoice_items_invoice_id_line_number_key UNIQUE (invoice_id, line_number);
alter table public.purchase_invoice_items add constraint purchase_invoice_items_quantity_cases_check CHECK ((quantity_cases > (0)::numeric));
alter table public.purchase_invoice_items add constraint purchase_invoice_items_units_per_case_check CHECK ((units_per_case > 0));
alter table public.purchase_invoices add constraint purchase_invoices_payment_method_check CHECK (((payment_method IS NULL) OR (payment_method = ANY (ARRAY['cash'::text, 'on_account'::text, 'credit_card'::text, 'cheque'::text, 'unsure'::text]))));
alter table public.purchase_invoices add constraint purchase_invoices_store_id_supplier_invoice_number_key UNIQUE (store_id, supplier, invoice_number);
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_key UNIQUE (endpoint);
alter table public.sales_reports add constraint sales_reports_report_type_check CHECK ((report_type = 'sales_mix'::text));
alter table public.sales_reports add constraint sales_reports_sha256_check CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text));
alter table public.sales_reports add constraint sales_reports_size_bytes_check CHECK ((size_bytes > 0));
alter table public.sales_reports add constraint sales_reports_status_check CHECK ((status = ANY (ARRAY['stored'::text, 'review'::text, 'imported'::text, 'ignored'::text])));
alter table public.sales_reports add constraint sales_reports_store_id_report_type_business_date_sha256_key UNIQUE (store_id, report_type, business_date, sha256);
alter table public.salesmix_devices add constraint salesmix_devices_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 60)));
alter table public.salesmix_devices add constraint salesmix_devices_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text));
alter table public.salesmix_devices add constraint salesmix_devices_token_hash_key UNIQUE (token_hash);
alter table public.schedule_changes add constraint schedule_changes_field_check CHECK ((field = ANY (ARRAY['start_time'::text, 'end_time'::text])));
alter table public.schedule_changes add constraint schedule_changes_reason_check CHECK ((reason = ANY (ARRAY['late'::text, 'early'::text, 'other'::text])));
alter table public.schedules add constraint schedules_employee_id_work_date_start_time_end_time_key UNIQUE (employee_id, work_date, start_time, end_time);
alter table public.shift_offers add constraint distinct_offer_employees CHECK ((from_employee_id <> to_employee_id));
alter table public.shift_offers add constraint shift_offers_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'cancelled'::text])));
alter table public.shift_templates add constraint shift_templates_store_id_name_key UNIQUE (store_id, name);
alter table public.smoke_orders add constraint smoke_orders_status_check CHECK ((status = ANY (ARRAY['exported'::text, 'received'::text, 'cancelled'::text])));
alter table public.smoke_products add constraint smoke_products_size_check CHECK ((size = ANY (ARRAY[20, 25])));
alter table public.smoke_products add constraint smoke_products_supplier_check CHECK ((supplier = ANY (ARRAY['imperial'::text, 'coremark'::text, 'other'::text])));
alter table public.smoke_transfers add constraint smoke_transfers_check CHECK ((from_store <> to_store));
alter table public.smoke_transfers add constraint smoke_transfers_packs_check CHECK ((packs > (0)::numeric));
alter table public.smoke_weekly add constraint smoke_weekly_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'reviewed'::text])));
alter table public.smoke_weekly add constraint smoke_weekly_store_id_count_date_key UNIQUE (store_id, count_date);
alter table public.smoke_weekly add constraint smoke_weekly_week_col_check CHECK (((week_col >= 1) AND (week_col <= 5)));
alter table public.source_items add constraint source_items_proposed_by_check CHECK ((proposed_by = ANY (ARRAY['pricebook_upc'::text, 'invoice'::text, 'receipt'::text, 'search'::text, 'manual'::text])));
alter table public.source_items add constraint source_items_source_id_barcode_units_per_pack_key UNIQUE (source_id, barcode, units_per_pack);
alter table public.source_items add constraint source_items_status_check CHECK ((status = ANY (ARRAY['proposed'::text, 'verified'::text, 'broken'::text, 'not_carried'::text])));
alter table public.source_items add constraint source_items_units_per_pack_check CHECK ((units_per_pack > (0)::numeric));
alter table public.staff_availability add constraint staff_availability_check CHECK (((NOT available) OR ((start_time IS NOT NULL) AND (end_time IS NOT NULL) AND (end_time > start_time))));
alter table public.staff_availability add constraint staff_availability_day_of_week_check CHECK (((day_of_week >= 0) AND (day_of_week <= 6)));
alter table public.staff_availability add constraint staff_availability_employee_id_day_of_week_key UNIQUE (employee_id, day_of_week);
alter table public.staff_shift_moves add constraint staff_shift_moves_kind_check CHECK ((kind = ANY (ARRAY['swap'::text, 'moved'::text])));
alter table public.staff_sick_calls add constraint staff_sick_calls_check CHECK (((until_date IS NULL) OR (until_date >= sick_date)));
alter table public.staff_sick_calls add constraint staff_sick_calls_reason_check CHECK ((length(TRIM(BOTH FROM reason)) > 0));
alter table public.staff_tab_entries add constraint staff_tab_entries_qty_check CHECK (((qty > (0)::numeric) AND (qty <= (100)::numeric)));
alter table public.store_hours add constraint store_hours_day_of_week_check CHECK (((day_of_week >= 0) AND (day_of_week <= 6)));
alter table public.store_hours add constraint store_hours_store_id_day_of_week_key UNIQUE (store_id, day_of_week);
alter table public.stores add constraint stores_name_key UNIQUE (name);
alter table public.supply_reports add constraint supply_reports_item_check CHECK ((length(TRIM(BOTH FROM item)) > 0));
alter table public.supply_reports add constraint supply_reports_kind_check CHECK ((kind = ANY (ARRAY['supply'::text, 'product'::text, 'request'::text])));
alter table public.supply_reports add constraint supply_reports_status_check CHECK ((status = ANY (ARRAY['open'::text, 'ordered'::text, 'done'::text, 'dismissed'::text])));
alter table public.supply_reports add constraint supply_reports_urgency_check CHECK ((urgency = ANY (ARRAY['low'::text, 'out'::text])));
alter table public.tab_barcode_links add constraint tab_barcode_links_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'wrong'::text])));
alter table public.tag_requests add constraint tag_requests_upc_check CHECK ((upc ~ '^[0-9]{4,14}$'::text));
alter table public.task_assignments add constraint task_assignments_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'completed'::text, 'overdue'::text, 'skipped'::text])));
alter table public.task_assignments add constraint task_assignments_task_id_employee_id_work_date_key UNIQUE (task_id, employee_id, work_date);
alter table public.tasks add constraint tasks_priority_check CHECK ((priority = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text, 'critical'::text])));
alter table public.tasks add constraint tasks_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'template'::text, 'calendar'::text])));
alter table public.time_entries add constraint time_entries_break_minutes_check CHECK (((break_minutes >= 0) AND (break_minutes <= 720)));
alter table public.time_entries add constraint time_entries_check CHECK (((clock_out IS NULL) OR (clock_out > clock_in)));
alter table public.time_entries add constraint time_entries_status_check CHECK ((status = ANY (ARRAY['open'::text, 'pending'::text, 'approved'::text])));
alter table public.time_off_requests add constraint time_off_requests_check CHECK ((end_date >= start_date));
alter table public.time_off_requests add constraint time_off_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'denied'::text])));
alter table public.training_signoffs add constraint training_signoffs_article_id_employee_id_key UNIQUE (article_id, employee_id);
alter table public.training_steps add constraint training_steps_article_id_step_number_key UNIQUE (article_id, step_number);

-- ===== Indexes =====
CREATE INDEX alcohol_delivery_checks_store_idx ON public.alcohol_delivery_checks USING btree (store_id, created_at DESC);
CREATE UNIQUE INDEX alcohol_event_source_unique ON public.alcohol_stock_events USING btree (store_id, product_id, event_type, source_ref) WHERE ((source_ref IS NOT NULL) AND (source_ref <> ''::text));
CREATE INDEX alcohol_events_product_idx ON public.alcohol_stock_events USING btree (product_id, created_at);
CREATE INDEX alcohol_events_store_idx ON public.alcohol_stock_events USING btree (store_id, created_at);
CREATE UNIQUE INDEX alcohol_import_docref ON public.alcohol_imports USING btree (store_id, kind, upper(TRIM(BOTH FROM doc_ref))) WHERE (doc_ref IS NOT NULL);
CREATE INDEX alcohol_orders_store_idx ON public.alcohol_orders USING btree (store_id, supplier, status, created_at DESC);
CREATE UNIQUE INDEX alcohol_product_code_store ON public.alcohol_products USING btree (store_id, supplier, supplier_code) WHERE ((supplier_code IS NOT NULL) AND (supplier_code <> ''::text));
CREATE UNIQUE INDEX alcohol_product_upc_store ON public.alcohol_products USING btree (store_id, upc) WHERE ((upc IS NOT NULL) AND (upc <> ''::text));
CREATE INDEX chat_messages_shift_offer_idx ON public.chat_messages USING btree (shift_offer_id) WHERE (shift_offer_id IS NOT NULL);
CREATE INDEX ct_charge_summaries_period ON public.ct_charge_summaries USING btree (period_end);
CREATE INDEX daily_paperwork_store_date ON public.daily_paperwork USING btree (store_id, business_date DESC);
CREATE INDEX fuel_shrink_uploads_store ON public.fuel_shrink_uploads USING btree (store_id, created_at DESC);
CREATE INDEX grocery_orders_store_sup ON public.grocery_orders USING btree (store_id, supkey, sales_through DESC, created_at DESC);
CREATE INDEX grocery_sales_import ON public.grocery_sales USING btree (import_id);
CREATE INDEX grocery_sales_store_key ON public.grocery_sales USING btree (store_id, pos_key);
CREATE INDEX invoice_date_idx ON public.purchase_invoices USING btree (invoice_date DESC);
CREATE INDEX invoice_email_log_created ON public.invoice_email_log USING btree (created_at);
CREATE INDEX invoice_items_code_idx ON public.purchase_invoice_items USING btree (product_code);
CREATE INDEX invoice_submissions_batch ON public.invoice_submissions USING btree (batch_id) WHERE (batch_id IS NOT NULL);
CREATE INDEX invoice_submissions_sha ON public.invoice_submissions USING btree (image_sha256) WHERE (image_sha256 IS NOT NULL);
CREATE INDEX note_attachments_page ON public.note_attachments USING btree (page_id);
CREATE INDEX note_links_ref ON public.note_links USING btree (kind, ref);
CREATE INDEX note_pages_goal ON public.note_pages USING btree (goal_id);
CREATE INDEX note_pages_section ON public.note_pages USING btree (section_id);
CREATE INDEX note_sections_nb ON public.note_sections USING btree (notebook_id);
CREATE INDEX note_shares_with ON public.note_shares USING btree (shared_with);
CREATE UNIQUE INDEX one_open_time_entry ON public.time_entries USING btree (employee_id) WHERE ((status = 'open'::text) AND (deleted_at IS NULL));
CREATE UNIQUE INDEX one_pending_shift_offer ON public.shift_offers USING btree (schedule_id) WHERE (status = 'pending'::text);
CREATE INDEX pay_stubs_period ON public.pay_stubs USING btree (period_start);
CREATE INDEX pay_stubs_profile ON public.pay_stubs USING btree (profile_id, payday DESC);
CREATE UNIQUE INDEX payroll_employees_profile ON public.payroll_employees USING btree (profile_id) WHERE (profile_id IS NOT NULL);
CREATE INDEX payroll_hours_emp ON public.payroll_hours USING btree (employee_id, work_date);
CREATE INDEX payroll_hours_week ON public.payroll_hours USING btree (store_id, week_start);
CREATE INDEX pii_code_key ON public.purchase_invoice_items USING btree (storeops_codekey(product_code));
CREATE INDEX pii_desc_trgm ON public.purchase_invoice_items USING gin (lower(description) extensions.gin_trgm_ops);
CREATE INDEX planner_events_owner_date ON public.planner_events USING btree (owner_id, event_date);
CREATE INDEX planner_todos_goal ON public.planner_todos USING btree (goal_id);
CREATE INDEX planner_todos_owner_due ON public.planner_todos USING btree (owner_id, due_date);
CREATE INDEX price_checks_item_idx ON public.price_checks USING btree (source_item_id, checked_at DESC);
CREATE INDEX sales_reports_date_idx ON public.sales_reports USING btree (business_date DESC);
CREATE UNIQUE INDEX sales_reports_main_key ON public.sales_reports USING btree (store_id, report_type, business_date) WHERE (review_of IS NULL);
CREATE INDEX schedule_changes_batch ON public.schedule_changes USING btree (batch_id);
CREATE INDEX schedule_changes_store_when ON public.schedule_changes USING btree (store_id, created_at DESC);
CREATE UNIQUE INDEX schedules_employee_date_time_uq ON public.schedules USING btree (employee_id, work_date, start_time, end_time);
CREATE INDEX shift_transfers_when ON public.shift_transfers USING btree (transferred_at DESC);
CREATE INDEX smoke_orders_store ON public.smoke_orders USING btree (store_id, created_at DESC);
CREATE INDEX smoke_products_store ON public.smoke_products USING btree (store_id, sort);
CREATE INDEX smoke_transfers_from ON public.smoke_transfers USING btree (from_store, move_date DESC);
CREATE INDEX smoke_transfers_to ON public.smoke_transfers USING btree (to_store, move_date DESC);
CREATE INDEX smoke_weekly_store_date ON public.smoke_weekly USING btree (store_id, count_date DESC);
CREATE INDEX source_items_barcode_idx ON public.source_items USING btree (barcode);
CREATE INDEX staff_shift_moves_from ON public.staff_shift_moves USING btree (from_employee_id, work_date DESC);
CREATE INDEX staff_shift_moves_to ON public.staff_shift_moves USING btree (to_employee_id, work_date DESC);
CREATE INDEX staff_sick_calls_emp ON public.staff_sick_calls USING btree (employee_id, sick_date DESC);
CREATE INDEX staff_tab_barcode ON public.staff_tab_entries USING btree (barcode) WHERE (unit_cost IS NULL);
CREATE INDEX staff_tab_emp ON public.staff_tab_entries USING btree (employee_id, taken_on);
CREATE UNIQUE INDEX stores_business_unit_key ON public.stores USING btree (business_unit) WHERE (business_unit IS NOT NULL);
CREATE INDEX supply_reports_store_status ON public.supply_reports USING btree (store_id, status);
CREATE UNIQUE INDEX tab_barcode_links_open ON public.tab_barcode_links USING btree (scanned_key) WHERE (status <> 'wrong'::text);
CREATE INDEX tab_items_key ON public.tab_items USING btree (barcode_key);
CREATE INDEX tab_items_pcode_key ON public.tab_items USING btree (storeops_codekey(product_code));
CREATE INDEX tab_items_poskey_idx ON public.tab_items USING btree (pos_key);
CREATE INDEX tab_items_vcode_key ON public.tab_items USING btree (storeops_codekey(vendor_code));
CREATE INDEX tag_requests_store_open ON public.tag_requests USING btree (store_id) WHERE (printed_at IS NULL);
CREATE INDEX tasks_one_off_date_store_idx ON public.tasks USING btree (store_id, one_off_date) WHERE (one_off_date IS NOT NULL);
CREATE INDEX tasks_target_schedule_id_idx ON public.tasks USING btree (target_schedule_id) WHERE (target_schedule_id IS NOT NULL);
CREATE INDEX time_entries_range ON public.time_entries USING btree (store_id, clock_in);
CREATE INDEX time_entries_work_date_idx ON public.time_entries USING btree (store_id, work_date) WHERE (deleted_at IS NULL);
CREATE INDEX time_off_dates_idx ON public.time_off_requests USING btree (store_id, start_date, end_date, status);
CREATE INDEX tobacco_programs_created ON public.tobacco_programs USING btree (province, created_at DESC);

-- ===== Foreign keys =====
alter table public.alcohol_delivery_checks add constraint alcohol_delivery_checks_import_id_fkey FOREIGN KEY (import_id) REFERENCES alcohol_imports(id) ON DELETE SET NULL;
alter table public.alcohol_delivery_checks add constraint alcohol_delivery_checks_order_id_fkey FOREIGN KEY (order_id) REFERENCES alcohol_orders(id) ON DELETE SET NULL;
alter table public.alcohol_delivery_checks add constraint alcohol_delivery_checks_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.alcohol_imports add constraint alcohol_imports_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.alcohol_imports add constraint alcohol_imports_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.alcohol_orders add constraint alcohol_orders_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_product_id_store_id_fkey FOREIGN KEY (product_id, store_id) REFERENCES alcohol_products(id, store_id);
alter table public.alcohol_product_aliases add constraint alcohol_product_aliases_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.alcohol_products add constraint alcohol_products_parent_fk FOREIGN KEY (parent_product_id, store_id) REFERENCES alcohol_products(id, store_id);
alter table public.alcohol_products add constraint alcohol_products_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.alcohol_sales_lines add constraint alcohol_sales_lines_import_id_fkey FOREIGN KEY (import_id) REFERENCES alcohol_imports(id);
alter table public.alcohol_sales_lines add constraint alcohol_sales_lines_product_id_store_id_fkey FOREIGN KEY (product_id, store_id) REFERENCES alcohol_products(id, store_id);
alter table public.alcohol_sales_lines add constraint alcohol_sales_lines_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.alcohol_stock_events add constraint alcohol_stock_events_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.alcohol_stock_events add constraint alcohol_stock_events_import_id_fkey FOREIGN KEY (import_id) REFERENCES alcohol_imports(id);
alter table public.alcohol_stock_events add constraint alcohol_stock_events_product_id_store_id_fkey FOREIGN KEY (product_id, store_id) REFERENCES alcohol_products(id, store_id);
alter table public.alcohol_stock_events add constraint alcohol_stock_events_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.calendar_event_done add constraint calendar_event_done_event_id_fkey FOREIGN KEY (event_id) REFERENCES calendar_events(id) ON DELETE CASCADE;
alter table public.calendar_events add constraint calendar_events_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.chat_channels add constraint chat_channels_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.chat_messages add constraint chat_messages_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES chat_channels(id) ON DELETE CASCADE;
alter table public.chat_messages add constraint chat_messages_sender_id_fkey FOREIGN KEY (sender_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.chat_messages add constraint chat_messages_shift_offer_id_fkey FOREIGN KEY (shift_offer_id) REFERENCES shift_offers(id) ON DELETE SET NULL;
alter table public.ct_charge_summaries add constraint ct_charge_summaries_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.daily_paperwork add constraint daily_paperwork_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.employee_rewards add constraint employee_rewards_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id);
alter table public.employee_rewards add constraint employee_rewards_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.employee_rewards add constraint employee_rewards_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.follow_up_issues add constraint follow_up_issues_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES profiles(id);
alter table public.follow_up_issues add constraint follow_up_issues_reported_by_fkey FOREIGN KEY (reported_by) REFERENCES profiles(id);
alter table public.follow_up_issues add constraint follow_up_issues_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES profiles(id);
alter table public.follow_up_issues add constraint follow_up_issues_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.follow_up_reviews add constraint follow_up_reviews_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES task_assignments(id) ON DELETE CASCADE;
alter table public.follow_up_reviews add constraint follow_up_reviews_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES profiles(id);
alter table public.fuel_shrink_days add constraint fuel_shrink_days_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.fuel_shrink_uploads add constraint fuel_shrink_uploads_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.grocery_item_links add constraint grocery_item_links_barcode_fkey FOREIGN KEY (barcode) REFERENCES tab_items(barcode) ON DELETE CASCADE;
alter table public.grocery_orders add constraint grocery_orders_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.grocery_sales_imports add constraint grocery_sales_imports_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.grocery_sales add constraint grocery_sales_import_id_fkey FOREIGN KEY (import_id) REFERENCES grocery_sales_imports(id) ON DELETE CASCADE;
alter table public.grocery_sales add constraint grocery_sales_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.invoice_email_log add constraint invoice_email_log_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.invoice_email_log add constraint invoice_email_log_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES invoice_submissions(id);
alter table public.invoice_submissions add constraint invoice_submissions_approved_invoice_id_fkey FOREIGN KEY (approved_invoice_id) REFERENCES purchase_invoices(id);
alter table public.invoice_submissions add constraint invoice_submissions_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
alter table public.invoice_submissions add constraint invoice_submissions_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.invoice_submissions add constraint invoice_submissions_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES auth.users(id);
alter table public.invoice_upload_permissions add constraint invoice_upload_permissions_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.note_attachments add constraint note_attachments_page_id_fkey FOREIGN KEY (page_id) REFERENCES note_pages(id) ON DELETE CASCADE;
alter table public.note_links add constraint note_links_page_id_fkey FOREIGN KEY (page_id) REFERENCES note_pages(id) ON DELETE CASCADE;
alter table public.note_pages add constraint note_pages_goal_id_fkey FOREIGN KEY (goal_id) REFERENCES planner_goals(id) ON DELETE SET NULL;
alter table public.note_pages add constraint note_pages_section_id_fkey FOREIGN KEY (section_id) REFERENCES note_sections(id) ON DELETE CASCADE;
alter table public.note_sections add constraint note_sections_notebook_id_fkey FOREIGN KEY (notebook_id) REFERENCES note_notebooks(id) ON DELETE CASCADE;
alter table public.note_shares add constraint note_shares_page_id_fkey FOREIGN KEY (page_id) REFERENCES note_pages(id) ON DELETE CASCADE;
alter table public.note_shares add constraint note_shares_shared_with_fkey FOREIGN KEY (shared_with) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.notifications add constraint notifications_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.notifications add constraint notifications_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.pay_stubs add constraint pay_stubs_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.payroll_employees add constraint payroll_employees_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.payroll_final_weeks add constraint payroll_final_weeks_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.payroll_fixes add constraint payroll_fixes_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.payroll_hours add constraint payroll_hours_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.payroll_hours add constraint payroll_hours_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.pc_items add constraint pc_items_barcode_fkey FOREIGN KEY (barcode) REFERENCES tab_items(barcode) ON DELETE CASCADE;
alter table public.planner_todos add constraint planner_todos_goal_id_fkey FOREIGN KEY (goal_id) REFERENCES planner_goals(id) ON DELETE SET NULL;
alter table public.price_check_runs add constraint price_check_runs_device_id_fkey FOREIGN KEY (device_id) REFERENCES salesmix_devices(id);
alter table public.price_checks add constraint price_checks_run_id_fkey FOREIGN KEY (run_id) REFERENCES price_check_runs(id);
alter table public.price_checks add constraint price_checks_source_item_id_fkey FOREIGN KEY (source_item_id) REFERENCES source_items(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public.profiles add constraint profiles_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE SET NULL;
alter table public.purchase_invoice_items add constraint purchase_invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES purchase_invoices(id) ON DELETE CASCADE;
alter table public.purchase_invoices add constraint purchase_invoices_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.purchase_invoices add constraint purchase_invoices_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.push_subscriptions add constraint push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.sales_reports add constraint sales_reports_device_id_fkey FOREIGN KEY (device_id) REFERENCES salesmix_devices(id);
alter table public.sales_reports add constraint sales_reports_import_id_fkey FOREIGN KEY (import_id) REFERENCES alcohol_imports(id);
alter table public.sales_reports add constraint sales_reports_review_of_fkey FOREIGN KEY (review_of) REFERENCES sales_reports(id);
alter table public.sales_reports add constraint sales_reports_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.salesmix_devices add constraint salesmix_devices_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public.schedule_changes add constraint schedule_changes_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES profiles(id);
alter table public.schedule_changes add constraint schedule_changes_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.schedule_changes add constraint schedule_changes_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE SET NULL;
alter table public.schedule_changes add constraint schedule_changes_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.schedule_changes add constraint schedule_changes_undone_by_fkey FOREIGN KEY (undone_by) REFERENCES profiles(id);
alter table public.schedules add constraint schedules_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.schedules add constraint schedules_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.shift_categories add constraint shift_categories_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.shift_notes add constraint shift_notes_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.shift_notes add constraint shift_notes_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.shift_offers add constraint shift_offers_from_employee_id_fkey FOREIGN KEY (from_employee_id) REFERENCES profiles(id);
alter table public.shift_offers add constraint shift_offers_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE CASCADE;
alter table public.shift_offers add constraint shift_offers_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.shift_offers add constraint shift_offers_to_employee_id_fkey FOREIGN KEY (to_employee_id) REFERENCES profiles(id);
alter table public.shift_template_tasks add constraint shift_template_tasks_template_id_fkey FOREIGN KEY (template_id) REFERENCES shift_templates(id) ON DELETE CASCADE;
alter table public.shift_templates add constraint shift_templates_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.shift_transfers add constraint shift_transfers_from_employee_id_fkey FOREIGN KEY (from_employee_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.shift_transfers add constraint shift_transfers_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE SET NULL;
alter table public.shift_transfers add constraint shift_transfers_to_employee_id_fkey FOREIGN KEY (to_employee_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.smoke_orders add constraint smoke_orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id);
alter table public.smoke_orders add constraint smoke_orders_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.smoke_products add constraint smoke_products_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.smoke_transfers add constraint smoke_transfers_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id);
alter table public.smoke_transfers add constraint smoke_transfers_from_product_fkey FOREIGN KEY (from_product) REFERENCES smoke_products(id);
alter table public.smoke_transfers add constraint smoke_transfers_from_store_fkey FOREIGN KEY (from_store) REFERENCES stores(id);
alter table public.smoke_transfers add constraint smoke_transfers_to_product_fkey FOREIGN KEY (to_product) REFERENCES smoke_products(id);
alter table public.smoke_transfers add constraint smoke_transfers_to_store_fkey FOREIGN KEY (to_store) REFERENCES stores(id);
alter table public.smoke_weekly add constraint smoke_weekly_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.source_items add constraint source_items_barcode_fkey FOREIGN KEY (barcode) REFERENCES tab_items(barcode) ON DELETE CASCADE;
alter table public.source_items add constraint source_items_source_id_fkey FOREIGN KEY (source_id) REFERENCES buy_sources(id) ON DELETE CASCADE;
alter table public.staff_availability add constraint staff_availability_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id);
alter table public.staff_availability add constraint staff_availability_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.staff_notes add constraint staff_notes_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.staff_shift_moves add constraint staff_shift_moves_from_employee_id_fkey FOREIGN KEY (from_employee_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.staff_shift_moves add constraint staff_shift_moves_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE SET NULL;
alter table public.staff_shift_moves add constraint staff_shift_moves_to_employee_id_fkey FOREIGN KEY (to_employee_id) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.staff_sick_calls add constraint staff_sick_calls_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.staff_sick_calls add constraint staff_sick_calls_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE SET NULL;
alter table public.staff_tab_entries add constraint staff_tab_entries_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.staff_tab_entries add constraint staff_tab_entries_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.store_hours add constraint store_hours_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.supply_reports add constraint supply_reports_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.tab_barcode_links add constraint tab_barcode_links_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES profiles(id);
alter table public.tab_barcode_links add constraint tab_barcode_links_suggested_by_fkey FOREIGN KEY (suggested_by) REFERENCES profiles(id);
alter table public.tag_requests add constraint tag_requests_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.task_assignments add constraint task_assignments_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.task_assignments add constraint task_assignments_task_id_fkey FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE;
alter table public.task_proof add constraint task_proof_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES task_assignments(id) ON DELETE CASCADE;
alter table public.task_proof add constraint task_proof_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id) ON DELETE CASCADE;
alter table public.tasks add constraint tasks_calendar_event_fk FOREIGN KEY (calendar_event_id) REFERENCES calendar_events(id) ON DELETE SET NULL;
alter table public.tasks add constraint tasks_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.tasks add constraint tasks_target_schedule_id_fkey FOREIGN KEY (target_schedule_id) REFERENCES schedules(id);
alter table public.time_entries add constraint time_entries_deleted_by_fkey FOREIGN KEY (deleted_by) REFERENCES profiles(id);
alter table public.time_entries add constraint time_entries_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id);
alter table public.time_entries add constraint time_entries_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES profiles(id);
alter table public.time_entries add constraint time_entries_schedule_id_fkey FOREIGN KEY (schedule_id) REFERENCES schedules(id) ON DELETE SET NULL;
alter table public.time_entries add constraint time_entries_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.time_off_requests add constraint time_off_requests_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id);
alter table public.time_off_requests add constraint time_off_requests_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES profiles(id);
alter table public.time_off_requests add constraint time_off_requests_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);
alter table public.training_articles add constraint training_articles_created_by_fkey FOREIGN KEY (created_by) REFERENCES profiles(id) ON DELETE SET NULL;
alter table public.training_articles add constraint training_articles_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id) ON DELETE CASCADE;
alter table public.training_signoffs add constraint training_signoffs_article_id_fkey FOREIGN KEY (article_id) REFERENCES training_articles(id) ON DELETE CASCADE;
alter table public.training_signoffs add constraint training_signoffs_employee_id_fkey FOREIGN KEY (employee_id) REFERENCES profiles(id);
alter table public.training_steps add constraint training_steps_article_id_fkey FOREIGN KEY (article_id) REFERENCES training_articles(id) ON DELETE CASCADE;
alter table public.trend_snapshots add constraint trend_snapshots_store_id_fkey FOREIGN KEY (store_id) REFERENCES stores(id);

-- ===== Triggers =====
CREATE TRIGGER alcohol_products_touch BEFORE UPDATE ON alcohol_products FOR EACH ROW EXECUTE FUNCTION storeops_alcohol_touch();
CREATE TRIGGER alcohol_guard_opening BEFORE INSERT ON alcohol_stock_events FOR EACH ROW EXECUTE FUNCTION storeops_alcohol_guard_opening();
CREATE TRIGGER storeops_chat_push AFTER INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION storeops_notify_chat_push();
CREATE TRIGGER daily_paperwork_guard BEFORE INSERT OR UPDATE ON daily_paperwork FOR EACH ROW EXECUTE FUNCTION storeops_paperwork_guard();
CREATE TRIGGER daily_paperwork_notify AFTER UPDATE ON daily_paperwork FOR EACH ROW EXECUTE FUNCTION storeops_paperwork_notify();
CREATE TRIGGER fuel_shrink_days_guard BEFORE INSERT OR UPDATE ON fuel_shrink_days FOR EACH ROW EXECUTE FUNCTION storeops_fuel_shrink_guard();
CREATE TRIGGER fuel_shrink_uploads_guard BEFORE INSERT OR UPDATE ON fuel_shrink_uploads FOR EACH ROW EXECUTE FUNCTION storeops_fuel_shrink_guard();
CREATE TRIGGER profiles_lead_guard BEFORE INSERT OR UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION storeops_profile_guard();
CREATE TRIGGER profiles_password_guard BEFORE INSERT OR UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION storeops_password_guard();
CREATE TRIGGER push_subscriptions_touch BEFORE UPDATE ON push_subscriptions FOR EACH ROW EXECUTE FUNCTION touch_push_subscription();
CREATE TRIGGER schedules_log_shift_move AFTER UPDATE OF employee_id ON schedules FOR EACH ROW EXECUTE FUNCTION storeops_log_shift_move();
CREATE TRIGGER smoke_weekly_stamp BEFORE INSERT OR UPDATE ON smoke_weekly FOR EACH ROW EXECUTE FUNCTION storeops_smoke_weekly_stamp();
CREATE TRIGGER source_items_stamp BEFORE INSERT OR UPDATE ON source_items FOR EACH ROW EXECUTE FUNCTION storeops_source_items_trg();
CREATE TRIGGER supply_reports_notify AFTER INSERT ON supply_reports FOR EACH ROW EXECUTE FUNCTION storeops_supply_notify();
CREATE TRIGGER tab_items_key_trg BEFORE INSERT OR UPDATE OF barcode ON tab_items FOR EACH ROW EXECUTE FUNCTION storeops_tab_items_key();
CREATE TRIGGER tab_items_poskey BEFORE INSERT OR UPDATE OF name ON tab_items FOR EACH ROW EXECUTE FUNCTION storeops_tab_poskey_trg();

-- ===== Row level security on =====
alter table public.alcohol_delivery_checks enable row level security;
alter table public.alcohol_imports enable row level security;
alter table public.alcohol_orders enable row level security;
alter table public.alcohol_product_aliases enable row level security;
alter table public.alcohol_products enable row level security;
alter table public.alcohol_sales_lines enable row level security;
alter table public.alcohol_stock_events enable row level security;
alter table public.buy_sources enable row level security;
alter table public.calendar_event_done enable row level security;
alter table public.calendar_events enable row level security;
alter table public.chat_channels enable row level security;
alter table public.chat_messages enable row level security;
alter table public.ct_charge_summaries enable row level security;
alter table public.ct_statement_inbox enable row level security;
alter table public.daily_paperwork enable row level security;
alter table public.employee_rewards enable row level security;
alter table public.follow_up_issues enable row level security;
alter table public.follow_up_reviews enable row level security;
alter table public.fuel_shrink_days enable row level security;
alter table public.fuel_shrink_uploads enable row level security;
alter table public.grocery_item_links enable row level security;
alter table public.grocery_orders enable row level security;
alter table public.grocery_sales enable row level security;
alter table public.grocery_sales_imports enable row level security;
alter table public.invoice_email_log enable row level security;
alter table public.invoice_submissions enable row level security;
alter table public.invoice_upload_permissions enable row level security;
alter table public.lotto_games enable row level security;
alter table public.note_attachments enable row level security;
alter table public.note_links enable row level security;
alter table public.note_notebooks enable row level security;
alter table public.note_pages enable row level security;
alter table public.note_sections enable row level security;
alter table public.note_shares enable row level security;
alter table public.notifications enable row level security;
alter table public.pay_stubs enable row level security;
alter table public.payroll_employees enable row level security;
alter table public.payroll_final_weeks enable row level security;
alter table public.payroll_fixes enable row level security;
alter table public.payroll_hours enable row level security;
alter table public.payroll_periods enable row level security;
alter table public.payroll_settings enable row level security;
alter table public.pc_items enable row level security;
alter table public.planner_days enable row level security;
alter table public.planner_events enable row level security;
alter table public.planner_goals enable row level security;
alter table public.planner_todos enable row level security;
alter table public.price_check_runs enable row level security;
alter table public.price_checks enable row level security;
alter table public.profiles enable row level security;
alter table public.purchase_invoice_items enable row level security;
alter table public.purchase_invoices enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.sales_reports enable row level security;
alter table public.salesmix_devices enable row level security;
alter table public.schedule_changes enable row level security;
alter table public.schedules enable row level security;
alter table public.shift_categories enable row level security;
alter table public.shift_notes enable row level security;
alter table public.shift_offers enable row level security;
alter table public.shift_template_tasks enable row level security;
alter table public.shift_templates enable row level security;
alter table public.shift_transfers enable row level security;
alter table public.smoke_orders enable row level security;
alter table public.smoke_products enable row level security;
alter table public.smoke_transfers enable row level security;
alter table public.smoke_weekly enable row level security;
alter table public.source_items enable row level security;
alter table public.staff_availability enable row level security;
alter table public.staff_notes enable row level security;
alter table public.staff_shift_moves enable row level security;
alter table public.staff_sick_calls enable row level security;
alter table public.staff_tab_entries enable row level security;
alter table public.stat_holidays enable row level security;
alter table public.store_hours enable row level security;
alter table public.storeops_settings enable row level security;
alter table public.stores enable row level security;
alter table public.supply_reports enable row level security;
alter table public.tab_barcode_links enable row level security;
alter table public.tab_items enable row level security;
alter table public.tag_requests enable row level security;
alter table public.task_assignments enable row level security;
alter table public.task_proof enable row level security;
alter table public.tasks enable row level security;
alter table public.time_entries enable row level security;
alter table public.time_off_requests enable row level security;
alter table public.tobacco_programs enable row level security;
alter table public.training_articles enable row level security;
alter table public.training_signoffs enable row level security;
alter table public.training_steps enable row level security;
alter table public.trend_snapshots enable row level security;

-- ===== Security rules (who can see and change what) =====
create policy alcohol_checks_read on public.alcohol_delivery_checks as permissive for select to authenticated
  using (storeops_order_checker());
create policy alcohol_checks_update on public.alcohol_delivery_checks as permissive for update to authenticated
  using (storeops_order_checker())
  with check (storeops_order_checker());
create policy alcohol_imports_read on public.alcohol_imports as permissive for select to authenticated
  using (storeops_alcohol_staff(store_id));
create policy alcohol_orders_checker on public.alcohol_orders as permissive for all to authenticated
  using (storeops_order_checker())
  with check ((storeops_order_checker() AND storeops_alcohol_staff(store_id)));
create policy alcohol_aliases_owner_write on public.alcohol_product_aliases as permissive for all to authenticated
  using (storeops_alcohol_owner())
  with check (storeops_alcohol_owner());
create policy alcohol_aliases_read on public.alcohol_product_aliases as permissive for select to authenticated
  using (storeops_alcohol_staff(store_id));
create policy alcohol_products_owner_insert on public.alcohol_products as permissive for insert to authenticated
  with check (storeops_alcohol_owner());
create policy alcohol_products_owner_update on public.alcohol_products as permissive for update to authenticated
  using (storeops_alcohol_owner())
  with check (storeops_alcohol_owner());
create policy alcohol_products_read on public.alcohol_products as permissive for select to authenticated
  using (storeops_alcohol_staff(store_id));
create policy alcohol_sales_lines_read on public.alcohol_sales_lines as permissive for select to authenticated
  using (storeops_alcohol_staff(store_id));
create policy alcohol_events_insert on public.alcohol_stock_events as permissive for insert to authenticated
  with check ((storeops_alcohol_staff(store_id) AND (created_by = auth.uid()) AND (event_type = 'receipt'::text) AND (import_id IS NULL) AND (source_ref IS NOT NULL) AND (length(TRIM(BOTH FROM source_ref)) > 0)));
create policy alcohol_events_read on public.alcohol_stock_events as permissive for select to authenticated
  using (storeops_alcohol_staff(store_id));
create policy buy_sources_orders on public.buy_sources as permissive for all to authenticated
  using (storeops_orders_manager())
  with check (storeops_orders_manager());
create policy calendar_event_done_all on public.calendar_event_done as permissive for all to authenticated
  using ((is_owner() OR (store_id = my_store_id())))
  with check ((is_owner() OR (store_id = my_store_id())));
create policy calendar_event_done_lead on public.calendar_event_done as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy calendar_events_all on public.calendar_events as permissive for all to authenticated
  using ((is_owner() OR (store_id = my_store_id())))
  with check ((is_owner() OR (store_id = my_store_id())));
create policy calendar_events_lead on public.calendar_events as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy chat_channels_lead_read on public.chat_channels as permissive for select to authenticated
  using (storeops_is_lead());
create policy chat_channels_manage on public.chat_channels as permissive for all to authenticated
  using ((is_owner() OR (store_id = my_store_id())))
  with check ((is_owner() OR (store_id = my_store_id())));
create policy chat_channels_select on public.chat_channels as permissive for select to authenticated
  using ((is_owner() OR (store_id IS NULL) OR (store_id = my_store_id())));
create policy chat_messages_delete on public.chat_messages as permissive for delete to authenticated
  using (is_owner());
create policy chat_messages_insert on public.chat_messages as permissive for insert to authenticated
  with check (((sender_id = auth.uid()) AND (is_owner() OR (EXISTS ( SELECT 1
   FROM chat_channels c
  WHERE ((c.id = chat_messages.channel_id) AND ((c.store_id IS NULL) OR (c.store_id = my_store_id()))))))));
create policy chat_messages_lead_insert on public.chat_messages as permissive for insert to authenticated
  with check ((storeops_is_lead() AND (sender_id = auth.uid())));
create policy chat_messages_lead_read on public.chat_messages as permissive for select to authenticated
  using (storeops_is_lead());
create policy chat_messages_select on public.chat_messages as permissive for select to authenticated
  using ((is_owner() OR (EXISTS ( SELECT 1
   FROM chat_channels c
  WHERE ((c.id = chat_messages.channel_id) AND ((c.store_id IS NULL) OR (c.store_id = my_store_id())))))));
create policy ct_charge_summaries_owner on public.ct_charge_summaries as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy ct_statement_inbox_owner on public.ct_statement_inbox as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy daily_paperwork_delete on public.daily_paperwork as permissive for delete to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy daily_paperwork_insert on public.daily_paperwork as permissive for insert to authenticated
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((store_id = ( SELECT my_store_id() AS my_store_id)) AND (status = 'draft'::text))));
create policy daily_paperwork_read on public.daily_paperwork as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy daily_paperwork_update on public.daily_paperwork as permissive for update to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((store_id = ( SELECT my_store_id() AS my_store_id)) AND (status = 'draft'::text))))
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((store_id = ( SELECT my_store_id() AS my_store_id)) AND (status = ANY (ARRAY['draft'::text, 'submitted'::text])))));
create policy employee_rewards_insert on public.employee_rewards as permissive for insert to authenticated
  with check ((is_owner() AND (created_by = auth.uid())));
create policy employee_rewards_select on public.employee_rewards as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid())));
create policy follow_up_add on public.follow_up_issues as permissive for insert to authenticated
  with check (((reported_by = auth.uid()) AND (store_id = my_store_id()) AND (status = 'open'::text)));
create policy follow_up_lead_read on public.follow_up_issues as permissive for select to authenticated
  using (storeops_is_lead());
create policy follow_up_lead_update on public.follow_up_issues as permissive for update to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy follow_up_owner_update on public.follow_up_issues as permissive for update to authenticated
  using (is_owner())
  with check (is_owner());
create policy follow_up_read on public.follow_up_issues as permissive for select to authenticated
  using ((is_owner() OR (reported_by = auth.uid())));
create policy follow_up_reviews_add on public.follow_up_reviews as permissive for insert to authenticated
  with check ((is_owner() AND (reviewed_by = auth.uid())));
create policy follow_up_reviews_read on public.follow_up_reviews as permissive for select to authenticated
  using (is_owner());
create policy fuel_shrink_days_delete on public.fuel_shrink_days as permissive for delete to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy fuel_shrink_days_insert on public.fuel_shrink_days as permissive for insert to authenticated
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy fuel_shrink_days_read on public.fuel_shrink_days as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy fuel_shrink_days_update on public.fuel_shrink_days as permissive for update to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))))
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy fuel_shrink_uploads_delete on public.fuel_shrink_uploads as permissive for delete to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy fuel_shrink_uploads_insert on public.fuel_shrink_uploads as permissive for insert to authenticated
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy fuel_shrink_uploads_read on public.fuel_shrink_uploads as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy fuel_shrink_uploads_update on public.fuel_shrink_uploads as permissive for update to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))))
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy grocery_links_all on public.grocery_item_links as permissive for all to authenticated
  using (storeops_orders_manager())
  with check (storeops_orders_manager());
create policy grocery_orders_all on public.grocery_orders as permissive for all to authenticated
  using (storeops_orders_manager())
  with check (storeops_orders_manager());
create policy grocery_imports_read on public.grocery_sales_imports as permissive for select to authenticated
  using (storeops_orders_manager());
create policy grocery_sales_read on public.grocery_sales as permissive for select to authenticated
  using (storeops_orders_manager());
create policy invoice_email_log_owner_read on public.invoice_email_log as permissive for select to authenticated
  using (storeops_invoice_owner());
create policy invoice_submission_read on public.invoice_submissions as permissive for select to authenticated
  using ((storeops_invoice_owner() OR ((uploaded_by = auth.uid()) AND storeops_can_upload_invoice(store_id))));
create policy invoice_permission_manage on public.invoice_upload_permissions as permissive for all to authenticated
  using (storeops_invoice_owner())
  with check (storeops_invoice_owner());
create policy invoice_permission_read on public.invoice_upload_permissions as permissive for select to authenticated
  using (((employee_id = auth.uid()) OR storeops_invoice_owner()));
create policy lotto_games_delete on public.lotto_games as permissive for delete to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy lotto_games_insert on public.lotto_games as permissive for insert to authenticated
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (created_by = ( SELECT auth.uid() AS uid))));
create policy lotto_games_read on public.lotto_games as permissive for select to authenticated
  using (true);
create policy lotto_games_update on public.lotto_games as permissive for update to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead)))
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead)));
create policy note_attachments_own on public.note_attachments as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy note_attachments_shared_read on public.note_attachments as permissive for select to authenticated
  using (storeops_note_shared(page_id));
create policy note_links_own on public.note_links as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy note_notebooks_own on public.note_notebooks as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy note_pages_own on public.note_pages as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy note_pages_shared_read on public.note_pages as permissive for select to authenticated
  using (storeops_note_shared(id));
create policy note_sections_own on public.note_sections as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy note_shares_mine on public.note_shares as permissive for select to authenticated
  using (((shared_with = ( SELECT auth.uid() AS uid)) AND ( SELECT storeops_is_lead() AS storeops_is_lead)));
create policy note_shares_own on public.note_shares as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy notifications_insert on public.notifications as permissive for insert to authenticated
  with check ((is_owner() OR (store_id = my_store_id())));
create policy notifications_lead_insert on public.notifications as permissive for insert to authenticated
  with check (storeops_is_lead());
create policy notifications_lead_read on public.notifications as permissive for select to authenticated
  using ((storeops_is_lead() AND (store_id IS NOT NULL)));
create policy notifications_select on public.notifications as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid()) OR (store_id = my_store_id())));
create policy notifications_update on public.notifications as permissive for update to authenticated
  using ((is_owner() OR (employee_id = auth.uid())))
  with check ((is_owner() OR (employee_id = auth.uid())));
create policy pay_stubs_own on public.pay_stubs as permissive for select to authenticated
  using ((profile_id = auth.uid()));
create policy pay_stubs_owner on public.pay_stubs as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy payroll_employees_lead_read on public.payroll_employees as permissive for select to authenticated
  using (storeops_lead_can('see_pay'::text));
create policy payroll_employees_owner on public.payroll_employees as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy payroll_final_weeks_lead on public.payroll_final_weeks as permissive for all to authenticated
  using (storeops_lead_can('payroll'::text))
  with check (storeops_lead_can('payroll'::text));
create policy payroll_final_weeks_owner on public.payroll_final_weeks as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy payroll_fixes_lead on public.payroll_fixes as permissive for all to authenticated
  using (storeops_lead_can('payroll'::text))
  with check (storeops_lead_can('payroll'::text));
create policy payroll_fixes_owner on public.payroll_fixes as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy payroll_hours_lead on public.payroll_hours as permissive for all to authenticated
  using (storeops_lead_can('payroll'::text))
  with check (storeops_lead_can('payroll'::text));
create policy payroll_hours_owner on public.payroll_hours as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy payroll_periods_lead on public.payroll_periods as permissive for all to authenticated
  using (storeops_lead_can('payroll'::text))
  with check (storeops_lead_can('payroll'::text));
create policy payroll_periods_owner on public.payroll_periods as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy payroll_settings_lead_read on public.payroll_settings as permissive for select to authenticated
  using (storeops_lead_can('payroll'::text));
create policy payroll_settings_owner on public.payroll_settings as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy pc_items_orders on public.pc_items as permissive for all to authenticated
  using (storeops_orders_manager())
  with check (storeops_orders_manager());
create policy planner_days_own on public.planner_days as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy planner_events_own on public.planner_events as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy planner_goals_own on public.planner_goals as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy planner_todos_own on public.planner_todos as permissive for all to authenticated
  using (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)))
  with check (((owner_id = ( SELECT auth.uid() AS uid)) AND ( SELECT is_owner() AS is_owner)));
create policy price_check_runs_orders on public.price_check_runs as permissive for select to authenticated
  using (storeops_orders_manager());
create policy price_checks_orders on public.price_checks as permissive for all to authenticated
  using (storeops_orders_manager())
  with check (storeops_orders_manager());
create policy profiles_delete on public.profiles as permissive for delete to authenticated
  using (is_owner());
create policy profiles_insert on public.profiles as permissive for insert to authenticated
  with check ((is_owner() OR ((id = auth.uid()) AND (role = 'employee'::text))));
create policy profiles_lead_read on public.profiles as permissive for select to authenticated
  using (storeops_is_lead());
create policy profiles_select on public.profiles as permissive for select to authenticated
  using ((is_owner() OR (id = auth.uid()) OR (store_id = my_store_id())));
create policy profiles_update on public.profiles as permissive for update to authenticated
  using (((id = auth.uid()) OR is_owner()))
  with check ((is_owner() OR ((id = auth.uid()) AND (role = 'employee'::text) AND (store_id = my_store_id()))));
create policy owner_read_invoice_items on public.purchase_invoice_items as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = auth.uid()) AND (p.role = 'owner'::text)))));
create policy purchase_invoice_items_lead_read on public.purchase_invoice_items as permissive for select to authenticated
  using (storeops_lead_can('invoices'::text));
create policy owner_read_invoices on public.purchase_invoices as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = auth.uid()) AND (p.role = 'owner'::text)))));
create policy purchase_invoices_lead_read on public.purchase_invoices as permissive for select to authenticated
  using (storeops_lead_can('invoices'::text));
create policy push_subscriptions_delete_own on public.push_subscriptions as permissive for delete to authenticated
  using (((user_id = auth.uid()) OR is_owner()));
create policy push_subscriptions_insert_own on public.push_subscriptions as permissive for insert to authenticated
  with check ((user_id = auth.uid()));
create policy push_subscriptions_select_own on public.push_subscriptions as permissive for select to authenticated
  using (((user_id = auth.uid()) OR is_owner()));
create policy push_subscriptions_update_own on public.push_subscriptions as permissive for update to authenticated
  using ((user_id = auth.uid()))
  with check ((user_id = auth.uid()));
create policy sales_reports_owner on public.sales_reports as permissive for select to authenticated
  using (is_owner());
create policy salesmix_devices_owner on public.salesmix_devices as permissive for select to authenticated
  using (is_owner());
create policy schedule_changes_read on public.schedule_changes as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy schedules_all on public.schedules as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy schedules_lead on public.schedules as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy schedules_staff_read on public.schedules as permissive for select to authenticated
  using ((store_id = ( SELECT my_store_id() AS my_store_id)));
create policy shift_categories_delete on public.shift_categories as permissive for delete to authenticated
  using (is_owner());
create policy shift_categories_insert on public.shift_categories as permissive for insert to authenticated
  with check (is_owner());
create policy shift_categories_lead_read on public.shift_categories as permissive for select to authenticated
  using (storeops_is_lead());
create policy shift_categories_select on public.shift_categories as permissive for select to authenticated
  using ((is_owner() OR (store_id = my_store_id())));
create policy shift_categories_update on public.shift_categories as permissive for update to authenticated
  using (is_owner())
  with check (is_owner());
create policy shift_notes_insert on public.shift_notes as permissive for insert to authenticated
  with check (((employee_id = auth.uid()) AND (store_id = my_store_id())));
create policy shift_notes_lead_read on public.shift_notes as permissive for select to authenticated
  using (storeops_is_lead());
create policy shift_notes_select on public.shift_notes as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid())));
create policy shift_offers_lead_read on public.shift_offers as permissive for select to authenticated
  using (storeops_is_lead());
create policy shift_offers_read on public.shift_offers as permissive for select to authenticated
  using ((is_owner() OR (from_employee_id = auth.uid()) OR (to_employee_id = auth.uid())));
create policy shift_template_tasks_all on public.shift_template_tasks as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM shift_templates st
  WHERE ((st.id = shift_template_tasks.template_id) AND (is_owner() OR (st.store_id = my_store_id()))))))
  with check ((EXISTS ( SELECT 1
   FROM shift_templates st
  WHERE ((st.id = shift_template_tasks.template_id) AND (is_owner() OR (st.store_id = my_store_id()))))));
create policy shift_template_tasks_lead on public.shift_template_tasks as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy shift_templates_all on public.shift_templates as permissive for all to authenticated
  using ((is_owner() OR (store_id = my_store_id())))
  with check ((is_owner() OR (store_id = my_store_id())));
create policy shift_templates_lead on public.shift_templates as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy shift_transfers_read on public.shift_transfers as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (from_employee_id = ( SELECT auth.uid() AS uid)) OR (to_employee_id = ( SELECT auth.uid() AS uid))));
create policy smoke_orders_owner on public.smoke_orders as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy smoke_products_owner on public.smoke_products as permissive for all to authenticated
  using (( SELECT is_owner() AS is_owner))
  with check (( SELECT is_owner() AS is_owner));
create policy smoke_products_read on public.smoke_products as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy smoke_transfers_owner on public.smoke_transfers as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy smoke_weekly_delete on public.smoke_weekly as permissive for delete to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy smoke_weekly_insert on public.smoke_weekly as permissive for insert to authenticated
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((store_id = ( SELECT my_store_id() AS my_store_id)) AND (status = 'draft'::text))));
create policy smoke_weekly_read on public.smoke_weekly as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy smoke_weekly_update on public.smoke_weekly as permissive for update to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((store_id = ( SELECT my_store_id() AS my_store_id)) AND (status = 'draft'::text))))
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((store_id = ( SELECT my_store_id() AS my_store_id)) AND (status = ANY (ARRAY['draft'::text, 'submitted'::text])))));
create policy source_items_orders on public.source_items as permissive for all to authenticated
  using (storeops_orders_manager())
  with check (storeops_orders_manager());
create policy availability_add on public.staff_availability as permissive for insert to authenticated
  with check (((employee_id = auth.uid()) AND (store_id = my_store_id())));
create policy availability_change on public.staff_availability as permissive for update to authenticated
  using ((employee_id = auth.uid()))
  with check (((employee_id = auth.uid()) AND (store_id = my_store_id())));
create policy availability_read on public.staff_availability as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid())));
create policy availability_remove on public.staff_availability as permissive for delete to authenticated
  using ((employee_id = auth.uid()));
create policy staff_availability_lead_read on public.staff_availability as permissive for select to authenticated
  using (storeops_is_lead());
create policy staff_notes_owner on public.staff_notes as permissive for all to authenticated
  using (( SELECT is_owner() AS is_owner))
  with check (( SELECT is_owner() AS is_owner));
create policy staff_shift_moves_owner_delete on public.staff_shift_moves as permissive for delete to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy staff_shift_moves_owner_read on public.staff_shift_moves as permissive for select to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy staff_sick_calls_owner on public.staff_sick_calls as permissive for all to authenticated
  using (( SELECT is_owner() AS is_owner))
  with check (( SELECT is_owner() AS is_owner));
create policy staff_tab_entries_lead on public.staff_tab_entries as permissive for all to authenticated
  using (storeops_lead_can('tabs'::text))
  with check (storeops_lead_can('tabs'::text));
create policy staff_tab_own_read on public.staff_tab_entries as permissive for select to authenticated
  using ((employee_id = auth.uid()));
create policy staff_tab_owner on public.staff_tab_entries as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy stat_holidays_lead_read on public.stat_holidays as permissive for select to authenticated
  using (storeops_lead_can('payroll'::text));
create policy stat_holidays_owner on public.stat_holidays as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy store_hours_all on public.store_hours as permissive for all to authenticated
  using ((is_owner() OR (store_id = my_store_id())))
  with check ((is_owner() OR (store_id = my_store_id())));
create policy store_hours_lead on public.store_hours as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy stores_lead_read on public.stores as permissive for select to authenticated
  using (storeops_is_lead());
create policy stores_select on public.stores as permissive for select to authenticated
  using ((is_owner() OR (id = my_store_id())));
create policy supply_reports_delete on public.supply_reports as permissive for delete to authenticated
  using (( SELECT is_owner() AS is_owner));
create policy supply_reports_insert on public.supply_reports as permissive for insert to authenticated
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((store_id = ( SELECT my_store_id() AS my_store_id)) AND (reported_by = ( SELECT auth.uid() AS uid)))));
create policy supply_reports_read on public.supply_reports as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy supply_reports_update on public.supply_reports as permissive for update to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead)))
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead)));
create policy tab_barcode_links_manager_read on public.tab_barcode_links as permissive for select to authenticated
  using (storeops_tab_manager());
create policy tab_items_lead on public.tab_items as permissive for all to authenticated
  using (storeops_lead_can('tabs'::text))
  with check (storeops_lead_can('tabs'::text));
create policy tab_items_orders_read on public.tab_items as permissive for select to authenticated
  using (storeops_orders_manager());
create policy tab_items_owner on public.tab_items as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy tag_requests_delete on public.tag_requests as permissive for delete to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR ((printed_at IS NULL) AND (added_by = ( SELECT auth.uid() AS uid)))));
create policy tag_requests_insert on public.tag_requests as permissive for insert to authenticated
  with check (((printed_at IS NULL) AND (added_by = ( SELECT auth.uid() AS uid)) AND (( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id)))));
create policy tag_requests_read on public.tag_requests as permissive for select to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead) OR (store_id = ( SELECT my_store_id() AS my_store_id))));
create policy tag_requests_update on public.tag_requests as permissive for update to authenticated
  using ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead)))
  with check ((( SELECT is_owner() AS is_owner) OR ( SELECT storeops_is_lead() AS storeops_is_lead)));
create policy assignments_insert on public.task_assignments as permissive for insert to authenticated
  with check ((is_owner() OR (employee_id = auth.uid())));
create policy assignments_select on public.task_assignments as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = task_assignments.employee_id) AND (p.store_id = my_store_id()))))));
create policy assignments_update on public.task_assignments as permissive for update to authenticated
  using ((is_owner() OR (employee_id = auth.uid())))
  with check ((is_owner() OR (employee_id = auth.uid())));
create policy task_assignments_lead on public.task_assignments as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy task_assignments_update on public.task_assignments as permissive for update to authenticated
  using (((employee_id = auth.uid()) OR is_owner()))
  with check (((employee_id = auth.uid()) OR is_owner()));
create policy task_proof_insert on public.task_proof as permissive for insert to authenticated
  with check (((employee_id = auth.uid()) OR is_owner()));
create policy task_proof_lead_read on public.task_proof as permissive for select to authenticated
  using (storeops_is_lead());
create policy task_proof_select on public.task_proof as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid()) OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = task_proof.employee_id) AND (p.store_id = my_store_id()))))));
create policy tasks_all on public.tasks as permissive for all to authenticated
  using ((is_owner() OR (store_id = my_store_id())))
  with check ((is_owner() OR (store_id = my_store_id())));
create policy tasks_lead on public.tasks as permissive for all to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy tasks_update on public.tasks as permissive for update to authenticated
  using (is_owner())
  with check (is_owner());
create policy time_entries_lead_read on public.time_entries as permissive for select to authenticated
  using (storeops_is_lead());
create policy time_entries_read on public.time_entries as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid())));
create policy time_off_add on public.time_off_requests as permissive for insert to authenticated
  with check (((employee_id = auth.uid()) AND (store_id = my_store_id()) AND (status = 'pending'::text)));
create policy time_off_lead_read on public.time_off_requests as permissive for select to authenticated
  using (storeops_is_lead());
create policy time_off_lead_update on public.time_off_requests as permissive for update to authenticated
  using (storeops_is_lead())
  with check (storeops_is_lead());
create policy time_off_own_cancel on public.time_off_requests as permissive for delete to authenticated
  using (((employee_id = auth.uid()) AND (status = 'pending'::text)));
create policy time_off_owner_update on public.time_off_requests as permissive for update to authenticated
  using (is_owner())
  with check (is_owner());
create policy time_off_read on public.time_off_requests as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid())));
create policy tobacco_programs_owner on public.tobacco_programs as permissive for all to authenticated
  using (( SELECT is_owner() AS is_owner))
  with check (( SELECT is_owner() AS is_owner));
create policy training_articles_lead_read on public.training_articles as permissive for select to authenticated
  using (storeops_is_lead());
create policy training_articles_owner_manage on public.training_articles as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy training_articles_select on public.training_articles as permissive for select to authenticated
  using ((is_owner() OR (store_id IS NULL) OR (store_id = my_store_id())));
create policy training_signoffs_assign on public.training_signoffs as permissive for insert to authenticated
  with check (is_owner());
create policy training_signoffs_lead_read on public.training_signoffs as permissive for select to authenticated
  using (storeops_is_lead());
create policy training_signoffs_read on public.training_signoffs as permissive for select to authenticated
  using ((is_owner() OR (employee_id = auth.uid())));
create policy training_steps_all on public.training_steps as permissive for all to authenticated
  using ((EXISTS ( SELECT 1
   FROM training_articles a
  WHERE ((a.id = training_steps.article_id) AND (is_owner() OR (a.store_id IS NULL) OR (a.store_id = my_store_id()))))))
  with check ((EXISTS ( SELECT 1
   FROM training_articles a
  WHERE ((a.id = training_steps.article_id) AND (is_owner() OR (a.store_id IS NULL) OR (a.store_id = my_store_id()))))));
create policy training_steps_lead_read on public.training_steps as permissive for select to authenticated
  using (storeops_is_lead());
create policy trend_snapshots_owner on public.trend_snapshots as permissive for all to authenticated
  using (is_owner())
  with check (is_owner());
create policy chat_images_delete on storage.objects as permissive for delete to authenticated
  using (((bucket_id = 'chat-images'::text) AND is_owner()));
create policy chat_images_insert on storage.objects as permissive for insert to authenticated
  with check (((bucket_id = 'chat-images'::text) AND ((split_part(name, '/'::text, 2))::uuid = auth.uid()) AND (is_owner() OR (EXISTS ( SELECT 1
   FROM chat_channels c
  WHERE ((c.id = (split_part(c.name, '/'::text, 1))::uuid) AND ((c.store_id IS NULL) OR (c.store_id = my_store_id()))))))));
create policy chat_images_select on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'chat-images'::text) AND (is_owner() OR (EXISTS ( SELECT 1
   FROM chat_channels c
  WHERE ((c.id = (split_part(c.name, '/'::text, 1))::uuid) AND ((c.store_id IS NULL) OR (c.store_id = my_store_id()))))))));
create policy ct_statement_file_upload on storage.objects as permissive for insert to authenticated
  with check (((bucket_id = 'storeops-invoices'::text) AND (name ~~ 'ct-statements/%'::text) AND is_owner()));
create policy invoice_file_owner_delete on storage.objects as permissive for delete to authenticated
  using (((bucket_id = 'storeops-invoices'::text) AND storeops_invoice_owner()));
create policy invoice_file_read on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'storeops-invoices'::text) AND (storeops_invoice_owner() OR (EXISTS ( SELECT 1
   FROM invoice_submissions s
  WHERE ((s.storage_path = objects.name) AND (s.uploaded_by = auth.uid()) AND storeops_can_upload_invoice(s.store_id)))))));
create policy invoice_file_upload on storage.objects as permissive for insert to authenticated
  with check (((bucket_id = 'storeops-invoices'::text) AND (EXISTS ( SELECT 1
   FROM invoice_submissions s
  WHERE ((s.storage_path = objects.name) AND (s.uploaded_by = auth.uid()) AND (s.status = 'uploading'::text) AND storeops_can_upload_invoice(s.store_id))))));
create policy invoice_pages_read on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'storeops-invoices'::text) AND (EXISTS ( SELECT 1
   FROM invoice_submissions s
  WHERE (((objects.name = ANY (s.page_paths)) OR (objects.name = ANY (s.original_paths)) OR (objects.name = s.stitched_path)) AND (s.uploaded_by = auth.uid()) AND storeops_can_upload_invoice(s.store_id))))));
create policy invoice_pages_upload on storage.objects as permissive for insert to authenticated
  with check (((bucket_id = 'storeops-invoices'::text) AND (EXISTS ( SELECT 1
   FROM invoice_submissions s
  WHERE ((objects.name ~~ like_escape((regexp_replace(s.storage_path, '\.[a-z]+$'::text, ''::text) || '\_%'::text), '\'::text)) AND (s.uploaded_by = auth.uid()) AND (s.status = 'uploading'::text) AND storeops_can_upload_invoice(s.store_id))))));
create policy notes_owner_all on storage.objects as permissive for all to authenticated
  using (((bucket_id = 'storeops-notes'::text) AND is_owner() AND ((storage.foldername(name))[1] = (auth.uid())::text)))
  with check (((bucket_id = 'storeops-notes'::text) AND is_owner() AND ((storage.foldername(name))[1] = (auth.uid())::text)));
create policy notes_shared_read on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'storeops-notes'::text) AND storeops_note_shared(
CASE
    WHEN ((storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) THEN ((storage.foldername(name))[2])::uuid
    ELSE NULL::uuid
END)));
create policy paperwork_delete on storage.objects as permissive for delete to authenticated
  using (((bucket_id = 'storeops-paperwork'::text) AND storeops_paperwork_photo_ok(name)));
create policy paperwork_insert on storage.objects as permissive for insert to authenticated
  with check (((bucket_id = 'storeops-paperwork'::text) AND storeops_paperwork_photo_ok(name)));
create policy paperwork_read on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'storeops-paperwork'::text) AND storeops_paperwork_photo_ok(name)));
create policy payroll_photos_lead on storage.objects as permissive for all to authenticated
  using (((bucket_id = 'storeops-payroll'::text) AND storeops_lead_can('payroll'::text)))
  with check (((bucket_id = 'storeops-payroll'::text) AND storeops_lead_can('payroll'::text)));
create policy payroll_photos_owner on storage.objects as permissive for all to authenticated
  using (((bucket_id = 'storeops-payroll'::text) AND is_owner()))
  with check (((bucket_id = 'storeops-payroll'::text) AND is_owner()));
create policy paystubs_own_read on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'storeops-paystubs'::text) AND (EXISTS ( SELECT 1
   FROM pay_stubs s
  WHERE ((s.file_path = objects.name) AND (s.profile_id = auth.uid()))))));
create policy paystubs_owner_all on storage.objects as permissive for all to authenticated
  using (((bucket_id = 'storeops-paystubs'::text) AND is_owner()))
  with check (((bucket_id = 'storeops-paystubs'::text) AND is_owner()));
create policy storeops_alcohol_docs_insert on storage.objects as permissive for insert to authenticated
  with check (((bucket_id = 'storeops-alcohol'::text) AND storeops_alcohol_doc_ok(name)));
create policy storeops_alcohol_docs_read on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'storeops-alcohol'::text) AND storeops_alcohol_doc_ok(name)));
create policy storeops_media_insert on storage.objects as permissive for insert to authenticated
  with check (((bucket_id = 'storeops-media'::text) AND (is_owner() OR ((owner_id)::uuid = auth.uid()))));
create policy storeops_media_read on storage.objects as permissive for select to authenticated
  using ((bucket_id = 'storeops-media'::text));
create policy storeops_salesmix_owner_read on storage.objects as permissive for select to authenticated
  using (((bucket_id = 'storeops-salesmix'::text) AND is_owner()));

-- ===== Table permissions =====
revoke all on public.alcohol_delivery_checks from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_delivery_checks to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_delivery_checks to anon;
revoke all on public.alcohol_imports from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_imports to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_imports to anon;
revoke all on public.alcohol_orders from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_orders to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_orders to anon;
revoke all on public.alcohol_product_aliases from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_product_aliases to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_product_aliases to anon;
revoke all on public.alcohol_products from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_products to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_products to anon;
revoke all on public.alcohol_sales_lines from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_sales_lines to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_sales_lines to anon;
revoke all on public.alcohol_stock_events from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_stock_events to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.alcohol_stock_events to anon;
revoke all on public.buy_sources from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.buy_sources to authenticated;
revoke all on public.calendar_event_done from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.calendar_event_done to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.calendar_event_done to anon;
revoke all on public.calendar_events from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.calendar_events to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.calendar_events to anon;
revoke all on public.chat_channels from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.chat_channels to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.chat_channels to anon;
revoke all on public.chat_messages from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.chat_messages to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.chat_messages to anon;
revoke all on public.ct_charge_summaries from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.ct_charge_summaries to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.ct_charge_summaries to anon;
revoke all on public.ct_statement_inbox from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.ct_statement_inbox to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.ct_statement_inbox to anon;
revoke all on public.daily_paperwork from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.daily_paperwork to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.daily_paperwork to anon;
revoke all on public.employee_rewards from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.employee_rewards to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.employee_rewards to anon;
revoke all on public.follow_up_issues from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.follow_up_issues to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.follow_up_issues to anon;
revoke all on public.follow_up_reviews from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.follow_up_reviews to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.follow_up_reviews to anon;
revoke all on public.fuel_shrink_days from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.fuel_shrink_days to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.fuel_shrink_days to anon;
revoke all on public.fuel_shrink_uploads from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.fuel_shrink_uploads to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.fuel_shrink_uploads to anon;
revoke all on public.grocery_item_links from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_item_links to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_item_links to anon;
revoke all on public.grocery_orders from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_orders to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_orders to anon;
revoke all on public.grocery_sales from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_sales to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_sales to anon;
revoke all on public.grocery_sales_id_seq from public, anon, authenticated; grant SELECT, UPDATE, USAGE on public.grocery_sales_id_seq to authenticated; grant SELECT, UPDATE, USAGE on public.grocery_sales_id_seq to anon;
revoke all on public.grocery_sales_imports from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_sales_imports to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.grocery_sales_imports to anon;
revoke all on public.invoice_cost_changes from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_cost_changes to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_cost_changes to anon;
revoke all on public.invoice_email_log from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_email_log to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_email_log to anon;
revoke all on public.invoice_submissions from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_submissions to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_submissions to anon;
revoke all on public.invoice_upload_permissions from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_upload_permissions to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.invoice_upload_permissions to anon;
revoke all on public.lotto_games from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.lotto_games to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.lotto_games to anon;
revoke all on public.note_attachments from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_attachments to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_attachments to anon;
revoke all on public.note_links from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_links to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_links to anon;
revoke all on public.note_notebooks from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_notebooks to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_notebooks to anon;
revoke all on public.note_pages from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_pages to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_pages to anon;
revoke all on public.note_sections from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_sections to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_sections to anon;
revoke all on public.note_shares from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_shares to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.note_shares to anon;
revoke all on public.notifications from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.notifications to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.notifications to anon;
revoke all on public.pay_stubs from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.pay_stubs to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.pay_stubs to anon;
revoke all on public.payroll_employees from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_employees to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_employees to anon;
revoke all on public.payroll_final_weeks from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_final_weeks to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_final_weeks to anon;
revoke all on public.payroll_fixes from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_fixes to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_fixes to anon;
revoke all on public.payroll_hours from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_hours to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_hours to anon;
revoke all on public.payroll_periods from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_periods to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_periods to anon;
revoke all on public.payroll_settings from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_settings to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.payroll_settings to anon;
revoke all on public.pc_items from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.pc_items to authenticated;
revoke all on public.planner_days from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_days to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_days to anon;
revoke all on public.planner_events from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_events to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_events to anon;
revoke all on public.planner_goals from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_goals to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_goals to anon;
revoke all on public.planner_todos from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_todos to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.planner_todos to anon;
revoke all on public.price_check_runs from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.price_check_runs to authenticated;
revoke all on public.price_checks from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.price_checks to authenticated;
revoke all on public.price_checks_id_seq from public, anon, authenticated; grant SELECT, UPDATE, USAGE on public.price_checks_id_seq to authenticated; grant SELECT, UPDATE, USAGE on public.price_checks_id_seq to anon;
revoke all on public.profiles from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.profiles to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.profiles to anon;
revoke all on public.purchase_invoice_items from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.purchase_invoice_items to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.purchase_invoice_items to anon;
revoke all on public.purchase_invoices from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.purchase_invoices to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.purchase_invoices to anon;
revoke all on public.push_subscriptions from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.push_subscriptions to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.push_subscriptions to anon;
revoke all on public.sales_reports from public, anon, authenticated; grant SELECT, TRUNCATE, REFERENCES, TRIGGER on public.sales_reports to authenticated;
revoke all on public.salesmix_devices from public, anon, authenticated; grant SELECT, TRUNCATE, REFERENCES, TRIGGER on public.salesmix_devices to authenticated;
revoke all on public.schedule_changes from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.schedule_changes to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.schedule_changes to anon;
revoke all on public.schedules from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.schedules to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.schedules to anon;
revoke all on public.shift_categories from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_categories to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_categories to anon;
revoke all on public.shift_notes from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_notes to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_notes to anon;
revoke all on public.shift_offers from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_offers to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_offers to anon;
revoke all on public.shift_template_tasks from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_template_tasks to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_template_tasks to anon;
revoke all on public.shift_templates from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_templates to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_templates to anon;
revoke all on public.shift_transfers from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_transfers to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.shift_transfers to anon;
revoke all on public.smoke_orders from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_orders to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_orders to anon;
revoke all on public.smoke_products from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_products to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_products to anon;
revoke all on public.smoke_transfers from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_transfers to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_transfers to anon;
revoke all on public.smoke_weekly from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_weekly to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.smoke_weekly to anon;
revoke all on public.source_items from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.source_items to authenticated;
revoke all on public.staff_availability from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_availability to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_availability to anon;
revoke all on public.staff_notes from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_notes to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_notes to anon;
revoke all on public.staff_shift_moves from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_shift_moves to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_shift_moves to anon;
revoke all on public.staff_sick_calls from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_sick_calls to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_sick_calls to anon;
revoke all on public.staff_tab_entries from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_tab_entries to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.staff_tab_entries to anon;
revoke all on public.stat_holidays from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.stat_holidays to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.stat_holidays to anon;
revoke all on public.store_hours from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.store_hours to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.store_hours to anon;
revoke all on public.storeops_settings from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.storeops_settings to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.storeops_settings to anon;
revoke all on public.stores from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.stores to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.stores to anon;
revoke all on public.supply_reports from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.supply_reports to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.supply_reports to anon;
revoke all on public.tab_barcode_links from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tab_barcode_links to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tab_barcode_links to anon;
revoke all on public.tab_items from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tab_items to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tab_items to anon;
revoke all on public.tag_requests from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tag_requests to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tag_requests to anon;
revoke all on public.task_assignments from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.task_assignments to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.task_assignments to anon;
revoke all on public.task_proof from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.task_proof to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.task_proof to anon;
revoke all on public.tasks from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tasks to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tasks to anon;
revoke all on public.time_entries from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.time_entries to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.time_entries to anon;
revoke all on public.time_off_requests from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.time_off_requests to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.time_off_requests to anon;
revoke all on public.tobacco_programs from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tobacco_programs to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.tobacco_programs to anon;
revoke all on public.training_articles from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.training_articles to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.training_articles to anon;
revoke all on public.training_signoffs from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.training_signoffs to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.training_signoffs to anon;
revoke all on public.training_steps from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.training_steps to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.training_steps to anon;
revoke all on public.trend_snapshots from public, anon, authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.trend_snapshots to authenticated; grant INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on public.trend_snapshots to anon;

-- ===== Function permissions =====
revoke all on function add_time_entry_for_shift(uuid,timestamp with time zone,timestamp with time zone,integer,text) from public, anon, authenticated; grant execute on function add_time_entry_for_shift(uuid,timestamp with time zone,timestamp with time zone,integer,text) to authenticated;
revoke all on function bootstrap_owner(text) from public, anon, authenticated; grant execute on function bootstrap_owner(text) to authenticated;
revoke all on function clock_shift(uuid) from public, anon, authenticated; grant execute on function clock_shift(uuid) to authenticated;
revoke all on function is_owner() from public, anon, authenticated; grant execute on function is_owner() to authenticated;
revoke all on function my_store_id() from public, anon, authenticated; grant execute on function my_store_id() to authenticated;
revoke all on function owner_give_reward(uuid,text,text,integer,date) from public, anon, authenticated; grant execute on function owner_give_reward(uuid,text,text,integer,date) to authenticated;
revoke all on function owner_move_shift(uuid,uuid,text) from public, anon, authenticated; grant execute on function owner_move_shift(uuid,uuid,text) to anon; grant execute on function owner_move_shift(uuid,uuid,text) to authenticated;
revoke all on function owner_update_employee(uuid,text,text,uuid,boolean) from public, anon, authenticated; grant execute on function owner_update_employee(uuid,text,text,uuid,boolean) to authenticated;
revoke all on function remove_time_entry(uuid,text) from public, anon, authenticated; grant execute on function remove_time_entry(uuid,text) to authenticated;
revoke all on function request_shift_offer(uuid,uuid,text) from public, anon, authenticated; grant execute on function request_shift_offer(uuid,uuid,text) to authenticated;
revoke all on function respond_shift_offer(uuid,boolean) from public, anon, authenticated; grant execute on function respond_shift_offer(uuid,boolean) to authenticated;
revoke all on function review_time_entry(uuid,timestamp with time zone,timestamp with time zone,integer,text) from public, anon, authenticated; grant execute on function review_time_entry(uuid,timestamp with time zone,timestamp with time zone,integer,text) to authenticated;
revoke all on function sign_training(uuid) from public, anon, authenticated; grant execute on function sign_training(uuid) to authenticated;
revoke all on function store_operating_at(uuid,timestamp with time zone) from public, anon, authenticated; grant execute on function store_operating_at(uuid,timestamp with time zone) to authenticated;
revoke all on function storeops_adjust_handover(uuid,uuid,time without time zone,text,text) from public, anon, authenticated; grant execute on function storeops_adjust_handover(uuid,uuid,time without time zone,text,text) to authenticated;
revoke all on function storeops_adjust_own_shift(uuid,text,time without time zone,text,text) from public, anon, authenticated; grant execute on function storeops_adjust_own_shift(uuid,text,time without time zone,text,text) to authenticated;
revoke all on function storeops_alcohol_add_to_count(uuid,numeric,text) from public, anon, authenticated; grant execute on function storeops_alcohol_add_to_count(uuid,numeric,text) to authenticated;
revoke all on function storeops_alcohol_apply_import(uuid,text,text,text,text,text,date,date,jsonb,jsonb,boolean) from public, anon, authenticated; grant execute on function storeops_alcohol_apply_import(uuid,text,text,text,text,text,date,date,jsonb,jsonb,boolean) to authenticated;
revoke all on function storeops_alcohol_check_issues(uuid) from public, anon, authenticated; grant execute on function storeops_alcohol_check_issues(uuid) to authenticated;
revoke all on function storeops_alcohol_check_link(uuid,uuid) from public, anon, authenticated; grant execute on function storeops_alcohol_check_link(uuid,uuid) to authenticated;
revoke all on function storeops_alcohol_count_new(uuid,numeric,text) from public, anon, authenticated; grant execute on function storeops_alcohol_count_new(uuid,numeric,text) to authenticated;
revoke all on function storeops_alcohol_count_session_open(uuid) from public, anon, authenticated; grant execute on function storeops_alcohol_count_session_open(uuid) to authenticated;
revoke all on function storeops_alcohol_doc_ok(text) from public, anon, authenticated; grant execute on function storeops_alcohol_doc_ok(text) to authenticated;
revoke all on function storeops_alcohol_guard_opening() from public, anon, authenticated; grant execute on function storeops_alcohol_guard_opening() to anon; grant execute on function storeops_alcohol_guard_opening() to authenticated; grant execute on function storeops_alcohol_guard_opening() to public;
revoke all on function storeops_alcohol_owner() from public, anon, authenticated; grant execute on function storeops_alcohol_owner() to authenticated;
revoke all on function storeops_alcohol_record_check(uuid,jsonb) from public, anon, authenticated; grant execute on function storeops_alcohol_record_check(uuid,jsonb) to authenticated;
revoke all on function storeops_alcohol_record_count(uuid,numeric,text) from public, anon, authenticated; grant execute on function storeops_alcohol_record_count(uuid,numeric,text) to authenticated;
revoke all on function storeops_alcohol_set_count(uuid,numeric,numeric,text) from public, anon, authenticated; grant execute on function storeops_alcohol_set_count(uuid,numeric,numeric,text) to authenticated;
revoke all on function storeops_alcohol_staff(uuid) from public, anon, authenticated; grant execute on function storeops_alcohol_staff(uuid) to authenticated;
revoke all on function storeops_alcohol_touch() from public, anon, authenticated; grant execute on function storeops_alcohol_touch() to anon; grant execute on function storeops_alcohol_touch() to authenticated; grant execute on function storeops_alcohol_touch() to public;
revoke all on function storeops_alcohol_transfer(uuid,uuid,numeric,text) from public, anon, authenticated; grant execute on function storeops_alcohol_transfer(uuid,uuid,numeric,text) to authenticated;
revoke all on function storeops_alcohol_write_off(uuid,numeric,text) from public, anon, authenticated; grant execute on function storeops_alcohol_write_off(uuid,numeric,text) to authenticated;
revoke all on function storeops_approve_invoice(uuid,text,text,date,jsonb) from public, anon, authenticated; grant execute on function storeops_approve_invoice(uuid,text,text,date,jsonb) to authenticated;
revoke all on function storeops_can_upload_invoice(uuid) from public, anon, authenticated; grant execute on function storeops_can_upload_invoice(uuid) to authenticated;
revoke all on function storeops_codekey(text) from public, anon, authenticated; grant execute on function storeops_codekey(text) to anon; grant execute on function storeops_codekey(text) to authenticated; grant execute on function storeops_codekey(text) to public;
revoke all on function storeops_cost_check(text) from public, anon, authenticated; grant execute on function storeops_cost_check(text) to authenticated;
revoke all on function storeops_create_invoice_upload(uuid,text,text) from public, anon, authenticated; grant execute on function storeops_create_invoice_upload(uuid,text,text) to authenticated;
revoke all on function storeops_create_invoice_upload(uuid,text,text,text) from public, anon, authenticated; grant execute on function storeops_create_invoice_upload(uuid,text,text,text) to authenticated;
revoke all on function storeops_delete_invoice(uuid) from public, anon, authenticated; grant execute on function storeops_delete_invoice(uuid) to authenticated;
revoke all on function storeops_fuel_shrink_guard() from public, anon, authenticated;
revoke all on function storeops_grocery_import(uuid,text,text,date,date,jsonb) from public, anon, authenticated; grant execute on function storeops_grocery_import(uuid,text,text,date,date,jsonb) to authenticated;
revoke all on function storeops_grocery_item_set(text,text,numeric,boolean) from public, anon, authenticated; grant execute on function storeops_grocery_item_set(text,text,numeric,boolean) to authenticated;
revoke all on function storeops_grocery_sold(uuid,date) from public, anon, authenticated; grant execute on function storeops_grocery_sold(uuid,date) to authenticated;
revoke all on function storeops_grocery_sources(integer) from public, anon, authenticated; grant execute on function storeops_grocery_sources(integer) to authenticated;
revoke all on function storeops_grocery_suggest(text) from public, anon, authenticated; grant execute on function storeops_grocery_suggest(text) to authenticated;
revoke all on function storeops_invoice_charge_alerts() from public, anon, authenticated; grant execute on function storeops_invoice_charge_alerts() to anon; grant execute on function storeops_invoice_charge_alerts() to authenticated;
revoke all on function storeops_invoice_charges_seen(uuid) from public, anon, authenticated; grant execute on function storeops_invoice_charges_seen(uuid) to anon; grant execute on function storeops_invoice_charges_seen(uuid) to authenticated;
revoke all on function storeops_invoice_files(uuid) from public, anon, authenticated; grant execute on function storeops_invoice_files(uuid) to authenticated;
revoke all on function storeops_invoice_owner() from public, anon, authenticated; grant execute on function storeops_invoice_owner() to authenticated;
revoke all on function storeops_is_lead() from public, anon, authenticated; grant execute on function storeops_is_lead() to anon; grant execute on function storeops_is_lead() to authenticated; grant execute on function storeops_is_lead() to public;
revoke all on function storeops_lead_can(text) from public, anon, authenticated; grant execute on function storeops_lead_can(text) to anon; grant execute on function storeops_lead_can(text) to authenticated; grant execute on function storeops_lead_can(text) to public;
revoke all on function storeops_log_shift_move() from public, anon, authenticated;
revoke all on function storeops_margin_report() from public, anon, authenticated; grant execute on function storeops_margin_report() to anon; grant execute on function storeops_margin_report() to authenticated; grant execute on function storeops_margin_report() to public;
revoke all on function storeops_mark_invoice_uploaded(uuid) from public, anon, authenticated; grant execute on function storeops_mark_invoice_uploaded(uuid) to authenticated;
revoke all on function storeops_norm(text) from public, anon, authenticated; grant execute on function storeops_norm(text) to anon; grant execute on function storeops_norm(text) to authenticated; grant execute on function storeops_norm(text) to public;
revoke all on function storeops_note_shared(uuid) from public, anon, authenticated; grant execute on function storeops_note_shared(uuid) to authenticated;
revoke all on function storeops_notify_chat_push() from public, anon, authenticated;
revoke all on function storeops_order_checker() from public, anon, authenticated; grant execute on function storeops_order_checker() to authenticated;
revoke all on function storeops_orders_manager() from public, anon, authenticated; grant execute on function storeops_orders_manager() to authenticated;
revoke all on function storeops_paperwork_guard() from public, anon, authenticated;
revoke all on function storeops_paperwork_notify() from public, anon, authenticated;
revoke all on function storeops_paperwork_photo_ok(text) from public, anon, authenticated; grant execute on function storeops_paperwork_photo_ok(text) to anon; grant execute on function storeops_paperwork_photo_ok(text) to authenticated; grant execute on function storeops_paperwork_photo_ok(text) to public;
revoke all on function storeops_password_guard() from public, anon, authenticated; grant execute on function storeops_password_guard() to anon; grant execute on function storeops_password_guard() to authenticated; grant execute on function storeops_password_guard() to public;
revoke all on function storeops_payroll_manager() from public, anon, authenticated; grant execute on function storeops_payroll_manager() to anon; grant execute on function storeops_payroll_manager() to authenticated; grant execute on function storeops_payroll_manager() to public;
revoke all on function storeops_pc_candidates(date) from public, anon, authenticated; grant execute on function storeops_pc_candidates(date) to authenticated;
revoke all on function storeops_pc_device_due(text,integer) from public, anon, authenticated;
revoke all on function storeops_pc_device_report(text,uuid,jsonb,text) from public, anon, authenticated;
revoke all on function storeops_pc_propose_coremark() from public, anon, authenticated; grant execute on function storeops_pc_propose_coremark() to authenticated;
revoke all on function storeops_pc_refresh_coremark() from public, anon, authenticated; grant execute on function storeops_pc_refresh_coremark() to authenticated;
revoke all on function storeops_poskey(text) from public, anon, authenticated; grant execute on function storeops_poskey(text) to anon; grant execute on function storeops_poskey(text) to authenticated; grant execute on function storeops_poskey(text) to public;
revoke all on function storeops_profile_guard() from public, anon, authenticated; grant execute on function storeops_profile_guard() to anon; grant execute on function storeops_profile_guard() to authenticated; grant execute on function storeops_profile_guard() to public;
revoke all on function storeops_push_config() from public, anon, authenticated;
revoke all on function storeops_reject_invoice(uuid) from public, anon, authenticated; grant execute on function storeops_reject_invoice(uuid) to authenticated;
revoke all on function storeops_review_invoice(uuid,jsonb,jsonb) from public, anon, authenticated; grant execute on function storeops_review_invoice(uuid,jsonb,jsonb) to authenticated;
revoke all on function storeops_salesmix_add_device(text) from public, anon, authenticated; grant execute on function storeops_salesmix_add_device(text) to authenticated;
revoke all on function storeops_salesmix_claim(text,text,text,date,text,integer) from public, anon, authenticated;
revoke all on function storeops_salesmix_device_of(text) from public, anon, authenticated;
revoke all on function storeops_salesmix_note_error(text,text) from public, anon, authenticated;
revoke all on function storeops_salesmix_ping(text) from public, anon, authenticated;
revoke all on function storeops_salesmix_receipts(text,date,date) from public, anon, authenticated;
revoke all on function storeops_salesmix_record(text,text,text,date,text,integer,text,text) from public, anon, authenticated;
revoke all on function storeops_salesmix_resolve(uuid,text) from public, anon, authenticated; grant execute on function storeops_salesmix_resolve(uuid,text) to authenticated;
revoke all on function storeops_salesmix_revoke_device(uuid) from public, anon, authenticated; grant execute on function storeops_salesmix_revoke_device(uuid) to authenticated;
revoke all on function storeops_salesmix_set_check(uuid,text) from public, anon, authenticated; grant execute on function storeops_salesmix_set_check(uuid,text) to authenticated;
revoke all on function storeops_salesmix_set_note(uuid,text,boolean) from public, anon, authenticated; grant execute on function storeops_salesmix_set_note(uuid,text,boolean) to authenticated;
revoke all on function storeops_salesmix_sync_imported() from public, anon, authenticated; grant execute on function storeops_salesmix_sync_imported() to authenticated;
revoke all on function storeops_set_invoice_pages(uuid,text[],text[],text,jsonb,text,text,uuid) from public, anon, authenticated; grant execute on function storeops_set_invoice_pages(uuid,text[],text[],text,jsonb,text,text,uuid) to authenticated;
revoke all on function storeops_sizes(text) from public, anon, authenticated; grant execute on function storeops_sizes(text) to anon; grant execute on function storeops_sizes(text) to authenticated; grant execute on function storeops_sizes(text) to public;
revoke all on function storeops_smoke_learn_barcode(uuid,text,boolean) from public, anon, authenticated; grant execute on function storeops_smoke_learn_barcode(uuid,text,boolean) to authenticated;
revoke all on function storeops_smoke_weekly_stamp() from public, anon, authenticated; grant execute on function storeops_smoke_weekly_stamp() to anon; grant execute on function storeops_smoke_weekly_stamp() to authenticated; grant execute on function storeops_smoke_weekly_stamp() to public;
revoke all on function storeops_source_items_trg() from public, anon, authenticated; grant execute on function storeops_source_items_trg() to anon; grant execute on function storeops_source_items_trg() to authenticated; grant execute on function storeops_source_items_trg() to public;
revoke all on function storeops_supkey(text) from public, anon, authenticated; grant execute on function storeops_supkey(text) to anon; grant execute on function storeops_supkey(text) to authenticated; grant execute on function storeops_supkey(text) to public;
revoke all on function storeops_supply_notify() from public, anon, authenticated;
revoke all on function storeops_tab_add(text,numeric,text) from public, anon, authenticated; grant execute on function storeops_tab_add(text,numeric,text) to anon; grant execute on function storeops_tab_add(text,numeric,text) to authenticated; grant execute on function storeops_tab_add(text,numeric,text) to public;
revoke all on function storeops_tab_add_linked(text,text,numeric) from public, anon, authenticated; grant execute on function storeops_tab_add_linked(text,text,numeric) to authenticated;
revoke all on function storeops_tab_alias(text) from public, anon, authenticated; grant execute on function storeops_tab_alias(text) to anon; grant execute on function storeops_tab_alias(text) to authenticated; grant execute on function storeops_tab_alias(text) to public;
revoke all on function storeops_tab_automatch(text,integer) from public, anon, authenticated; grant execute on function storeops_tab_automatch(text,integer) to anon; grant execute on function storeops_tab_automatch(text,integer) to authenticated; grant execute on function storeops_tab_automatch(text,integer) to public;
revoke all on function storeops_tab_invoice_products() from public, anon, authenticated; grant execute on function storeops_tab_invoice_products() to anon; grant execute on function storeops_tab_invoice_products() to authenticated; grant execute on function storeops_tab_invoice_products() to public;
revoke all on function storeops_tab_items_key() from public, anon, authenticated; grant execute on function storeops_tab_items_key() to anon; grant execute on function storeops_tab_items_key() to authenticated; grant execute on function storeops_tab_items_key() to public;
revoke all on function storeops_tab_link_decide(uuid,boolean) from public, anon, authenticated; grant execute on function storeops_tab_link_decide(uuid,boolean) to authenticated;
revoke all on function storeops_tab_lookup(text) from public, anon, authenticated; grant execute on function storeops_tab_lookup(text) to anon; grant execute on function storeops_tab_lookup(text) to authenticated; grant execute on function storeops_tab_lookup(text) to public;
revoke all on function storeops_tab_manager() from public, anon, authenticated; grant execute on function storeops_tab_manager() to anon; grant execute on function storeops_tab_manager() to authenticated; grant execute on function storeops_tab_manager() to public;
revoke all on function storeops_tab_match(text,text,text) from public, anon, authenticated;
revoke all on function storeops_tab_poskey_trg() from public, anon, authenticated; grant execute on function storeops_tab_poskey_trg() to anon; grant execute on function storeops_tab_poskey_trg() to authenticated; grant execute on function storeops_tab_poskey_trg() to public;
revoke all on function storeops_tab_price(text) from public, anon, authenticated;
revoke all on function storeops_tab_remove(uuid) from public, anon, authenticated; grant execute on function storeops_tab_remove(uuid) to anon; grant execute on function storeops_tab_remove(uuid) to authenticated; grant execute on function storeops_tab_remove(uuid) to public;
revoke all on function storeops_tab_reprice(text) from public, anon, authenticated; grant execute on function storeops_tab_reprice(text) to anon; grant execute on function storeops_tab_reprice(text) to authenticated; grant execute on function storeops_tab_reprice(text) to public;
revoke all on function storeops_tab_reprice_all() from public, anon, authenticated; grant execute on function storeops_tab_reprice_all() to anon; grant execute on function storeops_tab_reprice_all() to authenticated; grant execute on function storeops_tab_reprice_all() to public;
revoke all on function storeops_tab_search(text) from public, anon, authenticated; grant execute on function storeops_tab_search(text) to authenticated;
revoke all on function storeops_trend_backfill() from public, anon, authenticated; grant execute on function storeops_trend_backfill() to anon; grant execute on function storeops_trend_backfill() to authenticated;
revoke all on function storeops_trend_set_tobacco(uuid,date,numeric,date) from public, anon, authenticated; grant execute on function storeops_trend_set_tobacco(uuid,date,numeric,date) to anon; grant execute on function storeops_trend_set_tobacco(uuid,date,numeric,date) to authenticated;
revoke all on function storeops_trend_snapshot(date,uuid) from public, anon, authenticated; grant execute on function storeops_trend_snapshot(date,uuid) to anon; grant execute on function storeops_trend_snapshot(date,uuid) to authenticated;
revoke all on function storeops_undo_schedule_change(uuid) from public, anon, authenticated; grant execute on function storeops_undo_schedule_change(uuid) to authenticated;
revoke all on function storeops_upce_to_upca(text) from public, anon, authenticated; grant execute on function storeops_upce_to_upca(text) to anon; grant execute on function storeops_upce_to_upca(text) to authenticated; grant execute on function storeops_upce_to_upca(text) to public;
revoke all on function storeops_update_approved_invoice(uuid,jsonb,jsonb) from public, anon, authenticated; grant execute on function storeops_update_approved_invoice(uuid,jsonb,jsonb) to authenticated;
revoke all on function touch_push_subscription() from public, anon, authenticated; grant execute on function touch_push_subscription() to anon; grant execute on function touch_push_subscription() to authenticated; grant execute on function touch_push_subscription() to public;

-- ===== Live updates (chat, tasks, notifications) =====
alter publication supabase_realtime add table public.chat_messages;
alter publication supabase_realtime add table public.notifications;
alter publication supabase_realtime add table public.task_assignments;

-- ===== File storage buckets =====
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('chat-images','chat-images',false,null,NULL) on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-alcohol','storeops-alcohol',false,15728640,'{application/pdf,image/jpeg,image/png,image/webp,image/heic}') on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-invoices','storeops-invoices',false,8388608,'{image/jpeg,image/png,image/webp,application/pdf}') on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-media','storeops-media',false,null,NULL) on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-notes','storeops-notes',false,26214400,NULL) on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-paperwork','storeops-paperwork',false,10485760,'{image/jpeg,image/png,image/webp,image/heic}') on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-payroll','storeops-payroll',false,3145728,'{image/jpeg,image/png,image/webp}') on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-paystubs','storeops-paystubs',false,5242880,'{application/pdf}') on conflict (id) do nothing;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('storeops-salesmix','storeops-salesmix',false,10485760,'{application/pdf}') on conflict (id) do nothing;
