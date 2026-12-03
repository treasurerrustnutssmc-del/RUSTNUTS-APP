# After the ride Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; root schedules independent review. Do not edit shared files or spawn children.

**Goal:** Give current members a truthful hub for a permitted past ride's album, route and own open jobs.

**Architecture:** New afterRide-prefixed domain, data and screen modules. Reuse selected historical RLS ride read, owner-pinned transport, existing jobs API, and club freshness reader. Navigation callbacks stay with root.

**Tech Stack:** Existing Expo 58, React Native 0.88, React 19, TypeScript and Supabase client. No new dependencies or migrations.

**Spec:** ../specs/afterRide-2026-12-03-design.md

## Constraints and review focus

- No release/main/production/outgoing/paid actions. No equipment-return claim without a real relation.
- Past rides do not exist in the live calendar: primary entry comes from RideWall; selected historical data stays local.
- Cancelled/off/postponed/multiday rides and archived/missing routes must produce honest states.
- Account changes, blur/background, stale club snapshots and late replies must not restore private facts.
- Job failure differs from an empty assignment list. Navigation receives IDs only and remains current-owner guarded.

## Work

- [x] Write failing afterRide domain, selected-source and read-lifecycle tests.
- [x] Implement rule projection, exact historical references and read-only source using existing APIs.
- [x] Implement AfterRideScreen with freshness/access gating and callback destinations.
- [x] Run focused tests, typecheck and scoped lint; document results and limitations.
- [x] Freeze owned files and hand exact shared integration/review instructions to root.

## Execution ledger

- Initial domain/read/API/source tests failed for absent modules, then passed after implementation.
- Ruling: any jobs-read failure hides the whole snapshot. Permission could have changed after the ride read; partial success must not preserve earlier facts. Changed regression test failed on partial success, then passed after the fail-closed fix.
- 03/12/2026: 11 new tests passed; with reused preparation freshness and selected-owner transport regressions, 25 tests passed. `npm run typecheck` exited 0. Scoped ESLint on all ten new code/test files exited 0. `git diff --check` exited 0 (only existing shared-file line-ending notices).
- No database test/replay was needed for this worker: no schema, policies or writes changed. RLS tables and existing RPC authority are reused. No whole-suite run, export, commit, push or release performed.
- Code-level craft/audit pass: existing Screen/Card/ListRow tokens; no invented artwork; all list text unclamped; no card counts, safety status or completion score; archived/missing routes distinct; error snapshots remove facts; default React Navigation Back remains root-owned.
- Frozen worker handoff: parent integrates navigation, RideWall entry and shared comms inset. Independent review, integrated 390/320px demo inspection, installed Android/iOS lifecycle checks and hosted/live behavior remain pending. This is not a claim that those gates passed.

## Bounded demo source correction

Root's phone inspection reproduced a mismatch on `r-past-1` (Run to Lorne). `DemoChatProvider` adds `demoPastRides(demoSession.now())` locally, while selected jobs and the personal jobs feed consulted only the main `ClubData.rides`. The real authoritative historical fixture already existed; hiding the entry was unnecessary.

Root authorized narrow shared-source edits. Added `myRideJobsDemoContext.ts` to reuse the existing fixture locally with current ClubData IDs taking precedence. Demo selected context and personal feed now use the same session instant and source. No global data, live read, existing job rule/store or slideshow file changed. RideWall's entry guard stays unchanged.

Six regression tests cover the actual Lorne fixture, High Country preservation, canonical overrides, denied members, the shared store flow and actual runtime adapters. The runtime test creates a Lorne job, opens AfterRide, reads MyRideJobs, completes via the selected checklist and verifies removal from the feed; it also rejects wrong-owner and late account changes, with all Supabase access forbidden in the demo test. Missing helper produced the initial red result. With the correction, 25 focused tests pass; scoped ESLint and typecheck exit 0. Root must repeat the phone journey and schedule a fresh review of this correction.
