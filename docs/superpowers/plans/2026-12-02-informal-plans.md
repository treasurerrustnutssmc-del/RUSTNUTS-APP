# Catch-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. No subagents in this lane; root provides independent review.

**Goal:** Members create, answer and cancel private informal plans with explicit expiry.

**Architecture:** Separate plan/answer records within existing SocialProvider. Reuse Help audiences, report handling and UI primitives. No ride/chat/media side effects.

**Tech Stack:** Existing Expo/React Native/TypeScript, local PostgreSQL/Supabase RPCs, Node tests.

**Spec:** `docs/superpowers/specs/2026-12-02-informal-plans-design.md`

## Global constraints

Approved non-Family only; own chapter/whole club; frozen audience; owner planning only; no reopening; no automatic messages; no native dependencies. Root reserves `20271101170000_informal_plans.sql`. Preserve other lanes. Navigation owner applies exact additions. No commits/push/deploy/install.

## Review focus

Exact receipt retry after loss of response; late answer versus cancellation/expiry; a hidden respondent leaking through counts; stale session write dispatch; schedule lock surviving cleared answers.

## Task 1: Domain and demo/API contracts

Files: new `src/domain/social/informalPlans.ts`, tests; new `src/data/social/informalPlansDemo.ts`, `informalPlansApi.ts`, tests; extend social context/provider and demo report state.

- [x] Write failing tests for lifecycle, current visibility, safe responses, exact retry and revision/race rules.
- [x] Implement typed plan/input/detail/page structures and pure permission/validation/state helpers.
- [x] Implement demo mutations and strict live JSON/RPC mappings; add deferred read/write ownership tests.
- [x] Run focused tests to green.

## Task 2: Database and moderation

Files: reserved migration170, `supabase/tests/informal_plans_test.sql`; existing content report type/demo switches only.

- [x] Write synthetic SQL tests and observe missing-function failure in own local clone.
- [x] Create migration with cached Supabase CLI; implement RPC-only tables/reads/writes with locked revisions, exact receipt and current visibility; extend existing reporting without changing its authority.
- [x] Apply migration locally and run new + original Help/report tests; hand root exact shared parity cases and filename.

## Task 3: Finished member flow

Files: new `src/screens/informalPlans.tsx`, model and tests; existing `src/screens/help.tsx`; SocialProvider integration. Navigation by V02 owner.

- [x] Read craft floor and current Expo docs; reuse tokens/primitives/date fields.
- [x] Build paged Upcoming/Mine, fresh detail with answers/clear/cancel/report/contact, create/edit with exact retry and locked fields.
- [x] Clear private content on stale access/account/failure; check expiry at focus and timer; inline recoverable errors.
- [x] Run typecheck, scoped lint, focused unit/SQL and diff checks.

## Task 4: Handoff

- [x] Record red/green evidence, exact files/tests and honest native limits.
- [x] Send root review packet and synthetic phone journeys; fix reported Important review findings.
- [x] Independent re-review: no remaining Critical/Important findings in D04 scope.
- [ ] Root combined checks and final phone/live review.

Self-review: plan covers usable create/read/answer/clear/cancel rather than isolated backend; all private mutation/read authority remains current and SQL enforced. Root approved the audit approach before implementation. This written spec/plan was sent before product code.

## Verification and review packet — 03/12/2026

Red-first evidence: domain/API modules and SQL RPCs initially absent; a definitive create-refusal test exposed an unnecessarily trapped draft; a changed PostgreSQL session time zone exposed noncanonical receipt timestamps. Green implementation releases only confirmed pre-insert validation refusals, retains ambiguous/authority-failed receipts, and stores canonical UTC initial instants independently of edits or connection time zone. Receipt keys are scoped by owner in both demo and SQL.

Latest focused command (46 passing): `node --import tsx --test src/domain/social/informalPlans.test.ts src/data/social/informalPlansApi.test.ts src/data/social/informalPlansDemo.test.ts src/data/social/informalPlansLive.test.ts src/screens/informalPlansModel.test.ts src/domain/reports.test.ts src/data/social/demoHelpPosts.test.ts src/data/social/demoSocialActions.test.ts src/screens/helpPostsModel.test.ts`.

Migration `20271101170000_informal_plans.sql` applied fresh to disposable `informal_plans_170_final`, cloned from immutable `integrated142final_clean`. `supabase/tests/informal_plans_test.sql` and existing `help_requests_test.sql` pass. Existing `member_content_rules_test.sql` passes when streamed with transaction rollback and its Unix-only output redirect removed for Windows; source test is unchanged. No hosted SQL or real member records were used. SQL expiry, receipt, audience, authority, grants, block/count identity and unchanged message-count assertions are included. Root registered the suite and reports 23 new shared cases passing across demo and SQL, with full SQL parity at 1,699 cases. These local sequential tests alone do not claim overlapping-session proof; the independent reviewer separately supplied a five-case, two-connection concurrency harness for root to retain/rerun.

Independent review fixes: `informalPlansLive.ts` checks the current auth session, pins its initiating JWT on a dedicated RPC transport, and checks generation immediately before underlying fetch and after the response. Immediate auth events plus membership/unmount changes invalidate captured operations, including A→B→A. Root requested the stronger final dispatch guard after the initial token-pinning fix: the installed Supabase deferred-token regression first failed because one stale A request reached fetch; it now passes with zero underlying fetches after A→B→A and preserves A's uncertain create receipt. The actual production transport regression also exercises the SDK's internal token await and confirms same-account success. Other deferred tests refuse dispatch before preflight completes. Live report integration reads the current plan, validates the target, and calls existing moderation under the same captured authority. Six adapter tests pass. No SQL or RPC signature changes were needed.

Edit errors expose an explicit confirmed refresh that discards unsaved values and loads the current revision. Saving an existing edit returns to its existing detail screen via `popTo`; creating still replaces the create form. Root's preliminary 390/320 preview journeys exercised list/answer/clear, pre-answer editing, a second member answering then clearing, permanent schedule lock, owner cancellation and retained Mine history. Final frozen export, re-review and device/live checks remain root-owned.

Global `npm run typecheck`, scoped Expo lint over all 19 owned TS/TSX files, and `git diff --check` passed. Independent re-review confirmed all three Important fixes, 17 D04-specific focused tests, scoped lint and typecheck; no remaining Critical/Important findings in the reviewed scope. No new dependencies, native features, assets, automatic messages, official-ride records or permission expansion. Native keyboard, screen reader, offline/session events and hosted live behaviour are not claimed tested by this lane.

Phone review path: Help → Catch-ups → seeded Coffee/Shed plan; new future Melbourne start/end; I’m in/Maybe/clear; own edit before another answer, then read-only meeting/time fields after another answer is cleared; cancel → Mine; report hiding; Family exclusion; current chapter/both-direction blocks; uncertain create retry after navigation; stale edit Refresh; back after saved edit returns to list.
