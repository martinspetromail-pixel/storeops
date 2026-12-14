-- StoreOps v44zq: head office "Nicotine Program Summary" uploads (Ontario tab). Each upload keeps the parsed programs
-- (dates, brands, details, rebate per pack / 2-pack / carton after the margin split). The newest upload is the one used for
-- Tobacco Profit's rebate estimate and the program-ending reminders. Owner only. Additive only.
create table if not exists public.tobacco_programs(
 id uuid primary key default gen_random_uuid(),
 province text not null default 'ON',
 file_name text,
 title text,
 programs jsonb not null default '[]'::jsonb,
 uploaded_by uuid default auth.uid(),
 created_at timestamptz not null default now());
create index if not exists tobacco_programs_created on public.tobacco_programs(province, created_at desc);
alter table public.tobacco_programs enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='tobacco_programs' and policyname='tobacco_programs_owner') then
  create policy tobacco_programs_owner on public.tobacco_programs for all to authenticated
   using ((select public.is_owner())) with check ((select public.is_owner()));
 end if;
end $$;
grant select, insert, delete on public.tobacco_programs to authenticated;
