-- StoreOps v82: move invoices, approved ones included, to the other store (owner only). Used by "Check LCBO stores".
-- An approved invoice keeps its lines, amounts and saved original; only its store changes. One that the other store already has is
-- left alone and reported. Additive only: one new function.
create or replace function public.storeops_move_invoices_store(p_ids uuid[], p_store uuid) returns jsonb
 language plpgsql security definer set search_path to 'public','pg_temp' as $function$
declare s public.invoice_submissions; p public.purchase_invoices; v_id uuid; v_moved uuid[]:='{}'; v_skip jsonb:='[]';
begin
 if not public.is_owner() then raise exception 'Owner access required'; end if;
 if not exists(select 1 from public.stores where id=p_store) then raise exception 'Unknown store'; end if;
 if coalesce(array_length(p_ids,1),0) not between 1 and 500 then raise exception 'Choose 1 to 500 invoices'; end if;
 foreach v_id in array p_ids loop
  select * into s from public.invoice_submissions where id=v_id for update;
  if s.id is null then v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','not found'); continue; end if;
  if s.store_id=p_store then v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','already under that store'); continue; end if;
  if s.status in ('ready','failed','review') then perform public.storeops_move_invoice_store(v_id,p_store); v_moved:=v_moved||v_id; continue; end if;
  if s.status<>'approved' or s.approved_invoice_id is null then v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','cannot be moved ('||s.status||')'); continue; end if;
  select * into p from public.purchase_invoices where id=s.approved_invoice_id for update;
  if exists(select 1 from public.purchase_invoices x where x.store_id=p_store and x.id<>p.id and lower(trim(x.supplier))=lower(trim(p.supplier)) and lower(trim(x.invoice_number))=lower(trim(p.invoice_number))) then
   v_skip:=v_skip||jsonb_build_object('id',v_id,'reason','the other store already has this invoice'); continue; end if;
  update public.purchase_invoices set store_id=p_store where id=p.id;
  update public.invoice_submissions set store_id=p_store where id=v_id;
  update public.invoice_email_log set store_id=p_store where submission_id=v_id;
  v_moved:=v_moved||v_id;
 end loop;
 return jsonb_build_object('moved',to_jsonb(v_moved),'skipped',v_skip);
end $function$;
revoke execute on function public.storeops_move_invoices_store(uuid[],uuid) from public, anon;
grant execute on function public.storeops_move_invoices_store(uuid[],uuid) to authenticated;
