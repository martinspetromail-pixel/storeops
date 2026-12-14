# StoreOps v11 — Shift Transfers, Hours, Payroll & Rewards

## New features
- Employees can transfer an upcoming shift to another active employee at the same store. The schedule and matching assigned tasks move together.
- Every transfer is kept in a permanent audit table with from/to employee, time and optional note.
- Employees can view their own scheduled hours over any date range.
- Owner can view hours for both stores or the selected store and export a payroll CSV.
- Hours are calculated from scheduled start/end times. This version tracks scheduled hours; actual clock-in/clock-out can be added later if desired.
- Performance history remains stored in task assignments.
- Owner can record rewards with title, reason, date and points. Employees can see their own rewards; owner can see the full reward history.
- Deactivated employees cannot sign in, while their historical hours, tasks and rewards remain available to the owner.

## One-time setup
Run `storeops_v11_migration.sql` in the Supabase SQL Editor after the previous StoreOps migrations.

## Deploy
Replace the current Netlify deployment with the contents of this release. The service-worker cache name has been bumped to v11 so phones should receive the new app shell.
