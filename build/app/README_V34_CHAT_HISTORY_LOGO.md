# StoreOps v34 — chat names, shift history, original logo

1. Run `storeops_v34_chat_sender_names.sql` once in the existing Supabase project's SQL Editor. It adds `chat_messages.sender_name`, fills names on existing messages, and sets the sender name for future messages. It creates no table and changes no RLS policy.
2. Deploy the entire `storeops_deploy` folder to the existing Netlify site, including `storeops-reference.png`, `storeops-background.png`, `index.html`, and `sw.js`. Reload the site after deployment.

Employees can open **Shift History** from the navigation or **View previous shifts** from My Tasks. The history is read-only, defaults to the previous 30 days, and supports a custom date range. It lists scheduled shifts and each task's recorded state: completed, reported unable to complete, or no completion recorded. The last state means StoreOps has no completion record; it should not be treated as proof of why the task was left pending. Today's checklist shows today's tasks.

The top-left logo is displayed from the original attached Petro-Canada reference, while the existing clean forecourt image remains the page background. Desktop uses the sidebar logo; mobile uses the same original logo in the header.

Local checks covered JavaScript syntax, chat name display, employee-scoped history states, ZIP integrity and asset presence. Live authentication, Supabase migration execution and phone/desktop visual checks still need verification on the deployed site.
