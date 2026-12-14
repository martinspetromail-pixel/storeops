-- StoreOps v44zw: Tobacco Stock page — Core-Mark ordering.
-- Each tobacco product can keep its Core-Mark SKU and unit of measure (UOM) for the Core-Mark import file,
-- and exported orders are kept (snapshot of the lines) so they count as "on order" until a Core-Mark invoice arrives.
-- Additive only.
alter table public.smoke_products add column if not exists cm_sku text;
alter table public.smoke_products add column if not exists cm_uom text;

create table if not exists public.smoke_orders(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 supplier text not null default 'coremark',
 status text not null default 'exported' check (status in ('exported','received','cancelled')),
 weeks int,
 lines jsonb not null default '[]'::jsonb,   -- [{pid,name,sku,uom,qty,packs,cost}]
 cartons int not null default 0,
 est_cost numeric,
 created_by uuid references public.profiles(id) default auth.uid(),
 created_at timestamptz not null default now(),
 received_at timestamptz
);
create index if not exists smoke_orders_store on public.smoke_orders(store_id, created_at desc);
alter table public.smoke_orders enable row level security;
drop policy if exists smoke_orders_owner on public.smoke_orders;
create policy smoke_orders_owner on public.smoke_orders for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update on public.smoke_orders to authenticated;
