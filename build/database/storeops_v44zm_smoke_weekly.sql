-- StoreOps v44zm: Weekly cigarette count (Kincardine). Once a week (Wednesday morning, after Tuesday's daily paperwork) staff photograph
-- the itemized count sheets (Imperial order inventory form + the other-brands smoke count sheet) and the POS weekly
-- item sales report. Claude reads them; the owner's balance per brand is:
--   last week's count + packs delivered (Core-Mark / Imperial Tobacco invoices) - packs sold (POS) = expected this week.
-- smoke_products is the store's cigarette list; aliases tie invoice and POS item names to it. Additive only.
begin;

create table if not exists public.smoke_products(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 name text not null,
 size integer check (size in (20,25)),           -- cigarettes per pack; a carton is 10 packs of 20s or 8 packs of 25s
 sku text,                                       -- Imperial SKU from the order inventory form, when it has one
 supplier text check (supplier in ('imperial','coremark','other')),
 aliases text[] not null default '{}',           -- normalized invoice codes / POS names matched to this product
 active boolean not null default true,
 sort integer not null default 0,
 created_at timestamptz not null default now());
create index if not exists smoke_products_store on public.smoke_products(store_id, sort);

create table if not exists public.smoke_weekly(
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id),
 count_date date not null,
 week_col integer check (week_col between 1 and 5),   -- which Week column of the count sheets was used
 status text not null default 'draft' check (status in ('draft','submitted','reviewed')),
 photos jsonb not null default '{}'::jsonb,           -- {count:[paths], sales:[paths]}
 counts jsonb not null default '[]'::jsonb,           -- [{name,sku,size,cartons,packs}]
 sales jsonb not null default '{}'::jsonb,            -- {date_from,date_to,lines:[{name,code,qty,carton}]}
 results jsonb not null default '{}'::jsonb,          -- balance worked out by the owner's screen
 staff_note text,
 owner_note text,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 submitted_by uuid,
 submitted_name text,
 submitted_at timestamptz,
 unique(store_id, count_date));
create index if not exists smoke_weekly_store_date on public.smoke_weekly(store_id, count_date desc);

alter table public.smoke_products enable row level security;
alter table public.smoke_weekly enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where tablename='smoke_products' and policyname='smoke_products_read') then
  create policy smoke_products_read on public.smoke_products for select to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()));
 end if;
 if not exists(select 1 from pg_policies where tablename='smoke_products' and policyname='smoke_products_owner') then
  create policy smoke_products_owner on public.smoke_products for all to authenticated
   using ((select public.is_owner())) with check ((select public.is_owner()));
 end if;
 if not exists(select 1 from pg_policies where tablename='smoke_weekly' and policyname='smoke_weekly_read') then
  create policy smoke_weekly_read on public.smoke_weekly for select to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or store_id=(select public.my_store_id()));
 end if;
 if not exists(select 1 from pg_policies where tablename='smoke_weekly' and policyname='smoke_weekly_insert') then
  create policy smoke_weekly_insert on public.smoke_weekly for insert to authenticated
   with check ((select public.is_owner()) or (select public.storeops_is_lead()) or (store_id=(select public.my_store_id()) and status='draft'));
 end if;
 -- Staff can work on their store's count until it is submitted; after that only the owner or a team lead can change it.
 if not exists(select 1 from pg_policies where tablename='smoke_weekly' and policyname='smoke_weekly_update') then
  create policy smoke_weekly_update on public.smoke_weekly for update to authenticated
   using ((select public.is_owner()) or (select public.storeops_is_lead()) or (store_id=(select public.my_store_id()) and status='draft'))
   with check ((select public.is_owner()) or (select public.storeops_is_lead()) or (store_id=(select public.my_store_id()) and status in ('draft','submitted')));
 end if;
 if not exists(select 1 from pg_policies where tablename='smoke_weekly' and policyname='smoke_weekly_delete') then
  create policy smoke_weekly_delete on public.smoke_weekly for delete to authenticated using ((select public.is_owner()));
 end if;
end $$;

grant select, insert, update, delete on public.smoke_weekly, public.smoke_products to authenticated;

-- Stamp who submitted, and keep updated_at current.
create or replace function public.storeops_smoke_weekly_stamp() returns trigger language plpgsql security definer set search_path=public as $$
begin
 new.updated_at:=now();
 if new.status='submitted' and (tg_op='INSERT' or old.status='draft') then
  new.submitted_by:=auth.uid();new.submitted_at:=now();
  new.submitted_name:=coalesce((select full_name from public.profiles where id=auth.uid()),'staff');
 end if;
 return new;
end $$;
drop trigger if exists smoke_weekly_stamp on public.smoke_weekly;
create trigger smoke_weekly_stamp before insert or update on public.smoke_weekly for each row execute function public.storeops_smoke_weekly_stamp();

-- Kincardine's other-brands smoke count sheet (the 5-week sheet), as the starting product list.
-- The Imperial products are added from the first count the app reads (their SKUs are printed on the form).
insert into public.smoke_products(store_id,name,size,supplier,sort)
select s.id,v.name,v.size,'coremark',v.sort from public.stores s
cross join (values
 ('Canadian Classic King',25,1),('Canadian Classic King',20,2),('Canadian Classic Regular',25,3),('Canadian Classic Regular',20,4),
 ('CC by Next King',25,5),('CC by Next Regular',25,6),('Next King',25,7),('Next King',20,8),('Next Regular',25,9),
 ('Next Xtra King',25,10),('Next Xtra King',20,11),('Next Xtra Regular',25,12),('Next Smooth',25,13),
 ('Belmont King',25,14),('Belmont King',20,15),('Belmont Regular',25,16),('Belmont Regular',20,17),
 ('Belmont Select King',25,18),('Belmont Select King',20,19),('Belmont Select Regular',25,20),('Belmont Select Regular',20,21),
 ('Belmont Parliament King',25,22),('Belmont Parliament Regular',25,23),
 ('LD Bold King',25,24),('LD Bold King',20,25),('LD Bold Regular',25,26),('LD Standard Bold King',25,27),('LD Standard Bold King',20,28),
 ('LD Smooth King',25,29),('LD Smooth King',20,30),('LD Medium King',25,31),('LD Medium King',20,32),('LD Medium Regular',25,33),('LD Standard Medium King',25,34),
 ('Macdonald Original King',25,35),('Macdonald Original King',20,36),('Macdonald Original Regular',25,37),('Macdonald Smooth King',25,38),('Macdonald Smooth Regular',25,39),('Macdonald Subtle King',25,40),
 ('Export Full King',25,41),('Export Full Regular',25,42),('Export Smooth King',25,43),('Export Smooth Regular',25,44),('Export Medium King',25,45),('Export Medium Regular',25,46),('Export Fine King',25,47),('Export Fine Regular',25,48),
 ('Number 7 Original King',25,49),('Number 7 Original Regular',25,50),('Number 7 Special King',25,51),('Number 7 Special Regular',25,52),
 ('B&H Unison',25,53),('B&H Prime',25,54),
 ('Camel Original King',25,55),('Camel Original King',20,56),('Camel Select King',25,57),('Camel Select King',20,58),('Camel Full King',25,59),
 ('Talon Original',20,60),('Talon Steel',20,61),('Bullseye Classic',20,62),('Bullseye B',20,63)
) v(name,size,sort)
where s.name ilike '%kincardine%'
 and not exists(select 1 from public.smoke_products p where p.store_id=s.id and p.name=v.name and p.size=v.size);

commit;
