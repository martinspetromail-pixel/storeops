# Sales Mix collector V16 (work PC → StoreOps)

The program on the work PC that downloads each store's Bulloch **Sales Mix** for yesterday from Pricebook.
V16 sends the two PDFs to StoreOps instead of Gmail. Everything about the Pricebook/Edge part is unchanged
from V15 (same clicks, same calendar positions, same 1 PM schedule, same reports folder).

## What happens each day

1. At 1 PM (or when you sign in, if later) it first sends any saved PDFs StoreOps doesn't have yet. This
   part doesn't need Edge, so it works even if a report window is stuck.
2. Then it opens Edge for any store/day still missing, checks the PDF (title, store number, both dates)
   and sends it right away. Port Elgin and Kincardine are separate: one failing never loses the other.
3. StoreOps answers with a receipt. A day counts as done only when **both** stores have a receipt.
   Receipts are kept in `%LOCALAPPDATA%\StoreOpsSalesMix\receipts.json`.
4. If StoreOps can't be reached it tries again after 5, 15, 30, then 60 minutes. Nothing is lost.
5. In StoreOps, **📥 Sales reports** shows what arrived. Press **Import** to run the usual sales import
   for that report. Stock and Ordering change only when you press Apply there.

## First-time setup on the work PC

1. Unzip `StoreOpsSalesMix_V16.zip` to a **new** folder next to V15 (don't overwrite V15).
2. In StoreOps: **📥 Sales reports → + New sender key**. Copy the key.
3. Start V16 with `Start.cmd`. Choose **1 Setup**. Press Enter to keep your Pricebook settings, answer
   **y** to "Configure StoreOps upload", press Enter for the address, paste the key.
4. Choose **16** to check the connection. It shows the store numbers StoreOps knows and sends nothing.
   If it says it can't reach StoreOps, the work network may be blocking it (as it blocked Gmail).
   Tell Claude what it says.
5. Choose **4** to send yesterday's two saved PDFs. Check they show up in StoreOps. Choose **4** again:
   it should say StoreOps already has them (no second copy).
6. Choose **17** to send older saved PDFs (it shows the list first), then **5** to start the daily
   schedule. Option 5 replaces V15's sign-in startup with V16's (same name), so only one runs.

## Going back to V15

Choose **8** in V16 (turns off the schedule and sign-in startup; keeps all files), then start V15 and
use its option 5 again. The reports folder is shared and V16 doesn't change V15's files.

## For Claude: files

| File | What |
|---|---|
| `pricebook/storeops_upload.py` | New. HTTPS client (device key, no redirects, TLS on), receipts, retries, reconcile. |
| `pricebook/app.py` | Gmail parts replaced: setup asks for the StoreOps key; options 4, 16, 17; `batch()` sends saved PDFs first, then Edge; menu moved into `main()` so tests can import it. |
| `pricebook/recovery.py` | `queue()` now lists store-days without a StoreOps receipt. |
| `pricebook/core.py` | Email builder removed. `verify()` unchanged. `mailer.py` deleted. |
| `pricebook/test_storeops_upload.py`, `test_app_upload.py` | Run with `tests/salesmix/run_salesmix.sh` (needs deno + the e2e database). Skipped elsewhere, also on the work PC. |
| `examples/` | The two synthetic test PDFs from the ChatGPT handoff (no real sales). |
| `build_zip.sh` | Builds the Windows package from this source plus the `runtime/` folder of the V15 zip. |

Server side: migration `build/database/storeops_v44zx_salesmix_inbox.sql`, edge function
`build/app/supabase/functions/salesmix-upload` (deploy with **verify_jwt = false**), page `build/app/salesmix-inbox.js`.
