-- StoreOps v44zs: carton cost from the supplier's Retail Item Report (used by Tobacco Profit when no typed cost or invoice).
-- (Applied to production 11 Dec 2026 from another chat; copied here from supabase_migrations.)
alter table public.smoke_products add column if not exists catalog_cost numeric;
alter table public.smoke_products add column if not exists catalog_date date;
