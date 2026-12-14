-- StoreOps v34: show sender names consistently in team chat.
-- Run once in Supabase SQL Editor after the existing StoreOps migrations.
-- No new tables or RLS policy changes. Existing chat permissions remain in force.

begin;
alter table public.chat_messages add column if not exists sender_name text;

-- Preserve the sender's name on old messages, including company-wide messages
-- whose sender profile may not be readable by employees at another store.
update public.chat_messages m
set sender_name = p.full_name
from public.profiles p
where m.sender_id = p.id
  and (m.sender_name is null or m.sender_name is distinct from p.full_name);

create or replace function public.storeops_set_chat_sender_name()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select p.full_name into new.sender_name
  from public.profiles p where p.id = new.sender_id;
  return new;
end;
$$;
revoke all on function public.storeops_set_chat_sender_name() from public, anon, authenticated;

drop trigger if exists storeops_chat_sender_name on public.chat_messages;
create trigger storeops_chat_sender_name
before insert or update of sender_id on public.chat_messages
for each row execute function public.storeops_set_chat_sender_name();
commit;
