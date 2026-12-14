-- StoreOps (production only): Monday 8:30 am (Toronto, winter time) weekly summary notification.
-- Needs pg_cron + pg_net (Supabase). The token stays in storeops_settings; the job reads it when it runs.
create extension if not exists pg_cron;
insert into public.storeops_settings(key,value) values ('cron_token', encode(extensions.gen_random_bytes(24),'hex')) on conflict (key) do nothing;
select cron.schedule('storeops-weekly-summary','30 13 * * 1',$job$
 select net.http_post(url:='https://fldiqxjbjbikoahwbwox.supabase.co/functions/v1/weekly-summary',
  headers:=jsonb_build_object('Content-Type','application/json','x-storeops-cron',(select value from public.storeops_settings where key='cron_token')),
  body:='{}'::jsonb) $job$);
