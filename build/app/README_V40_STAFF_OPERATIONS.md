# StoreOps v40 — staff operations

Keep this package until you are ready to update Supabase and Netlify together. It includes every change through v40.

## When ready to deploy

1. In Supabase SQL Editor run `storeops_v37_dated_shift_tasks.sql` if not already applied.
2. Run `storeops_v39_individual_shift_tasks.sql` if not already applied.
3. Run the **included** `storeops_v38_shift_offers.sql` even if you applied an older v38: this repeatable version updates accepted transfers so tasks tied to one selected shift follow that shift.
4. Run `storeops_v40_operations.sql`. Every new table enables row level security and its access policies.
5. Deploy the **contents** of this ZIP to Netlify, then sign out and back in on each device if the old service worker persists.

## New workflows

- Staff request time off and set weekly availability. Managers approve or deny requests. Uploading a conflicting schedule pauses with a list of conflicts. Existing shifts with new conflicts are flagged in the calendar. Availability only limits days that staff explicitly set.
- Staff clock in and out from Hours. Actual time entries await manager approval, where the manager can adjust punches, add an unpaid break, leave a correction note, and export actual hours. Scheduled hours remain a separate report; no automatic payroll payment is initiated. The punch uses the database server's time.
- Staff can report equipment, safety, inventory or customer problems from My Tasks or Home. Managers see open reports, incomplete and overdue tasks from the last 90 days, pending leave requests, time punches and shift offers in Follow-ups. They can assign a manager and target date to a report, resolve it, or mark a task reviewed without changing its completion status.
- Managers assign a training article to one employee or all eligible staff with an optional due date. Staff open the procedure and acknowledge it; managers see a per-person sign-off list.

Staff on a shift that has already been uploaded can still use the previously added shift offer and task features. Shift handover work was not added in this release.

The JavaScript and ZIP are checked locally. Supabase permissions, database functions, and mobile behavior need verification with owner and staff test accounts after deployment.
