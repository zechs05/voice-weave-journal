-- Preserve the existing audio classification and avoid granting a fresh weekly quota.
UPDATE public.journal_entries
SET entry_type = 'audio'
WHERE audio_url IS NOT NULL AND entry_type = 'text';

INSERT INTO public.usage_reservations
  (user_id, usage_kind, period_start, status, expires_at, committed_at, created_at)
SELECT
  je.user_id,
  'audio',
  date_trunc('week', je.created_at AT TIME ZONE 'UTC')::date,
  'committed',
  je.created_at,
  je.created_at,
  je.created_at
FROM public.journal_entries je
WHERE je.audio_url IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.usage_reservations ur
    WHERE ur.user_id = je.user_id
      AND ur.usage_kind = 'audio'
      AND ur.created_at = je.created_at
  );

-- Coaching previously stored four insight rows per refresh. Rows generated in
-- the same minute are treated as one historical coaching request.
INSERT INTO public.usage_reservations
  (user_id, usage_kind, period_start, status, expires_at, committed_at, created_at)
SELECT
  ci.user_id,
  'coaching',
  date_trunc('month', ci.created_at AT TIME ZONE 'UTC')::date,
  'committed',
  max(ci.created_at),
  max(ci.created_at),
  date_trunc('minute', ci.created_at)
FROM public.coaching_insights ci
GROUP BY ci.user_id, date_trunc('minute', ci.created_at)
ON CONFLICT DO NOTHING;
