-- StoreOps v26: end-of-shift handover notes
-- Run AFTER the existing StoreOps migrations, including v25 shift categories.
-- Lets an employee leave an optional note when they finish their shift
-- (the "End of shift summary" screen). Owners see all notes for their
-- store(s); employees see only their own.

create table if not exists public.shift_notes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  employee_id uuid not null references public.profiles(id) on delete cascade,
  work_date date not null default current_date,
  note text not null,
  created_at timestamptz not null default now()
);

alter table public.shift_notes enable row level security;

drop policy if exists shift_notes_select on public.shift_notes;
create policy shift_notes_select on public.shift_notes
for select to authenticated
using (public.is_owner() or employee_id = auth.uid());

drop policy if exists shift_notes_insert on public.shift_notes;
create policy shift_notes_insert on public.shift_notes
for insert to authenticated
with check (employee_id = auth.uid() and store_id = public.my_store_id());
