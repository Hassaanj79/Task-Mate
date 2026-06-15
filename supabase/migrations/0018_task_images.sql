-- ============================================================
-- Inline images inside task descriptions (and comments).
-- Private bucket; path = org_id/task_id/filename so the same
-- task-scoped access helpers as attachments apply. The editor
-- persists only the storage path and resolves a short-lived
-- signed URL at render time.
-- ============================================================

insert into storage.buckets (id, name, public) values
  ('task-images', 'task-images', false)
on conflict (id) do nothing;

drop policy if exists "task-images read"   on storage.objects;
drop policy if exists "task-images write"  on storage.objects;
drop policy if exists "task-images delete" on storage.objects;

-- Path = org_id/task_id/filename -> foldername[2] = task_id.
create policy "task-images read" on storage.objects for select
  using (bucket_id = 'task-images'
         and can_access_task( (storage.foldername(name))[2]::uuid ));
create policy "task-images write" on storage.objects for insert
  with check (bucket_id = 'task-images'
              and can_write_task( (storage.foldername(name))[2]::uuid ));
create policy "task-images delete" on storage.objects for delete
  using (bucket_id = 'task-images'
         and can_write_task( (storage.foldername(name))[2]::uuid ));
