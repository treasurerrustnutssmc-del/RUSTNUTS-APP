# My ride jobs implementation plan

> Use Superpowers executing-plans. Worker owns new myRideJobs files only; root owns shared integration and independent review. No subagents, commits or production writes.

**Goal:** Current own open ride assignments with bounded pagination and links to the existing checklist.

**Spec:** ../specs/2026-12-03-my-ride-jobs-design.md

- [x] Red/green domain + actual existing demo store tests. Implement projection, strict owner cursor, immutable tie order, current membership/assignment/state/ride checks.
- [x] Red/green strict API, owner-pinned live transport and page state tests. Implement late-request/account/focus invalidation, replace-only pages and safe errors.
- [x] Red SQL against new disposable local DB, reserved migration, green SQL authority/cursor/pagination/state cases. Add shared parity helper/case fragment.
- [x] New screen uses current tokens and48px controls, no new completion action; focus/AppState/30-second visible refresh, current club-state guards. Root wires route/link and demo source.
- [ ] Focused tests/lint and source Impeccable pass; precise handover for fresh review, combined checks and rendered phone review.

Check shared usage between batches; pause new implementation at15% remaining, reserving save/review budget. Starting observed34% remaining.

## Execution evidence

- Root accepted the design/contract and supplied the only existing-file changes needed by the worker: createRideJobsDemo.assigned(ctx), listMyRideJobRowsDemo(ctx), and their store tests. This reader uses that same WeakMap-backed demo store, not another write source. Include these root-owned existing files in independent review.
- New production domain/API/session/state/demo adapter tests all observed red before their implementations. Added cursor date/timezone regressions observed red in both TypeScript and PostgreSQL, then green after rejecting impossible calendar dates and missing timezone offsets. A SQL fixture initially attempted to restore a forgotten account; the existing irreversible-erasure trigger correctly refused, so separate synthetic accounts now test account-deleted and anonymous/auth-deleted paths without changing that protection.
-29/29 focused tests pass (11 implementation tests and18 shared-case tests): `node --import tsx --test src/domain/myRideJobs.test.ts src/data/myRideJobsApi.test.ts src/data/myRideJobsDemo.test.ts src/data/myRideJobsLive.test.ts src/data/myRideJobsState.test.ts src/data/myRideJobsParity.test.ts`.
- Focused ESLint on new myRideJobs domain/data/screen files passes, zero diagnostics. Root owns combined typecheck/lint/full suite and phone renders.
- Local PostgreSQL17 `rustnuts_my_ride_jobs_20261203_01` at127.0.0.1:54329 has repo stub, baseline migrations through20271101250000, test defaults and reserved20271101270000 migration. Isolated my_ride_jobs_test.sql passes:55 tied assignments return50 then5 without loss, current reassignment/completion/cancellation/deleted ride/access/account loss, cursor ownership/date/timezone/size, no direct table or anonymous function grants. No hosted access or migrations.
- Shared integration exports in myRideJobsParity.testkit.ts: myRideJobsParityAnswer, myRideJobsCaseSetup, myRideJobsCaseCall and myRideJobsParityFunctions.18 cases in docs/superpowers/myRideJobs-parity-cases.json handed to root for parity.json/runner integration.
- Screen contract: MyRideJobsScreen({onRideJobs:(rideId:string)=>void}) in screens/myRideJobsScreen.tsx. MyRideJobsFunctions type alias exported from data/myRideJobsApi.ts. No global provider. Root wires MyPlans row and MyRideJobs navigation route.
- In-thread Impeccable source critique/audit/polish follows the assigned no-subagent boundary. Existing stencil/tokens/full text rows/actions inherited, cancellation and due date explicit, no counts, meaningful empty/loading/error/page-change states. Root still owes rendered390px demo/live review and fresh independent review. No native or release claim.
- Latest observed shared usage33% remaining. No dependencies, messages, production actions, commits or pushes by worker.
## Historical checklist correction

- [x] Observe red selected-context and lifecycle tests for a finished ride missing from calendar; use the actual demo checklist store for existing completion.
- [x] Implement new myRideJobsSelected modules with existing RLS/mapper and pinned transport; integrate only the selected context boundary in RideJobsScreen.
- [x] Extend isolated SQL with historical cancelled ride feed, calendar omission, selected table read, existing completion and denied access.
- [x] Run focused tests, feature lint and typecheck; freeze changes and hand off rendered navigation/re-review to root.

Correction evidence: 53 focused My ride jobs and existing Ride jobs tests passed; the four new selected-context tests then passed again after an explicit red/green session-error sanitization regression. Focused ESLint and typecheck pass. The selected transport type initially retained the narrower RPC-only overload; using Omit for that transport property corrected the type without a runtime cast. The isolated SQL test passes on the same disposable database, including a two-day-old cancelled ride omitted by ride_calendar, selected row RLS, existing list/complete RPCs, and Family/pending/suspended/missing ride refusals. No migration or permissions changed.

Correction review scope: src/data/myRideJobsSelected.ts, myRideJobsSelectedData.ts, myRideJobsSelected.test.ts; src/screens/rideJobs.tsx; supabase/tests/my_ride_jobs_test.sql; this plan and the matching spec. Existing card/editor actions remain visually unchanged; the added loading/error boundary uses existing Screen, Notice and Button primitives. Source Impeccable audit found no new spacing/contrast/touch-target pattern. Root still owns the actual phone-size navigation/completion check and fresh independent review. Latest usage: 30% remaining.
