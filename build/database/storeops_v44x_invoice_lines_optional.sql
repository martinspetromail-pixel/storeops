-- StoreOps v44x: keep invoice lines that don't show units-per-case or a cost (common on Core-Mark, LCBO and tobacco invoices).
-- Additive: two NOT NULL constraints are relaxed (the > 0 / >= 0 checks stay). Every cost calculation already skips lines without a unit cost.
alter table public.purchase_invoice_items alter column units_per_case drop not null;
alter table public.purchase_invoice_items alter column case_cost drop not null;
