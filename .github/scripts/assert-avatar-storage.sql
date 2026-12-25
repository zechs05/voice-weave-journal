DO $$
DECLARE
  policy_expression text;
  policy_row record;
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
      AND policyname IN ('Anyone can view avatars', 'Avatar files are viewable by path')
  ) THEN
    RAISE EXCEPTION 'Legacy broad avatar read policies must be removed';
  END IF;

  SELECT lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
    INTO policy_expression
  FROM pg_policies
  WHERE schemaname = 'storage'
    AND tablename = 'objects'
    AND policyname = 'Users can view own avatar';

  IF policy_expression IS NULL
    OR policy_expression NOT LIKE '%auth.uid%'
    OR policy_expression NOT LIKE '%foldername%'
    OR policy_expression NOT LIKE '%avatars%' THEN
    RAISE EXCEPTION 'Avatar read policy must restrict access to the authenticated owner folder';
  END IF;

  FOR policy_row IN
    SELECT policyname, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname IN (
        'Users can upload their own avatar',
        'Users can update their own avatar',
        'Users can delete their own avatar'
      )
  LOOP
    policy_expression := lower(coalesce(policy_row.qual, '') || ' ' || coalesce(policy_row.with_check, ''));
    IF policy_expression NOT LIKE '%auth.uid%'
      OR policy_expression NOT LIKE '%foldername%'
      OR policy_expression NOT LIKE '%avatars%' THEN
      RAISE EXCEPTION 'Avatar % policy is missing owner-folder checks', policy_row.cmd;
    END IF;
    IF policy_row.cmd = 'UPDATE' AND (
      coalesce(policy_row.qual, '') = ''
      OR coalesce(policy_row.with_check, '') = ''
    ) THEN
      RAISE EXCEPTION 'Avatar update policy must validate both old and new object paths';
    END IF;
  END LOOP;

  IF (
    SELECT count(*) FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname IN (
        'Users can view own avatar',
        'Users can upload their own avatar',
        'Users can update their own avatar',
        'Users can delete their own avatar'
      )
  ) <> 4 THEN
    RAISE EXCEPTION 'All four owner-scoped avatar policies must exist';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND cmd = 'SELECT'
      AND qual ILIKE '%bucket_id%avatars%'
      AND qual NOT ILIKE '%auth.uid%'
  ) THEN
    RAISE EXCEPTION 'A broad avatar SELECT policy still exists';
  END IF;
END
$$;

-- Verify the storage policies reject cross-account reads and path reassignment.
DO $$
DECLARE
  owner_id uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  other_id uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
BEGIN
  INSERT INTO auth.users (id) VALUES (owner_id), (other_id)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO storage.objects (bucket_id, name)
  VALUES ('avatars', owner_id::text || '/private-avatar.png')
  ON CONFLICT DO NOTHING;

  GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO authenticated;
  GRANT USAGE ON SCHEMA storage, auth TO authenticated;
  GRANT EXECUTE ON FUNCTION storage.foldername(text) TO authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
END
$$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM storage.objects
    WHERE bucket_id = 'avatars'
      AND name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/private-avatar.png'
  ) THEN
    RAISE EXCEPTION 'A different account must not read another user avatar';
  END IF;
END
$$;
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
DO $$
BEGIN
  BEGIN
    UPDATE storage.objects
    SET name = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/moved-avatar.png'
    WHERE bucket_id = 'avatars'
      AND name = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/private-avatar.png';
    RAISE EXCEPTION 'Avatar object paths must not be reassigned to another account';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    INSERT INTO storage.objects (bucket_id, name)
    VALUES ('avatars', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc/forged-upload.png');
    RAISE EXCEPTION 'Users must not upload avatar files into another account folder';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;
RESET ROLE;
