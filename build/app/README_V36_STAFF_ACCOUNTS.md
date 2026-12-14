# StoreOps v36 — manage staff logins and remove staff

This release needs one Supabase Edge Function deployment and a Netlify deploy. It needs no SQL migration.

1. In the existing Supabase project, go to **Edge Functions → Deploy a new function → Via Editor**. Name the function exactly `manage-staff`. Replace the editor contents with `supabase/functions/manage-staff/index.ts` from this package. Keep JWT verification enabled (the default), then deploy the function. Supabase provides the server-side credentials to hosted functions; do not place a secret or service-role key in Netlify or `index.html`.
2. Deploy the complete `storeops_deploy` folder from this ZIP to the existing Netlify site. Reload the app.
3. Sign in as owner. Under **Employees**, use **Edit login** to update name, email, store, status or set a new password. Use **Remove** to block a login and hide the employee from the active list; **Show removed staff → Restore** brings them back.

Remove is a reversible account removal, not a destructive deletion. It preserves schedules, completed tasks, chat history and rewards. Future shifts for a removed employee remain on the schedule and need reassignment. The app checks active staff status about once a minute and signs out removed staff, while Supabase Auth blocks new sign-ins. An already-issued access token can remain valid until its expiry, as described by Supabase's Auth documentation.

Tests performed locally: JavaScript syntax, owner-only function authorization, login changes, removal/restore, staff list controls, and ZIP integrity. Live Supabase/Auth integration and phone layout require a test after deployment.
