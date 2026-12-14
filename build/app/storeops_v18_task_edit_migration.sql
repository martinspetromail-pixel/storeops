-- StoreOps v18: owner task editing
-- Run AFTER the existing StoreOps migrations.

-- Only the owner may edit task rules.
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks
for update to authenticated
using (public.is_owner())
with check (public.is_owner());
