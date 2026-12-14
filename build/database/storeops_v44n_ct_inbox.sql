-- StoreOps v44n: Canadian Tire statements that arrive by email wait here (no AI scan) until the owner's app reads them
-- into ct_charge_summaries. Additive only.
begin;
create table if not exists public.ct_statement_inbox(
 id uuid primary key default gen_random_uuid(),
 file_path text not null,
 file_name text,
 sender text,
 sha256 text not null unique,
 received_at timestamptz not null default now(),
 imported_at timestamptz,
 ct_summary_id uuid,
 note text);
alter table public.ct_statement_inbox enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='ct_statement_inbox' and policyname='ct_statement_inbox_owner') then
  create policy ct_statement_inbox_owner on public.ct_statement_inbox for all to authenticated using (public.is_owner()) with check (public.is_owner());
 end if;
end $$;
grant select, insert, update, delete on public.ct_statement_inbox to authenticated;
commit;
select 'v44n installed' as status;
