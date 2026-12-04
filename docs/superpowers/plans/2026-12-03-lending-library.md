# Lending Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Root owns independent review and release. Independent spec review passed; root released core/SQL work, then provider/UI integration after checkpoint `3a7cb20871088fb8ee4dec72f100c25be6f14049`. No subagents, worker commits or hosted actions.

**Goal:** Offer a member-owned item, agree one current loan, and record physical handover and owner-confirmed return without exposing private custody information.

**Architecture:** A dedicated item/loan domain, bounded catalogue and participant reads, transactional RPCs and minimal exact-request receipts. One active custody slot per item; a separate redacted settlement projection preserves return actions after discovery access changes. In-memory, actor-scoped provider sessions guard asynchronous work and uncertain retries.

**Tech Stack:** Existing TypeScript/React Native/React Navigation, Expo 58, Supabase/Postgres and Node/tsx tests. No dependencies, media pipeline, notifications or native configuration changes.

**Spec:** `../specs/2026-12-03-lending-library-design.md`

## Global constraints

- Migration `20271101190000_lending_library.sql` was created through the required CLI workflow and independently reviewed. Its frozen SHA256 is `BF43BB25E56200536F0CB7A5FA335466055AF7FB568C56939181144524F1B587`; UI integration does not change it.
- One physical item/indivisible kit, one active custody slot. No quantities, future booking calendar, club custodians, payments, photographs, notifications, website inventory or new dependencies.
- Catalogue/current lending: existing auth account, approved non-Family actors, current audience/source/blocks/reports and posting-rules checks. No bus-derived or new private-chat entitlement.
- Condition acknowledgement precedes owner handover. Borrower return claim and elapsed due date never restore availability. Owner receipt returns the item to Paused.
- No timed retention, cron jobs or legal retention assertions. Deliberate per-participant history removal and auth deletion follow the spec exactly.
- Do not copy personal notes into ClubData, persistent caches, analytics, logs, public endpoints or canonical-payload receipt blobs.
- Receipt storage deliberately has no application timestamp or extra audit metadata: actor/key, operation, digest and minimal outcome references are enough for exact reconciliation. Item/loan transition times remain on their own records; consumed tombstones remove the digest and outcome references too.
- Root owns shared-file coordination, test-runner registration, combined suite, frozen phone verification, commits/push and hosted deployment. This worker never stages tool artifacts or another lane's work.

## Review focus

1. A current loan survives a block/report/chapter move without reviving the counterparty's profile or authored notes. Task 1/2 projection tests.
2. Account deletion races handover and leaves no false Returned/Available outcome or retained deleted-party identity. Task 2 real independent-connection tests.
3. Unchanged member object replacement preserves valid work; loss/restoration invalidates old callbacks, including the SDK's internal auth await. Task 3 real SDK transport tests.
4. Removal of one's terminal view does not imply erasure of the other participant's record, and old create/action keys cannot recreate erased content. Task 2/3 receipt/erasure tests.
5. A long item name, refused message action, overdue anonymous custody and uncertain save remain understandable and usable at 320px. Task 4 root phone checklist.

## File and interface map

Create (during implementation only):

- `src/domain/lending.ts` / `.test.ts`: records, transitions, projections, validation and canonical inputs.
- `src/data/lending/lendingApi.ts` / `.test.ts`: strict RPC boundary/parser and request fingerprints.
- `src/data/lending/lendingDemo.ts` / `.test.ts`: transaction/receipt/projection parity using fictional in-memory data.
- `src/data/lending/lendingLive.ts` / `.test.ts`: current actor, captured-token guarded transport and RPC calls.
- `src/data/lending/LendingProvider.tsx`: owner/mode scopes, source revisions and retained immutable submissions above authority rendering.
- `src/screens/lending.tsx`, `lendingUi.ts`, `lendingUi.test.ts`: list/detail/form/loan/history flows and final async consumer guards.
- `supabase/migrations/20271101190000_lending_library.sql`, `supabase/tests/lending_library_test.sql`, `scripts/test-lending-concurrency.mjs`: schema/RPC/account removal/moderation and actual concurrent transactions.

Narrow coordinated changes later: Help entry, navigation types/registration, provider composition, `src/domain/reports.ts`/existing moderation adapters and database function types. Root owns PRODUCT/ledger/handover and shared suite registration. No private-bike-maintenance files.

Public model contracts:

```ts
type ItemState = 'listed' | 'paused' | 'archived';
type LoanState = 'requested' | 'reserved' | 'out' | 'return_claimed' | 'withdrawn' | 'declined' | 'cancelled' | 'returned';
type LoanAction = 'withdraw' | 'decline' | 'accept' | 'acknowledge' | 'cancel' | 'handover' | 'claim_return' | 'withdraw_return_claim' | 'confirm_return' | 'remove_my_history';
type LendingCommand = { requestId: string; operation: string; itemId?: string; loanId?: string; expectedRevision?: number; input: unknown };
type LendingResult = { itemId?: string; loanId?: string; revision?: number; state?: ItemState | LoanState; removed?: true };
```

`LendingItemInput` has only category/title/description/area/audienceChapterId/state. `LoanRequestInput` has dueOn and expectedItemRevision; borrower id is absent. Accept input has only conditionNote; dueOn comes from the request. Claim/confirm inputs have only their actor-attributed conditionNote. All other action input objects are empty. Reject unrecognised fields/actions. The spec defines output projections and exact text limits; types must distinguish catalogue, full participant and redacted settlement outputs rather than returning a shared full row.

## Task 1: Domain consent, state and private projections

**Interfaces:** `itemProblem(ctx,input,existing?)`, `loanRequestProblem(ctx,item,input)`, `loanActionProblem(ctx,item,loan,action,input)`, `applyLoanAction(...)`, `catalogueItem(ctx,item,loans)`, `loanView(ctx,item,loan)`. Context carries current member/auth existence, members, blocks, open reports, chapter and Melbourne date; time is injected.

- [ ] Write red tests for every row of the spec transition table. Assert borrower cannot accept/hand over/confirm; owner cannot request as another member or acknowledge for them; self-borrow refused.
- [ ] Write red tests for frozen due/condition revision, past-due requests, today/future real Melbourne dates with a seven-day default and no fixed horizon, archive/takedown before collection, pauses and duplicate borrower requests. Item edits with active custody are refused; an item changed before acceptance requires a new reviewed request.
- [ ] Write red tests: return claim/overdue remains unavailable; owner confirmation returns Paused while preserving prior archive/takedown; matching explicit List restores availability only with no active custody and an eligible non-archived source.
- [ ] Write red projection tests for both block directions, reported item, chapter move, Family/suspension, anonymous/deleted party, own versus counterparty condition notes and denied private-chat access.
- [ ] Run `node --import tsx --test src/domain/lending.test.ts`; record meaningful expected failures, then implement the minimal pure functions and rerun green.
- [ ] Test terminal-view removal and auth erasure transformations independently; assert no name/contact snapshots and no fabricated return. No production writes in this task.

## Task 2: Atomic storage, moderation, erasure and receipts

**Consumes:** Task 1's exact states/limits and permission order. **Produces:** RPCs `lending_items_page`, `lending_item`, `my_loans_page`, `lending_loan`, `create_lending_item`, `update_lending_item`, `set_lending_item_state`, `request_lending_loan`, `act_on_lending_loan`. Mutations accept `p_request`; source mutations accept `p_revision`. Reads return only the documented projection. Item takedown uses the existing moderated-content flow.

- [ ] Write `lending_library_test.sql` first on a new disposable local clone; run with ON_ERROR_STOP and record missing-function/failed-invariant red evidence. Never mutate a root template.
- [ ] Implement RPC-only item/loan/receipt tables, RLS/no direct grants, exact canonical fingerprints and minimal results, item lock + one-active-custody constraint. Follow actor/request→item→stable loan lock order; recheck actor auth existence, eligibility, source/revision and counterpart rules after waits.
- [ ] Cover request/accept/ack/handover/claim/confirm and all terminal paths; test every invalid actor/state transition, stale revision, altered receipt payload, retry after source restriction, and unknown-field refusal.
- [ ] Add `lending_item` report target/snapshot/resolution without loan contents. Take down atomically cancels uncollected commitments while leaving actual custody untouched. Test board cannot obtain loan notes or confirm return.
- [ ] Implement additive account-delete handling, not a replacement of `private.forget_member`: scrub deleted-party refs/authored text/receipts, cancel uncollected commitments, permanently remove owned catalogue data, preserve anonymous actual custody and survivor-owned record as specified. Test actual auth-user deletion, not only a changed member label.
- [ ] Implement per-participant terminal-history removal and minimal consumed-key tombstones. Test both participants removing, either account erased, removed-create/action retries and malformed/reused keys; no reconstruction or old-note response.
- [ ] Create a real multi-connection script using the existing local psql harness approach with PGHOST/PGPORT/PSQL support. Prove overlapping acceptances yield one active loan; cancel versus handover has one legal outcome; auth erasure/membership loss while waiting refuses stale handover; return versus archive stays paused/archived; exact concurrent retry produces one transition. Use fictional random fixtures and deterministic lock-wait observation, with cleanup.
- [ ] Run dedicated SQL and concurrency green. Supply root the exact filename/commands for normal-runner registration. No hosted migration or commit.

## Task 3: Demo/live adapters and retained command sessions

**Interfaces:** `listItems(query)`, `getItem(id)`, `listMyLoans(query)`, `getLoan(id)`; `execute(command): Promise<LendingResult>`; `pendingCommand(): immutable command/result state | null`. Use page limit 30, bounded maximum 100 and opaque keyset cursor. No full-club loan load.

- [ ] Write failing strict-parser tests for unknown states, absent fields, invalid revisions/dates and forbidden sensitive fields on catalogue/settlement projections.
- [ ] Write matching demo/SQL cases from Tasks 1/2 as a documented matrix. Sequential receipt/custody cases may use dedicated fixtures rather than forcing them into the one-action parity harness; root decides shared-case registration.
- [ ] Write red session tests: synchronous double tap; lost reply; later authority refusal retains uncertain original request; restored account reconciles once; screen unmount does not discard request; history removal tombstone does not permit recreation.
- [ ] Write actual installed-Supabase synthetic-fetch tests for generation invalidation during internal token awaits, pinned initiating identity, late read response and final screen continuation. No hosted requests. Also test unchanged profile-object replacement and coalesced sign-out/sign-in recovery.
- [ ] Implement focused adapters and provider lifetime using existing proven patterns. All writes stay frozen on uncertainty; reads invalidate immediately on actor/mode/chapter/eligibility/block/report changes. Reject stale pages and old error completions.
- [ ] Run domain/API/demo/live/session tests green. Supply root parity evidence. Do not add raw private loan data to ClubData or persistent storage.

## Task 4: Existing Help entry and complete phone flow

**Routes:** `LendingLibrary: undefined`, `LendingItem: {id:string}`, `EditLendingItem: {id?:string}`, `MyLoans: undefined`, `LendingLoan: {id:string}`. Approved member stack only; no Family or public route. The provider survives screen and authority-branch unmounts.

- [ ] Before edits, read the Impeccable craft floor and current PRODUCT/DESIGN; preserve existing components, tokens and logo. No redesign or new tab.
- [ ] Write red controller tests for accepted-condition acknowledgement, owner handover versus acceptance, claim versus confirmed receipt, current permission loss, scoped list loading/error, uncertain-write navigation and history-removal copy/outcome.
- [ ] Implement the complete entry→item→request→owner acceptance→borrower acknowledgement→owner handover→return claim→owner receipt flow, plus owner item controls and participant history. Exact consent labels from the spec; never imply booking/handover/return happened automatically.
- [ ] Add redacted settlement screens with only permitted actions and neutral unavailable-counterparty copy. Current conditions appear only in the permitted participant projection. Render blocked contact as explanation, never an alternative messaging route.
- [ ] Provide the root phone recipe for 390×844 and 320px: available item, paused/archived item, pending requests, accepted-not-acknowledged, out/overdue, claimed/damaged return, confirmed receipt, stale revision, uncertain response, missing auth, blocked/reported source and erased-counterparty settlement. Include long titles and no-results/retry states.
- [ ] Run focused tests, whole typecheck, scoped lint and diff-check. Perform a bounded Impeccable critique/audit/polish pass; root owns frozen demo/live screenshots and any single follow-up fix pass.

## Task 5: Independent review and root integration

- [ ] Self-review spec coverage: each permission, lifecycle, erasure and concurrency rule maps to a green test; distinguish observations from proposed product policy. Record any unresolved policy decision explicitly rather than inventing a legal retention period.
- [ ] Deliver changed files, exact red/green evidence, demo/SQL parity matrix, real concurrency results, auth-race tests and phone recipe to root's fresh independent reviewer. Fix Critical/Important findings first.
- [ ] Root registers the suites and performs complete unit/SQL/type/lint/frozen-phone checks. No worker commit/push/hosted action. No milestone claim until the whole agreed scope is verified.

## Draft self-review

At drafting time this plan contained no implementation or migration. Root has since released implementation in reviewed phases. State/projection tests cover the current-loan slice; SQL includes account deletion, consumed keys and real concurrency; adapters include transport and consumer generation boundaries; UI includes settlement and personal-history removal. No future reservations, timed cleanup, reminders or website inventory were added.

## Integration checkpoint

Core and SQL were independently reviewed before UI work. The app-level LendingHub now retains account/mode-scoped uncertain commands above the keyed club tree. Actual account erasure drops the erased actor's in-memory registry; ordinary sign-out or access loss retains it. Provider, source-hook and real-screen tests execute the shipped source with native leaves stubbed, alongside the pure domain/session and real installed-SDK tests. They cover old callers invoked after persona replacement, harmless profile replacement, immediate auth callback gating, settlement redaction, foreground rereads, exact retry after source loss, consumer continuation races and deletion ordering.

The original checklist records planned acceptance coverage. Worker execution evidence and root's final phone/review outcomes are recorded separately; no checkbox here substitutes for frozen 390/320px verification. Root owns the shared parity/runner files and the combined release gate.
