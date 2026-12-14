# StoreOps v31 — editable task due times

Deploy this full folder to the existing Netlify site. In the owner view, choose a store, open **Task Rules**, select **Edit** on any task, and set **Due time**. Leave it blank to use shift end. New task rules also have this field. Due times are local store times.

The employee checklist shows each set due time. Existing in-app task reminders count back from that due time; without one, they count back from shift end. The reminder feature depends on the app being open and its current notification permissions; this update does not add a server-scheduled notification service or automatic overdue status transitions.

No Supabase SQL migration is required: this uses the existing `tasks.due_time` column. Existing tasks and assignments are preserved. The v30 bulk task setup is included for convenience; run it only if those tasks are not already present.
