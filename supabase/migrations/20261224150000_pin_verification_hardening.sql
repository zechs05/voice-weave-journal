-- Protect PIN verification from online guessing and weak legacy hashes.
CREATE TABLE IF NOT EXISTS public.pin_verification_attempts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  next_allowed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.pin_verification_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pin_verification_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pin_verification_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.check_pin_verification_allowed(p_user_id uuid)
RETURNS TABLE(allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  attempt_row public.pin_verification_attempts%ROWTYPE;
BEGIN
  INSERT INTO public.pin_verification_attempts (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO attempt_row
  FROM public.pin_verification_attempts
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF attempt_row.window_started_at < now() - interval '10 minutes' THEN
    UPDATE public.pin_verification_attempts
    SET window_started_at = now(),
        failed_attempts = 0,
        next_allowed_at = now(),
        updated_at = now()
    WHERE user_id = p_user_id;
    RETURN QUERY SELECT true, 0;
    RETURN;
  END IF;

  IF attempt_row.next_allowed_at > now() THEN
    RETURN QUERY
      SELECT false, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (attempt_row.next_allowed_at - now())))::integer);
    RETURN;
  END IF;

  RETURN QUERY SELECT true, 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_pin_verification_failure(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  attempt_row public.pin_verification_attempts%ROWTYPE;
  next_count integer;
  delay_seconds integer;
BEGIN
  INSERT INTO public.pin_verification_attempts (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO attempt_row
  FROM public.pin_verification_attempts
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF attempt_row.window_started_at < now() - interval '10 minutes' THEN
    attempt_row.failed_attempts := 0;
  END IF;

  next_count := attempt_row.failed_attempts + 1;
  delay_seconds := CASE
    WHEN next_count < 5 THEN 0
    ELSE LEAST(30, power(2, LEAST(next_count - 4, 5))::integer)
  END;

  UPDATE public.pin_verification_attempts
  SET window_started_at = CASE
        WHEN attempt_row.window_started_at < now() - interval '10 minutes' THEN now()
        ELSE attempt_row.window_started_at
      END,
      failed_attempts = next_count,
      next_allowed_at = now() + make_interval(secs => delay_seconds),
      updated_at = now()
  WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_pin_verification_attempts(p_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.pin_verification_attempts WHERE user_id = p_user_id;
$$;

REVOKE ALL ON FUNCTION public.check_pin_verification_allowed(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_pin_verification_failure(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reset_pin_verification_attempts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_pin_verification_allowed(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_pin_verification_failure(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.reset_pin_verification_attempts(uuid) TO service_role;

-- PIN hashes are only writable by trusted server-side service-role requests.
CREATE OR REPLACE FUNCTION public.prevent_client_pin_hash_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  request_role text := current_setting('request.jwt.claim.role', true);
BEGIN
  IF NEW.pin_hash IS DISTINCT FROM OLD.pin_hash
     AND COALESCE(request_role, '') <> 'service_role'
     AND current_user <> 'postgres' THEN
    RAISE EXCEPTION 'PIN changes must use the authenticated PIN service'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_pin_hash_update ON public.profiles;
CREATE TRIGGER protect_profile_pin_hash_update
BEFORE UPDATE OF pin_hash ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.prevent_client_pin_hash_change();

REVOKE ALL ON FUNCTION public.prevent_client_pin_hash_change() FROM PUBLIC, anon, authenticated;
