# StoreOps handoff (source v62, 14 December 2026; live on Netlify: v62)

StoreOps is the owner's staff and operations web app for two Canadian Tire gas and convenience stores:
- **Kincardine:** store 1053 (ExtraHub "1053 Kincardine"), LCBO/Beer Store account 33267, 792 Broadway St.
- **Port Elgin:** store 1083 (ExtraHub "1083 Port Elgin"), account 33264, 5124 Highway 21.

The owner, Martin, never appears on payroll.

It is a PWA hosted on **Netlify** (site `petrocan`, https://petrocan.netlify.app, site id `b43cc61c-8c5e-4d07-bf45-9ae3a5538f9d`; deployed through the Netlify connector — see below), with **Supabase** as the backend (project `fldiqxjbjbikoahwbwox`, reached through the Supabase connector). The AI features call **Claude** (Sonnet 5.5, Haiku 5.5 for printed reports) from Supabase edge functions.

Store ids: Kincardine `c1cfa576-5087-4a37-ac64-45384cba9a6a`, Port Elgin `da554270-3212-4283-be5a-ea7b8ef0c577`. Owner profile `b3091720-bf8b-4cd4-b8fd-9294447bec8f`.

## Where things are in this package

Run `bash setup_test_env.sh` from inside the unzipped folder: it copies everything into `/home/claude/`, the paths the tests use.

| Path | What |
|---|---|
| `build/app/` | App source: `index.html` plus one JS file per feature, `sw.js`, `vendor/` (pdf.js, pdf-lib, fflate, zxing), `icons/`. `build/app/supabase/functions/*/index.ts` holds the edge functions. |
| `baseline/deploy/` | An older site (v44v), the comparison baseline for `run_e2e_base.py` (copied to `/home/claude/deploy`). |
| `build/database/` | SQL migrations. **Every `storeops_v44*.sql` here is applied to production** (last: v44zw on 11 Dec 2026; there is no v44zl; v44zr–v44zt were applied from another chat on 11 Dec and copied here from `supabase_migrations`). They are also applied by the test reset. `storeops_cron_weekly_summary.sql` and `storeops_restore_dropped_invoice_lines.sql` are production-only, one-time scripts (done). |
| `tests/` | Browser tests (Playwright, Python) against a fake Supabase (`tests/e2e/fake-supabase.js`) backed by a real Postgres 16 with the same row-level security as production. Also unit tests in `tests/payroll/` and grocery test data in `tests/grocery/`. |
| `fixtures/` | Test input files: vendor pricebook PDFs, sales reports (Kincardine `inputs/doc.pdf`, Port Elgin `tmp/pe_in/pe.pdf` — Jan 1 to Dec 4 2026, whole store), a CT statement, a test invoice, the head office Nicotine Program Summary (`tests/e2e/nicotine.xlsx`). `setup_test_env.sh` copies them into place. |
| `tools/package.json` | Node packages the tests need (`pg`, `@supabase/supabase-js`, `xlsx`). |

The Gmail forwarding script is **not** included because it holds a private token. Real pay stubs are not included either.

## Rules the owner has set (keep following them)

- **No handoff packages or deploy zips unless the owner asks** ("zip" = build the deploy zip). Don't update this HANDOFF.md as you go either — only when it's time to start another chat.
- **Only deploy to Netlify when the owner says "deploy".** Otherwise build and test, then tell him a version is ready.
- **Supabase production changes need the owner's explicit yes** (migrations, data fixes, edge function deploys). Ask in one plain question naming the change; never work around a permission block.
- **Keep running costs down:** shrink photos on the phone before upload, read each photo once, Haiku for printed reports and Sonnet only where needed (handwriting, invoices), short answers.
- **Never ask for API keys or secrets in chat.** ANTHROPIC_API_KEY and the VAPID keys are set in Supabase.
- **Migrations are additive only.** No drops, no destructive changes.
- **Batch Netlify deploys.** Database migrations and edge functions can go to production through the Supabase connector without a Netlify deploy (with the owner's yes).
- **Never copy real pay stub data** into the app or deploy folders.
- **Test before shipping.** Write or extend an e2e test for every feature and run the related regression tests.

## Building and deploying

1. Copy `build/app` to `deploy_vNN/site`.
2. Delete `supabase/`, `*.sql` and `README*` from the copy.
3. In `sw.js`, rename the cache `storeops-v44-shell` to `storeops-vNN-shell`.
4. In `index.html`, change every `?v=44"` to `?v=NN"`.
5. **Deploy (only when the owner says "deploy"):** call the Netlify connector `deploy-site` with site id `b43cc61c-8c5e-4d07-bf45-9ae3a5538f9d`; it returns an `npx -y @netlify/mcp@latest --site-id … --proxy-path "…"` command. Run it **from inside `deploy_vNN/site`** with `NODE_USE_ENV_PROXY=1` in front (Node's fetch ignores the proxy otherwise). The owner allowed `mcp.netlify.com` in Settings → Capabilities on 11 Dec. Then check a changed file on https://petrocan.netlify.app with WebFetch (add `?v=NN` to dodge the cache).
6. "zip" instead = zip the contents of `site/` as `StoreOps_vNN_Netlify_deploy.zip` and send it.

Live: **v62** (14 Dec 2026), so the next is **v63**. New JS files need a `<script>` tag in `index.html` and an entry in the `SHELL` list in `sw.js`.

## Test environment

Run `bash setup_test_env.sh` once. It sets up Postgres 16 at `/tmp/pg` (port 5499), the fixtures, the node packages and the camera test videos. Then:
- `bash tests/reset.sh` rebuilds the `e2e` database from `tests/e2e/base.sql`, `invoice_fns.sql` and every `build/database/storeops_v44*.sql`. **Don't run it in the same shell command as anything mentioning `fake-supabase.js`** — its `pkill -f` kills that shell.
- Run any suite with `cd tests/e2e && python3 run_X.py`. Reset between suites.

**Suites and their last results (10–14 Dec 2026; the ones touched since v54 were rerun 11–14 Dec):**

| Suite | Result |
|---|---|
| `run_alcbasis.py` | 2/2 |
| `run_alcfixed.py` | 14/14 |
| `run_alcorderadd.py` | 22/22 (new: order + Add product search, Beer Store upload file, ½-case minimum) |
| `run_alcprofit.py` | 24/24 |
| `run_alcsales_today.py` | 4/4 |
| `run_batchscan.py` | 27/27 |
| `run_batchscan_colored.py` | 5/5 |
| `run_batchscan_hands.py` | 6/6 |
| `run_batchscan_remote.py` | 8/8 |
| `run_batchscan_speckled.py` | 7/7 |
| `run_bsdups.py` | 11/11 |
| `run_calendar.py` | 23/23 |
| `run_counts.py` | 17/17 |
| `run_ct.py` | 12/12 |
| `run_datecheck.py` | 5/5 |
| `run_e2e_base.py` | 83/83 |
| `run_grocery.py` | 27/27 (26/27 once on the full run — known timing flake; rerun passed) |
| `run_handover.py` | 16/16 |
| `run_invoiceflags.py` | 7/7 |
| `run_invoices.py` | 23/23 |
| `run_lead.py` | 16/16 |
| `run_moves.py` | 18/18 |
| `run_notes.py` | 38/38 |
| `run_notes3.py` | 32/32 |
| `run_notes_paste.py` | 6/6 |
| `run_ordercheck.py` | 22/22 |
| `run_pickup.py` | 15/15 (new: LCBO Grocery & Convenience pickup slip) |
| `run_ownshift.py` | 21/21 |
| `run_paperwork.py` | 33/33 |
| `run_paperwork_act.py` | 24/24 |
| `run_password.py` | 23/23 |
| `run_payrates.py` | 4/4 |
| `run_payroll.py` | 74/74 |
| `run_planner.py` | 31/31 |
| `run_planner_area.py` | 18/18 |
| `run_pricelist.py` | 17/17 |
| `run_runninglow_kinds.py` | 9/9 |
| `run_schededit.py` | 12/12 |
| `run_schedupload.py` | 17/17 |
| `run_shiftsafety.py` | 15/15 |
| `run_simul.py` | 9/9 |
| `run_smokeweek.py` | 23/23 (rewritten 11 Dec: no till-sales step on the weekly count) |
| `run_stafffile.py` | 11/11 |
| `run_staffpages.py` | 19/19 |
| `run_supplies.py` | 23/23 |
| `run_tobacco.py` | 37/37 |
| `run_tobprofit.py` | 34/34 |
| `run_tobstock.py` | 52/52 (new: Tobacco Stock page) |
| `run_tabsearch.py` | 25/25 (new: My Tab name search, tobacco picks, UPC-E) |
| `run_today.py` | 9/9 |
| `node tests/payroll/calc_test.js` | 35/35 |

- Some suites are occasionally flaky on timing (`run_moves`, `run_pricelist`, `run_grocery`, `run_ordercheck`, the LCBO delivery step in `run_e2e_base`); a rerun passes.
- `run_e2e.py` needs an old v43 copy that isn't in this package; use `run_e2e_base.py`.
- `tests/reset.sh` marks the owner's daily planner pop-up as answered so it doesn't cover pages; `run_planner.py` clears that.
- Fake server quirks: empty JSON arrays from the client can arrive as Postgres arrays; `.or()` with nested `and()` isn't supported; `/__putfile?key=bucket/path` (POST) puts a file in fake storage.

## Added since the v54 handoff (11–14 December 2026)

- **v55 (from another chat, merged here):** Retail Item Report reader (ITL "Min Age" column, carton costs), more tobacco spellings, Tobacco Profit catalog cost + same-size brand costs, phone-width fixes. Migrations **v44zr** (a learned tobacco barcode is shared with the other store), **v44zs** (`smoke_products.catalog_cost/catalog_date`), **v44zt** (`storeops_tab_price` prices tobacco on staff tabs).
- **Port Elgin alcohol data fix (production, 11 Dec):** year-to-date sales lines moved from Twisted Tea Mix to Original 12-pack (27), Blue Razz +36, Dec 4–7 Mix 2 → Original; Dec 4–7 sales taken off stock for TT 473, TT 6-pack, TT Original 12, Nutrl Lemon, Nutrl Grape (count was midday Dec 4). The other Port Elgin products are still missing their Dec 4–7 sales (owner didn't ask to fix those).
- **Pricebook loaded:** the owner uploaded the 8 Kincardine Retail Item Reports (Dec 4) in the app: 5,957 `tab_items` (Core-Mark, Frito Lay, Pepsi, Coke, Krispy Kernels, Jack Link's, Red Bull, Great Canadian Meat).
- **My Tab name search (v44zu + v44zv, `tabs.js`, `payroll.js`):** a scan not in the price list → staff search by name (`storeops_tab_search`: till abbreviations, "red bull"→redb, gatorade→gade…, best-matching words, fewest extra words first, packs before cartons, 30 results; includes tobacco as `tob:<smoke_products id>:p|c`). Picking adds the tab line priced (`storeops_tab_add_linked`) and saves `tab_barcode_links` (pending; owner/team lead picks are confirmed). Owner reviews in Payroll → Item prices ("Barcodes staff matched by name": ✓ Right / ✗ Wrong → open lines back to price to be set; ✓ on tobacco also adds the barcode to `smoke_products` at both stores via `storeops_smoke_learn_barcode`). `storeops_tab_price` gained tobacco picks, the link step, and a **UPC-E** fallback (`storeops_upce_to_upca`).
- **UPC-E barcodes (Player's "0 593713 5" = 059300000715):** `upcEtoA()`/`scanCode()` in `alcohol.js`; both scanners expand UPC-E (by format), typed 8-digit codes starting 0/1 are expanded in My Tab, the weekly count tries the expanded code too.
- **Weekly tobacco count = inventory + ordering only (`smokes-weekly.js`):** the till sales-pictures step is switched off (`swNeedsSales=()=>false`, code kept) — the owner said those screens belong to Daily Paperwork (Kincardine's is "for show"). The owner balance on the weekly count went with it.
- **📦 Tobacco Stock page (owner, `tobacco-stock.js`, migration v44zw):** per store + Both stores tab. On hand now = latest submitted weekly count + Core-Mark/Imperial invoice lines dated after it − weekly sales × days since. Weekly sales = every till line matched to a product in the reports ticked on Tobacco Profit (costed or not; `tprCompute` now returns `soldP`, `netP`, `perWeek`). Cards: stock value, cigarette cartons, out/under a week, **profit lost a week** (weekly × kept per pack after Corporate share) + sales lost, slow stock $, on order. Lists: ⛔ out of stock, all products (filters, 📌 keep), 💤 money on the shelf, 🧾 Core-Mark orders. **📌 Keep on hand** = `smoke_products.ideal_cartons` (same Ideal the ExtraHub form uses; cartons or packs); order fills up to it, ⬆ + "Raise keep to N" when weeks of sales need more. **🛒 Core-Mark order:** 1–4 weeks (remembered), minus on hand and on order, only `supplier='coremark'`, SKU from the newest Core-Mark invoice line or `cm_sku`, UOM `cm_uom` else cigarette default **CT** (editable; **not yet confirmed by the owner** — ask him to check the UOM on a cigarette product page in Customer First and do a 1-line test import). **Import file** = Core-Mark Customer First template: UTF-8 BOM, `SKU,UPC,UOM,Quantity,Shelf Tags`, CRLF, `.xls` name (`tstCmFile`); blocked until every line has SKU+UOM. Each download is saved in `smoke_orders` (owner-only) as on order until a Core-Mark invoice for that store is dated on/after the order day (auto **Received**), or marked by hand. Tobacco Profit shows a link to the page.
- **Vuse matching (`smokes-weekly.js` `swVapeKey`/`swVapeMatch`, fallback in `swMatch`):** till names (ePod G/Tob 20mg VUSE, GO 5K MintIce, P/O PMint…) → line|mg|flavour against the product list. Unmatched by design: 12mg pods, Pro Smart devices, Veev, Stlth (not on the list). The till prints some Vuse promo sales twice ($16.99/$17.00, same qty): **the owner confirmed those are separate sales — count both** (a de-dupe was added and removed on 12 Dec).
- **Alcohol order (`alcohol.js`):** + Add product = search list (`alcOrdAdd*`, this supplier only, shows stock/weekly/on the order, tap = +1 case). **Beer Store upload file**: "Download CSV + upload file" also downloads `beer_store_upload_<store>_<date>.csv` = the Beer Store website template exactly (`sku,qty`, no BOM, LF, no trailing newline; sku = supplier_code; same code summed; no-code lines left out with a toast; `alcBeerStoreFile`), plus "⬇ Upload file only". **LCBO has no upload file yet — waiting for the owner to send the LCBO site's template.** **48-case minimum counts 12-can cases as ½** (`alcBsCans` from the name "12X473" × packs/case, `alcBsEq`, `alcBsTotal`; "Top up to 48" fills equivalents).
- **Deliveries: LCBO Grocery & Convenience pickup slip (v62):** `scan-alcohol-delivery` **v5** reads ITEM NUMBER → `lcbo_item`, PICKUP QTY → `qty_delivered` (packs, may be 0), ORDER QTY → new `order_qty`. `mapDeliveryLines` falls back to **description matching** (`descFormat` / `nameMatch`: mL + pack from "473ML 12TC", words ⊂ product name, fewest extra words, unique; singles children excluded); name matches are remembered as aliases when the **owner** confirms (server only saves aliases for the owner). Lines with 0 picked up → "Ordered but not picked up" (nothing added); short pickups warn "ordered N, picked up M". "Choose product" is now a search list pre-filled from the description (`alcDelMatch*`). Tested against the real Dec 13 Port Elgin slip and the real 608 Port Elgin products: all 14 lines right.

## Earlier (8–10 December 2026)

- **Staff passwords (v44zh, `account.js`):** staff change their own password (🔑 beside Sign out, through `manage-staff` `change_own_password`); per-person switch `can_change_password`; changes logged and notified to the owner.
- **Schedule re-upload and hand edits (`schedule-upload.js`, `schedule-edit.js`):** a re-uploaded week replaces each listed person's shifts (preview of added / changed / removed first; sent pay periods and final weeks left alone). Owner can add, edit or remove any shift with overlap / time-off / payroll-sent warnings.
- **Running Low kinds (v44zi):** store supplies, products low on the shelf, customer requests.
- **Staff file (v44zj, `staff-file.js`):** owner-only notes, sick calls (🤒 Sick on a shift), shift hand-overs log.
- **Alcohol fixed target (v44zk):** `alcohol_products.target_packs`, an on-hand minimum instead of weeks of sales.
- **Staff change their own shift time (v44zn, `handover.js`):** `storeops_adjust_own_shift(shift, field, time, reason, note)` — started late / left early / started early / stayed late; own shift, today or 14 days back, within ±30 min of the shift, max 4 h, no overnight, no sent pay period or final week. Logged in `schedule_changes`, chat post, owner notified. Payroll (`payroll.js`) badges and lists staff time changes per pay period (owner's own changes excluded).
- **Kincardine weekly cigarette count → Weekly tobacco count, both stores (v44zm + v44zo, `smokes-weekly.js`):**
  - `smoke_products` is each store's tobacco list: the Imperial/ExtraHub order inventory form (9 pages, by SKU, `form_page`/`sort` in form order; crossed-out lines `active=false`) then the Core-Mark smoke count sheet (sort ≥ 1000). `per_carton` (8 for 25s, 10 for 20s, 6 Vuse GO, 5 Vuse Pod, 24/25 papers), `kind` (cigarettes/vape/papers/other), `pack_upcs`/`carton_upcs`, `ideal_cartons` (the form's Ideal Inv.), `carton_cost` (v44zp, typed by the owner).
  - Count screen: ✍️ Type (paper-form order, CAR/PCK boxes, search, "Fill the rest with 0"), 📷 Scan (reuses `alcStartScan(mode, handler)`; unknown barcode → pick product + pack/carton → `storeops_smoke_learn_barcode`), 🖼 Photos (the old Claude photo read, `paperwork-read` step `smoke_count`). Count lines carry `pid`. Every active product needs a number before submit.
  - Kincardine also adds the POS weekly sales pictures and gets the balance (last count + Core-Mark/Imperial invoices − POS sales). Port Elgin balances cigarettes daily in Daily Paperwork, so no sales step there.
  - Owner/lead panel "ExtraHub / Core-Mark": counts by SKU in ExtraHub order (CAR/PCK, loose packs rolled into cartons), Core-Mark list in sheet order, Used/wk (last count + delivered − this count), Ideal, Order QTY (Ideal − on hand in cartons; no Ideal → 1.5 weeks of use, grey), Copy / CSV, owner "Products" manager (carry on/off, per carton, Ideal, clear barcodes, add product).
  - Product matching across till names, invoice lines and count sheets: `swMatch(text, code, size, list)` with spelling rules in `SW_SYN` (DuMa, Belm, CanCls/CanClas, MacD, JPS Stan, LDS, Num 7, Next Seven → Number 7, B/H, 20R…) and noise words (Core-Mark colours, "on", vendor codes JTI/RBH/ITL).
- **Alcohol Profit (`alcohol-profit.js`, owner page `alcoholprofit`):** per month from the stored Bulloch Sales Mix PDFs: sales, cost, 6% royalty (30-packs exempt), kept; by supplier/category (tap to see products), run-out dates (from the day after the last stock report), best earners, thin, losing, slow stock, no-cost sales, Both stores tab, Show all on every list. Tests `run_alcprofit.py`.
- **Alcohol fixes 10 Dec:** 7 wrong till-name links fixed in production at both stores (e.g. Twisted Tea 12x355 → Original, Blue 12Cn → 12-pack, OB P/Grigiot → Oggi Botter). Order basis (`alcSalesBasis`): with under 14 days of stock reports, weekly sales = the longest report ending within 45 days of the newest + later non-overlapping ones (was: only the newest 3-day report, so zero-stock items weren't ordered). Test `run_alcbasis.py`.
- **Tobacco Profit (`tobacco-profit.js`, owner page `tobaccoprofit`):**
  - Sales from the tobacco departments of the same stored Sales Mix PDFs (`AP().parseSalesAll(lines,{reductions:true})`, cached per PDF in localStorage `storeops_tpr2_<sha>`). ", Carton 8" lines are cartons.
  - Canadian Tire tobacco model: margin (sales − cost) split Corporate/retailer — retailer 34% singles, 34% multis, 40% cartons (editable, localStorage).
  - Cost per carton: owner-typed `carton_cost`, else newest Core-Mark/Imperial invoice line (approved **or still waiting for review**, marked), else for cigarettes the same brand's cost (`tprFamily`: first name word after `SW_SYN`).
  - Head office **Nicotine Program Summary** (xlsx, ON tab) upload → `tobacco_programs` (v44zq, owner only; newest upload used; parser `AP().parseNicotineSummary`). Rebate estimate per till line (`tprItemRebate`): "$X on every 2 pack" = item reductions ÷ (save/2) packs ÷ 2 × X (cartons ÷ 2 when "Cartons included"), "every pack", "every carton"; GTA-only skipped; prorated to program dates. Reminders on the page (30 days) and owner home screen (14 days): programs ending/starting, "change prices", stock up before off-invoice programs end (cartons for N weeks of sales × cost increase).
  - Cards: sales, margin, Corporate share, rebates (programs + other weekly), you keep; categories/suppliers, cartons vs packs, running low (latest weekly count), best/thin/losing, sales with no cost (match a till item → `smoke_products.aliases`), carton costs card, report picker, Both stores.
- **Invoices:** "✓ Approve all without warnings (N)" only approves invoices with no red/amber warning and nothing `invoiceAutoApproval` stops on (`invoiceCleanList`). Batch scan "🗑 Remove N duplicates" (`BS_removeDups`).
- **Other:** paste/drag photos into notebook pages; calendar skip fix; Beer Store / LCBO holiday reminders in the store calendar and planner; morning paperwork staff instruction doc (Claude Doc).

## Features (where to look)

- **Payroll** (`payroll.js`, `payroll-calc.js`, `payroll-photo.js`):
  - Ceridian biweekly pay periods run Friday to Thursday and are submitted to Ceridian the Friday before payday.
  - Overtime after 44 hours a week across both stores.
  - Stat pay under Ontario ESA: 4 weeks of wages (plus vacation pay, as a setting) ÷ 20, with time and a half for hours worked on the stat.
  - Also: final schedule upload, schedule photo reader (`scan-schedule` function), daily fixes, grid view, Excel export in the owner's workbook layout, pay stub split and check (staff see only their own; kept 1 year), and staff tabs taken off at payroll.
- **Staff tabs and pricebook** (`tabs.js`, in `payroll.js`):
  - The owner uploads POS "Retail Item Report" PDFs, one per vendor, to `tab_items`.
  - Price order: owner-typed cost, then newest invoice cost by supplier code, then name match, then pricebook cost.
  - Uploading now also keeps `pb_pack`, `pb_case_cost` and `pb_supplier`.
- **Alcohol** (`alcohol.js`, `alcohol-parsers.js`):
  - Counts, Bulloch Sales Mix import, Beer Store and LCBO receiving (`scan-alcohol-delivery`), and the order builder (48-case Beer Store minimum, LCBO delivery fee tiers).
- **Order check** (`ordercheck.js`):
  - Orders are saved when the order CSV is downloaded.
  - Each delivery is compared on ordered vs billed vs received, with a list of credits to chase.
- **Ordering** (`grocery.js`, migration v44w), for Core-Mark, Walmart, BAT and others:
  - **Sales:** weekly sales from the same Bulloch PDF go to `grocery_sales` (`AP().parseSalesAll`). The Alcohol import also saves them when applied to stock.
  - **Where each item comes from:** owner override, else the supplier on its latest invoice (`storeops_grocery_sources`), else its pricebook supplier.
  - **How much:** a refill of what sold since the last order for that supplier, in pack size (floor), with part packs carried in `grocery_orders.lines[].carry`.
  - **Shadow mode:** compare the suggestion with the invoice, then "use invoice as my order".
  - **Walmart receipt lines** are linked to pricebook items by the owner (`grocery_item_links`).
  - Supplier keys are the first 4 letters of the name (`storeops_supkey`): core, walm, impe (BAT / Imperial Tobacco), frit, peps, coca and so on.
- **Invoices** (`invoices.js`, `batchscan.js`, functions `scan-invoice` and `email-invoice`):
  - Emailed invoices are routed by store number in the file name.
  - Approval keeps lines without units-per-case or cost (v44x).
  - Date safeguard (`checkInvoiceDate`, kept identical in both functions): fixes a day/month swap when the file name shows the right date, or when the date reads more than 90 days before arrival and the swapped date is within 2 weeks of arrival (flagged). Other odd dates are flagged; "Approve all" skips flagged invoices.
  - Margin check (`margin.js`).
- **Team Lead** (`lead.js`, migration v44u):
  - The `profiles.team_lead` flag plus `lead_perms` (payroll, see_pay, tabs, invoices, orders). Enforced by row-level security through `storeops_lead_can()`.
  - HST export, royalties, upload permissions and deletes stay owner-only.
- **Weekly summary** (`summary.js`, `weekly-summary` function):
  - A pg_cron job runs every Monday at 13:30 UTC and notifies the owner and leads.
- **My Planner** (`planner.js`, migration v44y), owner only and private (RLS: `owner_id = auth.uid() and is_owner()`; leads and staff see nothing):
  - Goals (long or short term, target date, progress %, achieved/dropped), to-dos (short- or long-term lists, due date, optional goal link), personal events, and a month/week calendar that can overlay the store calendar.
  - Daily check-in: on the owner's first visit each day (and when the app comes back to the screen on a new day) a pop-up asks "What do you want to accomplish today?". Answers become today's to-dos; leftover overdue to-dos can be moved to today, left, marked done or dropped; goal deadlines that week are shown. Answered/skipped days are stored in `planner_days`, so a second device isn't asked again.
  - "🎯 My day" card on the owner dashboard (tick off, quick add). Menu item "My Planner" after Dashboard.
  - **Work / Personal / Both** (migration v44za, `area` column on goals, to-dos and events, default 'work'): a switch on the planner page and the dashboard card filters every tab and the calendar; it's remembered per device (`localStorage.storeops_planner.area`). New items take the switch (Both → work); edit pop-ups have a Work/Personal choice; in Both, items show 💼/🏠. Check-in rows have a 💼/🏠 button each. Supplies "→ My to-do" saves as work.
- **Notebooks** (`notes.js`, migration v44zb), owner only and private, menu item "Notebooks" after My Planner:
  - Tables `note_notebooks` (title, area work/personal, colour, icon) › `note_sections` › `note_pages` (title, `body_html`, `body_text` for search, `goal_id`, `favourite`, `is_template`; templates have no section) and `note_attachments`. Private bucket `storeops-notes`, files under `<owner id>/<page id>/…` (photos) and `…/files/…` (attachments); storage policy `notes_owner_all`.
  - Three columns (notebooks · sections and pages · page); on a phone one column at a time with back buttons. Empty state offers starter notebooks (Stores, Suppliers, Personal).
  - Editor: contenteditable with headings, bold/italic/underline, lists, checklists (`<ul class="nb-check"><li data-checked>`; tick by tapping the box), tables, links, photos (shrunk to 1600 px, `<img data-path>`; signed URLs added on open, never saved), attached files. Autosaves 0.9 s after typing; `nbClean()` keeps only the editor's tags and attributes (no scripts, styles, event handlers or javascript: links), also on paste.
  - "→ To-do" (line under the cursor → planner to-do pop-up, notebook's area and the page's goal), "☑→ To-dos" (unticked checklist items → planner), goal link (goal pop-up in My Planner lists its notes), favourites, recent, search (title and text, all notebooks in the current Work/Personal view), 5 built-in templates plus "Save as a template", move page, print / save as PDF (page or whole notebook), delete (removes its photos and files too).
  - Follows the planner's Work / Personal / Both switch.
- **Notebooks stage 3** (`notes3.js`, migration v44zc, function `notes-ai`), kept in its own file so each piece can be removed:
  - **PIN lock:** `note_notebooks.pin_hash/pin_salt` (SHA-256 of salt:PIN in the browser). Unlock lasts 15 min of activity per tab (`sessionStorage`). Locked notebooks are left out of search, favourites, recent, Ask and the calendar. "Forgot PIN?" re-checks the StoreOps password and clears the PIN. It is a privacy screen, not encryption.
  - **Share a page with team leads:** `note_shares`; leads read via `storeops_note_shared(page)` policies on `note_pages`, `note_attachments` and the `storeops-notes` storage objects (only while they are team leads). Lead menu "Shared notes" appears when something is shared. A notification is sent on share.
  - **Links:** `note_links` (supplier name or invoice_submissions id). Supplier chip shows other notes for that supplier and its recent invoices; invoice chip opens the original.
  - **Voice:** 🎙 Dictate uses the browser's speech recognition (free; falls back to "use the keyboard microphone"); ⏺ Record saves an audio file to the page's files with a player.
  - **Planner calendar:** "📓 Notes" toggle shows pages on the day they were made.
  - **Claude (✨):** summarize (add to top), find to-dos (to planner), read handwriting from a page photo, Ask across notebooks (header button too; skips locked notebooks and follows Work/Personal). Test stand-in in `fake-supabase.js`.
- **Staff pages tidy-up (v44x, deployed 7 Dec)** (`staff-tidy.js` plus small edits in `index.html`):
  - Staff menu no longer has My Tasks, Shift History or Time Off; the home page drops the task tile, checklist and task counts. Opening `tasks`/`history` as staff goes to My Schedule. Turn My Tasks back on with `STAFF_TASKS_ON` in `staff-tidy.js` plus its `employeeNav` entry. Team leads and the owner are unchanged.
  - My Schedule (staff): "🗓️ Time off & availability" button (Time off page has "‹ My Schedule"), and a "My shifts / Everyone at <store>" switch: Everyone loads the whole store's month (`loadScheduleMonth(first,last,everyone)`, staff RLS already allows their own store), names on chips, own shifts outlined, Transfer only on own shifts; choice remembered (`localStorage.storeops_sched_everyone`).
  - My Hours / Hours: "This month" runs to the month's last day and "This week" Monday–Sunday (`hoursMonthEnd`).
- **Shift safety (v44zd, applied 5 Dec 2026):** `schedules_all` is now owner-only; new `schedules_staff_read` lets staff read only their own store's shifts; team leads keep `schedules_lead`. Staff give away their own shift only through `request_shift_offer` (holder or owner) and `respond_shift_offer` (only the invited coworker), both security definer. Added the missing `shift_transfers` table that `respond_shift_offer` writes (before this, accepting any offer failed; no offers had been made). `tests/e2e/prod_shift_offer_fns.sql` copies production's offer functions and `shift_offers` read rules into the test database for `run_shiftsafety.py`.
- **Staff fix handover times (v44ze, database applied 7 Dec 2026; screens in `handover.js`, deployed in v44x):** "⏱ Someone late? Fix times" on My Schedule and "⏱ Change times" on own shifts (today and 14 days back). `storeops_adjust_handover(shift, other, time, reason, note)` moves the earlier shift's end and the next shift's start to the same time, applies at once, logs both in `schedule_changes`, posts in store chat, notifies the other person and the owner. Guards: caller's own pair (owner/lead any), same store and day, adjacent within 60 min, change ≤ 4 h, no future days, not in a sent pay period or uploaded final week, no overnight shifts. Owner/lead see "⏱ Time changes by staff" with Undo (`storeops_undo_schedule_change`). Clock in/out hidden for staff and leads (`STAFF_CLOCK_ON` in `handover.js`); owner Hours page keeps it. Payroll already uses the live schedule.
- **Batch Scan on speckled counters + shutter remote (`batchscan.js`, deployed in v44x):** production capture data showed every page found by brightness ("contrast") and several manual captures with the box marked "outside" — the store's speckled countertop merged with the paper. Detection now also measures colour (paper is neutral, the counter warm), blurs out specks and removes small dots (erode/dilate), and picks the most paper-shaped candidate; a coloured counter with no neutral patch reports "no invoice" instead of outlining the counter; any box touching 3+ sides is rejected. Faster: checks every 120 ms (was 160), 0.45 s hold-still (was 0.65), frame grabbed at ≤2600 px before straightening (was full 4K). New "🔘 Shutter button" switch (remembered per phone) turns Auto off and captures on volume-up / Enter / space / media keys from a Bluetooth remote (iPhones may keep the volume key — then tap ●). Test video `tests/cam/speckled.y4m` from `tests/cam/make_speckled.py`. `run_batchscan.py` now waits for the next open invoice before its reload/resume step.
- **Supplies running low** (`supplies.js`, migration v44z, table `supply_reports`):
  - Staff report from a "Running low?" tile on Home or the "Running Low" menu: item, "Running low" or "Out completely", optional note. They see their own store's open reports; a repeat of an open item is blocked unless it escalates low → out.
  - A trigger (`storeops_supply_notify`) adds a `notifications` row for the owner and every team lead except the reporter.
  - Owner and team leads (both stores) mark reports Ordered, Restocked or Not needed (staff can't change status); the owner also has "→ My to-do". "📦 Running low" card on the manager dashboard. Phone push is not sent yet (push is chat-only today).
- **Also:** calendar (owner/lead only), CT Retailer Charge Summaries (`ctstatements.js`), and chat, tasks and schedules (`index.html`).
- **Daily Paperwork (migration `storeops_v44zf_daily_paperwork.sql`, `paperwork.js`, edge function `paperwork-read`; live in production and deployed):** owner asked (7 Dec) for a prompt-based 5-step flow: 1 count sheet photo · 2 OLG lotto Sales Report + invoices (each invoice photo → staff pick how it was paid (cash from the till / on account / credit card / cheque / not sure) → saved to the Invoices page via `storeops_create_invoice_upload` + `scan-invoice`, vendor/total pulled back from `extracted_data`; staff without invoice-upload permission: photo saved in the paperwork bucket and read by `paperwork-read` step `invoices`); only cash invoices count toward payouts · 3 POS cash report (Cash On Hand = over/short, total payouts) + typed "other payouts" · 4 POS Item Sales cigarettes (Cig Sngl packs + Cig CTN cartons) · 5 POS Item Sales lottery (by price, gift packs, machine lotto, lotto payouts) · then Check & submit. Claude reads each photo set once (signature of photo paths stored in `data._read`; re-read only if photos change or "Read again"); staff check/edit every number. To keep costs down (owner asked): photos shrunk on the phone to 1600 px JPEG q0.8; printed reports use Haiku (`CLAUDE_FAST_MODEL`, default `claude-haiku-5-5`, falls back to Sonnet on 400/404), only the handwritten sheet uses Sonnet; max_tokens 1500. Table `daily_paperwork` (one row per store+date: status draft/submitted/reviewed, data/photos/results jsonb, issue_count, cash_over_short, notes); staff edit their store's draft only; a guard trigger stops staff marking reviewed; submit notifies owner + leads ("Port Elgin paperwork Dec 6: 1 thing to check / cash short $3.25"). Private bucket `storeops-paperwork`, folders `<store_id>/<date>/`. Checks (in `pwChecks`): smokes Shift#1 + Added − Shift#2 = POS packs + cartons of 20s ×10 + cartons of 25s ×8 (owner: a carton is 10 packs of 20s or 8 packs of 25s; Claude splits cartons by item name, unknown-size cartons must be split by staff before it balances); each ticket price Shift#1 + Added − Shift#2 = POS qty (gift pack $ ÷ 20 added to $20); yesterday's Shift #2 should equal today's Shift #1 (smokes and each price); OLG on-line + sports = POS machine lotto; POS total payouts = OLG redemptions + cash-paid invoices + other payouts; POS lotto payouts = OLG redemptions (if shown); cash over/short flagged at ±$5. ASSUMPTIONS told to owner (not confirmed): counts are compared Shift #1 → Shift #2 against the POS Item Sales for the same period; Kincardine uses the same sheet; $5 cash alert. Every day is kept permanently in `daily_paperwork`. Owner page: recent days, cash over/short per store for 14/30/90 days, 12 months or all time, ⬇ Download CSV (date, store, status, issues, cash over/short, payouts, lotto prizes, cash invoices, other payouts, machine lotto, cig packs sold vs gone, notes), open a day → photos + checks, Mark reviewed / Edit numbers / Send back / Delete. Dashboard card for owner/leads; staff home tile. Test: `run_paperwork.py` (33). Fake server: `paperwork-read` stand-in + batch `createSignedUrls`.

## Edge functions in production

| Function | verify_jwt | Notes |
|---|---|---|
| email-invoice | false | v9. Token from the Gmail script (`storeops_settings.email_ingest_token`). Up to 10 attachments per email; identical attachments skipped (`invoice_email_log.attachment_sha256`); store from the CTP/CTPA number in the file name, else To/subject, else the sender's address (Core-Mark `BLOP25A1.pdf` forwarded from 1083.Port_Elgin@ctpagent.ca → Port Elgin). |
| scan-invoice | true | v7 |
| scan-alcohol-delivery | true | v5 (14 Dec): also the LCBO pickup slip (`order_qty`). Source in `build/app/supabase/functions/scan-alcohol-delivery/index.ts`. |
| scan-schedule | true | |
| match-tab-items | true | |
| match-alcohol-names | true | |
| weekly-summary | false | Cron token in `storeops_settings.cron_token`. |
| send-chat-push | false | |
| manage-staff | true | |
| paperwork-read | true | v3. Daily Paperwork photo reader (sheet: Sonnet; olg/invoices/cash/cigs/lotto: Haiku) plus the weekly count steps `smoke_count` and `smoke_sales`. Kincardine's daily cigarette photo is kept, not read. Runs as the user; bucket `storeops-paperwork`. |
| notes-ai | true | v44zc, v1 (5 Dec 2026). Owner-only Claude helpers for Notebooks (summarize, todos, handwriting, ask); runs as the user so RLS applies. |

Claude calls in these functions use `tool_choice` auto, strict tools, `output_config` effort low, and retries when the service is busy.

## Open items / next steps

- **Core-Mark cigarette UOM:** set to CT, not confirmed. Ask the owner to check one cigarette product page in Customer First and do a 1-line test import.
- **LCBO upload file:** waiting for the LCBO website's import template or a saved order from the owner; then add it like `alcBeerStoreFile`.
- **Beer Store minimum:** only 12-can cases count ½. Ask if 15/18/8-packs count differently.
- **Port Elgin alcohol:** Dec 4–7 sales not taken off stock for most products (only the Twisted Tea / Nutrl ones were fixed); the next count resets it.
- **Invoices waiting for the owner** (from v54): 13 Port Elgin Core-Mark invoices (Oct 5–Dec 7), Imperial Kincardine Dec 4.
- **Tobacco:** Matinée and Vogue have no cost; head office programs end Dec 31 2026 — upload the new Nicotine Program Summary in January. Ask if Port Elgin carries different tobacco items.
- **My Tab:** only the 8 Kincardine Retail Item Reports are loaded; BAT, dairy, bread, Walmart etc. need their reports uploaded (Payroll → Item prices → Upload pricebook).
- **Ideas the owner liked (not built):** "Run without me" dashboard per store, shift cash reconciliation by person, expiry/waste log, schedule builder from sales by hour, cost increases → suggested shelf prices, phone push for supply reports.
- **Moving to Claude Code:** the owner is considering it (private GitHub repo + Claude Code; then connect Netlify to the repo).
