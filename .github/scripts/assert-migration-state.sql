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
  required_column text;
  daily_tracking_columns text[] := ARRAY[
    'user_id', 'date', 'sleep_hours', 'hydration_glasses',
    'hydration_goal', 'reading_pages', 'reading_goal',
    'running_km', 'running_goal'
  ];
  entry_media_columns text[] := ARRAY[
    'entry_id', 'media_type', 'storage_path', 'created_at'
  ];
  policy_name text;
  daily_tracking_policies text[] := ARRAY[
    'Users can view their own tracking data',
    'Users can create their own tracking data',
    'Users can update their own tracking data',
    'Users can delete their own tracking data'
  ];
  entry_media_policies text[] := ARRAY[
    'Users can view their own entry media',
    'Users can create their own entry media',
    'Users can delete their own entry media'
  ];
  policy_expression text;
BEGIN
  FOREACH required_table IN ARRAY required_tables LOOP
    IF to_regclass('public.' || required_table) IS NULL THEN
      RAISE EXCEPTION 'Missing expected table: public.%', required_table;
    END IF;
  END LOOP;

  FOREACH required_column IN ARRAY daily_tracking_columns LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'daily_tracking'
        AND column_name = required_column
    ) THEN
      RAISE EXCEPTION 'Missing daily_tracking column: %', required_column;
    END IF;
  END LOOP;

  FOREACH required_column IN ARRAY entry_media_columns LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'entry_media'
        AND column_name = required_column
    ) THEN
      RAISE EXCEPTION 'Missing entry_media column: %', required_column;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.daily_tracking'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) ILIKE 'UNIQUE (user_id, date)'
  ) THEN
    RAISE EXCEPTION 'daily_tracking must enforce one row per user and date';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.entry_media'::regclass
      AND contype = 'f'
      AND confrelid = 'public.journal_entries'::regclass
      AND confdeltype = 'c'
  ) THEN
    RAISE EXCEPTION 'entry_media must cascade when its journal entry is deleted';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.daily_tracking'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on daily_tracking';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.entry_media'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'RLS is not enabled on entry_media';
  END IF;

  FOREACH policy_name IN ARRAY daily_tracking_policies LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'daily_tracking'
        AND policyname = policy_name
    ) THEN
      RAISE EXCEPTION 'Missing daily_tracking policy: %', policy_name;
    END IF;
  END LOOP;

  FOREACH policy_name IN ARRAY entry_media_policies LOOP
    SELECT lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
      INTO policy_expression
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'entry_media'
      AND policyname = policy_name;

    IF policy_expression IS NULL
      OR policy_expression NOT LIKE '%journal_entries%'
      OR policy_expression NOT LIKE '%auth.uid%' THEN
      RAISE EXCEPTION 'entry_media policy does not enforce journal ownership: %', policy_name;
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
