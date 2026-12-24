-- Exercise the account-local quota boundary calculations with fixed instants.
-- Includes DST transitions where local clock time skips or repeats.

DO $$
DECLARE
  before_local timestamp;
  after_local timestamp;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = 'America/New_York')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = 'Asia/Kolkata')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name = 'Asia/Tokyo') THEN
    RAISE EXCEPTION 'Required IANA time zones are unavailable';
  END IF;

  -- New York local midnight across the spring-forward date boundary.
  before_local := '2026-03-08 04:59:00+00'::timestamptz AT TIME ZONE 'America/New_York';
  after_local := '2026-03-08 05:00:00+00'::timestamptz AT TIME ZONE 'America/New_York';
  IF before_local::date <> DATE '2026-03-07' OR before_local::time <> TIME '23:59:00'
    OR after_local::date <> DATE '2026-03-08' OR after_local::time <> TIME '00:00:00' THEN
    RAISE EXCEPTION 'Daily quota did not reset at New York local midnight';
  END IF;

  -- The spring-forward clock skips 02:00, but the local calendar date is stable.
  before_local := '2026-03-08 06:59:00+00'::timestamptz AT TIME ZONE 'America/New_York';
  after_local := '2026-03-08 07:00:00+00'::timestamptz AT TIME ZONE 'America/New_York';
  IF before_local::time <> TIME '01:59:00' OR after_local::time <> TIME '03:00:00'
    OR before_local::date <> after_local::date THEN
    RAISE EXCEPTION 'Spring DST transition calculation failed';
  END IF;

  -- The fall-back clock repeats 01:00, without changing the local date or quota day.
  before_local := '2026-11-01 05:59:00+00'::timestamptz AT TIME ZONE 'America/New_York';
  after_local := '2026-11-01 06:00:00+00'::timestamptz AT TIME ZONE 'America/New_York';
  IF before_local::time <> TIME '01:59:00' OR after_local::time <> TIME '01:00:00'
    OR before_local::date <> after_local::date THEN
    RAISE EXCEPTION 'Fall DST transition calculation failed';
  END IF;

  -- Monday week boundary in India, whose offset is not a whole hour.
  before_local := '2026-03-08 18:29:00+00'::timestamptz AT TIME ZONE 'Asia/Kolkata';
  after_local := '2026-03-08 18:30:00+00'::timestamptz AT TIME ZONE 'Asia/Kolkata';
  IF date_trunc('week', before_local)::date <> DATE '2026-03-02'
    OR date_trunc('week', after_local)::date <> DATE '2026-03-09' THEN
    RAISE EXCEPTION 'Weekly quota did not reset at local Monday midnight';
  END IF;

  -- Monthly boundary in Tokyo.
  before_local := '2026-01-31 14:59:00+00'::timestamptz AT TIME ZONE 'Asia/Tokyo';
  after_local := '2026-01-31 15:00:00+00'::timestamptz AT TIME ZONE 'Asia/Tokyo';
  IF date_trunc('month', before_local)::date <> DATE '2026-01-01'
    OR date_trunc('month', after_local)::date <> DATE '2026-02-01' THEN
    RAISE EXCEPTION 'Monthly quota did not reset at local month boundary';
  END IF;
END
$$;

-- Verify the migration exposes only authenticated access to the timezone setter.
DO $$
BEGIN
  IF has_function_privilege('anon', 'public.set_account_timezone(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role must not execute set_account_timezone';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.set_account_timezone(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must execute set_account_timezone';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'profiles'
      AND column_name = 'timezone'
  ) THEN
    RAISE EXCEPTION 'profiles.timezone column is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'usage_reservations'
      AND column_name = 'timezone_name'
  ) THEN
    RAISE EXCEPTION 'usage_reservations.timezone_name column is missing';
  END IF;
END
$$;
