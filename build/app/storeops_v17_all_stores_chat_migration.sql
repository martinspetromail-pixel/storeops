-- StoreOps v17: make the All Stores chat channel visible to every employee.
-- Run AFTER the existing StoreOps migrations, including v16 chat photos.

-- Employees can see the company-wide (store_id IS NULL) channel plus their own store channel.
drop policy if exists chat_channels_select on public.chat_channels;
create policy chat_channels_select on public.chat_channels
for select to authenticated
using (
  public.is_owner()
  or store_id is null
  or store_id = public.my_store_id()
);

-- Employees can read messages from the company-wide channel plus their own store channel.
drop policy if exists chat_messages_select on public.chat_messages;
create policy chat_messages_select on public.chat_messages
for select to authenticated
using (
  public.is_owner()
  or exists (
    select 1
    from public.chat_channels c
    where c.id = channel_id
      and (c.store_id is null or c.store_id = public.my_store_id())
  )
);

-- Employees may post to their own store channel or the company-wide channel.
drop policy if exists chat_messages_insert on public.chat_messages;
create policy chat_messages_insert on public.chat_messages
for insert to authenticated
with check (
  sender_id = auth.uid()
  and (
    public.is_owner()
    or exists (
      select 1
      from public.chat_channels c
      where c.id = channel_id
        and (c.store_id is null or c.store_id = public.my_store_id())
    )
  )
);

-- Allow employees to view photos attached to the company-wide channel as well.
drop policy if exists chat_images_select on storage.objects;
create policy chat_images_select on storage.objects
for select to authenticated
using (
  bucket_id = 'chat-images'
  and (
    public.is_owner()
    or exists (
      select 1
      from public.chat_channels c
      where c.id = split_part(name, '/', 1)::uuid
        and (c.store_id is null or c.store_id = public.my_store_id())
    )
  )
);

-- Allow employees to upload photos to the company-wide channel as well.
drop policy if exists chat_images_insert on storage.objects;
create policy chat_images_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'chat-images'
  and split_part(name, '/', 2)::uuid = auth.uid()
  and (
    public.is_owner()
    or exists (
      select 1
      from public.chat_channels c
      where c.id = split_part(name, '/', 1)::uuid
        and (c.store_id is null or c.store_id = public.my_store_id())
    )
  )
);
