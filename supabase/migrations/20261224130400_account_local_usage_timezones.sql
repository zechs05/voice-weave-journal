-- Apply quota windows in each account's validated IANA time zone.
-- Existing usage and reservations retain their original UTC classification.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC';

ALTER TABLE public.usage_reservations
  ADD COLUMN IF NOT EXISTS timezone_name text NOT NULL DEFAULT 'UTC';

ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS usage_period_start date,
  ADD COLUMN IF NOT EXISTS usage_timezone text;

-- Preserve the original UTC quota classification for existing journal entries.
UPDATE public.journal_entries
SET usage_timezone = 'UTC',
    usage_period_start = (created_at AT TIME ZONE 'UTC')::date
WHERE usage_period_start IS NULL OR usage_timezone IS NULL;

ALTER TABLE public.journal_entries
  ALTER COLUMN usage_period_start SET NOT NULL,
  ALTER COLUMN usage_timezone SET NOT NULL;

CREATE INDEX IF NOT EXISTS journal_entries_user_usage_period_idx
  ON public.journal_entries (user_id, entry_type, usage_timezone, usage_period_start);

-- Prevent profile updates from bypassing the validated time-zone RPC.
CREATE OR REPLACE FUNCTION public.guard_profile_timezone_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.timezone IS DISTINCT FROM OLD.timezone
    AND current_setting('app.account_timezone_update', true) IS DISTINCT FROM OLD.id::text THEN
    RAISE EXCEPTION 'Use the validated account time-zone operation'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_timezone_update_trigger ON public.profiles;
CREATE TRIGGER guard_profile_timezone_update_trigger
  BEFORE UPDATE OF timezone ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_timezone_update();

-- The browser supplies an IANA name, but the database validates it against
-- PostgreSQL's installed time-zone database before storing it.
CREATE OR REPLACE FUNCTION public.set_account_timezone(p_timezone text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_timezone text := btrim(coalesce(p_timezone, ''));
  v_current_timezone text;
  v_today date;
  v_week date;
  v_month date;
  v_has_active_usage boolean;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF length(v_timezone) > 100
    OR (v_timezone <> 'UTC' AND position('/' IN v_timezone) = 0)
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = v_timezone
    ) THEN
    RAISE EXCEPTION 'Invalid time zone' USING ERRCODE = '22023';
  END IF;

  -- Serialize time-zone changes against every quota operation.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':text', 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':audio', 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':coaching', 0));

  SELECT timezone INTO v_current_timezone
  FROM public.profiles WHERE id = v_user FOR UPDATE;

  IF v_current_timezone IS NULL THEN
    RAISE EXCEPTION 'Profile not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_current_timezone <> v_timezone THEN
    -- Do not let a time-zone change reset a quota already consumed in any
    -- active period. The account can switch after its active periods clear.
    v_today := (now() AT TIME ZONE v_current_timezone)::date;
    v_week := date_trunc('week', now() AT TIME ZONE v_current_timezone)::date;
    v_month := date_trunc('month', now() AT TIME ZONE v_current_timezone)::date;

    SELECT
      EXISTS (
        SELECT 1 FROM public.journal_entries
        WHERE user_id = v_user AND entry_type = 'text'
          AND usage_timezone = v_current_timezone
          AND usage_period_start = v_today
      )
      OR EXISTS (
        SELECT 1 FROM public.usage_reservations
        WHERE user_id = v_user AND usage_kind = 'audio'
          AND timezone_name = v_current_timezone AND period_start = v_week
          AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()))
      )
      OR EXISTS (
        SELECT 1 FROM public.usage_reservations
        WHERE user_id = v_user AND usage_kind = 'coaching'
          AND timezone_name = v_current_timezone AND period_start = v_month
          AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()))
      )
    INTO v_has_active_usage;

    IF v_has_active_usage THEN
      RAISE EXCEPTION 'Time zone changes are available after your active usage periods reset'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  PERFORM set_config('app.account_timezone_update', v_user::text, true);
  UPDATE public.profiles
  SET timezone = v_timezone
  WHERE id = v_user;
  PERFORM set_config('app.account_timezone_update', '', true);

  RETURN v_timezone;
END;
$$;

REVOKE ALL ON FUNCTION public.set_account_timezone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_account_timezone(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.reserve_usage(p_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_timezone text;
  v_period date;
  v_limit integer;
  v_used integer;
  v_is_premium boolean;
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_kind NOT IN ('audio', 'coaching') THEN
    RAISE EXCEPTION 'Unsupported usage kind' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_kind, 0));

  SELECT timezone INTO v_timezone FROM public.profiles WHERE id = v_user;
  IF v_timezone IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = v_timezone
  ) THEN
    v_timezone := 'UTC';
  END IF;

  v_period := CASE p_kind
    WHEN 'audio' THEN date_trunc('week', now() AT TIME ZONE v_timezone)::date
    ELSE date_trunc('month', now() AT TIME ZONE v_timezone)::date
  END;
  v_limit := CASE p_kind WHEN 'audio' THEN 1 ELSE 10 END;

  UPDATE public.usage_reservations
    SET status = 'released'
    WHERE user_id = v_user AND usage_kind = p_kind
      AND status = 'reserved' AND expires_at <= now();

  SELECT EXISTS (
    SELECT 1 FROM public.subscriptions
    WHERE user_id = v_user AND status = 'active'
  ) INTO v_is_premium;

  IF NOT v_is_premium THEN
    SELECT count(*) INTO v_used
    FROM public.usage_reservations
    WHERE user_id = v_user AND usage_kind = p_kind
      AND period_start = v_period AND timezone_name = v_timezone
      AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()));

    IF v_used >= v_limit THEN
      RETURN jsonb_build_object('allowed', false, 'limit', v_limit, 'used', v_used);
    END IF;
  END IF;

  INSERT INTO public.usage_reservations (user_id, usage_kind, period_start, timezone_name)
  VALUES (v_user, p_kind, v_period, v_timezone)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'allowed', true,
    'reservation_id', v_id,
    'premium', v_is_premium,
    'period_start', v_period,
    'timezone', v_timezone
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_usage_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_timezone text;
  v_today date;
  v_week date;
  v_month date;
  v_text integer;
  v_audio integer;
  v_coaching integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT timezone INTO v_timezone FROM public.profiles WHERE id = v_user;
  IF v_timezone IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = v_timezone
  ) THEN
    v_timezone := 'UTC';
  END IF;

  v_today := (now() AT TIME ZONE v_timezone)::date;
  v_week := date_trunc('week', now() AT TIME ZONE v_timezone)::date;
  v_month := date_trunc('month', now() AT TIME ZONE v_timezone)::date;

  SELECT count(*) INTO v_text
  FROM public.journal_entries
  WHERE user_id = v_user AND entry_type = 'text'
    AND usage_timezone = v_timezone AND usage_period_start = v_today;

  SELECT count(*) INTO v_audio
  FROM public.usage_reservations
  WHERE user_id = v_user AND usage_kind = 'audio'
    AND period_start = v_week AND timezone_name = v_timezone
    AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()));

  SELECT count(*) INTO v_coaching
  FROM public.usage_reservations
  WHERE user_id = v_user AND usage_kind = 'coaching'
    AND period_start = v_month AND timezone_name = v_timezone
    AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()));

  RETURN jsonb_build_object(
    'textEntriesToday', v_text,
    'audioEntriesThisWeek', v_audio,
    'coachingCallsThisMonth', v_coaching,
    'timezone', v_timezone
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_journal_entry_usage()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_timezone text;
  v_period date;
  v_count integer;
  v_reservation public.usage_reservations%ROWTYPE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.entry_type IS DISTINCT FROM OLD.entry_type
      OR NEW.usage_reservation_id IS DISTINCT FROM OLD.usage_reservation_id
      OR NEW.usage_period_start IS DISTINCT FROM OLD.usage_period_start
      OR NEW.usage_timezone IS DISTINCT FROM OLD.usage_timezone THEN
      RAISE EXCEPTION 'Journal usage classification is immutable' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  NEW.created_at := now();

  IF NEW.entry_type = 'text' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':text', 0));
  ELSIF NEW.entry_type = 'audio' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':audio', 0));
  ELSE
    RAISE EXCEPTION 'Invalid journal entry type' USING ERRCODE = '22023';
  END IF;

  SELECT timezone INTO v_timezone FROM public.profiles WHERE id = NEW.user_id;
  IF v_timezone IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = v_timezone
  ) THEN
    v_timezone := 'UTC';
  END IF;

  v_period := (now() AT TIME ZONE v_timezone)::date;
  NEW.usage_timezone := v_timezone;
  NEW.usage_period_start := v_period;

  IF NEW.entry_type = 'text' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.subscriptions
      WHERE user_id = NEW.user_id AND status = 'active'
    ) THEN
      SELECT count(*) INTO v_count
      FROM public.journal_entries
      WHERE user_id = NEW.user_id AND entry_type = 'text'
        AND usage_timezone = v_timezone AND usage_period_start = v_period;
      IF v_count >= 2 THEN
        RAISE EXCEPTION 'Free plan text entry limit reached' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  ELSIF NEW.entry_type = 'audio' THEN
    IF NEW.usage_reservation_id IS NULL THEN
      RAISE EXCEPTION 'Audio entry reservation required' USING ERRCODE = 'P0001';
    END IF;
    SELECT * INTO v_reservation
      FROM public.usage_reservations
      WHERE id = NEW.usage_reservation_id AND user_id = NEW.user_id
        AND usage_kind = 'audio' AND status = 'reserved' AND expires_at > now()
      FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Audio entry reservation is invalid or expired' USING ERRCODE = 'P0001';
    END IF;
    -- Keep the journal entry attached to the exact quota period reserved
    -- before transcription, even if the account time zone changes meanwhile.
    NEW.usage_timezone := v_reservation.timezone_name;
    NEW.usage_period_start := v_reservation.period_start;
    UPDATE public.usage_reservations
      SET status = 'committed', committed_at = now()
      WHERE id = v_reservation.id;
  ELSE
    RAISE EXCEPTION 'Invalid journal entry type' USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$$;
