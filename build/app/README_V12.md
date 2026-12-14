# StoreOps v12 — Personal Dashboard + Store Chat Privacy

## What's new
- Employee dashboard now has My Tasks, My Hours, Upcoming Shifts, My Performance and My Rewards in one place.
- Employees can transfer an upcoming shift directly from the dashboard.
- Owner chat shows All Stores, Port Elgin and Kincardine channels.
- Employees only see the chat channel for their own store.
- Chat database policies are tightened so employees cannot access another store's channel/messages even by direct database requests.

## Supabase migration
Run `storeops_v12_migration.sql` once in the Supabase SQL Editor after the previous migrations.

## Deploy
Replace the current Netlify deployment with the contents of this `storeops_v11_release` folder.
If the phone/PWA still shows the old version, close/reopen the PWA or clear the site's cached data.
