-- Preserve the existing audio classification and avoid granting a fresh weekly quota.
UPDATE public.journal_entries
SET entry_type = 'audio'
WHERE entry_type = 'text'
  AND (
    COALESCE(duration_seconds, 0) > 0
    OR (
      NULLIF(btrim(audio_url), '') IS NOT NULL
      AND audio_url !~ '(^|/)voice-cache/'
    )
  );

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
WHERE (
    COALESCE(je.duration_seconds, 0) > 0
    OR (
      NULLIF(btrim(je.audio_url), '') IS NOT NULL
      AND je.audio_url !~ '(^|/)voice-cache/'
    )
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.usage_reservations ur
    WHERE ur.user_id = je.user_id
      AND ur.usage_kind = 'audio'
      AND ur.created_at = je.created_at
  );

-- Coaching previously stored four insight rows per refresh. Rows generated in
-- the same minute are treated as one historical coaching request.
WITH grouped_refreshes AS (
  SELECT
    ci.user_id,
    date_trunc('minute', ci.created_at) AS refresh_minute,
    max(ci.created_at) AS latest_created_at
  FROM public.coaching_insights ci
  GROUP BY ci.user_id, date_trunc('minute', ci.created_at)
)
INSERT INTO public.usage_reservations
  (user_id, usage_kind, period_start, status, expires_at, committed_at, created_at)
SELECT
  gr.user_id,
  'coaching',
  date_trunc('month', gr.refresh_minute AT TIME ZONE 'UTC')::date,
  'committed',
  gr.latest_created_at,
  gr.latest_created_at,
  gr.refresh_minute
FROM grouped_refreshes gr
WHERE NOT EXISTS (
  SELECT 1
  FROM public.usage_reservations ur
  WHERE ur.user_id = gr.user_id
    AND ur.usage_kind = 'coaching'
    AND ur.created_at = gr.refresh_minute
);
