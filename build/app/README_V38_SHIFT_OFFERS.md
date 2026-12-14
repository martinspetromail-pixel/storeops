# StoreOps v38 — shift offers in chat

This package includes v37 changes. You can wait to deploy until you are ready.

When ready:
1. Run `storeops_v37_dated_shift_tasks.sql` in Supabase SQL Editor if you have not already run it.
2. Run `storeops_v38_shift_offers.sql`. It enables RLS on the new shift offer table and uses authenticated database functions to validate requests and acceptance.
3. Deploy this ZIP's contents to Netlify.

A staff member can offer an upcoming shift to another active employee at the same store. The offer appears in store chat, with Accept and Decline visible to the recipient. The original employee keeps the shift until acceptance. Acceptance moves the schedule and its pending shift tasks and records the transfer; declining leaves the schedule alone. Completed or reported tasks block acceptance for manager review. One offer per shift may be pending at a time.

Neither the migration nor the app was run against the live Supabase project; verify with two staff test accounts after deployment.
