#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the isolated test database}"

test_user="ffffffff-ffff-4fff-8fff-ffffffffffff"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --quiet <<SQL
INSERT INTO auth.users (id) VALUES ('$test_user')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.profiles (id) VALUES ('$test_user')
ON CONFLICT (id) DO NOTHING;
SQL

PGOPTIONS="-c request.jwt.claim.sub=$test_user" \
  psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --quiet --tuples-only --no-align \
  --command "SELECT public.set_account_timezone('Africa/Bujumbura')" >/dev/null

reserve_once() {
  PGOPTIONS="-c request.jwt.claim.sub=$test_user" \
    psql "$DATABASE_URL" --set ON_ERROR_STOP=1 --quiet --tuples-only --no-align \
    --command "SELECT public.reserve_usage('audio')->>'allowed'"
}

reserve_once > "$tmp_dir/first" &
pid_one=$!
reserve_once > "$tmp_dir/second" &
pid_two=$!

wait "$pid_one"
wait "$pid_two"

allowed_count="$(cat "$tmp_dir/first" "$tmp_dir/second" | grep -c '^true$' || true)"
blocked_count="$(cat "$tmp_dir/first" "$tmp_dir/second" | grep -c '^false$' || true)"

if [[ "$allowed_count" -ne 1 || "$blocked_count" -ne 1 ]]; then
  echo "Concurrent weekly audio reservations were not atomic." >&2
  cat "$tmp_dir/first" "$tmp_dir/second" >&2
  exit 1
fi

echo "PASS: concurrent requests produced one allowed and one blocked audio reservation."
