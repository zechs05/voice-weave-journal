# Migrate Database to an External Supabase Account

## Current state (verified)
- **7 public tables**, ~172 rows total: `profiles` (19), `journal_entries` (47), `entry_media` (27), `daily_tracking` (6), `coaching_insights` (66), `subscriptions` (6), `user_roles` (1).
- **20 migration files** in `supabase/migrations/` define the full schema (tables, RLS policies, GRANTs, triggers, functions, `app_role` enum).
- **4 storage buckets**: `avatars` (9, public), `journal-audio` (63, private), `journal-photos` (37, private), `voice-clones` (10, private) — 119 files total.
- **14 edge functions** deployed.
- Lovable Cloud does **not** expose the service-role key or DB password, so a direct `pg_dump` is not possible from here. The `auth.users` table is **not readable** from the sandbox (permission denied on the `auth` schema), and private-bucket file bytes cannot be downloaded without the service role.

## What I'll prepare from the sandbox (after approval)
1. **`schema.sql`** — consolidate the 20 migration files into one runnable script for the new project (tables → GRANTs → RLS enable → policies → triggers → functions → enum, in dependency order). Reviewing the original files first so the result matches byte-for-byte.
2. **CSV exports** of all 7 public tables → `/mnt/documents/exports/*.csv` (one per table).
3. **Storage manifest** → `/mnt/documents/exports/storage-manifest.csv` listing every object: `bucket_id, name, owner, bytes, metadata` — the complete inventory of files to re-upload.
4. **User-ID remapping script** → `/mnt/documents/exports/remap-user-ids.sql` — a parameterized template you run on the new project to point `profiles/journal_entries/entry_media/daily_tracking/coaching_insights/subscriptions/user_roles` rows at the new auth user IDs after you re-create users (see step 7).

## Steps you run on the new (external) Supabase project
5. **Create the project** at supabase.com (you own it, so you have the service-role key + dashboard access there).
6. **Apply the schema** — paste `schema.sql` into the new project's SQL editor and run it. Creates all tables, the `app_role` enum, RLS, policies, the `update_updated_at_column` + `handle_new_user` triggers, and the `has_pin`/`has_role` functions.
7. **Re-create auth users** — the old `auth.users` rows can't be exported from Lovable Cloud. In the new project's Auth panel, invite each user by email (they get a password-reset/set link). Each new user gets a **new UUID**. Then:
   - Build an old-email → new-UUID mapping.
   - Run `remap-user-ids.sql` (after filling in the mapping) so every `user_id`/`profiles.id` column points at the new UUIDs instead of the stale Lovable ones. The trigger `handle_new_user` auto-creates an empty `profiles` row on signup — the remap script updates those rows with your exported profile data (goals, fears, strengths, voice_clone_id, etc.).
8. **Import the CSVs** — use the Supabase Table editor import, or `\copy`/`COPY ... FROM` with the CSVs. Insert order matters for foreign keys: `profiles` → `journal_entries` → `entry_media` → `daily_tracking` → `coaching_insights` → `subscriptions` → `user_roles`.
9. **Re-create the 4 storage buckets** in the new project (same names: `avatars` public, the other three private), then **re-upload the 119 files** using the manifest. The file paths (`storage_path` columns in `entry_media`, `audio_url`/`reflection_audio_url` in `journal_entries`, `avatar_url` in `profiles`) store the path/URL — once files are uploaded to the same paths on the new project, the app resolves them automatically.

## ⚠️ Storage gap you should know about
The **private bucket files** (journal-audio, journal-photos, voice-clones — 110 files) live on the Lovable Cloud storage that you can't directly download, because the service role isn't available and the sandbox role can't mint signed URLs. Realistic options:
- Check **Cloud → Advanced settings → Export data** in the Lovable product first — it may include storage objects. If it does, use that export as your file source.
- The **avatars bucket is public**, so those 9 files can be downloaded directly via their public URLs — I'll include those URLs in the manifest.
- If the Cloud export doesn't cover private files and you need them, re-recording/re-uploading is the fallback, or contact Lovable support to request a storage export.

## Reconnect the app to the new project
10. Update env vars in Lovable (Project Settings → the Supabase connection) to the new project's URL + anon/publishable key, plus the new project's service-role key, so edge functions work.
11. **Redeploy all 14 edge functions** to the new project and set the required secrets there: `LOVABLE_API_KEY`, `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`, `CARTESIA_API_KEY`, `STRIPE_SECRET_KEY`, plus `SUPABASE_URL`/`SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` for the new project.
12. Verify: sign in, create an entry (transcription), play back reflection audio, view the Library/Calendar.

## Important caveats
- `auth.users` cannot be exported from this Lovable Cloud project — users must be re-invited on the new project, and their data re-linked via the remap script (step 7). Passwords are not transferable.
- Edge-function secrets do not move automatically; each must be set on the new project.
- This is a one-way move: once the app points at the new project, the Lovable Cloud database stops receiving new data.
