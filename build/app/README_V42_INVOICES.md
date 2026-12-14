# StoreOps v42 — Invoices and cost changes

This build is prepared but has not been deployed or connected to your live Supabase project.

## Setup, in order

1. In Supabase SQL Editor run `storeops_v42_invoices.sql` after the v41 SQL. It can be rerun.
2. Set `OPENAI_API_KEY` as a Supabase Edge Function secret. This is separately billed API usage; a ChatGPT subscription does not provide API credits. Never add this key to `index.html` or Netlify environment variables exposed to the browser.
3. Deploy `supabase/functions/scan-invoice` as an Edge Function named `scan-invoice` with JWT verification enabled. It checks the signed-in user and owner role again internally.
4. Deploy the web files from this ZIP to Netlify when ready. The invoice feature works best online; the database and scan service require network access.

The owner sees Invoices in the menu. Select a store, upload one invoice page (JPG, PNG, WebP or PDF), review/edit all extracted lines, then approve. Manual entry works without AI. Approved invoices and items are stored in Supabase. Duplicate store/supplier/invoice numbers are rejected. Costs are compared against prior approved lines for the same store, supplier and product code (or description when code is absent). The screen flags pack quantity changes. A prior invoice is needed for comparisons.

StoreOps has no monthly scan-count restriction. API use is billed separately for every scan; actual cost varies by page and output. If you want spending controls, set a project budget/alerts in the OpenAI API dashboard and inspect usage there. PDF scans should contain only one invoice page per request; a multipage PDF can raise cost and omit lines. No invoice image is stored by StoreOps; the selected file is sent to the Edge Function for extraction. Only approved structured data is retained by StoreOps. OCR can misread numbers, so approval is required.

The first rollout is owner-only. Staff cannot see invoice records or call the scan function successfully. For identical products sold at both stores, comparisons are kept per store. Discounts, bottle deposits, taxes, and free goods require manual review before approval; enter effective case cost before tax. Supplier and product naming must be consistent for reliable matching.

If you previously applied an earlier v42 SQL draft with a 20-scan counter, rerun this revised SQL. It removes the old counter function and table; it does not delete invoice records. Redeploy the updated `scan-invoice` function because the old version still calls the counter.
