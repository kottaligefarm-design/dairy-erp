# Project status (end of day 1, 16 Dec 2026)

## Done
- **Database (Supabase, migrations 0001 to 0010)**: full schema, role-based access (owner, manager, worker, accountant), append-only stock ledger and audit log, landed-cost purchasing, PO flow from low-stock alerts, payments, monthly P&L and cash flow, breeding, machinery, private storage buckets. `tools/test-schema.mjs`: 19 tests pass (`cd tools && node test-schema.mjs`).
- **Data**: `supabase/seed_farm.sql` (farm, 4 users, buyers Home 35/L and KMF 42/L), `supabase/import_cows.sql` (12 cows, first batch).
- **Web dashboard (Next.js, Kannada + English)**: dashboard, cows, calves, milk entry, sales, feed, inventory, expenses, purchases, orders, suppliers, breeding, machinery, reports, file uploads, Excel export, PDF via print. Builds clean; not yet run against a live Supabase project.
- **Android**: toolchain proven. Test app builds to a debug APK (`dist/dairy-erp-test-debug.apk`, not in git). See `android/README.md` for the build environment.

## Not done yet
1. Android worker app (Kannada, offline milk/feed entry, Room + WorkManager sync). Needs Supabase URL and anon key.
2. Stage 3: WhatsApp alerts and daily summary, insemination/calving/service reminders (needs a WhatsApp Business provider and approved templates).
3. Create the real Supabase project, apply migrations, run seed and import, add `.env.local`, try the web app end to end.
4. Native-speaker review of Kannada strings.
5. 13 more cows and calves for the import (only the first 12 received).
6. Later: Stage 4 analytics (per-cow profitability, forecasting), receipt OCR, multi-farm.

## Sandbox notes
- Android SDK is at `/projects/sandbox/.android-sdk` (outside git). If missing in a new sandbox, reinstall as described in `android/README.md`.
- Source the env first: `. /projects/sandbox/android-env.sh` (outside git; recreate from `android/README.md` if missing).

## Repositories
- The Android app now lives in its own repository, `dairy-erp-android` (local copy: `/projects/sandbox/dairy-erp-android`).
