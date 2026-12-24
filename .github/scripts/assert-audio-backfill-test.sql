DO $$
DECLARE
  fixture_user uuid := '99999999-9999-4999-8999-999999999999';
  generated_entry_id uuid;
  legacy_entry_id uuid;
  duration_entry_id uuid;
BEGIN
  SELECT id INTO generated_entry_id
  FROM public.journal_entries
  WHERE user_id = fixture_user AND title = 'Generated playback fixture';

  SELECT id INTO legacy_entry_id
  FROM public.journal_entries
  WHERE user_id = fixture_user AND title = 'Legacy recording fixture';

  SELECT id INTO duration_entry_id
  FROM public.journal_entries
  WHERE user_id = fixture_user AND title = 'Duration recording fixture';

  IF generated_entry_id IS NULL OR legacy_entry_id IS NULL OR duration_entry_id IS NULL THEN
    RAISE EXCEPTION 'Audio backfill fixtures were not inserted';
  END IF;

  IF (SELECT entry_type FROM public.journal_entries WHERE id = generated_entry_id) <> 'text' THEN
    RAISE EXCEPTION 'Generated voice playback was incorrectly classified as a recorded audio entry';
  END IF;

  IF (SELECT entry_type FROM public.journal_entries WHERE id = legacy_entry_id) <> 'audio'
    OR (SELECT entry_type FROM public.journal_entries WHERE id = duration_entry_id) <> 'audio' THEN
    RAISE EXCEPTION 'A historical recording was not classified as audio';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.usage_reservations
    WHERE user_id = fixture_user AND usage_kind = 'audio'
      AND created_at = (SELECT created_at FROM public.journal_entries WHERE id = generated_entry_id)
  ) THEN
    RAISE EXCEPTION 'Generated playback incorrectly consumed an audio reservation';
  END IF;

  IF (
    SELECT count(*) FROM public.usage_reservations
    WHERE user_id = fixture_user AND usage_kind = 'audio'
      AND created_at IN (
        (SELECT created_at FROM public.journal_entries WHERE id = legacy_entry_id),
        (SELECT created_at FROM public.journal_entries WHERE id = duration_entry_id)
      )
  ) <> 2 THEN
    RAISE EXCEPTION 'Historical recording reservations were not backfilled correctly';
  END IF;
END
$$;
