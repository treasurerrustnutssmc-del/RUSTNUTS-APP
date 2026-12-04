# After the ride — frozen worker handoff

Owned files are `src/domain/afterRide*`, `src/data/afterRide*`, `src/screens/afterRide*`, and this prefix's design/plan/handoff docs. No existing shared file or SQL changed.

**Authorized follow-up correction:** root's phone check found the demo-only Lorne album missing from the main calendar. Added `src/data/myRideJobsDemoContext.ts`, its unit tests and `myRideJobsDemoIntegration.test.ts`; narrowly edited `myRideJobsSelectedData.ts`, `myRideJobsDemo.ts` and `myRideJobs.ts` to reuse `demoPastRides(demoSession.now())`. Canonical ClubData records override fallback fixtures. No live queries, job store, global calendar, entry guard or SQL changed. Six new regression tests include the actual runtime adapter flow; the correction's 25-test selection, typecheck and scoped lint pass. Recheck Lorne on phone and independently review the fix.

## Root integration

- Add `AfterRide: { rideId: string }` to root navigation.
- Import `AfterRideScreen` from `../screens/afterRideScreen`. It takes `rideId`, `onAlbum(rideId)`, `onRoute(routeId)`, `onRideJobs(rideId)` and `onBack()`.
- Callback destinations: `RideWall`, `Route`, `RideJobs`, and ordinary `goBack`. Pass only IDs.
- Primary entry: `RideWallScreen` in `src/screens/photos.tsx`, inside its loaded-wall branch. Import `canOpenAfterRide` from `../domain/afterRide`, obtain `data` and `today` from the existing club context, and guard `canOpenAfterRide(me, wall.ride, data, today)`. Button: `After the ride`, secondary, `checkmark-done-outline`. The final hub explicitly checks the selected historical ride's RLS route and call rows; entry's cached call state never grants hub access.
- Optional RideDetail entry uses the same helper. It is not a sufficient primary entry: live `ride_calendar` omits past rides.
- Include AfterRide in shared floating-comms reserved-screen logic. Worker uses existing Screen's safe-area and scrolling behavior.
- Document the bounded product behavior in PRODUCT/DESIGN. Do not imply all past rides are on the calendar or that date alone proves attendance.

## Reused authority and source evidence

- `src/data/liveData.ts`: ride_calendar only loads today onward; complete routes load separately with errors propagated.
- `src/data/myRideJobsSelected.ts`: exact ID historical ride read through RLS, pinned owner token, current checks; selected context never mutates calendar history.
- `src/data/myRideJobsLive.ts`: owner/session epoch and token-pinned actual fetch guard.
- `src/data/myRideJobsSelectedData.ts`: existing read-only `context/list` reused; new adapter exposes no mutations.
- `supabase/migrations/20261024120000_rides.sql`: rides_for_members current approved-member RLS.
- `supabase/migrations/20261024140000_ride_routes.sql`: approved-member read of routes and ride_routes.
- `supabase/migrations/20270410000000_ride_planning_extras.sql`: approved-member read of ride_calls; exact state queried to avoid silently swallowed planning failures.
- `src/data/chat/gallerySearch.ts` and `src/screens/photos.tsx`: historical ride-album discovery and RideWall load, including empty albums.
- `src/domain/ratings.ts` and `src/domain/routes.ts`: existing archive/review rules; Route is the rating destination.
- `src/domain/lending.ts`: no ride relation; equipment-return action omitted.

## Validation and remaining gates

25 focused tests pass, including 11 new tests and 14 reused owner/freshness regressions. Typecheck and scoped ESLint pass. See plan ledger for red/green record. No migration, whole-suite/export, production call or outgoing action was performed.

Pending with root: fresh independent review and integrated phone-width inspection. Native app background/Android shade/auth-change behavior and live historical album → hub → route/jobs journeys still need release validation. An unavailable jobs backend makes the whole hub unavailable; this preserves the fail-closed snapshot and requires the existing ride-jobs feature to be available before release.
