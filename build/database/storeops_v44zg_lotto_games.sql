-- StoreOps v44zg: remember each OLG scratch game's ticket price by game number.
-- The yellow OLG slip ("Today's pack activity") lists activations as game number + name, packs and $ value,
-- but no ticket price. Daily Paperwork looks the price up here so the activation check can say which price is off.
-- Staff add a game the first time it appears (price picked in step 2); the owner and team leads can correct prices.
-- Additive only.
begin;

create table if not exists public.lotto_games(
 game_no text primary key check (game_no ~ '^[0-9]{2,6}$'),
 name text,
 price numeric not null check (price in (1,2,3,4,5,10,20,30,50,100)),
 pack_value numeric,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now());

alter table public.lotto_games enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='lotto_games' and policyname='lotto_games_read') then
  create policy lotto_games_read on public.lotto_games for select to authenticated using (true);
 end if;
 if not exists(select 1 from pg_policies where tablename='lotto_games' and policyname='lotto_games_insert') then
  create policy lotto_games_insert on public.lotto_games for insert to authenticated
   with check ((select public.is_owner()) or (select public.storeops_is_lead()) or created_by=(select auth.uid()));
 end if;
 if not exists(select 1 from pg_policies where tablename='lotto_games' and policyname='lotto_games_update') then
  create policy lotto_games_update on public.lotto_games for update to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()))
   with check ((select public.is_owner()) or (select public.storeops_is_lead()));
 end if;
 if not exists(select 1 from pg_policies where tablename='lotto_games' and policyname='lotto_games_delete') then
  create policy lotto_games_delete on public.lotto_games for delete to authenticated using ((select public.is_owner()));
 end if;
end $$;
grant select, insert, update, delete on public.lotto_games to authenticated;

-- The owner's games from the 1 Dec 2026 Port Elgin slip (prices confirmed by the owner 7 Dec 2026).
insert into public.lotto_games(game_no,name,price,pack_value,created_by) values
 ('3500','MONEY MCHN',5,350,null),
 ('3359','CROSS DELUXE',20,200,null),
 ('3246','CROSSWORD',3,210,null)
on conflict (game_no) do nothing;

commit;
