# StoreOps v32 — task shift selector

Deploy the complete `storeops_deploy` folder to the existing Netlify site. In owner view, select Port Elgin or Kincardine, then go to Task Rules → Edit. The Shift menu now always offers All, Morning, Afternoon, and Floater, plus any custom labels configured for that store. Save to update the rule.

When a rule changes, StoreOps refreshes matching upcoming assignments from the current schedule. Only pending assignments that no longer fit the rule are removed; completed and explained assignments are kept. New assignments are added for matching upcoming schedules. If this refresh fails, the app shows an error after saving the task rule.

For future schedule imports to create assignments, set Shift categories under Schedule so imported shifts receive the same labels. No Supabase schema migration is required; existing `tasks.shift_name`, `schedules.shift_name`, and `task_assignments` records are used.

Validated locally: JavaScript syntax, the shift dropdown, pending assignment reconciliation, ZIP integrity. Live Supabase permissions and the deployed UI still require a signed-in check.
