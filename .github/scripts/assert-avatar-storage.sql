DO $$
DECLARE
  avatar_policy_expression text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'avatars' AND public = false
  ) THEN
    RAISE EXCEPTION 'avatars bucket must be private';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Anyone can view avatars'
  ) THEN
    RAISE EXCEPTION 'Public avatar read policy must be removed';
  END IF;

  SELECT lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
    INTO avatar_policy_expression
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname = 'Users can view own avatar';

  IF avatar_policy_expression IS NULL
    OR avatar_policy_expression NOT LIKE '%auth.uid%'
    OR avatar_policy_expression NOT LIKE '%foldername%'
    OR avatar_policy_expression NOT LIKE '%avatars%' THEN
    RAISE EXCEPTION 'Avatar read policy must restrict access to the authenticated owner folder';
  END IF;
END
$$;
