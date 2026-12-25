-- Harden PIN storage and verification.
CREATE TABLE IF NOT EXISTS public.pin_verification_attempts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.pin_verification_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pin_verification_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pin_verification_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.consume_pin_verification_attempt(p_user_id uuid)
RETURNS TABLE(allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_attempts smallint;
  current_window timestamptz;
  current_lock timestamptz;
  now_at timestamptz := clock_timestamp();
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.pin_verification_attempts (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT attempts, window_started_at, locked_until
  INTO current_attempts, current_window, current_lock
  FROM public.pin_verification_attempts
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF current_lock IS NOT NULL AND current_lock > now_at THEN
    RETURN QUERY SELECT false, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (current_lock - now_at)))::integer);
    RETURN;
  END IF;

  IF current_window <= now_at - interval '5 minutes' THEN
    current_attempts := 0;
    current_window := now_at;
    current_lock := NULL;
  END IF;

  IF current_attempts >= 5 THEN
    current_lock := current_window + interval '5 minutes';
    UPDATE public.pin_verification_attempts
    SET attempts = current_attempts, window_started_at = current_window,
        locked_until = current_lock, updated_at = now_at
    WHERE user_id = p_user_id;
    RETURN QUERY SELECT false, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (current_lock - now_at)))::integer);
    RETURN;
  END IF;

  UPDATE public.pin_verification_attempts
  SET attempts = current_attempts + 1, window_started_at = current_window,
      locked_until = current_lock, updated_at = now_at
  WHERE user_id = p_user_id;

  RETURN QUERY SELECT true, 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_pin_verification_attempts(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required' USING ERRCODE = '42501';
  END IF;

  UPDATE public.pin_verification_attempts
  SET attempts = 0, window_started_at = clock_timestamp(),
      locked_until = NULL, updated_at = clock_timestamp()
  WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_pin_verification_attempt(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reset_pin_verification_attempts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_pin_verification_attempt(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.reset_pin_verification_attempts(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.prevent_direct_pin_hash_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.pin_hash IS DISTINCT FROM OLD.pin_hash AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'PIN changes must use the secure PIN endpoint' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_pin_hash ON public.profiles;
CREATE TRIGGER protect_profile_pin_hash
BEFORE UPDATE OF pin_hash ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_direct_pin_hash_update();

REVOKE ALL ON FUNCTION public.prevent_direct_pin_hash_update() FROM PUBLIC, anon, authenticated;

-- Stable server-only ownership mapping between Supabase users and Stripe customers.
CREATE TABLE IF NOT EXISTS public.stripe_customer_links (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stripe_customer_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stripe_customer_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.stripe_customer_links TO service_role;
