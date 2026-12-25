#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the isolated test database}"

psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/prepare-test-db.sql

mapfile -t migrations < <(find supabase/migrations -maxdepth 1 -type f -name '*.sql' -print | sort)
if (( ${#migrations[@]} == 0 )); then
  echo "No migration files found." >&2
  exit 1
fi

echo "Applying ${#migrations[@]} migrations to the isolated PostgreSQL database."
for migration in "${migrations[@]}"; do
  echo "::group::Applying $migration"
  psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file "$migration"
  echo "::endgroup::"
done

psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/assert-migration-state.sql
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/assert-avatar-storage.sql
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/assert-pin-security.sql
bash .github/scripts/test-concurrent-pin-attempts.sh
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/assert-profile-security.sql
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/assert-journal-media-storage.sql
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/assert-timezone-quotas.sql
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/prepare-audio-backfill-test.sql
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --command "ALTER TABLE public.journal_entries DISABLE TRIGGER enforce_journal_entry_usage_update_trigger"
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file supabase/migrations/20261224130200_backfill_existing_usage_history.sql
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --command "ALTER TABLE public.journal_entries ENABLE TRIGGER enforce_journal_entry_usage_update_trigger"
psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --file .github/scripts/assert-audio-backfill-test.sql
bash .github/scripts/test-concurrent-usage-reservations.sh

echo "PASS: all ${#migrations[@]} migration files applied and schema, timezone, historical backfill, and concurrency assertions passed."
