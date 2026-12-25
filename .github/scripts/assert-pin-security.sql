DO $$
DECLARE
  test_user uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  gate record;
  attempt integer;
BEGIN
  INSERT INTO auth.users (id) VALUES (test_user)
  ON CONFLICT (id) DO NOTHING;

  FOR attempt IN 1..4 LOOP
    SELECT * INTO gate FROM public.check_pin_verification_allowed(test_user);
    IF NOT gate.allowed THEN
      RAISE EXCEPTION 'The first four PIN attempts must be admitted';
    END IF;
  END LOOP;

  SELECT * INTO gate FROM public.check_pin_verification_allowed(test_user);
  IF gate.allowed OR gate.retry_after_seconds < 1 THEN
    RAISE EXCEPTION 'The fifth concurrent-safe PIN attempt must trigger a short cooldown';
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


DO $$
DECLARE
  owner_id uuid := '12121212-1212-4121-8121-121212121212';
  other_id uuid := '34343434-3434-4434-8434-343434343434';
  blocked boolean := false;
BEGIN
  INSERT INTO auth.users (id) VALUES (owner_id), (other_id)
  ON CONFLICT (id) DO NOTHING;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class
    WHERE oid = 'public.stripe_customer_links'::regclass
      AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Stripe customer mapping table must have RLS enabled';
  END IF;

  IF has_table_privilege('authenticated', 'public.stripe_customer_links', 'SELECT')
    OR has_table_privilege('authenticated', 'public.stripe_customer_links', 'INSERT')
    OR has_table_privilege('authenticated', 'public.stripe_customer_links', 'UPDATE')
    OR has_table_privilege('anon', 'public.stripe_customer_links', 'SELECT') THEN
    RAISE EXCEPTION 'Client roles must not access Stripe customer mappings';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.stripe_customer_links', 'SELECT')
    OR NOT has_table_privilege('service_role', 'public.stripe_customer_links', 'INSERT')
    OR NOT has_table_privilege('service_role', 'public.stripe_customer_links', 'UPDATE') THEN
    RAISE EXCEPTION 'Service role is missing Stripe customer mapping privileges';
  END IF;

  INSERT INTO public.stripe_customer_links (user_id, stripe_customer_id)
  VALUES (owner_id, 'cus_test_soul_journal');

  BEGIN
    INSERT INTO public.stripe_customer_links (user_id, stripe_customer_id)
    VALUES (other_id, 'cus_test_soul_journal');
  EXCEPTION WHEN unique_violation THEN
    blocked := true;
  END;
  IF NOT blocked THEN
    RAISE EXCEPTION 'A Stripe customer must not map to multiple Supabase accounts';
  END IF;
END
$$;
