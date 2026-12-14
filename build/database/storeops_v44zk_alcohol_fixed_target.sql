-- StoreOps v44zk: a fixed on-hand target per alcohol product, as an alternative to "target weeks of sales"
-- (owner asked 8 Dec 2026: e.g. "always keep 3 cases of Bud Light 24s on hand"). Stored in retail packs; null = use weeks.
-- When set, the order fills up to it whatever the sales or the order's day override. Additive only.
begin;
alter table public.alcohol_products add column if not exists target_packs numeric;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='alcohol_products_target_packs_check') then
  alter table public.alcohol_products add constraint alcohol_products_target_packs_check check (target_packs is null or (target_packs>0 and target_packs<=100000));
 end if;
end $$;
commit;
