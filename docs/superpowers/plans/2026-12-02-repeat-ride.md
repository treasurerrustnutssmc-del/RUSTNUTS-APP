# Repeat ride implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A permitted manager can turn a past/current ride into a reviewed new ride, with optional route/stops and no historical participation state.

**Architecture:** Extend EditRide with a loaded repeat source and review stage. A bounded source API and an atomic repeat RPC compose the existing ride/route/plan rules; private receipts and an immutable attempt make uncertain retries safe. The demo applies one immutable data update under the same rules.

**Tech Stack:** Expo 58, React Native 0.88, React Navigation 7, TypeScript, Supabase/PostgreSQL 17, Node test runner and existing SQL fixtures. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-02-repeat-ride-design.md`

## Global constraints

- No hosted migration, deployment, real record or message is authorised by this work.
- Website starts off; all dates and clock times are explicit new choices.
- Source ride, feed ownership and unrelated people/event collections remain unchanged.
- Current source/destination manager and route/plan permissions are rechecked at save.
- Route and planned stops are independent optional choices; old stop times and briefings never copy.
- The draft is screen-local, not a persistent template catalogue.
- Lead owns shared test-db registration, combined checks, commits and push.

## Review focus

1. A network response or post-save refresh is lost: retry resolves the original ride, never duplicates it.
2. Source route/plan or the manager's role changes while editing: save refuses atomically and explains recovery.
3. A historical ride came from the website calendar: the result is a new app ride; source ownership stays intact.
4. An old event has private people/approvals/bookings and clock times: none appear on the new ride.
5. A source disappears, a list is empty, or titles/notes are long: the mobile form and picker remain usable and truthful.

## Task 1: Reset and authority domain, with demo atomicity

**Files:** create `src/domain/repeatRide.ts`, `src/domain/repeatRide.test.ts`, `src/data/repeatRideDemo.ts`, `src/data/repeatRideDemo.test.ts`; minimally modify `src/data/clubContext.ts`, `src/data/DemoClubProvider.tsx`.

**Interfaces:** `RepeatRideSource`, `RepeatRideChoices`, `RepeatRideAttempt`; `repeatRideDraft(source)`, `repeatRideProblem(me, source, input, choices, data, now)`; demo create returns `{ data, id }` without mutating input. Provider exposes one `repeatRide(attempt)` action.

- [x] Write failing allowlist/default/permission/route/stops tests, including past and cancelled calendar sources, and confirm failure.
- [x] Implement explicit field construction using existing validation helpers.
- [x] Write failing demo transaction and retry tests, source immutability and unrelated-collection assertions.
- [x] Implement one provider data update plus session-scoped member/request receipts; confirm tests pass.

## Task 2: Bounded reads and atomic server create

**Files:** create `supabase/migrations/20271101130000_repeat_ride.sql`, `supabase/tests/repeat_ride_test.sql`, `src/data/repeatRideApi.ts`, `src/data/repeatRideApi.test.ts`; minimally modify `src/data/database.types.ts`, `src/data/LiveClubProvider.tsx`.

**Interfaces:** `repeatable_rides`, `repeat_ride_source`, `repeat_ride` as specified; read adapters return typed source/list summaries; provider action returns the confirmed saved id and distinguishes definitive refusal from uncertain transport.

- [x] Write SQL tests for source visibility, wrong chapter/ended role, paging, allowlisted results, route/plan revision and anonymous calls; run on own fixture-free clone and confirm missing-function failure.
- [x] Implement RPCs and private receipts, composing existing save functions and locking selected source state.
- [x] Add rollback, exact retry, changed payload and cross-member isolation tests; confirm no half-copy or duplicate.
- [x] Test typed argument construction, response classification and saved-id handling on refresh failure.
- [x] Run SQL and TS tests locally; send suite-registration request and evidence to lead.

## Task 3: Historical entry and new-draft review

**Files:** create `src/screens/repeatRide.tsx`, `src/screens/repeatRideUi.ts`, `src/screens/repeatRideUi.test.ts`; minimally modify `src/screens/editRide.tsx`, `src/screens/rides.tsx`, `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx`.

**Interfaces:** `PastRides` route; `EditRide` accepts mutually exclusive `repeatOf`; source loader settles before a keyed form initialises; immutable attempt helper retains one request id while outcome is uncertain.

- [x] Read Expo 58 documentation for APIs touched and Impeccable craft floor immediately before UI edits.
- [x] Write failing state tests for new review attempts, busy double submission, uncertain retry and source changes.
- [x] Add manager-only Past rides entry/list and Do this again detail action.
- [x] Add repeat form state, optional route/stops, blank scheduling and website default off, with editable descriptive fields and a review stage.
- [x] Wire atomic create, truthful refusal/retry/saved-but-loading handling, and new RideDetail navigation.
- [ ] Run target tests, typecheck and lint; inspect demo/live preview at 390×844 with source, optional-copy, review, error and long-content states.

## Task 4: Review and integration evidence

- [x] Update this plan with executed checks and remaining environment limitations.
- [ ] Send lead the changed-file list, SQL migration/test path, focused tests and demo/live screenshots.
- [ ] Independent review against the spec; fix important findings and rerun affected tests.
- [ ] Lead runs combined required gates, updates the ledger with truthful local status, commits and pushes.

## Execution record — 02/12/2026

- Lead approved the written spec/plan before implementation. Existing branch/checkout reused; no hosted or real-member writes, publication or messages performed.
- Implemented the allowlisted domain, atomic demo action, typed API, private SQL receipts and composed transaction, historical picker, EditRide repeat/review mode and narrow provider/navigation entries. No new dependency.
- Observed red then green: four domain tests, three demo tests, four API tests and three UI submission-state tests. Final focused run plus existing `newRide`, `ridePlan` and `routes` regressions: **53/53 passed**.
- SQL red: `repeat_ride_test.sql` refused at its first source-read assertion before the migration existed. Green: own `repeat_ride130` database cloned from `integrated138_clean`, migration 130 applied; source/read authority, reset/copy boundaries, rollback, exact/mismatched retry, ended role, per-member receipt isolation, private table denial and tied-date pagination passed. Each test run wraps fixtures in BEGIN/ROLLBACK. The source template was never changed.
- `npm run typecheck`, targeted ESLint, `npx expo lint` and `git diff --check` passed after all E02 product edits. Concurrent lanes are included in the full typecheck/lint result at that checkpoint.
- Dedicated parity rationale accepted by lead: sequential transaction and receipt behaviour is tested in feature SQL plus domain/demo tests rather than adding an artificial single-action case to the shared parity harness. Both paths compose the existing source/destination manager, new-ride, route and plan validators; mirrored cases are past cancelled calendar source, source/destination wrong chapter, lost role, stale plan, archived route, optional stops without route, time reset, private defaults and exact/mismatched retry. Route association and missing route are additionally pinned by domain tests.
- Review controller retains the original immutable request after an uncertain result even if a later attempt receives a permission refusal; such a refusal cannot disprove the first commit. Confirmed saved id survives any subsequent loading failure.
- **Visual verification pending lead's frozen combined preview.** No agent export or browser changes were made. Demo path: Rusty (`m-rusty`, West President) → Rides → Past rides → a historical row. Full-copy path: West breakfast run (`r-1`) → Do this again; its `rt-west-loop` route and planned stops exercise both switches. Fresh schedule example: 10/12/2026, 09:30. Test website/route/stops initial off, review/edit, create and original unchanged at 390×844 in demo and live preview modes. No native device/emulator verification was performed.
- Lead owns SQL-runner registration, fresh independent review, complete suites, ledger, commits and push. `.superpowers/` and `supabase/.temp/` remain excluded tool artifacts.

## Independent-review fix pass — 02/12/2026

- **P1 fixed:** source-authority changes formerly replaced the form in `RepeatRideLoader`, discarding its only uncertain request. `RepeatRideEditor` now owns the submission session above loading/authority views, keyed only by source id for this screen. The loader keeps the form mounted; its permission notice renders after state hooks and hides all draft content. The session checks its original account, source and attempted destination authority, and saved-id navigation also checks current authority. Restoration recovers the same attempt/receipt, including a save that committed before its response was lost. This does not add persistence after leaving the screen or app restart.
- **P2 fixed:** the historical list is now a child keyed by the account, approval and effective managed categories. Losing West while retaining North immediately unmounts the old generation, renders a fresh loading state and cancels its late reads. Restoring a former category set creates a fresh child rather than resurfacing that old page.
- Observed two new red regressions, then green: in-flight committed/lost response → revoke/hide → restore → same real demo receipt with one created ride; and authority-key changes while another managed chapter remains. The receipt regression also checks temporary missing identity, another account and blocked navigation after authority loss.
- Final focused E02 tests: **16/16 passed**. `repeat_ride_test.sql` passed again on the isolated clone, as did `npm run typecheck`, ESLint on the three changed UI modules and `git diff --check`. No full suite or export was run during this pass; root owns those gates.
- **P3 deferred by lead:** the source API/demo currently return a full already-readable route record (including notes and geometry), rather than the smaller summary promised in the spec. This is bounded by existing route limits and does not widen source permissions. Narrowing the route projection remains a recorded payload-efficiency/contract limitation, not part of this important-fix pass.
- Frozen phone visuals and the independent reviewer's fix verdict remain with root.
