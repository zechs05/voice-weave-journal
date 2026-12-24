CREATE OR REPLACE FUNCTION public.get_usage_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_today timestamptz := date_trunc('day', timezone('UTC', now())) AT TIME ZONE 'UTC';
  v_week timestamptz := date_trunc('week', timezone('UTC', now())) AT TIME ZONE 'UTC';
  v_month date := date_trunc('month', timezone('UTC', now()))::date;
  v_text integer;
  v_audio integer;
  v_coaching integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  SELECT count(*) INTO v_text
  FROM public.journal_entries
  WHERE user_id = v_user AND entry_type = 'text' AND created_at >= v_today;

  SELECT count(*) INTO v_audio
  FROM public.usage_reservations
  WHERE user_id = v_user AND usage_kind = 'audio' AND period_start = v_week::date
    AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()));

  SELECT count(*) INTO v_coaching
  FROM public.usage_reservations
  WHERE user_id = v_user AND usage_kind = 'coaching' AND period_start = v_month
    AND (status = 'committed' OR (status = 'reserved' AND expires_at > now()));

  RETURN jsonb_build_object(
    'textEntriesToday', v_text,
    'audioEntriesThisWeek', v_audio,
    'coachingCallsThisMonth', v_coaching
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_usage_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_usage_summary() TO authenticated;
