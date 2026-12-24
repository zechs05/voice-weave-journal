DO $$
DECLARE
  test_user uuid := 'f1111111-1111-4111-8111-111111111111';
  second_user uuid := 'f2222222-2222-4222-8222-222222222222';
  allowed_result boolean;
  retry_seconds integer;
  blocked boolean := false;
  attempt_no integer;
BEGIN
  INSERT INTO auth.users (id) VALUES (test_user), (second_user)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.profiles (id) VALUES (test_user)
  ON CONFLICT (id) DO NOTHING;

  PERFORM set_config('request.jwt.claim.sub', test_user::text, true);
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);

  FOR attempt_no IN 1..5 LOOP
    SELECT allowed INTO allowed_result
    FROM public.consume_pin_verification_attempt(test_user);
    IF allowed_result IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'PIN attempt % should be permitted', attempt_no;
    END IF;
  END LOOP;

  SELECT allowed, retry_after_seconds
  INTO allowed_result, retry_seconds
  FROM public.consume_pin_verification_attempt(test_user);
  IF allowed_result IS DISTINCT FROM false OR retry_seconds < 1 THEN
    RAISE EXCEPTION 'Sixth PIN attempt should be throttled';
  END IF;

  PERFORM public.reset_pin_verification_attempts(test_user);
  SELECT allowed INTO allowed_result
  FROM public.consume_pin_verification_attempt(test_user);
  IF allowed_result IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Successful verification reset did not clear PIN throttling';
  END IF;

  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  blocked := false;
  BEGIN
    UPDATE public.profiles SET pin_hash = 'client-forged-hash' WHERE id = test_user;
  EXCEPTION WHEN insufficient_privilege THEN
    blocked := true;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'Authenticated client updated pin_hash directly';
  END IF;

  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  UPDATE public.profiles
  SET pin_hash = 'pbkdf2-sha256$310000$00112233445566778899aabbccddeeff$00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'
  WHERE id = test_user;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = test_user AND pin_hash LIKE 'pbkdf2-sha256$%'
  ) THEN
    RAISE EXCEPTION 'Service role could not update the PIN hash';
  END IF;

  IF has_column_privilege('authenticated', 'public.profiles', 'pin_hash', 'SELECT')
    OR has_column_privilege('anon', 'public.profiles', 'pin_hash', 'SELECT') THEN
    RAISE EXCEPTION 'Client roles must not read PIN hashes';
  END IF;

  IF has_function_privilege('authenticated', 'public.consume_pin_verification_attempt(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must not execute the PIN attempt RPC';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.consume_pin_verification_attempt(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Service role must execute the PIN attempt RPC';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.profiles'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Profiles table must have RLS enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'profiles'
      AND policyname = 'Users can update their own profile'
      AND lower(coalesce(qual, '') || ' ' || coalesce(with_check, '')) LIKE '%auth.uid%'
  ) THEN
    RAISE EXCEPTION 'Profile updates must remain owner-scoped';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.journal_entries'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Journal entries must have RLS enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'journal_entries'
      AND policyname = 'Users can view their own entries'
      AND lower(coalesce(qual, '') || ' ' || coalesce(with_check, '')) LIKE '%auth.uid%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'journal_entries'
      AND policyname = 'Users can create their own entries'
      AND lower(coalesce(qual, '') || ' ' || coalesce(with_check, '')) LIKE '%auth.uid%'
  ) THEN
    RAISE EXCEPTION 'Journal entry reads and inserts must be owner-scoped';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.stripe_customer_links'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Stripe customer mapping table must have RLS enabled';
  END IF;

  IF has_table_privilege('authenticated', 'public.stripe_customer_links', 'SELECT')
    OR has_table_privilege('authenticated', 'public.stripe_customer_links', 'INSERT')
    OR has_table_privilege('anon', 'public.stripe_customer_links', 'SELECT') THEN
    RAISE EXCEPTION 'Client roles must not access Stripe customer mappings';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.stripe_customer_links', 'SELECT')
    OR NOT has_table_privilege('service_role', 'public.stripe_customer_links', 'INSERT')
    OR NOT has_table_privilege('service_role', 'public.stripe_customer_links', 'UPDATE') THEN
    RAISE EXCEPTION 'Service role is missing Stripe customer mapping privileges';
  END IF;

  INSERT INTO public.stripe_customer_links (user_id, stripe_customer_id)
  VALUES (test_user, 'cus_test_soul_journal');

  blocked := false;
  BEGIN
    INSERT INTO public.stripe_customer_links (user_id, stripe_customer_id)
    VALUES (second_user, 'cus_test_soul_journal');
  EXCEPTION WHEN unique_violation THEN
    blocked := true;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'A Stripe customer was linked to more than one Supabase account';
  END IF;
END
$$;
