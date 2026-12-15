-- StoreOps v44zx: dashboard alerts for extra charges on Core-Mark invoices (tote charges, delivery or admin fees and so on).
-- The invoice readers now list every non-product line in extracted_data.charges; the app decides which ones are unusual
-- (anything but the normal $5 fuel surcharge) and shows them on the owner's dashboard until he taps "Seen".
-- Additive only.
alter table public.invoice_submissions add column if not exists charges_seen_at timestamptz;

-- Core-Mark invoices from the last 120 days that list charges and haven't been marked seen (owner only).
create or replace function public.storeops_invoice_charge_alerts()
returns table(id uuid, store_id uuid, status text, file_name text, created_at timestamptz, extracted_data jsonb)
language sql stable security definer set search_path=public as $$
 select s.id, s.store_id, s.status, s.file_name, s.created_at, s.extracted_data
 from public.invoice_submissions s
 where public.is_owner()
   and s.charges_seen_at is null
   and s.status in ('review','approved')
   and s.created_at > now() - interval '120 days'
   and jsonb_typeof(s.extracted_data->'charges')='array'
   and jsonb_array_length(s.extracted_data->'charges')>0
   and (coalesce(s.extracted_data->>'supplier','') ~* 'core.?mark' or s.file_name ilike 'BLOP%')
 order by s.created_at desc
 limit 50
$$;
revoke all on function public.storeops_invoice_charge_alerts() from public;
grant execute on function public.storeops_invoice_charge_alerts() to authenticated;

create or replace function public.storeops_invoice_charges_seen(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() then raise exception 'Only the owner can do this'; end if;
 update public.invoice_submissions set charges_seen_at=now() where id=p_id;
end $$;
revoke all on function public.storeops_invoice_charges_seen(uuid) from public;
grant execute on function public.storeops_invoice_charges_seen(uuid) to authenticated;
