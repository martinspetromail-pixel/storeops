-- StoreOps (production only, app v63): save yesterday's beer & wine stock value for the 📈 Trends page every night.
-- 05:30 UTC = 12:30 am Toronto in winter, 1:30 am in summer, so "yesterday" in Toronto is always a finished day.
-- Needs pg_cron (already on for the weekly summary). Run after storeops_v44zx_trends.sql.
select cron.schedule('storeops-trend-snapshot','30 5 * * *',$job$
 select public.storeops_trend_snapshot((now() at time zone 'America/Toronto')::date - 1) $job$);
