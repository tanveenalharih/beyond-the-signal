# Supabase Setup, Migrations, Seed & Reset Guide

## 1. Auth Strategy
- **Catalog reads:** Public (`anon` role) via RLS `SELECT` policies.
- **User writes (`favorites`, `comments`, `submissions`):** Authenticated users via **Supabase Email Magic Link** (or **Anonymous Sign-In** enabled in Supabase Auth → Providers → Anonymous Sign-Ins for frictionless demo sessions). Every write row sets `user_id = auth.uid()` and enforces `auth.uid() = user_id` in RLS.

## 2. Applying Migrations
Using Supabase CLI (linked project) or SQL Editor:
1. Run `supabase/migrations/0001_initial_schema.sql`
2. Run `supabase/migrations/0002_storage_models_bucket.sql`

With Supabase CLI:
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

## 3. Seeding & Parity Verification
```bash
# Dry run (no credentials needed; validates local data & GLB checksums)
node scripts/seed-supabase.mjs --dry-run

# Live seed (requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env)
node scripts/seed-supabase.mjs
```

## 4. Resetting the Database
To wipe and re-seed catalog + user tables cleanly:
```sql
truncate table
  public.submissions,
  public.comments,
  public.favorites,
  public.events,
  public.artifact_models,
  public.relic_groups,
  public.artifact_images,
  public.images,
  public.artifact_sources,
  public.artifacts,
  public.mission_sources,
  public.missions,
  public.sources
restart identity cascade;
```
Then re-run `node scripts/seed-supabase.mjs`.
