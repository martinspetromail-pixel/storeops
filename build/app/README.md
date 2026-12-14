# StoreOps — Supabase-connected build

This build replaces the local prototype data with Supabase for:
- real Supabase Auth login
- Owner access across Port Elgin and Kincardine
- real employee Auth accounts
- employee-to-store assignment
- database-backed schedules
- database-backed task rules and task assignments
- proof-photo uploads to Supabase Storage
- employee-only task/schedule views
- owner schedule CSV import with automatic task generation

## One required Supabase step

The original `supabase_schema.sql` has already been run. Before using this build, run:

`setup/owner_employee_migration.sql`

in the Supabase SQL Editor.

This migration also fixes the profile security issue in the original prototype schema: a normal employee cannot promote their own account to owner.

## App

Open `app/index.html` from a web server/hosting service. Do not rely on `file://` for production.

The app contains the Supabase project URL and browser-safe publishable key in `app/supabase-config.js`.

## First login

1. Sign in with the owner account you already created.
2. If there is no profile yet, StoreOps asks for the owner's name and calls `bootstrap_owner()`.
3. Choose Port Elgin or Kincardine in the store selector.
4. Add employees from Employees. Each employee gets a real Supabase Auth account and a store-scoped profile.
5. Add task rules under Tasks.
6. Upload the CSV schedule under Schedule. Only scheduled shifts receive task assignments.

## Supabase Auth email confirmation

If email confirmation is enabled, an employee may need to confirm their email before their first login. For an internal staff app, you can choose whether to keep confirmation enabled in Supabase Auth settings.

## Production hosting

Deploy the `app` folder to a static host such as Netlify, Vercel, Cloudflare Pages, or another HTTPS host. HTTPS is required for reliable browser camera access and production use.
