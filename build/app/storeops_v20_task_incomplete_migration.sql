-- StoreOps v20: record why a task was not completed
-- Run AFTER the existing StoreOps migrations.

alter table public.task_assignments
  add column if not exists not_completed_reason text,
  add column if not exists not_completed_note text,
  add column if not exists not_completed_at timestamptz;

-- Employees can record an explanation on their own task assignment.
drop policy if exists task_assignments_update on public.task_assignments;
create policy task_assignments_update on public.task_assignments
for update to authenticated
using (
  employee_id = auth.uid() or public.is_owner()
)
with check (
  employee_id = auth.uid() or public.is_owner()
);
