-- StoreOps v44zh: staff can change their own password (through the manage-staff function, which checks their current password).
-- The owner keeps control: a per-person switch (can_change_password), the owner's reset in Edit employee still works,
-- and every change is recorded (when, and whether by the owner or the person themselves) and notified to the owner.
-- Additive only.
begin;
alter table public.profiles add column if not exists can_change_password boolean not null default true;
alter table public.profiles add column if not exists password_changed_at timestamptz;
alter table public.profiles add column if not exists password_changed_by text check (password_changed_by in ('owner','self'));

-- Only the owner (or server-side admin work) can change these columns.
create or replace function public.storeops_password_guard() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if public.is_owner() or auth.uid() is null then return new; end if;
 if tg_op='INSERT' then
  if new.can_change_password is false or new.password_changed_at is not null or new.password_changed_by is not null then raise exception 'Only the owner can set password settings'; end if;
 elsif new.can_change_password is distinct from old.can_change_password or new.password_changed_at is distinct from old.password_changed_at or new.password_changed_by is distinct from old.password_changed_by then
  raise exception 'Only the owner can change password settings';
 end if;
 return new;
end $$;
do $$ begin if not exists(select 1 from pg_trigger where tgname='profiles_password_guard') then
 create trigger profiles_password_guard before insert or update on public.profiles for each row execute function public.storeops_password_guard(); end if; end $$;
commit;
