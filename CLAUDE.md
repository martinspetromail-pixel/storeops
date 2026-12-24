# StoreOps — notes for Claude Code

StoreOps is Martin's staff and operations PWA for his two Canadian Tire gas and convenience stores (Kincardine and Port Elgin). Netlify serves the front end (site `petrocan`) and Supabase is the backend (project `fldiqxjbjbikoahwbwox`). **Read `HANDOFF.md` first.** It covers the layout, store ids, migrations, edge functions, test suites and what was built up to v62.

## Versions and deploys (Martin asked for this 18 Dec 2026, after a deploy wiped other sessions' live work)

**Current state:** live is **v82**. The next version is **v83**. Update these two numbers in the same commit as every deploy.

- **`main` always matches what is live.** Nothing goes live that is not in `main`.
- **Start every session from the latest `main`.** Before any work, run `git fetch origin` and merge `origin/main` into your branch.
- **When Martin says "deploy"**, do these in order:
  1. Run `git fetch origin`, then merge `origin/main` and every `origin/claude/*` branch that has commits you don't (`git rev-list --count HEAD..<branch>`). A branch may hold live work that never reached `main`.
  2. Run the related test suites on the merged code.
  3. Use the next version number from this file for the build (`sw.js` cache name and `?v=` in `index.html`), then deploy.
  4. Update "Current state" above and add a line to the history below. Commit.
  5. Push your branch, then push the same commit to `main` (`git push origin HEAD:main`). It must fast-forward; if it doesn't, merge `origin/main` and retry. Never force-push `main`. His "deploy" is the permission for this push to `main`.
- **Never deploy from a branch that isn't up to date with `origin/main`.**
- Migrations and edge functions still need his separate yes. Say in the history line which ones were applied.

History: v66 went live 15 Dec 2026 ( v65 = Dec 14 work + Sales Mix auto import + tobacco/alcohol use the daily reports, migration v44zy; v66 = LCBO order also downloads the LCBO website upload file, same `sku,qty` template as Beer Store); v67 is live (15 Dec: Receive delivery number optional, lapsed login shows the sign-in screen, Sign out only signs out this device); v70 is live (16 Dec: v68 Price compare + v69 Fuel Shrink Log + v70 tobacco shrinkage by SKU; migrations v44zz_price_compare and v44zz_fuel_shrink applied, price-check function v1 and paperwork-read v4 deployed); v71 is live (16 Dec: Fuel Shrink Log fills the owner's yearly workbook from templates/fuel-shrink-template.xlsx, prints by workbook tab, owner imports past weeks from Excel; migration v44zz_fuel_shrink_source applied; station 1053 = Kincardine); v74 is live (17 Dec: v72 Fuel Shrink Log printout from the workbook layout + the owner moves shifts with no staff approval, migration v44zx_owner_move_shift applied; v73 is database-only; migration v44zz_tab_search_fuzzy was applied later on 17 Dec); v75 is live (18 Dec: Sales reports page month by month with Older/Newer, loads every report, fits a phone; Sales Mix collector fix 6 sends missing days newest first).
- v75 went live 18 Dec: Sales reports page shows each month (Older/Newer), loads every report, fits a phone. Sales Mix collector fix 6 sends missing days newest first. Merged all branches up to v74. From here on, `main` = live.
- v76 went live 18 Dec: Trends no longer freezes. Each stored Sales Mix report is downloaded and read once for Alcohol Profit, Tobacco Profit and Trends (it was up to three times), four at a time. Tobacco costs are worked out once per store. New test run_trends_speed.py. No migrations or edge functions.
- v77 went live 18 Dec: Tobacco Stock no longer freezes. Product matching is remembered within each calculation, each product name is read once, and the page redraws at most once a frame while reports load (also speeds up Tobacco Profit, shrinkage, Cost check). New test run_tobstock_speed.py. No migrations or edge functions.
- v78 went live 18 Dec: move tobacco between stores on Tobacco Stock (⇄ button, moves list with Undo; on hand and shrinkage count the moves). Core-Mark order + Add product searches as you type, like the alcohol order. New test run_tobmove.py. Migration v44zz_tobacco_transfers applied (new table smoke_transfers). No edge functions.
- v79 went live 18 Dec: Ordering's Core-Mark tab downloads the Customer First import file (Core-Mark item # from the pricebook or invoice, else UPC; unit of measure CS by default, editable, not yet confirmed by Martin) and leaves tobacco and alcohol departments off. run_grocery.py extended (32/32). No migrations or edge functions.
- v80 went live 22 Dec: schedule upload catches a wrong year in "Week Start" (staff schedule and payroll final schedule; weeks must start on a Friday), Read schedule photo can pick from the gallery, groundwork for a second station's copy (no station set up yet). Data fix with Martin's yes: 34 shifts moved from Jan 1–7 2026 to 2027. No migrations or edge functions. (run_payroll.py "marking sent takes the tab off" failed then because of the test, not the app; test fixed 23 Dec, 74/74.)
- v81 went live 24 Dec: emailed invoices are filed under the store in the invoice's ship-to section when the email doesn't say (Core-Mark and LCBO email directly; they all went to Kincardine before); unclear store, email/invoice mismatch or the same invoice at both stores is flagged and skipped by Approve all; Move to other store button; Core-Mark's "Next Smooth Green" matches Next Smooth. Migration v44zz_z_move_invoice_store applied, email-invoice v11 deployed. New tests run_invoicestore.py (10/10) and tests/payroll/email_store_test.js (15/15). Data fix with Martin's yes: Core-Mark 3551327 moved to Port Elgin, Kincardine's copy of 3411196 deleted. **Not included:** branch claude/confident-carson-nusqk0 (new products on a delivery; also calls itself v81; give it the next free number) because its migration v44zzz_delivery_new_product still needs Martin's yes. Known older test failures, same on v80: run_tobstock.py 52/53, run_tobshrink.py 19/23.
- v82 went live 24 Dec: Check LCBO stores on the Invoices page (owner only, lcbo-check.js): reads the ship-to on every saved LCBO PDF on the device (no AI), lists the ones under the wrong store, moves the ticked ones, approved included. Migration v44zz_z_move_invoices_store applied. No edge functions. New test run_lcbocheck.py (16/16, made-up PDFs; not yet tried on a real LCBO PDF). Branch claude/confident-carson-nusqk0 still not included (migration needs Martin's yes).
- **v83 is built, not live yet** (waiting for Martin's "deploy"): new products on a Beer Store or LCBO delivery are offered as "New product" and added to inventory on Confirm (merged from claude/confident-carson-nusqk0). Migration v44zzz_delivery_new_product applied to production 24 Dec with his yes. No edge functions. run_delnew.py 19/19.

## Martin's rules (always follow these)

- **Only deploy to Netlify when Martin says "deploy".** Otherwise build, test, and tell him the version is ready. Batch changes so there are fewer deploys.
- **Production Supabase changes (migrations, data fixes, edge function deploys) need his explicit yes.** Ask one plain question that names the change. Never work around a permission block.
- **Migrations are additive only.** No drops and no destructive changes. New files go in `build/database/storeops_v44*.sql`.
- **No handoff packages or deploy zips unless he asks** ("zip" means build the deploy zip). Don't update `HANDOFF.md` as you go. With git, commits carry the history now.
- **Never ask for API keys or secrets in chat**, and never commit them. ANTHROPIC_API_KEY, the VAPID keys and the email or cron tokens live in Supabase. The Gmail forwarding script stays out of this repo.
- **Never copy real pay stub data** into the app, the deploy folders or this repo.
- **Keep running costs down.** Shrink photos on the phone, read each photo once, use Haiku for printed reports and Sonnet only for handwriting and invoices, and keep answers short.
- **Test before shipping.** Write or extend an e2e test for every feature and run the related regression suites.
- Martin is not a developer. Explain things in plain words and keep replies short.

## Working in this repo

- App source: `build/app/`. Edge functions: `build/app/supabase/functions/*/index.ts`. A new JS file needs a `<script>` tag in `index.html` and an entry in the `SHELL` list in `sw.js`.
- Tests: run `bash setup_test_env.sh` once per machine. It copies `build/`, `tests/` and `tools/` to `/home/claude/` because the tests use those paths. Re-copy `build/` after editing, or symlink it. Then run `bash tests/reset.sh` and `cd tests/e2e && python3 run_X.py`. Don't run `reset.sh` in the same shell command as anything that mentions `fake-supabase.js`.
- The build and deploy steps are in `HANDOFF.md` under "Building and deploying". `deploy_v*/` folders are build output and are git-ignored.
- Commit each finished feature with a short message that names the version it goes into.
- **Other stations (Martin's brother):** each gets its own Supabase project and Netlify site running this same code; `STOREOPS_SITES` in `index.html` picks the database by web address. Setup files and steps: `setup/new-station/README.md` (built 18 Dec 2026, not set up yet). Once a second station is live, every deploy, migration and edge function goes to both copies.
