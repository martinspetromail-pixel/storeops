# StoreOps — notes for Claude Code

StoreOps is Martin's staff and operations PWA for his two Canadian Tire gas and convenience stores (Kincardine and Port Elgin). Netlify serves the front end (site `petrocan`) and Supabase is the backend (project `fldiqxjbjbikoahwbwox`). **Read `HANDOFF.md` first.** It covers the layout, store ids, migrations, edge functions, test suites and what was built up to v62. v66 went live 15 Dec 2026 ( v65 = Dec 14 work + Sales Mix auto import + tobacco/alcohol use the daily reports, migration v44zy; v66 = LCBO order also downloads the LCBO website upload file, same `sku,qty` template as Beer Store); v67 is live (15 Dec: Receive delivery number optional, lapsed login shows the sign-in screen, Sign out only signs out this device); v70 is live (16 Dec: v68 Price compare + v69 Fuel Shrink Log + v70 tobacco shrinkage by SKU; migrations v44zz_price_compare and v44zz_fuel_shrink applied, price-check function v1 and paperwork-read v4 deployed); v71 is live (16 Dec: Fuel Shrink Log fills the owner's yearly workbook from templates/fuel-shrink-template.xlsx, prints by workbook tab, owner imports past weeks from Excel; migration v44zz_fuel_shrink_source applied; station 1053 = Kincardine); v74 is live (17 Dec: v72 Fuel Shrink Log printout from the workbook layout + the owner moves shifts with no staff approval, migration v44zx_owner_move_shift applied; v73 is database-only, migration v44zz_tab_search_fuzzy NOT applied yet); v75 is live (18 Dec: Sales reports page month by month with Older/Newer, loads every report, fits a phone; Sales Mix collector fix 6 sends missing days newest first); the next version is **v76**. Before any deploy, check origin for other claude/* branches with newer live work and merge them first.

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
