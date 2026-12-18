-- StoreOps v78: move tobacco between stores (owner only), on the Tobacco Stock page.
-- One row per move. Tobacco Stock takes the packs off the sending store and adds them to the receiving store
-- when the move is dated on or after that store's last weekly count; Shrinkage counts them the same way.
-- Additive only: one new table.
create table if not exists public.smoke_transfers(
 id uuid primary key default gen_random_uuid(),
 from_store uuid not null references public.stores(id),
 to_store uuid not null references public.stores(id),
 move_date date not null default current_date,
 from_product uuid references public.smoke_products(id),
 to_product uuid references public.smoke_products(id),
 product_name text not null,
 size int,
 sku text,
 packs numeric not null check (packs > 0),
 note text,
 created_by uuid references public.profiles(id) default auth.uid(),
 created_at timestamptz not null default now(),
 check (from_store <> to_store)
);
create index if not exists smoke_transfers_from on public.smoke_transfers(from_store, move_date desc);
create index if not exists smoke_transfers_to on public.smoke_transfers(to_store, move_date desc);
alter table public.smoke_transfers enable row level security;
drop policy if exists smoke_transfers_owner on public.smoke_transfers;
create policy smoke_transfers_owner on public.smoke_transfers for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, delete on public.smoke_transfers to authenticated;
