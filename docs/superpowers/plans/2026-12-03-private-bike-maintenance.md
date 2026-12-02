# Private Bike Maintenance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. No subagents in this lane unless root separately assigns them; root supplies independent review. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Owners, including Family, can privately record bike work/parts, maintain an odometer reading, check date/km tasks and retain history after removing a bike.

**Architecture:** A private notebook references an existing owned bike and freezes its label when archived. A dedicated provider/API/demo store keeps all content outside ClubData and public/social domains. SQL owns access, revision/idempotency, archive and account-erasure guarantees; the client mirrors them and guards actual request dispatch across account changes.

**Tech Stack:** Existing Expo SDK 58, React Native/React Navigation, TypeScript, Supabase/PostgreSQL, installed Expo Crypto, Node test runner. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-03-private-bike-maintenance-design.md`

## Global Constraints

- Root opened the sixth local batch on 03/12/2026. Migration180 was generated using Supabase CLI 3.5.0 and applied only to synthetic local databases.
- Approved owners including Family write; other authenticated, non-deleted owners only read/erase existing records. No board/household bypass and no changed bike-profile permissions.
- No journal content in `ClubData`, the live club cache, AsyncStorage, browser storage, assistant context, analytics, public feeds, member detail, board screens, Saved, chats, Garage builds or gallery search.
- No notifications, email, chat messages, calendar records, background jobs, manufacturer intervals, automatic mileage, public sharing, attachments, receipt upload, export, costs/payment processing, or new dependencies in this increment.
- Dates are real ISO `YYYY-MM-DD`, displayed `DD/MM/YYYY`; work/reading dates cannot be later than the Melbourne club day. Whole kilometres: 0–2,000,000 inclusive.
- Text limits in Unicode code points: summary/task title 1–120, parts 0–1,000, notes 0–2,000. History/task page size 30; maximum requested 100.
- Root owns production/deploy/build/commit/push, shared-runner registration, independent review and final combined checks. No hosted changes or release operations belong to this implementation lane.

## Review Focus

1. Account A→B→A during the SDK's internal token await: zero stale fetches, no draft visible to B (Tasks 3–4).
2. Deleting the account while a work request waits for a lock: no orphan journal/receipt or later reconstruction (Tasks 2–3).
3. Editing a bike label and removing it from an old client: archive freezes the final label and pauses tasks (Tasks 2–4).
4. An uncertain completion response followed by navigation, retry or deletion: exactly one entry, no resurrection and no false success (Tasks 1–3).
5. A historical entry or absent reading near Melbourne midnight: no odometer rollback or misleading all-clear, including exact thresholds (Tasks 1 and 4).

## File ownership and interfaces

Maintenance lane creates:

| Files | Responsibility |
| --- | --- |
| `src/domain/bikeMaintenance.ts`, `.test.ts` | Types, canonical inputs, validation, due states, label snapshots; no React/I/O. |
| `src/data/bikeMaintenanceApi.ts`, `.test.ts` | Strict snake-case RPC mapping and malformed-payload refusal. |
| `src/data/bikeMaintenanceDemo.ts`, `.test.ts` | Provider-scoped synthetic store, pure lifecycle mutations, receipt semantics and erase/archive hooks. |
| `src/data/bikeMaintenanceDemoContext.ts` | Separate optional demo store context; never extend ClubData. |
| `src/data/bikeMaintenanceLive.ts`, `.test.ts` | Captured auth generation, pinned-token transport and final-fetch checks. |
| `src/data/bikeMaintenanceState.ts`, `.test.ts` | Owner-scoped reads, paging, revision errors and foreground retry attempts. |
| `src/data/BikeMaintenanceProvider.tsx`, `src/data/bikeMaintenanceLifecycle.test.ts` | Session binding, demo/live selection, auth/source invalidation and integration regressions. |
| `src/screens/bikeMaintenance.tsx` | Owner book list, book detail, archive and limited self-service view. |
| `src/screens/bikeMaintenanceEntry.tsx` | Work form and atomic task completion. |
| `src/screens/bikeMaintenanceTask.tsx` | Task and odometer forms. |
| `src/screens/bikeMaintenanceModel.ts`, `.test.ts`, `bikeMaintenanceForms.test.ts`, `bikeMaintenanceRecovery.test.ts` | Form-to-input conversion, route/authority models, uncertain-state choices and actual loader/editor lifecycle regression. |
| Reserved migration180, `supabase/tests/bike_maintenance_test.sql`, `scripts/bike-maintenance-concurrency.mts` | Schema/RPC tests and isolated two-connection race checks. |

Coordinate these existing files before editing: `src/domain/access.ts`/tests (two narrow predicates); `src/data/DemoClubProvider.tsx` (private store wrapper and validated bike/account lifecycle hooks); `App.tsx` (maintenance provider); `src/navigation/types.ts`/`RootNavigator.tsx` (routes); `src/screens/me.tsx`, `family.tsx`, `public.tsx` (entry points and removal copy). Root owns `scripts/test-db.sh`, `src/data/parityFixture.testkit.ts`, `scripts/parity-sql.mts`, `supabase/tests/parity.json` integration and PRODUCT/DESIGN/ledger updates. Send exact cases/patches rather than overwrite concurrent lanes. No edits to shared primitives or D04/V02 implementations.

### Type/API contract

Domain exports `MaintenanceBook`, `MaintenanceEntry`, `MaintenanceTask`, `MaintenanceWorkInput`, `MaintenanceTaskInput`, `MaintenanceReadingInput`, `MaintenanceDueState`, `MaintenancePage<T>`, `MaintenanceReceipt`, and `MaintenanceError` with codes `invalid|unavailable|changed|retry_conflict|removed|uncertain|account_changed`.

- `MaintenanceWorkInput = { performedOn: string; kind: 'service'|'repair'|'parts'|'inspection'|'other'; summary: string; odometerKm: number|null; parts: string; notes: string }`.
- `MaintenanceTaskInput = { title: string; dueOn: string|null; dueKm: number|null }`.
- `MaintenanceReadingInput = { odometerKm: number; observedOn: string; correction: boolean }`.
- `MaintenancePage<T> = { items: T[]; nextCursor: string|null }`; opaque cursor decodes only the documented sort tuple and rejects malformed values.
- `MaintenanceReceipt = { requestId: string; outcome: 'saved'|'removed'; entryId: string|null; taskId: string|null }`; no original notes/parts in receipt payload.
- `MaintenanceBook` includes immutable id/ownerId, bikeId, snapshot label fields, archivedAt, odometerKm/odometerOn, revision, timestamps and task-summary counts. Entry/task types expose the fields/revisions in the spec; SQL storage/fingerprint fields never enter API types.
- `MaintenanceDueState = { state: 'completed'|'paused'|'due'|'reading_needed'|'upcoming'; daysRemaining: number|null; kmRemaining: number|null; readingMissing: boolean }`.

`MaintenanceApi` methods (all Promise-returning):

```
listBooks(): MaintenanceBook[]
openBike(bikeId: string): MaintenanceBook
book(bookId: string): MaintenanceBook | null
entries(bookId: string, cursor?: string): MaintenancePage<MaintenanceEntry>
tasks(bookId: string, cursor?: string): MaintenancePage<MaintenanceTask>
recordWork(bookId: string, requestId: string, input: MaintenanceWorkInput,
  complete?: { taskId: string; revision: number }): MaintenanceReceipt
editWork(entryId: string, revision: number, input: MaintenanceWorkInput): MaintenanceEntry
createTask(bookId: string, requestId: string, input: MaintenanceTaskInput): MaintenanceReceipt
editTask(taskId: string, revision: number, input: MaintenanceTaskInput): MaintenanceTask
setReading(bookId: string, revision: number, input: MaintenanceReadingInput): MaintenanceBook
removeEntry(entryId: string, revision: number): void
removeTask(taskId: string, revision: number): void
eraseBook(bookId: string, revision: number): void
```

RPC names map in that order to `bike_maintenance_books`, `open_bike_maintenance`, `bike_maintenance_book`, `bike_maintenance_entries`, `bike_maintenance_tasks`, `record_bike_maintenance`, `edit_bike_maintenance_entry`, `create_bike_maintenance_task`, `edit_bike_maintenance_task`, `set_bike_maintenance_reading`, `remove_bike_maintenance_entry`, `remove_bike_maintenance_task`, `erase_bike_maintenance`. Use `p_book`, `p_bike`, `p_entry`, `p_task`, `p_revision`, `p_request`, `p_input`, `p_cursor`, `p_limit`; `record_bike_maintenance` additionally takes nullable `p_complete_task` and `p_task_revision`. Default cursors null/limits 30; task-completion parameters must be supplied together. SQL results use snake_case; adapters return the camelCase types above.

## Task 1: Domain and demo behaviour

**Files:** New domain/demo modules and tests, access predicates/tests.

**Interfaces:** `maintenanceDueState(task, book, today): MaintenanceDueState`; `maintenanceWorkProblem(input,today): string|null`; `maintenanceTaskProblem(input): string|null`; `maintenanceReadingProblem(input,book,today): string|null`; `canonicalMaintenanceInput(operation,bookId,input,completion?): string`. `createMaintenanceDemoStore({sha256,now,today})` implements the API against explicit current-owner context and provides `archiveBike(bike)`, `eraseOwner(ownerId)` and subscription/read methods for the later provider.

- [x] Add red/green domain/demo tests and shared parity for approved Family authority, pending-owner self-service, foreign ownership, Unicode/date validation and exact kilometre limits.
- [x] Add due-state tests: equality is Due; completed beats archived; archive pauses; missing reading is explicit; known due date still wins over unknown km; historical work leaves current reading unchanged; reading correction is explicit; Melbourne midnight uses the supplied club day.
- [x] Add demo tests for identical retries, changed-payload refusal, atomic completion, content-free erased receipt markers, no resurrection and removal of obsolete text. Shared cases verify owner isolation.
- [x] Run `node --import tsx --test src/domain/bikeMaintenance.test.ts src/data/bikeMaintenanceDemo.test.ts` and observe specific missing implementation/rule failures, not syntax/environment failures.
- [x] Implement the contracts using the spec's exact limits. Never derive write access from `isApprovedMember`, which excludes Family. The demo store is instantiated per DemoClubProvider, not globally; SHA-256 is injected for deterministic tests.
- [x] Rerun the two files plus the existing access tests; require zero failures. Hand root the new parity cases before SQL harness editing.

## Task 2: SQL lifecycle, owner boundary and atomic writes

**Files:** Reserved migration180, dedicated SQL test, concurrency script; root integrates shared parity/runner.

**Interfaces:** RPC names/parameters above; tables and archive/erasure semantics in the spec. The DB test uses synthetic auth users/members/bikes only.

- [x] Write `bike_maintenance_test.sql` first; observe the missing-RPC failure on an isolated current-schema clone, then verify grants, own/foreign sources and Family authority. Shared parity covers pending self-service; existing bike/account compatibility suites remain green.
- [x] Only after root opens implementation, create the migration through the repo's Supabase CLI workflow (`npx supabase@3.5.0 migration new bike_maintenance`) and rename the generated file to reserved `20271101180000_bike_maintenance.sql`; do not create another timestamp or use hosted tools.
- [x] Implement schema/RPCs, owner auth FK cascades, content-free erased receipt tombstones, revision checks, unique open-bike notebooks and before-bike-delete archive trigger. Check current auth existence and book/bike ownership after acquiring locks. Keep all writes and completion/receipt insertion in one transaction.
- [x] Verify lifecycle through dedicated SQL, shared parity and independent review: final bike-label snapshots, legacy deletion/archive, paused tasks, archive write refusal, completion, child/book revisions, auth cascade and forgotten-token refusal. Keep existing bike ownership rules unchanged.
- [x] Test more than 30 equal-date entries without omissions/duplicates, malformed cursors and due summaries. Review the separate task cursor and whole-task summary contract; the slice introduces no notification, ride or public-build write path.
- [x] Implement a two-connection local harness: simultaneous identical completion yields one entry; different completion requests for one task cannot both succeed; queued completion after bike deletion refuses; queued work after auth deletion cannot leave records. Bound lock/timeouts and always clean only its synthetic database/fixtures.
- [x] Apply migration to an isolated clean clone, run `psql -v ON_ERROR_STOP=1 -f supabase/tests/bike_maintenance_test.sql`, run the concurrency harness with its explicit local database URL, and rerun existing bike/account-deletion suites selected by root. Require zero unexpected errors and exact row-count assertions. Send test filename and shared parity cases to root; no test-db.sh ownership collision.

## Task 3: Strict adapters, account generation and demo hooks

**Files:** New API/live/state/provider/demo-context/lifecycle modules and tests; coordinated `DemoClubProvider.tsx` and `App.tsx` changes.

**Interfaces:** `createMaintenanceApi(rpc): MaintenanceApi`; `createMaintenanceAuthority()` with primitive owner/access-mode/demo-mode changes and capture/invalidate; `maintenanceTransport(url,key,token,current,fetcher?)` and `maintenanceRpc(client,ownerId,current,name,args)` follow D04's pinned-token/final-fetch contract. `createMaintenanceState` owns request versions, pages and request-id/payload attempts outside screens.

- [x] Write strict-mapping tests for nullable fields, invalid UUID/cursor/date/kind/revision/receipt and mixed-owner results. Never display a malformed partial book as valid.
- [x] Test stale/reset/newer-read suppression, failed detail clearing, same-owner replacement, access loss and A→B→A authority. Actual loader/editor tests cover foreground draft retention, revision conflicts, source disappearance and session-key changes.
- [x] Reproduce D04's installed-Supabase internal-token-await regression for maintenance reads and writes: after A→B→A, underlying fetch count is zero; ordinary same-account dispatch succeeds with the initiating token. Test immediate SIGNED_OUT/SIGNED_IN events even before React commits member changes. Checking only before `rpc()` is insufficient.
- [x] Write actual demo lifecycle integration tests: successful `act.deleteMyAccount` purges only that owner's private store before sign-out; refused seat-holder deletion preserves it; bike removal freezes its current label; persona switch retains synthetic owner data without projecting it to the other account. Do not mistake Family-filtered ClubData for deletion evidence.
- [x] Run the new data/lifecycle test files and observe the red assertions. Implement the adapters and external store, then add `BikeMaintenanceDemoContext.Provider` around DemoClubProvider's children and a `BikeMaintenanceProvider` under ClubProvider. Keep private records outside club context/types/cache.
- [x] Change demo remove/account hooks only after existing action validation succeeds; use the current source and synchronously update private-store state before publication/sign-out. Keep pending read/delete projection distinct from approval-gated writes. Gate auth-deleted owners explicitly in demo fixtures.
- [x] Add provider-owned foreground attempts: a request key precedes submission, same-session navigation retains it, uncertain failures lock its payload and expose Retry/Check history, authoritative invalid-input refusal allows editing. Account change hides/clears drafts and invalidates old operations. No storage persistence or retry-as-new-user.
- [x] Run focused data/lifecycle tests and `npm run typecheck`; require zero failures. Send independent reviewer the D04/V02-derived regression commands and exact dispatch boundary.

## Task 4: Complete owner, Family and pending journeys

**Files:** New screens/model/tests; coordinated Me/Family/Pending/navigation changes.

**Interfaces:** Routes: `BikeMaintenance: undefined`; `BikeMaintenanceBook: { bookId?: string; bikeId?: string }` with exactly one source id; `BikeMaintenanceEntry: { bookId: string; entryId?: string; completeTaskId?: string }`; `BikeMaintenanceTask: { bookId: string; taskId?: string }`; `BikeMaintenanceOdometer: { bookId: string }`. Only approved/Family stacks register forms; pending registers list/detail only and cannot open a bike id. Invalid combinations fail closed without source lookup/navigation.

- [x] Read Impeccable craft floor immediately before UI edits; verify installed Expo major and matching SDK 58 docs before any Expo/React Native API work. Preserve incumbent PRODUCT/DESIGN and native Back/insets.
- [x] Test preserved EditBike entry points, limited pending routes, source lookup and form mapping. Actual screen tests cover pending recovery after archive/deletion; root phone checks cover owner/Family flows and unknown kilometres.
- [x] Build list/detail with current reading date, due summary, cursor history/tasks, completed history and removed-bike archives. Add Record work as the main detail action with explicit task/reading secondary actions and text-only privacy notice.
- [x] Build work/task/odometer forms with current revisions, retained same-owner values on failure, Refresh confirmation for conflicting edits, and explicit downward/backdated reading correction. Atomic completion uses the displayed task revision and a single recordWork request.
- [x] Add exact bike-removal explanation from the spec; use ConfirmButton for entry/task/notebook erasure. Explain that removing a completed work entry does not reopen the task. Keep success/navigation suppressed if its initiating account changed.
- [x] Add empty/loading/retry/offline states and focus/foreground reloads; invalidate old detail content before applying fresh responses. Refresh summaries after mutations. Show no unbuilt export/receipt/reminder controls.
- [x] Run model/navigation/lifecycle tests, typecheck, scoped lint and diff check. Root completed synthetic 390px/320px browser journeys; native keyboard, large system text, accessibility, offline/auth and live-backed phone checks remain separate verification.

## Task 5: Review, checks and release handoff

- [x] Supply root a review packet: spec, immutable diff, changed files, exact red/green commands, local SQL/concurrency output, shared parity cases and screenshots/journeys. Include the pending self-service policy as an explicit reviewed choice.
- [x] Independent core and provider/screens review completed; the final receipt-recovery retest is clear with 50 focused tests. Important findings were fixed with regressions.
- [x] Root completed the full app suite (4,579 passed, one existing skip), whole typecheck/lint/export, local portable PostgreSQL migration/compatibility/parity/concurrency verification and the synthetic phone flows recorded below. No hosted or native-device result is inferred.
- [x] Hand the completed scope, verification and limits to root, who owns PRODUCT/DESIGN/ledger and release records. Export, receipt attachments and notifications remain unbuilt; no dependency or native module was added by G01.
- [x] Hand the reviewed local slice to root without this lane committing, pushing or deploying. Hosted changes, activation, real data, spend, notifications and native builds remain outside this lane.

## Planning self-review — 03/12/2026

Coverage maps privacy/Family/pending/retention to Tasks 1–3; archive/account deletion to Tasks 2–3; due semantics to Tasks 1/4; idempotency and concurrency to Tasks 1–3; useful UI/states to Task 4; honest verification to Task 5. Every Review Focus item has an explicit regression owner. API/type/route names above are the implementation contract; no task invents a second private data model. Export/attachments are deliberately separate follow-ons rather than unfinished requirements hidden in this increment. The implementation checklist is reconciled below to the completed local work and actual verification. Native/live-backed phone checks and hosted activation remain separate release work rather than implied completed steps.


## Sixth-batch implementation evidence — 03/12/2026

The five routes and owner/Family/pending entry points are implemented. No new dependency or native API was introduced beyond existing SDK58 modules. Export, receipt attachments and notifications remain unbuilt follow-ons. Independent core, provider/screens and final recovery review are clear. Root completed the synthetic 390px/320px journeys; this local completion is not hosted activation or native release approval.

- 50 focused maintenance tests pass across domain, demo, API, transport, state, actual provider/demo lifecycle, model and actual loader/editor VM tests. Red runs reproduced missing-source retry retention, same-owner auth draft clearing, UTC completion-day error and foreground editor loss before their repairs.
- All 77 existing access tests also pass. Typecheck, app-scoped ESLint (zero warnings) and git diff --check pass. The concurrency .mts file is outside app lint configuration; its six executed scenarios provide its runtime verification.
- Dedicated `supabase/tests/bike_maintenance_test.sql` passes against `maintenance_180_green`, including missing completion task/book: exact refusal, no work and no receipt. Six real two-session concurrency checks passed, including suspension while waiting to open a notebook. Migration SHA256: `583CC81EDD0661D435AFC7CA5E5C6E3D947E79D1CFBF629C1B8064F2377C42DE`.
- Root separately reports all 145 migrations, 15 compatibility groups, six concurrency cases and all 1,727 shared SQL/demo parity cases green at that migration hash. Root also reports the final full app run green; native/device and live-backed phone checks remain separate.
- The open-bike lock-wait approval race and definite no-write failure classification are fixed. Revision conflicts preserve the draft until explicit discard; ordinary focus/foreground/same-owner auth refresh preserves form values, while account/access changes and unavailable sources clear them. Actual three-editor lifecycle tests cover these transitions.

Focused command: `node --import tsx --test src/domain/bikeMaintenance.test.ts src/data/bikeMaintenanceDemo.test.ts src/data/bikeMaintenanceApi.test.ts src/data/bikeMaintenanceLive.test.ts src/data/bikeMaintenanceState.test.ts src/data/bikeMaintenanceLifecycle.test.ts src/screens/bikeMaintenanceModel.test.ts src/screens/bikeMaintenanceForms.test.ts src/screens/bikeMaintenanceRecovery.test.ts`.


### Final-review receipt recovery repair

The reviewer reproduced an archived-book recovery link disappearing and a deleted completion task blocking the original request. Root approved a bounded correction: global/list/detail receipt controls and source-independent pending views. `createMaintenanceSubmissions.retry` accepts only an existing request id, reuses the immutable tuple, and refuses absent keys rather than creating new work. Completion metadata is cloned when captured. Actual screen/provider-callback/demo-store tests cover saved archive receipts, deleted-task tombstones, erased-book tombstones and a never-saved request refused for missing source, for both work and tasks; outcomes remain visible after clearing. Six loader tests show work/task recovery performs zero book/task reads for missing or archived sources. SQL remains unchanged at SHA583CC81E.


## Final local completion — 03/12/2026

Root reports 4,579 app tests passed with one existing skip, whole-project typecheck/lint/export green, and the clean committed lockfile verifying `cross-spawn` 7.0.6. Independent final receipt-recovery review is clear; all 50 focused maintenance tests pass. The earlier 145-migration, 15-compatibility-group, six-concurrency-case and 1,727-parity-case local PostgreSQL results remain applicable at unchanged migration SHA583CC81E.

Synthetic browser phone checks at 390px and 320px passed the member flow from unknown kilometre status to due, atomic completed work preserving the current reading, editing and removed-bike archive/read/delete. Family created a bike, set a date-only due task and completed an inspection. Switching member excluded the Family notebook. Root is correcting the small archived-notebook delete confirmation wording separately; that final copy verification belongs to root's batch record.

The text/history/task/odometer increment is complete locally. Native-device keyboard/accessibility/offline/auth verification, live-backed phone checks, hosted deployment and activation remain separate. Export, attachments, automatic reminders and costs remain unbuilt follow-ons. Root owns the sixth-batch verification record and release decisions; this update changes only this plan and the G01 spec.
