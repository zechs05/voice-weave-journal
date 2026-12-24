DO $$
DECLARE
  test_user uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  gate record;
  attempt integer;
BEGIN
  INSERT INTO auth.users (id) VALUES (test_user)
  ON CONFLICT (id) DO NOTHING;

  SELECT * INTO gate FROM public.check_pin_verification_allowed(test_user);
  IF NOT gate.allowed THEN
    RAISE EXCEPTION 'A new PIN account must be allowed to verify';
  END IF;

  FOR attempt IN 1..4 LOOP
    PERFORM public.record_pin_verification_failure(test_user);
  END LOOP;

  SELECT * INTO gate FROM public.check_pin_verification_allowed(test_user);
  IF NOT gate.allowed THEN
    RAISE EXCEPTION 'PIN attempts must not be blocked before the fifth failure';
  END IF;

  PERFORM public.record_pin_verification_failure(test_user);
  SELECT * INTO gate FROM public.check_pin_verification_allowed(test_user);
  IF gate.allowed OR gate.retry_after_seconds < 1 THEN
    RAISE EXCEPTION 'The fifth failed PIN attempt must trigger a short cooldown';
  END IF;

  PERFORM public.reset_pin_verification_attempts(test_user);
  SELECT * INTO gate FROM public.check_pin_verification_allowed(test_user);
  IF NOT gate.allowed THEN
    RAISE EXCEPTION 'A successful verification reset must clear the cooldown';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'pin_verification_attempts'
      AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'PIN attempt ledger must have RLS enabled';
  END IF;

  IF has_table_privilege('authenticated', 'public.pin_verification_attempts', 'SELECT')
     OR has_table_privilege('anon', 'public.pin_verification_attempts', 'SELECT') THEN
    RAISE EXCEPTION 'PIN attempt ledger must not be readable by client roles';
  END IF;

  IF has_function_privilege('authenticated', 'public.check_pin_verification_allowed(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.check_pin_verification_allowed(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'PIN rate-limit functions must not be executable by client roles';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'protect_profile_pin_hash_update'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Direct profile PIN hash updates must be protected';
  END IF;
END
$$;
