-- StoreOps v19: task reminders before shift end
-- Run AFTER the existing StoreOps migrations.

alter table public.tasks
  add column if not exists reminder_minutes integer;

-- Reminder is optional; when set, it is the number of minutes before the
-- employee's scheduled shift end when StoreOps should remind them.
-- NULL or 0 means no reminder.
