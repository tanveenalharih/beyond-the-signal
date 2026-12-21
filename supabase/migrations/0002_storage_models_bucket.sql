-- =============================================================================
-- 0002_storage_models_bucket.sql
-- Supabase Storage bucket for 3D GLB artifact models and submission model requests
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'models',
  'models',
  true,
  52428800, -- 50 MB max per GLB file
  array['model/gltf-binary', 'application/octet-stream']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Public read for GLB models in the 'models' bucket (direct CDN/model URLs for Three.js)
create policy "Public read models bucket"
  on storage.objects for select
  using (bucket_id = 'models');

-- Authenticated users may upload submission model requests under submissions/<user_id>/*
-- Catalog GLBs under artifacts/* are uploaded via service_role only.
create policy "Authenticated upload submission models"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'models'
    and (storage.foldername(name))[1] = 'submissions'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

create policy "Users delete own submission models"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'models'
    and (storage.foldername(name))[1] = 'submissions'
    and (storage.foldername(name))[2] = auth.uid()::text
  );
