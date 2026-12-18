-- StoreOps: starter rows for a new station's own database. Run after 01_schema.sql.
-- make_setup.py fills in the store name, number, time zone and project id.
-- Nothing from Martin's stores is copied: no staff, sales, prices, invoices or tokens.

-- The station. More stores can be added later the same way.
insert into public.stores(name, timezone, business_unit)
select '__STORE_NAME__', '__TIMEZONE__', '__STORE_NUMBER__'
where not exists (select 1 from public.stores where name = '__STORE_NAME__');

-- Its team chat.
insert into public.chat_channels(name, store_id, channel_type)
select s.name, s.id, 'team' from public.stores s
where s.name = '__STORE_NAME__' and not exists (select 1 from public.chat_channels c where c.store_id = s.id);

-- Payroll: Ontario rules, same as Martin's (overtime after 44 hours a week; stat pay includes vacation pay).
insert into public.payroll_settings(key, value) values ('ot_threshold_hours', '44'), ('stat_include_vacation', 'true')
on conflict (key) do nothing;

-- Ontario public holidays (used for stat pay and the calendar).
insert into public.stat_holidays(holiday_date, name) values
('2026-01-01','New Year''s Day'),('2026-02-16','Family Day'),('2026-04-03','Good Friday'),('2026-05-18','Victoria Day'),('2026-07-01','Canada Day'),
('2026-09-07','Labour Day'),('2026-10-12','Thanksgiving'),('2026-12-25','Christmas Day'),('2026-12-26','Boxing Day'),
('2027-01-01','New Year''s Day'),('2027-02-15','Family Day'),('2027-03-26','Good Friday'),('2027-05-24','Victoria Day'),('2027-07-01','Canada Day'),
('2027-09-06','Labour Day'),('2027-10-11','Thanksgiving'),('2027-12-25','Christmas Day'),('2027-12-26','Boxing Day')
on conflict do nothing;

-- Private tokens for this copy only, made fresh here (never copied, never typed in chat).
insert into public.storeops_settings(key, value) values
 ('cron_token', encode(extensions.gen_random_bytes(24), 'hex')),
 ('email_ingest_token', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

-- Chat push: the database signs each push request with this secret. The send-chat-push function's
-- STOREOPS_WEBHOOK_SECRET must be set to the same value (README step 6).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'storeops_push_webhook_secret')
where not exists (select 1 from vault.decrypted_secrets where name = 'storeops_push_webhook_secret');

-- Timed jobs, same as Martin's: weekly summary on Mondays 13:30 UTC, trend snapshot daily 05:30 UTC.
select cron.schedule('storeops-weekly-summary', '30 13 * * 1', $job$
 select net.http_post(url:='https://__PROJECT_REF__.supabase.co/functions/v1/weekly-summary',
  headers:=jsonb_build_object('Content-Type','application/json','x-storeops-cron',(select value from public.storeops_settings where key='cron_token')),
  body:='{}'::jsonb) $job$);
select cron.schedule('storeops-trend-snapshot', '30 5 * * *', $job$
 select public.storeops_trend_snapshot((now() at time zone 'America/Toronto')::date - 1) $job$);
