# Ride labels implementation plan

> **For agentic workers:** Use superpowers:executing-plans inline. Root coordinates independent review, PostgreSQL execution and visual verification.

**Goal:** Allow one existing ride to carry its host chapter and Whole club/external labels without duplicating the ride or changing host authority.

**Architecture:** Keep category for authority; optional canonical labels and guestsWelcome describe visibility and welcome information. Central helpers drive filters, display and external-event checks; matching SQL keeps old RPC clients compatible.

**Tech stack:** Existing Expo/React Native, TypeScript, Supabase PostgreSQL/RPC and Deno feed functions. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-02-ride-labels-design.md`.

## Global constraints

- Preserve ride IDs/RSVPs, existing host authority and the old save_ride RPC.
- Existing buttons remain in one form; no wizard, native dependency or access/RSVP relaxation.
- Migration uses reserved `20271101020000_ride_club_visibility.sql`; no production/database writes, deploys or commits.
- Avoid concurrent shop, avatar and privacy files except narrowly owned Ride type/database/LiveClubProvider sections.

## Review focus

- Old rows and old clients must retain their established semantics and added labels on ordinary edits.
- Label order, combined host labels and category disagreement must never widen edit authority.
- Combined/repeated calendar labels must preserve IDs and takeover rules; invalid feed input must not cancel rides.
- Whole-club North rides must appear on West defaults and the unchanged website without duplication.
- Public app-ride notes must contain generated metadata only; guestsWelcome never changes policy.

## Tasks

- [x] Add red tests for label fallback/validation/toggling, calendar and Home matching, host permissions, external semantics and labelled save arguments.
- [x] Implement `rideLabels`, deterministic primary-label/validation helpers, labels/guests fields, demo/save adapters and calendar/live matching. Keep authority on category.
- [x] Add red parser/sync tests for combined/repeated labels and conflicting input; implement complete-label parsing and payloads without changing ride identity.
- [x] Implement the reserved SQL migration: columns/check, canonical helpers, old/new save RPC, sync preservation, ride JSON/Family/public projections, push visibility and external-event eligibility. Add focused SQL tests and parity cases for root's database runner.
- [x] Update existing form buttons, guest toggle and readable labels across ride surfaces; preserve next-leg selections and adapter data. Read Impeccable craft floor before UI changes.
- [x] Run focused tests, TypeScript and lint; inspect the diff and record all results. Root runs database/full-suite/device checks and independent review before release.

## Execution record

- Root approved the final labels/host design after Jeff clarified multi-selection and separate guest welcome/supporting another club concepts.
- Consumer audit completed before implementation. Supabase changelog and database-function documentation checked; a new RPC name avoids unsupported overload ambiguity.


### Client and import verification — feature audit agent

- Red phase: four behavioral tests failed for cross-chapter visibility, Supported live matching, forged primary category and saved metadata. Two additional parser/sync regressions failed for combined labels and conflicting-host feed rejection.
- Final focused run: `node --import tsx --test src/domain/rideLabels.test.ts src/domain/rides.test.ts src/domain/newRide.test.ts src/domain/liveRide.test.ts src/domain/rideLegs.test.ts src/domain/big4.test.ts src/domain/invites.test.ts src/domain/assistant.test.ts src/domain/rideReplay.test.ts src/data/rideLive.test.ts src/data/liveData.test.ts src/data/ics.test.ts src/data/syncRides.test.ts` — **188 passed, 0 failed, 0 skipped**.
- Shared demo parity plus the then-current label tests: **1,633 passed, 0 failed**. Eight new shared cases exercise valid host/club/external selections, category disagreement, chapter authority, duplicates and conflicting/empty selections. `scripts/parity-sql.mts` uses the new RPC only when optional metadata is supplied, preserving the old wrapper coverage.
- `npm run typecheck`, `npm run lint`, and `git diff --check` passed after the client/import changes. The import tests run the actual Deno-shared parser/sync implementation via Node and are included in the normal `npm test` glob.
- Reviewed source using Impeccable craft-floor and React checklist: checkbox roles/checked state, existing 44px targets, wrapping choices, derived primary category, functional updates, no added fetching or dependencies. Visual/device results belong to root's coordinated pass; this agent has not claimed a device test.
- Release-readiness agent owns the SQL migration, SQL test and test-db entry; it reported its dedicated local PostgreSQL test green. Root still coordinates independent review, broader SQL/parity and full-suite verification.
- UI copy discloses that guest welcome appears on the website when the existing Website switch is on. Guest information changes no signup, membership, RSVP, chat or safety gates.

### Database verification — release-readiness agent

- Created the migration with Supabase CLI, then renamed it to the reserved `20271101020000_ride_club_visibility.sql`. No hosted command was used.
- RED: the dedicated SQL test failed on the missing `save_ride_with_labels` RPC before migration. GREEN: it passed after applying the migration to a new synthetic database on local PostgreSQL 17.12 (`127.0.0.1:54329`).
- A separate clean local database applied all 130 current migration files successfully. Fresh copies passed `app_rides_test.sql` followed by `ride_labels_test.sql`, plus `rides_test.sql`, `push_test.sql`, `club_invites_test.sql`, `family_view_test.sql`, `attendance_rules_test.sql` and `performance_test.sql`.
- Generated shared SQL parity passed **1,614 cases**, including the eight new ride-label cases and ten cancelled-order archive cases. This executed the actual database functions, not just the demo rules.
- The dedicated checks cover invalid/duplicate/multidimensional label arrays, deterministic host and canonical ordering, original and new host authority, anonymous/pending/Family/member refusals, old RPC preservation, same ID/RSVPs, cross-chapter push without duplicates, generated public notes without private text, Family/chat metadata, external Big4/outgoing-invite restrictions and incoming linking, safe sync failure and takeover preservation.
- `npm run typecheck`, `npx expo lint` and `git diff --check` passed after the SQL/client integration. The Windows test runner changed `/dev/null` to `NUL` only in temporary SQL copies; repository test content stayed portable.
- Test databases and logs remain under the `rustnuts_ride_labels_*` prefix and `C:\Users\trish\.codex\tmp\rustnuts-pg-checks\ride-labels` for root's independent review. These are synthetic local data only; no production record, migration, notification or schedule was changed.

### Release boundaries and outstanding work

- No production data changes, deployments or commits occurred. The reported 5 December ride remains unchanged until an authorised edit supplies North + Whole club, or its calendar label is updated and imported by the new sync function. Deployment order: migration first, then sync-rides/client; old clients remain compatible but do not themselves gain multi-label filtering.
- No native APIs, dependencies or permissions were added for ride labels; this is expected to fit a JS/backend release, subject to the root release check.
- Gallery same-timestamp pagination remains a separate documented repair. This ride feature does not fix it.
- Existing rides can already change category after a Big4 designation. This feature changes designation/invitation eligibility when chosen; it does not add an unrelated retrospective edit restriction.
