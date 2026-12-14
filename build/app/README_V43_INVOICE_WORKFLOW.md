# StoreOps v43: staff invoices and HST records

Prepared update, not deployed. Original files are saved privately in Supabase before AI extraction and retained after approval or rejection. Uploads have no monthly count limit. OpenAI scanning remains separately billed. The owner selects staff upload permissions in Invoices. Active selected staff can upload for their assigned store and see their own submissions. Owner can view both stores, approve/reject and export.

## Setup

1. Apply `storeops_v43_invoice_workflow.sql` in Supabase SQL Editor after your existing v41 setup. This file includes the v42 invoice schema and removes the old scan counter, so you do not need to run v42 separately. Existing invoices are preserved. The script can be rerun.
2. Add `OPENAI_API_KEY` to Supabase Edge Function secrets. Never put it in the website or share it in chat. Your normal Supabase Edge Function environment supplies SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.
3. Deploy `supabase/functions/scan-invoice/index.ts` as the `scan-invoice` Edge Function, replacing any old version. Keep JWT verification enabled. The function additionally authenticates the user and checks database permissions.
4. Deploy the website files in this ZIP to Netlify when ready. Refresh the installed app to get the updated service worker.
5. Sign in as owner. Open Invoices > Staff upload permissions and select the people allowed to upload. Staff need to refresh/sign in again to see the menu.
6. Test one owner upload and one authorized staff upload. Confirm that an unauthorized staff member cannot upload, that originals reopen after closing the app, and that extracted amounts match the originals. Approve the sample, then export a date range and check the Excel amounts.

## Everyday workflow

Select a file and choose Save & scan. The original is stored first, then sent from private storage to GPT-5.4 mini. Scan results are stored as pending review and survive page refreshes. If scanning fails or API credits run out, the original remains saved and can be retried or reviewed manually. If the upload itself was interrupted, select the original file again and use Resume upload. Processing attempts can be retried after five minutes if stalled.

Owner Review shows the original with editable invoice fields and optional product rows. Unknown tax amounts stay blank. All subtotal and tax fields must be verified, including any true zero amounts. Subtotal plus HST, GST and other tax must match the total within $0.02. Include non-tax fees/deposits/discounts in subtotal to reconcile. Export supports CAD totals only. Credits can be entered with negative invoice totals and no product cost rows. Remove unclear product rows if necessary; they are optional for invoice-level tax records. Approval is transactional and duplicate supplier/invoice numbers are checked per store. Rejection retains the original.

Download Excel exports approved invoices within the selected date range and current store (choose All Stores to combine). It has Monthly summary and Invoice records tabs. Money is numeric, invoice numbers and registration numbers remain text, and original storage references are included. Historical v42 records without verified tax totals are excluded with a message. This workbook records invoice taxes; it does not decide input tax credit eligibility or file an HST return.

Originals are not automatically deleted. They continue to exist while the Supabase project and storage are maintained. Supabase database backups should not be assumed to back up file bytes: arrange a separate copy of originals if you want an independent archive. The app intentionally provides no staff overwrite/delete permission for originals. API provider processing/retention policies are separate from StoreOps file storage.

## Verification performed

JavaScript syntax checked. Export logic tested with two stores, mixed verified/legacy records, numeric taxes, preserved invoice numbers and monthly totals. Unreadable product costs remain blank in review. Live database policies, the Edge Function, real extraction and browser layout must still be verified after setup; no credentials or working browser executable were available for those checks.
