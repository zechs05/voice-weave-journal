DO $$
DECLARE
  owner_id uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  other_id uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  policy_check text;
BEGIN
  INSERT INTO auth.users (id) VALUES (owner_id), (other_id)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id, display_name)
  VALUES (owner_id, 'Owner'), (other_id, 'Other')
  ON CONFLICT (id) DO NOTHING;

  SELECT lower(coalesce(qual, '') || ' ' || coalesce(with_check, ''))
  INTO policy_check
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'profiles'
    AND policyname = 'Users can update their own profile';

  IF policy_check IS NULL
    OR policy_check NOT LIKE '%auth.uid%'
    OR policy_check NOT LIKE '%id%' THEN
    RAISE EXCEPTION 'Profile update policy must enforce row ownership in USING and WITH CHECK';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'protect_profile_sensitive_fields'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Protected profile fields trigger must exist';
  END IF;

  GRANT SELECT, UPDATE ON public.profiles TO authenticated;
  GRANT USAGE ON SCHEMA public, auth TO authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
END
$$;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', false);
SELECT set_config('request.jwt.claim.role', 'authenticated', false);
DO $$
DECLARE
  owner_id uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  other_id uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
BEGIN
  UPDATE public.profiles SET display_name = 'Owner Updated' WHERE id = owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Users must be able to update their own profile'; END IF;

  UPDATE public.profiles SET display_name = 'Cross Account Write' WHERE id = other_id;
  IF FOUND THEN RAISE EXCEPTION 'Users must not update another profile'; END IF;

  BEGIN
    UPDATE public.profiles SET pin_hash = 'forbidden' WHERE id = owner_id;
    RAISE EXCEPTION 'Direct PIN hash updates must be rejected';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.profiles SET voice_clone_id = 'forbidden' WHERE id = owner_id;
    RAISE EXCEPTION 'Direct voice clone identifier updates must be rejected';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  BEGIN
    UPDATE public.profiles SET id = other_id WHERE id = owner_id;
    RAISE EXCEPTION 'Profile identity reassignment must be rejected';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT display_name FROM public.profiles WHERE id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') <> 'Owner Updated' THEN
    RAISE EXCEPTION 'Own profile update did not persist';
  END IF;
  IF (SELECT display_name FROM public.profiles WHERE id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') <> 'Other' THEN
    RAISE EXCEPTION 'Cross-account profile was modified';
  END IF;
END
$$;
