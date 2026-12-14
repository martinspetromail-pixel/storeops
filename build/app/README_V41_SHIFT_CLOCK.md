# StoreOps v41 — shift-linked time clock

This package includes all StoreOps changes through v41. Keep it for your next Netlify deployment.

## Supabase SQL order

If v37 and v39 ran successfully, start with step 3. If another step already succeeded, do not need to repeat it.

1. `storeops_v37_dated_shift_tasks.sql`
2. `storeops_v39_individual_shift_tasks.sql`
3. `storeops_v38_shift_offers_REPAIR.sql` (the corrected, repeatable shift offer migration)
4. `storeops_v40_operations_REPEATABLE.sql` (the repeatable staff operations migration)
5. `storeops_v41_shift_clock.sql`

Run each SQL file separately in the Supabase SQL Editor. After the SQL succeeds, deploy the **contents** of this ZIP to Netlify when ready. The preceding SQL files do not activate a feature in the currently deployed app until the new Netlify files are deployed.

## Clock behavior

Staff select a scheduled shift for today (or an overnight shift from yesterday). The time clock shows that day's store operating hours. Staff may clock in from 90 minutes before the shift start until the scheduled shift ends; clock out remains available afterward. Punches outside store operating hours are flagged for manager review, and the original scheduled date and shift name are saved on the punch.

Staff may remove their own open or pending mistaken punches with a reason. Only a manager may remove an approved punch or another person's punch. Removed punches are excluded from actual-hours totals and exports; managers can inspect the removal audit. Managers may add a missed punch linked to a scheduled shift with a correction reason, and review a pending punch to adjust hours or unpaid breaks. Previous punches without a shift are retained, grouped by their recorded clock-in date, and staff may still clock out of a previous open punch.

Scheduled hours and approved clocked hours remain separate. No automatic payroll payment is initiated. The phone layout uses stacked shift controls and punch cards.

JavaScript syntax, shift/operating-hours UI checks, and ZIP integrity were checked locally. Live Supabase integration, RLS, and end-to-end punches still need verification after deployment with staff and owner accounts.
