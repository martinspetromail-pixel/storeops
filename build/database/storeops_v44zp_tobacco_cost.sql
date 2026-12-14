-- StoreOps v44zp: Tobacco Profit. The owner can type a cost per carton for a tobacco product (used instead of the newest
-- Core-Mark / Imperial invoice line, or when there is none). Additive only.
alter table public.smoke_products add column if not exists carton_cost numeric;
