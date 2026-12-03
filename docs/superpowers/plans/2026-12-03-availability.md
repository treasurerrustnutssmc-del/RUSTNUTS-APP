# Availability implementation plan

> Use Superpowers executing-plans task by task. Root owns integration and independent review; this worker spawns no agents and makes no commits.

**Goal:** Explicit, temporary ride/help/social availability with audience, bounded expiry and current access.

**Architecture:** New isolated domain, demo store, strict RPC parser, pinned live transport, async controller/provider and callback-driven screen. RPC-only database table with expected revision.

**Spec:** ../specs/2026-12-03-availability-design.md

- [x] Write domain/demo tests (eligibility, audience, explicit choice, exact expiry, current owner, bilateral blocks, lost membership, revision conflicts); run red, implement domain/availability.ts and data/availabilityDemo.ts, run green.
- [x] Write API/transport/state tests (malformed data, auth replacement at await/fetch/response, access A-B-A, concurrent read and stale write); run red, implement data/availabilityApi.ts, availabilityLive.ts and availabilityState.ts, run green.
- [x] Write isolated supabase/tests/availability_test.sql; run red on unique disposable local DB; implement reserved 20271101240000_member_availability.sql; run green with full current schema and Supabase stubs. Add domain/shared-case helper for root parity integration if useful.
- [x] Implement data/availabilityProvider.tsx and screens/availability.tsx; use existing primitives, owner/account lifecycle and contact routes, no shared-file edits. Provide root integration contract.
- [ ] Run feature tests, typecheck/lint and Impeccable critique/audit/polish source pass; provide all evidence and limitations to root for phone-width and independent review. Recheck shared usage; cease implementation below15% remaining.

Owned files all availability-prefixed plus these docs and the reserved migration. Do not edit shared App/navigation/providers/parity/test runner/PRODUCT/DESIGN.

## Execution ledger, 03/12/2026

- Design choices and exact interfaces sent to root before implementation; root accepted the profile-based block/report/contact route and owns navigation/shared integration.
- Domain/demo tests failed with missing modules, then passed after implementation. API/live/state tests likewise ran red before production modules. New network-result uncertainty regression ran red (`Failed to fetch` was unhelpful), then green with an explicit Refresh instruction and no automatic retry.
- SQL test ran red on the complete baseline because the RPC did not exist. First implementation exposed a transaction clock issue: save used clock_timestamp while read used fixed transaction now. A materialized current read instant fixes immediate same-transaction reads; the isolated suite then passes.
- 36 focused tests pass: 11 domain/demo/parser/session/read-state tests plus 25 shared parity cases through the actual demo store. `node --import tsx --test src/domain/availability.test.ts src/data/availabilityApi.test.ts src/data/availabilityDemo.test.ts src/data/availabilityLive.test.ts src/data/availabilityState.test.ts src/data/availabilityParity.test.ts`.
- Focused eslint passes with zero warnings/errors. Full typecheck passed after changing AvailabilityFunctions from interface to type alias (required by the installed Supabase generic schema); root is running final combined checks after shared integration.
- Disposable local PostgreSQL17 database `rustnuts_availability_20261203_01`, port54329: baseline migrations through230000, supplied Supabase stub/testdefaults, reserved availability migration and isolated SQL test pass. No hosted access. A two-process psql race with expectedRevision0 returned exactly one success and one `Your availability changed. Refresh before trying again.`, leaving one note at revision1.
- Shared adapters live in data/availabilityParity.testkit.ts; 25 case definitions in docs/superpowers/availability-parity-cases.json handed to root for the authoritative parity.json and SQL runner.
- Source Impeccable critique/audit/polish performed in-thread under the no-further-agents assignment. Existing visual world, stencil primitives, labelled fields,48px Choices, full text rows, exact expiry, inline confirm and loading/error/empty states preserved. No bespoke artwork, animation or new dependency. This is a source pass: root still owes390x844 demo/live render inspection and fresh independent review. Installed device, hosted migration and member release remain gated.
- Shared usage checked during work:42% remaining; root later reported41%. No reset or paid service.

## Fresh review correction: visible availability lifecycle

- Important finding verified: the original provider only advanced local expiry, and navigation focus did not cover returning to an already-open screen after app/browser background. Incoming blocks are absent from the live outgoing-block key, so a peer note could linger despite authoritative withdrawal/block/suspension.
- Added a pure lifecycle controller and five regression cases using the actual demo API and read-state controller. Tests ran red before implementation and now pass for withdrawal, incoming block and suspension during background, visible refresh when local keys do not change, and late hidden responses/timers.
- Provider combines AppState activity with screen focus. Losing either invalidates pending work, clears rows and cancels polling. Resume reads before showing notes. A visible screen refreshes30 seconds after each settled read; globally mounted hidden availability sends no reads. No automatic writes or retries.
- Screen focus lives outside the session-keyed form, avoiding a remount/focus cycle. Android blur/focus covers notification-drawer inactivity. Current RN0.88 AppState/React Navigation docs and installed react-native-web AppState visibilitychange implementation were read. Exact native/browser event delivery still needs rendered/device confirmation; root had already passed390px and320px create/end UI before this correction.
- Verification after correction:41/41 focused availability tests pass; affected-file ESLint passes. No SQL/shared-file edits or full-suite run. Root notified for re-review.
