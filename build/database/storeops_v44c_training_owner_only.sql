-- StoreOps v44c: only the owner can add, edit or delete Training & Help articles.
-- Staff keep read access (unchanged) and still sign off through sign_training().
begin;
drop policy if exists training_articles_manage on public.training_articles;
drop policy if exists training_articles_owner_manage on public.training_articles;
create policy training_articles_owner_manage on public.training_articles for all to authenticated using (public.is_owner()) with check (public.is_owner());
commit;
select policyname, cmd from pg_policies where tablename='training_articles';
