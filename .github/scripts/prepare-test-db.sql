-- Minimal Supabase-compatible objects required to validate SQL migrations.
-- This database exists only inside the GitHub Actions PostgreSQL service.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;

CREATE SCHEMA auth;
CREATE TABLE auth.users (
  id uuid PRIMARY KEY,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$;
