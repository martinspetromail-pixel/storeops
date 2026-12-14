-- StoreOps v25: shift categories for schedule import
-- Run AFTER the existing StoreOps migrations.
-- Lets the owner map a shift's start time (e.g. "starts 5:00am-10:00am") to a
-- label like "Morning" so imported schedules can drive task rules tied to a
-- specific shift name, not just "All".

create table if not exists public.shift_categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  label text not null,
  start_from time not null,
  start_to time not null,
  created_at timestamptz not null default now()
);

alter table public.shift_categories enable row level security;

drop policy if exists shift_categories_select on public.shift_categories;
create policy shift_categories_select on public.shift_categories
for select to authenticated
using (public.is_owner() or store_id = public.my_store_id());

drop policy if exists shift_categories_insert on public.shift_categories;
create policy shift_categories_insert on public.shift_categories
for insert to authenticated
with check (public.is_owner());

drop policy if exists shift_categories_update on public.shift_categories;
create policy shift_categories_update on public.shift_categories
for update to authenticated
using (public.is_owner())
with check (public.is_owner());

drop policy if exists shift_categories_delete on public.shift_categories;
create policy shift_categories_delete on public.shift_categories
for delete to authenticated
using (public.is_owner());
