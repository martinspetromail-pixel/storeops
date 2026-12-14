-- StoreOps v21: optional task instructions
-- Run AFTER the existing StoreOps migrations.

alter table public.tasks
  add column if not exists instruction_description text,
  add column if not exists instruction_notes text,
  add column if not exists instruction_image_path text;

-- Instruction pictures use the existing storeops-media storage bucket.
-- Existing StoreOps storage policies continue to control access.
