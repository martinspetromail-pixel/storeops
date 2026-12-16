# Weekly ordering and price comparison: design (draft for Martin)

Status: design only. Nothing built, nothing changed in production. Based on the live v67 code and a read-only look at the live database on 16 Dec 2026.

## 1. What StoreOps already has that this can build on

| Need | What exists today | Fit |
|---|---|---|
| Daily sales | The work-PC collector uploads each store's Bulloch **Sales Mix** PDF every day (`sales_reports`, since 3 Dec). Lines land in `grocery_sales` (per store, per item, units and $). 14 reports, 3–14 Dec, 1,194 store-items. | Good, but **only ~12 days of history**. Sales lines carry the **till name, not the UPC** ("Mon Zero Ult 473ml COKE"). |
| My items / UPCs | `tab_items` = the POS pricebook from the Retail Item Reports: 5,957 items with UPC, name, retail price, supplier, `pb_pack`, `pb_case_cost`. Till names link to it exactly through `pos_key` (no fuzzy matching). | Good. This becomes the "my item" list. 778 of 1,194 sold items link today; the rest are mostly vendors whose pricebook report isn't uploaded yet. |
| Core-Mark prices | Pricebook case cost + pack, and every Core-Mark invoice line (`purchase_invoice_items`: item code, units per case, case cost). | Good. **No need to log in to CustomerFirst to get Core-Mark prices** in Phase 1. |
| Retail receipts | Walmart and other receipts arrive as invoices; `grocery_item_links` already ties a receipt line to a UPC once you confirm it. | Good source of *actual paid* prices. |
| Ordering | `grocery.js` (Ordering page): picks a supplier per item (your choice, else last invoice, else pricebook), suggests a refill of what sold since the last order, rounded to pack, CSV out, "shadow mode" vs invoice. Core-Mark CustomerFirst import file already built for tobacco. | Reuse the screens and the CustomerFirst import file. The new logic replaces "refill what sold". |
| On-hand stock | **Tobacco** (weekly counts + invoices − sales) and **alcohol** (counts + stock events). **Nothing for grocery/convenience items.** | Needs a new stock ledger (section 3). |
| Scheduled jobs | `pg_cron` in Supabase (weekly summary Mon 13:30 UTC, nightly trends snapshot). | Good for Monday order generation and nightly freshness checks. |
| Cheap AI reading | Edge functions call Claude Haiku for printed documents. | Good for reading flyer PDFs. |
| App | Plain JavaScript PWA, one file per page, Supabase with row-level security, Playwright tests against a fake Supabase. | New page `pricecompare.js` follows the same pattern. |

Two findings from the live data that shape the plan:

1. **Your biggest non-fuel, non-tobacco, non-alcohol sellers are mostly delivered by the brand** (Monster and Coke products from Coca-Cola, Red Bull, Pepsi), not bought from Core-Mark or a grocery store. "Top 20 by spend" needs to be "top 20 items you actually buy at one of the five stores", or the comparison will be about items that are never shopped for.
2. Invoices in the last three months show Core-Mark, **Wholesale Club** and **Sobeys Wholesale**, but no Walmart or Food Basics bills. Are Wholesale Club and Sobeys the other two stores?

## 2. Architecture

```
 Sales Mix (daily, exists) ──► grocery_sales ──► weekly sales per UPC
 Pricebook / invoices (exist) ──► Core-Mark prices (no scraping)
 Saved product URL per store ──► price checker (slow, logged) ──┐
 Flyer PDF / web flyer ──► Haiku reads lines ──► you confirm once ─┤──► price_checks (full history)
 Receipts (exist) ──► actual paid price ───────────────────────────┤
 Phone: scan shelf tag + type price (fallback) ────────────────────┘
                                                                    ▼
             current price per item per store (flyer overrides until it ends)
                                                                    ▼
      Comparison sheet (page + Excel/CSV)  ──►  Phase 2: weekly order plan ──► you approve ──► pick lists / CustomerFirst file
```

- **Where the price checker runs.** Supabase edge functions run in a data centre and big retailers often block those. Two options, tested in Phase 1 before we commit: (a) an edge function for sites that allow it, (b) the existing work-PC collector (Python, already trusted with a device key) at one request every 20–30 s. If a site blocks or shows a captcha, the check stops, logs "blocked", and the sheet shows the store as "needs manual price". **No captcha solving, proxy rotation or disguising the traffic.**
- **Prices are never matched by name at check time.** The checker only opens the saved URL/SKU for a mapping you verified. If the page is gone, the product name/size changed, or the UPC on the page differs, the mapping is marked **broken** and needs you again.
- **Flyers** are their own price rows with start/end dates. A confirmed flyer line overrides the online price for that store until it ends (Ontario flyers usually turn over Thursday).

## 3. Database (one additive migration, `storeops_v44zz_price_compare.sql`)

All owner-only (plus leads with the "orders" permission), row-level security like the other ordering tables. No existing table changes except new nullable columns.

**`buy_sources`** — the five stores/suppliers
`id, name, kind (wholesale|retail), branch/location, address, url_base, order_weekday, pickup_weekday, lead_days, delivery (pickup|delivery), order_minimum, fee_flat, fee_note, trip_threshold (default 25.00), price_method (pricebook|web|flyer|manual), active, blocked_note, blocked_at`

**`source_items`** — the verified mapping, one per item per store
`id, source_id, barcode → tab_items, store_sku, product_url, pack_desc, units_per_pack (sellable units), shelf_life_days, status (proposed|verified|broken|not_carried), proposed_by (pricebook_upc|invoice|receipt|search|manual), verified_by, verified_at, broken_reason, note`
Unique (source_id, barcode, units_per_pack) so a single and a 12-pack of the same item can both be mapped.

**`price_checks`** — every price ever seen (history; never overwritten)
`id, source_item_id, checked_at, method (web|pricebook|invoice|receipt|flyer|manual), pack_price, regular_price, sale_price, multibuy_qty, multibuy_price, limit_qty, in_stock (yes|no|unknown), sale_starts, sale_ends, status (ok|not_found|changed|blocked|error), evidence (short text: price text seen, invoice id, flyer page), run_id`

**`price_check_runs`** — job log
`id, source_id, started_at, finished_at, planned, ok, failed, blocked, note`

**`flyers`, `flyer_lines`** — flyer files and their lines
`flyers: id, source_id, valid_from, valid_to, file_path, read_at`
`flyer_lines: id, flyer_id, text, price_text, sale_price, multibuy_qty, multibuy_price, limit_qty, in_store_only, barcode (null until confirmed), confirmed_by`

**`stock_events`** — on-hand ledger for grocery items (same idea as alcohol)
`id, store_id, barcode, at, kind (count|received|sold|correction|writeoff), qty (sellable units, + or −), ref (invoice/order/sales report id), by`
On hand = latest count + everything after it. Sales are added automatically from the daily Sales Mix; pickups from the approved pick list or the receipt.

**`order_plans`, `order_plan_lines`** (Phase 2)
`plans: id, store_id, week_of, status (draft|approved|done), baseline_cost_all_coremark, plan_cost, savings, approved_by/at`
`lines: plan_id, barcode, need_units, source_id, packs, pack_price, unit_cost, line_cost, coremark_line_cost, reason (cheapest|limit_split|trip_threshold|pack_rounding|out_of_stock|wait_for_flyer|stock_up), edited`

**Views/functions**: `storeops_current_prices()` (latest good price per mapping, flyer override, unit cost), `storeops_price_sheet()` (one row per item for the sheet).

**Unit cost** = effective pack price ÷ sellable units, where effective pack price uses the multibuy when the quantity you'd buy qualifies ("2 for $5" on singles = $2.50 each only when buying 2+; otherwise the regular price). Both pack price and unit cost are shown.

## 4. Order logic (Phase 2, designed now so Phase 1 stores what it needs)

1. **Need** = forecast daily sales × days until the *next* pickup after this one + safety stock − on hand − already on order. Forecast = average of the last 4 weeks (same weekday weighting later); until 4 weeks exist, we use what we have and mark it "short history".
2. For each item, rank mapped stores by unit cost, skipping out-of-stock and stale prices (older than the store's freshness limit, shown in amber).
3. Fill from the cheapest, respecting **limits** (limit 4 → 4 there, rest at next cheapest), **packs** (only buy a 12-case for a need of 6 if the case still costs less than the singles *and* shelf life covers the extra weeks of sales).
4. **Trip test**: for each non-default store, savings of its whole basket vs the next best option, minus fees, must beat the trip threshold ($25). Stores that fail are dropped and their lines move back. Repeat until stable.
5. **Flags**: "goes on sale Thursday and you have enough to wait", "deep sale, ends Sun — stock up N weeks (shelf life allows)".
6. Output: per-store lists, total, **savings vs all-Core-Mark**. Nothing is ordered until you approve.

## 5. Phase 1 prototype scope (what I'd build first)

1. The migration above (tested locally; **applied to production only after your yes**).
2. **Stores setup**: the five stores with location, order/pickup day, fees, minimum, threshold.
3. **Top-20 list**: ranked by money spent buying them (invoices + receipts) and by units sold, excluding fuel, lotto, tobacco, alcohol and brand-delivered items unless you add them. You approve the 20.
4. **Mapping screen** for those 20 × 5: Core-Mark proposed automatically from the pricebook/invoice by **UPC** (exact, not by name); retail stores proposed from receipts you already linked, a pasted product link, or a name search you pick from. You verify each one and type the pack size. Unverified mappings never feed a price.
5. **Price capture**: Core-Mark from pricebook + newest invoice; one retail site tested with the slow checker (stop at first block); flyer upload for one store; phone "scan shelf tag + type price" as the fallback for everything else.
6. **Comparison sheet** page: columns from your spec, cheapest highlighted, freshness colours, savings vs Core-Mark per line, filters/sort, Excel + CSV export.
7. Tests: unit tests for unit-cost, multibuy, limit split, pack rounding and trip threshold math; an e2e test for mapping → price → sheet.

Not in Phase 1: generating orders, the stock ledger, carts.

### How we prove it's right before scaling
- **Mappings**: each of the up to 100 cells shows the store's product name, size, pack and (where available) UPC next to yours; you tick it. Target: 100% correct, zero "close enough".
- **Prices**: for at least 10 cells, compare the sheet to a real receipt, invoice or shelf photo from the same week. Target: every one matches to the cent.
- **Math**: unit tests with worked examples (e.g. 6 Excel bottles: Core-Mark 12-case $X vs Walmart singles $Y vs "2 for $Z"). A printout shows the formula used for each cell.
- **Checker health**: run log shows attempts, successes, blocks per store. A store with blocks is reported to you, not worked around.

## 6. Main risks and how the design handles them

| Risk | Handling |
|---|---|
| Wrong product matches (the earlier 1,577-item name match) | Match by UPC where possible; otherwise you verify once; checker only revisits saved links; changes mark the mapping broken. Start with 20 items. |
| Retail sites block automated checks / terms of service forbid scraping (Walmart's terms restrict automated access) | Slow, honest checks only from Phase 1's feasibility test; stop and report on blocks; fall back to flyers, receipts and phone price entry. You decide per store whether automated checks are acceptable. |
| Online price ≠ store price (store-specific prices, in-store-only flyer deals) | Every mapping is tied to a specific branch; flyer and receipt prices outrank online prices; each price shows its source and age. |
| Pack size errors make unit costs wrong | Pack size is part of the verified mapping and shown next to every unit cost. |
| Only ~12 days of daily sales | Mark forecasts "short history"; optionally backfill from older Sales Mix PDFs you have (one-time import). |
| No grocery on-hand → orders drift | Stock ledger (count + pickups − sales + corrections) in Phase 2; start with one count of the top items. |
| Stale or out-of-stock "cheap" prices | Freshness colour per cell; stale or out-of-stock prices aren't used for orders. |
| Sending you to an extra store for pennies | Basket-level trip threshold after fees. |
| Spending money by mistake | Phase 1–3 never place orders or pay; Phase 4 only with dollar caps, no substitutions, and alerts. |
| Browser ordering (Phase 3+): logins, captchas, pickup slots, substitutions, quantity limits, item unavailable | Carts built for you to check and pay yourself; no stored card details; no automatic checkout until Phase 3 has run reliably for weeks. |
| Running costs | Haiku only for flyer reading, once per flyer; checker runs are small and spread out. |
