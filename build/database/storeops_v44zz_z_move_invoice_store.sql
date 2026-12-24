-- StoreOps v81: move an invoice that is not approved yet to the other store (owner, or a lead with invoices access).
-- Clears the "which store?" flags and notes. The saved original stays where it is. Additive only: one new function.
create or replace function public.storeops_move_invoice_store(p_id uuid, p_store uuid) returns void
 language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare s public.invoice_submissions; v_data jsonb;
begin
 if not public.storeops_invoice_owner() then raise exception 'Owner access required'; end if;
 select * into s from public.invoice_submissions where id=p_id for update;
 if s.id is null then raise exception 'Invoice not found'; end if;
 if s.status not in ('ready','failed','review') then raise exception 'Only invoices that are not approved yet can be moved'; end if;
 if not exists(select 1 from public.stores where id=p_store) then raise exception 'Unknown store'; end if;
 v_data:=s.extracted_data;
 if jsonb_typeof(v_data->'review_notes')='array' then
  v_data:=jsonb_set(v_data,'{review_notes}',coalesce((select jsonb_agg(n) from jsonb_array_elements_text(v_data->'review_notes') n where n not like 'Store:%' and n not like 'The invoice looks like it is for %'),'[]'::jsonb));
 end if;
 update public.invoice_submissions set store_id=p_store, extracted_data=v_data,
  review_flags=array(select f from unnest(coalesce(review_flags,'{}')) f where f not in ('other_store','store_check','both_stores')) where id=p_id;
 update public.invoice_email_log set store_id=p_store where submission_id=p_id;
end $function$;
revoke execute on function public.storeops_move_invoice_store(uuid,uuid) from public, anon;
grant execute on function public.storeops_move_invoice_store(uuid,uuid) to authenticated;
