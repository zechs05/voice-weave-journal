#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the isolated test database}"

user_id="ffffffff-ffff-4fff-8fff-ffffffffffff"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 --command \
  "INSERT INTO auth.users (id) VALUES ('$user_id') ON CONFLICT (id) DO NOTHING"
psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 --command \
  "DELETE FROM public.pin_verification_attempts WHERE user_id = '$user_id'"

pids=()
for attempt in 1 2 3 4 5; do
  psql "$DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 --command \
    "SELECT allowed FROM public.check_pin_verification_allowed('$user_id')" \
    > "$tmp_dir/attempt-$attempt.out" &
  pids+=("$!")
done

for pid in "${pids[@]}"; do
  wait "$pid"
done

allowed_count="$(grep -h -c '^t$' "$tmp_dir"/*.out | awk -F: '{ total += $NF } END { print total + 0 }')"
denied_count="$(grep -h -c '^f$' "$tmp_dir"/*.out | awk -F: '{ total += $NF } END { print total + 0 }')"

if [[ "$allowed_count" -ne 4 || "$denied_count" -ne 1 ]]; then
  echo "Expected exactly 4 admitted and 1 throttled concurrent PIN attempts." >&2
  cat "$tmp_dir"/*.out >&2
  exit 1
fi

echo "PASS: concurrent PIN checks admit four attempts and throttle the fifth."
