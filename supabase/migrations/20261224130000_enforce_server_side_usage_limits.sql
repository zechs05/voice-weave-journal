-- Authoritative Free-tier usage ledger. All quota windows use UTC.
CREATE TABLE IF NOT EXISTS public.usage_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_kind text NOT NULL CHECK (usage_kind IN ('audio', 'coaching')),
  period_start date NOT NULL,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'committed', 'released')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 minutes'),
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz
);

CREATE INDEX IF NOT EXISTS usage_reservations_user_period_idx
  ON public.usage_reservations (user_id, usage_kind, period_start, status);

ALTER TABLE public.usage_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.usage_reservations FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.usage_reservations TO service_role;

ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS entry_type text NOT NULL DEFAULT 'text'
    CHECK (entry_type IN ('text', 'audio')),
  ADD COLUMN IF NOT EXISTS usage_reservation_id uuid
    REFERENCES public.usage_reservations(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.reserve_usage(p_kind text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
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

  v_period := CASE p_kind
    WHEN 'audio' THEN date_trunc('week', timezone('UTC', now()))::date
    ELSE date_trunc('month', timezone('UTC', now()))::date
  END;
  v_limit := CASE p_kind WHEN 'audio' THEN 1 ELSE 10 END;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text || ':' || p_kind, 0));

  UPDATE public.usage_reservations
    SET status = 'released'
    WHERE user_id = v_user AND usage_kind = p_kind
      AND status = 'reserved' AND expires_at <= now();

  SELECT EXISTS (
    SELECT 1 FROM public.subscriptions
    WHERE user_id = v_user AND status = 'active'
  ) INTO v_is_premium;

  IF NOT v_is_premium THEN
    IF p_kind = 'audio' THEN
      SELECT count(*) INTO v_used
      FROM public.usage_reservations
      WHERE user_id = v_user AND usage_kind = p_kind
        AND period_start = v_period
        AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()));
    ELSE
      SELECT count(*) INTO v_used
      FROM public.usage_reservations
      WHERE user_id = v_user AND usage_kind = p_kind
        AND period_start = v_period
        AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()));
    END IF;

    IF v_used >= v_limit THEN
      RETURN jsonb_build_object('allowed', false, 'limit', v_limit, 'used', v_used);
    END IF;
  END IF;

  INSERT INTO public.usage_reservations (user_id, usage_kind, period_start)
  VALUES (v_user, p_kind, v_period)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('allowed', true, 'reservation_id', v_id, 'premium', v_is_premium);
END;
$$;

CREATE OR REPLACE FUNCTION public.finalize_usage_reservation(p_reservation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  UPDATE public.usage_reservations
    SET status = 'committed', committed_at = now()
    WHERE id = p_reservation_id AND user_id = v_user
      AND status = 'reserved' AND expires_at > now();
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_usage_reservation(p_reservation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  UPDATE public.usage_reservations SET status = 'released'
    WHERE id = p_reservation_id AND user_id = v_user AND status = 'reserved';
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_usage(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.finalize_usage_reservation(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_usage_reservation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_usage(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_usage_reservation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_usage_reservation(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_journal_entry_usage()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_period date;
  v_count integer;
  v_reservation public.usage_reservations%ROWTYPE;
BEGIN
  IF NEW.entry_type = 'text' THEN
    v_period := date_trunc('day', timezone('UTC', now()))::date;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':text', 0));

    IF NOT EXISTS (
      SELECT 1 FROM public.subscriptions
      WHERE user_id = NEW.user_id AND status = 'active'
    ) THEN
      SELECT count(*) INTO v_count
      FROM public.journal_entries
      WHERE user_id = NEW.user_id AND entry_type = 'text'
        AND created_at >= (v_period::timestamp AT TIME ZONE 'UTC');
      IF v_count >= 2 THEN
        RAISE EXCEPTION 'Free plan text entry limit reached' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  ELSIF NEW.entry_type = 'audio' THEN
    IF NEW.usage_reservation_id IS NULL THEN
      RAISE EXCEPTION 'Audio entry reservation required' USING ERRCODE = 'P0001';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':audio', 0));
    SELECT * INTO v_reservation
      FROM public.usage_reservations
      WHERE id = NEW.usage_reservation_id AND user_id = NEW.user_id
        AND usage_kind = 'audio' AND status = 'reserved' AND expires_at > now()
      FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Audio entry reservation is invalid or expired' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.usage_reservations
      SET status = 'committed', committed_at = now()
      WHERE id = v_reservation.id;
  ELSE
    RAISE EXCEPTION 'Invalid journal entry type' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_journal_entry_usage_trigger ON public.journal_entries;
CREATE TRIGGER enforce_journal_entry_usage_trigger
  BEFORE INSERT ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_journal_entry_usage();
