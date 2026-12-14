-- Run in Supabase SQL Editor before deploying StoreOps v37.
-- This adds a date to existing task rules; existing RLS policies on tasks remain in force.
alter table public.tasks add column if not exists one_off_date date;
create index if not exists tasks_one_off_date_store_idx on public.tasks (store_id, one_off_date) where one_off_date is not null;
