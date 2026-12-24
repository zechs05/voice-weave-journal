DO $$
DECLARE
  required_table text;
  required_tables text[] := ARRAY[
    'profiles',
    'journal_entries',
    'entry_media',
    'coaching_insights',
    'daily_tracking',
    'user_roles',
    'subscriptions',
    'ai_provider_settings'
  ];
BEGIN
  FOREACH required_table IN ARRAY required_tables LOOP
    IF to_regclass('public.' || required_table) IS NULL THEN
      RAISE EXCEPTION 'Missing expected table: public.%', required_table;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'journal_entries'
      AND column_name = 'detected_language'
  ) THEN
    RAISE EXCEPTION 'Missing journal_entries.detected_language';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'app_font_size'
  ) THEN
    RAISE EXCEPTION 'Missing profiles.app_font_size';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'generated-books'
      AND public = false
      AND file_size_limit = 52428800
  ) THEN
    RAISE EXCEPTION 'generated-books bucket settings are incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Users can read their generated books'
  ) THEN
    RAISE EXCEPTION 'Missing generated-books read policy';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'profiles'
      AND policyname = 'Users can view their own profile'
  ) THEN
    RAISE EXCEPTION 'Missing profiles owner-read policy';
  END IF;
END
$$;
