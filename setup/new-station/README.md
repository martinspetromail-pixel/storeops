# Setting up StoreOps for another station (Martin's brother)

Each station gets **its own copy**: its own Supabase database and its own website. Both websites run the
same code from this repo, so every StoreOps update reaches both. Nothing from Martin's stores (staff, pay,
sales, prices, invoices, tokens) goes into the new copy.

Built and tested 18 Dec 2026 (`tests/e2e/run_newstation.py`, 14/14). **Not set up yet:** this folder is ready to use.

## What's in this folder

| File | What it is |
|---|---|
| `01_schema.sql` | The whole database structure, copied from live StoreOps on 18 Dec 2026 (plus storeops_move_invoice_store from v81 and storeops_move_invoices_store from v82, storeops_alcohol_delivery_product from v83): 91 tables, 119 functions, 220 security rules, 9 file buckets. No rows. |
| `02_starter_data.sql` | The store, its chat, Ontario stat holidays, payroll settings (overtime after 44 h), fresh private tokens, the two timed jobs. |
| `make_setup.py` | Fills the station's name, number, project id and the owners' emails into the files above (writes them to a folder you choose, outside the repo) and makes `03_owners.sql`. |
| `make_vapid_keys.js` | Makes the station's own phone-notification keys. |

## Steps

**What the brother does (5 minutes)**

1. Sign up at supabase.com with his own email (free plan).
2. Create a project named `StoreOps`, region **Canada (Central)**. Save the database password somewhere safe (it isn't needed day to day).
3. Organization settings → Team → invite Martin's Supabase email as **Developer**.

**What Claude does, with Martin's yes for each production change**

4. Make the files: `python3 setup/new-station/make_setup.py --ref <project id> --store "<station name>" --number <store number> --owner-email <brother's email> --owner-name "<his name>" --admin-email <Martin's email> --site <new site>.netlify.app --out /tmp/new-station`.
5. Run `01_schema.sql`, then `02_starter_data.sql` on the **new** project (Supabase connector `execute_sql`, or paste into its SQL editor). Check: 91 tables, 220 policies.
6. Deploy every function in `build/app/supabase/functions/` to the new project, with the same "verify JWT" setting as live:
   - verify JWT **on**: manage-staff, scan-invoice, scan-schedule, scan-alcohol-delivery, match-tab-items, match-alcohol-names, paperwork-read, notes-ai
   - verify JWT **off**: email-invoice, send-chat-push, weekly-summary, price-check, salesmix-upload
7. Function secrets on the new project (Edge Functions → Secrets; never typed in chat or committed):
   - `ANTHROPIC_API_KEY`: whoever pays for photo reading (Martin's key or the brother's own) types it in the dashboard.
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`: from `node setup/new-station/make_vapid_keys.js`. `VAPID_SUBJECT`: `mailto:` + the owner's email.
   - `STOREOPS_WEBHOOK_SECRET`: the value of `select decrypted_secret from vault.decrypted_secrets where name='storeops_push_webhook_secret'` on the new project.
   - If the Developer role can't set secrets, the brother makes Martin an Administrator for this step, or sets them himself.
8. Authentication → Users → Add user for the brother and for Martin (tick "Auto Confirm User"; each picks a password). Authentication → URL configuration: Site URL = the new website. Then run `03_owners.sql`. Staff are added later from the app's Employees page.
9. In `build/app/index.html`, add the station to `STOREOPS_SITES` (the line `make_setup.py` prints): new website address → new project URL, its publishable key (Project settings → API keys), the VAPID **public** key, and a subtitle. Commit.
10. Netlify: create a second site on Martin's account (e.g. `<station>-storeops`). Build it exactly like Martin's (`HANDOFF.md` → "Building and deploying") and deploy the same folder to both sites.
11. Log in as the brother, add one staff member, and check chat, schedule and a photo read.

## After setup: keeping both copies the same

- **Every deploy** goes to both Netlify sites (same build folder, same version number).
- **Every migration** (`build/database/storeops_v44*.sql`) and **every edge function** goes to both Supabase projects. Martin's yes covers both unless he says otherwise.
- Martin's Supabase connector sees the brother's project once he's a member, so no extra login is needed.

## Things that are Martin-specific and simply stay unused in the copy

Canadian Tire charge summaries, the Bulloch Sales Mix sender (needs its own device token from the Sales reports page), Price compare sources, and the e-mailed invoices forwarder (needs the new copy's `email_ingest_token` in its own Gmail script). Each works once the brother sets it up for his station.
