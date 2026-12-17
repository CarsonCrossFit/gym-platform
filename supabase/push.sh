#!/usr/bin/env bash
# Applies new database updates (supabase/migrations) to one hosted Supabase database.
# Run by .github/workflows/checks.yml after the tests pass:
#   staging  on every push,
#   live     on pushes to main only (after staging).
#
# Needs: PROJECT_ID, SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD. When any is missing the step is
# skipped with a note, so the workflow keeps working before that database is set up.
set -euo pipefail

where="${1:?usage: push.sh staging|live}"
export DO_NOT_TRACK=1 SUPABASE_YES=1

if [ -n "${DB_URL:-}" ]; then
  # Rehearsal against any Postgres (for example a copy of a database): DB_URL=postgresql://... supabase/push.sh copy
  remote="--remote=$DB_URL"
elif [ -z "${PROJECT_ID:-}" ] || [ -z "${SUPABASE_ACCESS_TOKEN:-}" ] || [ -z "${SUPABASE_DB_PASSWORD:-}" ]; then
  echo "::notice title=No $where database yet::Skipped. Add the $where settings in GitHub to turn this on (see supabase/SHIPPING.md)."
  exit 0
else
  supabase link --project-ref "$PROJECT_ID"
  remote="--remote"
fi

# The live database was built by hand (each update pasted into the SQL editor) before this script
# existed, so it has the gym tables but no update history. Pushing then would replay every update
# from 0001. Updates up to BASELINE were checked by hand on live; record them as already applied,
# but only when the newest of them is really there (0032 added public.calls).
BASELINE="0032"
BASELINE_TABLE="public.calls"

applied=$(supabase migration list "$remote" --output-format json | jq '[.migrations[] | select(.remote != "")] | length')
if [ "$applied" = "0" ]; then
  state=$(supabase db query "$remote" --read-only --output-format json \
    "select to_regclass('public.gyms') is not null as has_gyms, to_regclass('$BASELINE_TABLE') is not null as at_baseline" \
    | jq -c '.rows[0]')
  if [ "$(jq -r .has_gyms <<<"$state")" = "true" ]; then
    if [ "$(jq -r .at_baseline <<<"$state")" != "true" ]; then
      echo "::error title=$where database is behind::It has gym tables but no update history and is missing $BASELINE_TABLE. Bring it up to $BASELINE by hand first."
      exit 1
    fi
    versions=$(ls supabase/migrations | sed -n 's/^\([0-9]\{4\}\)_.*\.sql$/\1/p' | awk -v b="$BASELINE" '$1 <= b')
    echo "Recording updates up to $BASELINE as already applied on $where:" $versions
    # shellcheck disable=SC2086
    supabase migration repair --status applied $versions "$remote"
  fi
fi

supabase db push "$remote" --dry-run
supabase db push "$remote"
supabase migration list "$remote"
