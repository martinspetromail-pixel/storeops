# StoreOps v37 — dated tasks and schedule calendar

1. In Supabase SQL Editor run `storeops_v37_dated_shift_tasks.sql`. This alters the existing `tasks` table, retaining its RLS policies. No new table is created.
2. Deploy the contents of this folder to Netlify.
3. Select a store, then create a **Dated shift task** under Schedule or Task Rules. Select date and shift. Matching staff on an already uploaded schedule receive the task immediately; later schedule uploads generate the assignment.
4. Schedule has month navigation and includes earlier uploaded months. Staff see their own shifts and can open previous shift task history.

Re-uploading a current or future schedule adds only missing task assignments. Past shifts can be imported for history; re-uploading leaves existing past schedule rows intact. To fix an older schedule, edit in Supabase with care or add an administrative correction workflow.
