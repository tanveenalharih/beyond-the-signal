-- =============================================================================
-- 0001_initial_schema.sql
-- Beyond the Signal: Catalog, Media, Timeline, and User Interaction Schema
-- =============================================================================

create extension if not exists "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. Catalog Reference Tables
-- -----------------------------------------------------------------------------

create table if not exists public.sources (
  id text primary key,
  title text not null check (char_length(title) > 0),
  publisher text not null check (char_length(publisher) > 0),
  url text not null check (url ~ '^https?://'),
  type text not null,
  accessed_date text not null,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.missions (
  id text primary key,
  name_en text not null,
  name_bn text not null,
  agency text not null,
  country text not null,
  planet text not null check (planet in ('moon', 'mars')),
  mission_type text not null,
  launch_date text,
  arrival_date text,
  end_date text,
  status text not null check (status in (
    'active', 'inactive', 'mission_complete', 'communication_lost',
    'destroyed', 'impacted', 'unknown'
  )),
  description_en text not null,
  description_bn text not null,
  objectives_en text not null,
  objectives_bn text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.mission_sources (
  mission_id text not null references public.missions(id) on delete cascade,
  source_id text not null references public.sources(id) on delete restrict,
  primary key (mission_id, source_id)
);

-- -----------------------------------------------------------------------------
-- 2. Artifacts (Moon & Mars Surface Hardware)
-- -----------------------------------------------------------------------------

create table if not exists public.artifacts (
  id text primary key,
  name_en text not null,
  name_bn text not null,
  planet text not null check (planet in ('moon', 'mars')),
  type text not null check (type in (
    'lander', 'rover', 'instrument', 'descent_stage',
    'spacecraft_component', 'impact_hardware', 'experiment', 'other'
  )),
  status text not null check (status in (
    'active', 'inactive', 'mission_complete', 'communication_lost',
    'destroyed', 'impacted', 'unknown'
  )),
  mission_id text not null references public.missions(id) on delete restrict,
  precision text not null check (precision in ('exact', 'approximate', 'estimated', 'unknown')),
  lat double precision not null check (lat >= -90 and lat <= 90),
  lon double precision not null check (lon >= -180 and lon <= 180),
  coordinate_system text not null,
  location_name text not null,
  region text,
  location_source_id text not null references public.sources(id) on delete restrict,
  summary_en text not null,
  summary_bn text not null,
  story_en jsonb not null,
  story_bn jsonb not null,
  significance_en text not null,
  significance_bn text not null,
  provisional boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.artifact_sources (
  artifact_id text not null references public.artifacts(id) on delete cascade,
  source_id text not null references public.sources(id) on delete restrict,
  primary key (artifact_id, source_id)
);

-- -----------------------------------------------------------------------------
-- 3. Images (Cloudinary + Local Fallback)
-- -----------------------------------------------------------------------------

create table if not exists public.images (
  id text primary key,
  cloudinary_public_id text,
  resource_type text not null default 'image',
  url text not null,
  local_fallback_url text not null,
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  credit text not null,
  alt_en text not null,
  alt_bn text not null,
  source_id text not null references public.sources(id) on delete restrict,
  image_type text not null default 'surface photograph',
  created_at timestamptz not null default now()
);

create table if not exists public.artifact_images (
  artifact_id text not null references public.artifacts(id) on delete cascade,
  image_id text not null references public.images(id) on delete cascade,
  sort_order integer not null default 0,
  primary key (artifact_id, image_id)
);

-- -----------------------------------------------------------------------------
-- 4. 3D Relic Models (Supabase Storage 'models' bucket + Local Fallback)
-- -----------------------------------------------------------------------------

create table if not exists public.relic_groups (
  id text primary key,
  title_en text not null,
  title_bn text not null,
  tagline_en text not null,
  tagline_bn text not null,
  blurb_en text not null,
  blurb_bn text not null,
  provisional boolean not null default false,
  sort_order integer not null default 0
);

create table if not exists public.artifact_models (
  id text primary key,
  group_id text not null references public.relic_groups(id) on delete cascade,
  name_en text not null,
  name_bn text not null,
  mission_en text not null,
  mission_bn text not null,
  kind_en text not null,
  kind_bn text not null,
  description_en text not null,
  description_bn text not null,
  significance_en text not null,
  significance_bn text not null,
  source_label_en text not null,
  source_label_bn text not null,
  source_url text not null,
  model_bucket text not null default 'models',
  model_key text not null,
  local_fallback_url text not null,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  checksum_sha256 text,
  mime_type text not null default 'model/gltf-binary',
  object_ids text[] not null default '{}',
  provisional boolean not null default false,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 5. Timeline Events
-- -----------------------------------------------------------------------------

create table if not exists public.events (
  id text primary key,
  object_id text not null references public.artifacts(id) on delete cascade,
  mission_id text not null references public.missions(id) on delete cascade,
  date text not null,
  kind text not null check (kind in ('arrival', 'loss', 'found', 'retired', 'milestone')),
  label_en text not null,
  label_bn text not null,
  description_en text not null,
  description_bn text not null,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 6. User Interactions (Auth-gated via RLS)
-- -----------------------------------------------------------------------------

create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  artifact_id text not null references public.artifacts(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, artifact_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  artifact_id text not null references public.artifacts(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null,
  image_url text,
  image_public_id text,
  model_bucket text,
  model_path text,
  ml_prediction jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 7. Indexes for Filter, Spatial, Timeline, and User Queries
-- -----------------------------------------------------------------------------

create index if not exists idx_artifacts_planet on public.artifacts(planet);
create index if not exists idx_artifacts_type on public.artifacts(type);
create index if not exists idx_artifacts_status on public.artifacts(status);
create index if not exists idx_artifacts_precision on public.artifacts(precision);
create index if not exists idx_artifacts_mission_id on public.artifacts(mission_id);
create index if not exists idx_artifacts_lat_lon on public.artifacts(lat, lon);
create index if not exists idx_missions_planet on public.missions(planet);
create index if not exists idx_events_date on public.events(date);
create index if not exists idx_events_object_id on public.events(object_id);
create index if not exists idx_events_mission_id on public.events(mission_id);
create index if not exists idx_artifact_models_group_id on public.artifact_models(group_id);
create index if not exists idx_favorites_user_id on public.favorites(user_id);
create index if not exists idx_comments_artifact_id on public.comments(artifact_id);
create index if not exists idx_comments_user_id on public.comments(user_id);
create index if not exists idx_submissions_user_status on public.submissions(user_id, status);

-- -----------------------------------------------------------------------------
-- 8. Row Level Security (RLS)
-- -----------------------------------------------------------------------------

alter table public.sources enable row level security;
alter table public.missions enable row level security;
alter table public.mission_sources enable row level security;
alter table public.artifacts enable row level security;
alter table public.artifact_sources enable row level security;
alter table public.images enable row level security;
alter table public.artifact_images enable row level security;
alter table public.relic_groups enable row level security;
alter table public.artifact_models enable row level security;
alter table public.events enable row level security;
alter table public.favorites enable row level security;
alter table public.comments enable row level security;
alter table public.submissions enable row level security;

-- Catalog tables: public read for everyone; writes only via service_role (bypasses RLS)
create policy "Public read sources" on public.sources for select using (true);
create policy "Public read missions" on public.missions for select using (true);
create policy "Public read mission_sources" on public.mission_sources for select using (true);
create policy "Public read artifacts" on public.artifacts for select using (true);
create policy "Public read artifact_sources" on public.artifact_sources for select using (true);
create policy "Public read images" on public.images for select using (true);
create policy "Public read artifact_images" on public.artifact_images for select using (true);
create policy "Public read relic_groups" on public.relic_groups for select using (true);
create policy "Public read artifact_models" on public.artifact_models for select using (true);
create policy "Public read events" on public.events for select using (true);

-- Favorites: authenticated users can read/insert/delete only their own rows
create policy "Users read own favorites" on public.favorites
  for select to authenticated using (auth.uid() = user_id);
create policy "Users insert own favorites" on public.favorites
  for insert to authenticated with check (auth.uid() = user_id);
create policy "Users delete own favorites" on public.favorites
  for delete to authenticated using (auth.uid() = user_id);

-- Comments: public read; authenticated users can insert/update/delete only their own rows
create policy "Public read comments" on public.comments
  for select using (true);
create policy "Users insert own comments" on public.comments
  for insert to authenticated with check (auth.uid() = user_id);
create policy "Users update own comments" on public.comments
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users delete own comments" on public.comments
  for delete to authenticated using (auth.uid() = user_id);

-- Submissions: authenticated users can read/insert/update only their own rows; status must start pending
create policy "Users read own submissions" on public.submissions
  for select to authenticated using (auth.uid() = user_id);
create policy "Users insert own submissions" on public.submissions
  for insert to authenticated with check (auth.uid() = user_id and status = 'pending');
create policy "Users update own pending submissions" on public.submissions
  for update to authenticated using (auth.uid() = user_id and status = 'pending')
  with check (auth.uid() = user_id and status = 'pending');
