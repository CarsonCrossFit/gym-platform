# Shipping changes safely

## What happens on every push

`.github/workflows/checks.yml` runs three jobs, each only if the one before it passed:

| Job (name shown on GitHub and in Vercel) | When | What it does |
| --- | --- | --- |
| **Tests and build** | every push and pull request | types (`tsc`), unit tests, every `tests/db/*.sql` rule test on a fresh Supabase database built from `supabase/migrations`, and `next build` with placeholder keys |
| **Database updates (staging)** | every push | `supabase/push.sh staging`: applies new files in `supabase/migrations` to the staging database |
| **Database updates (live)** | pushes to `main` only | `supabase/push.sh live`: the same for the live database |

A database job with no settings yet is skipped with a note, so the workflow works before setup.

## Adding a database update

1. Add `supabase/migrations/00NN_short_name.sql` with the next free number (0031 is parked, see `parked/`;
   the next one is 0033). Never edit or renumber a file that has already gone out: add a new one.
2. Prefer additive changes (new tables, columns with defaults, `create or replace function`). Anything that
   rewrites or deletes member or billing data needs Preston's OK first.
3. Test locally: `npx supabase db reset` (fresh database from every update), then
   `BOOKING_TEST_DB=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm test`.
4. Push. Staging gets the update on any branch; live gets it when the commit reaches `main`.

## The live database's history (one time, automatic)

Live was built by pasting each update into the Supabase SQL editor, so it has no update history.
On its first run `push.sh` sees gym tables with no history, checks that the newest hand-applied update
(0032, `public.calls`) is there, records 0001 to 0032 as already applied, and only then pushes anything
newer. If 0032 is missing it stops with an error instead. Rehearsed on a copy of a hand-built database.

## Settings (GitHub: repository Settings > Secrets and variables > Actions)

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `LIVE_PROJECT_ID` | live Supabase project reference (kohjbmeuopokjorwicfm) |
| Variable | `STAGING_PROJECT_ID` | staging Supabase project reference |
| Secret | `SUPABASE_ACCESS_TOKEN` | Supabase account access token |
| Secret | `LIVE_DB_PASSWORD` | live database password |
| Secret | `STAGING_DB_PASSWORD` | staging database password |

## Staging

- A second Supabase project. Vercel **Preview** deployments (every branch other than `main`) use its URL
  and keys; **Production** keeps the live ones. Stripe test keys only on Preview; leave Twilio off there.
- In the staging project, Authentication > URL Configuration must allow the preview addresses
  (`https://gym-platform-*-carsoncrossfit.vercel.app/**`).
- On a brand-new staging database the first gym made at `/setup` becomes the platform's own gym.

## Holding a Vercel release until the checks pass (optional, recommended)

Vercel project > Settings > Build and Deployment > Deployment Checks > Add Checks > GitHub:
pick **Tests and build** and **Database updates (live)**. Vercel still builds every commit, but only
switches the live site once both pass, so new code never runs against an older database.
Force Promote on the deployment page skips the wait in an emergency.
