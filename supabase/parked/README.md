# Parked database changes

Written and tested, but NOT on the live database, so they are kept out of `supabase/migrations`
(everything in that folder is applied to every database, live included).

- `0031_role_cache.sql`: caches "my role in each gym" once per request instead of once per row.
  Ran on live once on 2026-12-15 and was rolled back while chasing a slowdown that turned out to have
  another cause. To use it, copy it into `supabase/migrations` under the next free number.
  `role_cache.test.sql` is its test.
