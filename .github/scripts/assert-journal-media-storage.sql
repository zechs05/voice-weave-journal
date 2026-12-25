DO $$
DECLARE
  policy_name text;
  policy_expression text;
  required_policies text[] := ARRAY[
    'Users can view their own audio',
    'Users can upload their own audio',
    'Users can delete their own audio',
    'Users can view their own photos',
    'Users can upload their own photos',
    'Users can delete their own photos'
  ];
BEGIN
  IF EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id IN ('journal-audio', 'journal-photos')
      AND public = true
  ) THEN
    RAISE EXCEPTION 'Journal media buckets must remain private';
  END IF;

  FOREACH policy_name IN ARRAY required_policies LOOP
    SELECT lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
      INTO policy_expression
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = policy_name;

    IF policy_expression IS NULL
      OR policy_expression NOT LIKE '%auth.uid%'
      OR policy_expression NOT LIKE '%foldername%'
      OR (policy_name LIKE '%audio' AND policy_expression NOT LIKE '%journal-audio%')
      OR (policy_name LIKE '%photos' AND policy_expression NOT LIKE '%journal-photos%') THEN
      RAISE EXCEPTION 'Journal media storage policy does not enforce owner folder: %', policy_name;
    END IF;
  END LOOP;
END
$$;
