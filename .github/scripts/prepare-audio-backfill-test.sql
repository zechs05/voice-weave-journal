-- Fixtures for testing historical audio classification.
INSERT INTO auth.users (id) VALUES ('99999999-9999-4999-8999-999999999999')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.profiles (id) VALUES ('99999999-9999-4999-8999-999999999999')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.journal_entries DISABLE TRIGGER USER;

INSERT INTO public.journal_entries
  (user_id, title, enhanced_text, audio_url, duration_seconds, entry_type,
   created_at, usage_timezone, usage_period_start)
VALUES
  (
    '99999999-9999-4999-8999-999999999999',
    'Generated playback fixture',
    'Text entry with generated playback',
    'voice-cache/generated-playback.mp3',
    NULL,
    'text',
    now() - interval '3 hours',
    'UTC',
    (now() - interval '3 hours')::date
  ),
  (
    '99999999-9999-4999-8999-999999999999',
    'Legacy recording fixture',
    'Historical recorded audio entry',
    '99999999-9999-4999-8999-999999999999/recording.webm',
    NULL,
    'text',
    now() - interval '2 hours',
    'UTC',
    (now() - interval '2 hours')::date
  ),
  (
    '99999999-9999-4999-8999-999999999999',
    'Duration recording fixture',
    'Recorded audio with duration metadata',
    NULL,
    42,
    'text',
    now() - interval '1 hour',
    'UTC',
    (now() - interval '1 hour')::date
  );

ALTER TABLE public.journal_entries ENABLE TRIGGER USER;
