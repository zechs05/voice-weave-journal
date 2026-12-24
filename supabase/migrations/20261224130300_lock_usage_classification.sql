-- Do not let clients backdate inserts to bypass daily quotas or reclassify
-- existing entries after the insert-time usage check.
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
  IF TG_OP = 'UPDATE' THEN
    IF NEW.entry_type IS DISTINCT FROM OLD.entry_type
      OR NEW.usage_reservation_id IS DISTINCT FROM OLD.usage_reservation_id THEN
      RAISE EXCEPTION 'Journal usage classification is immutable' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  NEW.created_at := now();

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

DROP TRIGGER IF EXISTS enforce_journal_entry_usage_update_trigger ON public.journal_entries;
CREATE TRIGGER enforce_journal_entry_usage_update_trigger
  BEFORE UPDATE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION public.enforce_journal_entry_usage();
