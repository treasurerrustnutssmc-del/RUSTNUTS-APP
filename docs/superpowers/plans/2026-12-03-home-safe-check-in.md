# Voluntary Home-Safe Message Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Root coordinates independent review and any parallel ownership. Steps use checkbox syntax; all remain unexecuted until root opens implementation.

**Goal:** A member explicitly sends a timestamped home-safe message to 1–5 chosen private-chat recipients, with atomic exact retry and no tracking or absence inference.

**Architecture:** Ordinary DM messages remain the content and notification system. A narrow request receipt wraps current open-DM/message functions; a session-owned controller and one screen expose selection, preview, send and receipt recovery. No safety-status table or public projection.

**Tech Stack:** Existing Expo58/React Native/React Navigation, installed Expo Crypto, TypeScript, Supabase RPC/PostgreSQL17 and Node tests. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-03-home-safe-check-in-design.md`

## Global constraints

- Design/plan only until root authorises implementation; obtain a unique migration reservation from root, then generate it using the repo Supabase CLI workflow. Do not create one now.
- No actual outgoing messages, notification delivery, hosted writes, deployment, accounts, spend, commit/push or native build in this lane without root's applicable release coordination. Existing push activation stays unchanged.
- 1–5 distinct explicitly selected DM-eligible members. Nobody preselected; Family/Introduced/pending permissions unchanged; no group/ride/chapter broadcast.
- Fixed body and formatting from the spec; Send captures current UTC time once, shows it in preview, and accepts no backdated field. First commit only within 30 minutes and at most two minutes in the future; successful receipt replay has no such expiry.
- Existing message privacy, removal/reporting and notification preferences apply. No location, ride details, attachment, free text, automatic send, absence interpretation or emergency/delivery promise.
- One pending attempt per account/session, immutable recipients/time/request key, explicit exact retry only. No durable/background outbox; no private attempt in ClubData/storage/logs.
- Root owns PRODUCT/DESIGN/ledger, shared parity/test-db runner, CommsBubbles route protection and final activation decisions. G03/V12 and generic chat refactoring stay out of scope.

## Review focus

1. Lost response, navigation and source-ride deletion: existing request remains checkable; no new key or source dependency (Tasks2–4).
2. Block/approval/account deletion while waiting: new message respects the committed ordering; no partial batch or stale-auth dispatch (Tasks1–3).
3. Thirty-minute/two-minute boundary while queued for a lock: wall-clock validation happens after waits, successful old receipts remain resolvable (Tasks1–2).
4. A→B→A during the installed SDK's token await: zero stale fetches and no old names/result in the new session; same-owner refresh preserves the attempt (Task3).
5. Removed/edited/reported messages and lost receipt response: no resurrection, copied private body or false delivery status; ordinary retention rules still apply (Tasks2–4).

## Files and contracts

| Owner files | Responsibility |
| --- | --- |
| New `src/domain/homeSafe.ts`, `.test.ts` | Selection/count rules, canonical intent, fixed body/time, exact error/result types. Reuse `directProblem` and posting rules. |
| New `src/data/chat/homeSafeDemo.ts`, `.test.ts` | Receipt registry around existing demo openDirect/sendMessage, atomic working-copy commit and deletion/replay outcomes. |
| New `src/data/chat/homeSafeApi.ts`, `.test.ts` | Strict RPC mapping; no unknown/malformed result called success. |
| New `src/data/homeSafeLive.ts`, `.test.ts` | Auth generation, isolated pinned-token transport and final-fetch protection. |
| New `src/data/homeSafeState.ts`, `.test.ts`; `HomeSafeProvider.tsx` | Immutable foreground attempt, coalescing, outcome state and session ownership. |
| New `src/screens/homeSafe.tsx`, `homeSafeLifecycle.test.ts` | Actual chooser/preview/receipt UI and source/lifetime tests. |
| New reserved migration, `supabase/tests/home_safe_test.sql`, `scripts/home-safe-concurrency.mts` | Receipt/RPC, narrow pair-lock integration for set_block, synthetic SQL and races. |
| Coordinated `src/data/chat/chatContext.ts`, Demo/LiveChatProvider | Add namespaced send/check capability and refresh existing chat lists; do not replace ordinary send. |
| Coordinated App, navigation types/RootNavigator, Me and rides screens | Provider placement inside ChatProvider, one route, two deliberate entry points. |
| Root's parity files, test-db runner, CommsBubbles and product docs | Submit contracts/cases to root; do not overwrite these during another lane. |

Domain interfaces: `HomeSafeIntent = {requestId:string;recipientIds:string[];declaredAt:string}`; `HomeSafeItem = {recipientId:string|null;conversationId:string|null;messageId:string|null;outcome:'saved'|'removed'|'unavailable'}`; `HomeSafeReceipt = {requestId:string;declaredAt:string;recordedAt:string;total:number;items:HomeSafeItem[]}`. Error categories: `invalid|changed|conflict|uncertain|account_changed` with exact known no-write refusal classification separate from unknown transport errors.

`homeSafeCandidates(me,members,blocks): Member[]`, `homeSafeIntentProblem(intent): string|null`, `canonicalHomeSafeIntent(intent): string`, `homeSafeBody(declaredAt): string`. Body validates finite instant and uses Melbourne formatting; canonical time is UTC milliseconds, recipients sorted with no duplicates.

Chat capability: `sendHomeSafe(intent:HomeSafeIntent): Promise<HomeSafeReceipt>` and `checkHomeSafe(requestId:string): Promise<HomeSafeReceipt|null>`. Live calls `send_home_safe(p_request,p_recipients,p_declared_at)` / `home_safe_receipt(p_request)` through the guarded transport. It does not loop client-side ordinary sends. Demo accepts the same intent, produces ordinary messages in its existing store, and commits only after all recipients pass.

Controller: `begin(recipientIds): Promise<void>` captures UUID/time at the explicit Send event; `check(): Promise<void>` never sends; `retry(): Promise<void>` requires an existing attempt and never allocates; `capture():()=>boolean`, owner/session reset, subscribe/snapshot. State phases `draft|sending|unconfirmed|confirmed|refused`; expose the frozen intent and receipt/error. No separate dismiss-and-resend escape for an unresolved attempt. Definitive refusal or confirmation permits a new intentional action.

Route: `HomeSafe: {sourceRideId?:string}|undefined`; params carry no private draft, recipient, message or request data. Current ride can provide screen context only; recovery does not read it.

## Task1 — Rules and atomic demo behaviour

- [ ] Write failing domain tests for 0/1/5/6 recipients, duplicate/self/missing IDs, sender/target Family/Introduced/pending/suspended, blocks both ways, posting rules, canonical recipient ordering and immutable cloned IDs. Reuse existing refusal words where appropriate.
- [ ] Pin exact body in Melbourne daylight-saving and standard-time midnight examples. Verify Send supplies current time; editable/backdated route input cannot enter intent.
- [ ] Write demo tests using actual existing openDirect/sendMessage: successful two-recipient batch, last recipient refusal leaving zero new messages/chats, equal key/payload once, changed payload collision, two owners same UUID isolated, removed message never recreated, and receipt-only check never writes.
- [ ] Run `node --import tsx --test src/domain/homeSafe.test.ts src/data/chat/homeSafeDemo.test.ts`; observe meaningful red failures, implement the modules, rerun green. Publish one final DemoChatProvider state after success, not a succession of partial setChat calls. Preserve normal chat semantics.
- [ ] Send root shared parity inputs/expected results for these cases before root edits its harness.

## Task2 — SQL receipt and concurrency

- [ ] Read current migrations/account-deletion paths and matching Supabase docs again before SQL implementation. Write `home_safe_test.sql` first and observe missing-RPC failure on an isolated clean local clone. Reserve/generate the migration only after root authorisation.
- [ ] Implement RPC-only receipt/reference tables, auth-owner cascade, nullable source references, exact fingerprint, same-request serialization, and the spec's all-or-none message transaction. Reuse current open_direct_chat/send_message instead of cloning their policy bodies.
- [ ] Add the narrow pair-lock helper and integrate it with set_block without changing its public signature/rules. Verify/document the final auth→owner/request→member→pair lock order after checking existing deletion behaviour. Revalidate after waits; use clock_timestamp for freshness. Deny direct table/helper execution to client roles.
- [ ] Test synthetic grants/anonymous/foreign-owner lookup, collision, deleted auth token, posting rules, target access loss, exact body, array limits, retry after30min, fresh request at exact boundaries, all-or-none inserts and no message recreation after hard/soft removal. Confirm no receipt copied names/body/location.
- [ ] In synthetic fixtures inspect ordinary push_outbox rows: exactly one per saved message/eligible device recipient, no unselected audience, no retry duplicate, blocked/preference-off suppression and unchanged master switch. Do not invoke send-push or any real push network call.
- [ ] Add real two-connection tests with observed lock waits: identical concurrent batch produces N messages and one receipt; collision creates none extra; block-first versus send-first ordering; approval/account deletion during wait; expiry during wait; last-recipient refusal rolls back every prior provisional insert. Use local-only host/database allowlisting and bounded cleanup.
- [ ] Run dedicated SQL/concurrency checks and root-selected chat/block/account-deletion/push compatibility suites plus shared parity. Require exact counts and no deadlocks; return logs and migration hash to root.

## Task3 — Guarded adapters and foreground controller

- [ ] Write red tests for strict receipt UUID/time/item cardinality and cross-owner/request mismatch, unknown/malformed results retaining intent, known no-write refusal clearing intent with visible result, exact retry coalescing and no allocation after missing key.
- [ ] Add deferred tests: Check returns null while a send could still arrive (unconfirmed, never “not sent”); check/success ordering cannot regress confirmed state; leaving/re-entering the screen keeps tuple; source ride deletion does not block; repeated foreground events make zero send calls.
- [ ] Reproduce A→B→A during installed Supabase internal accessToken await: zero underlying fetches. Verify preflight owner/token, explicit captured Authorization, final-fetch and postresponse guards, sign-out/access loss, same-owner SIGNED_IN/profile replacement, and late success after unmount cannot navigate or show old data.
- [ ] Implement namespaced live adapter/controller/provider using current D04/G01/V02 patterns, without refactoring those completed features. Extend chat providers only for the two new capabilities, ensure successful receipt is returned even if a later chat-list refresh fails, and keep old generic send behaviour unchanged.
- [ ] Run new adapter/controller tests, existing chat rules/provider tests and typecheck. Document that app termination/sign-out clears in-memory recovery and never causes background sending; do not introduce storage to hide this limitation.

## Task4 — Complete deliberate UI and review packet

- [ ] Read Impeccable craft floor immediately before UI work; verify installed Expo/RN/navigation docs for touched APIs. Preserve DESIGN tokens, existing member rows and navigation conventions.
- [ ] Write actual-source UI/lifecycle tests: no preselection; 1–5 checked recipients; preview shows exact body/time; Send captures one UUID/time; tap twice sends once; no send on chooser/search/open/focus/foreground/Back; unavailable targets disable new send without silently changing the audience.
- [ ] Implement HomeSafe route/screen and Me/RideDetail entry points. No generic chat draft mutation or automatic openDirect side effect while merely selecting. After success offer current readable chats; show saved/unread limitation, removed/unavailable and unconfirmed/retry states without requiring the original ride. No countdown/alarm/status board.
- [ ] Execute screen+real controller+demo-provider regression for lost response→navigate→ride deletion→exact retry, removed messages, declined new batch and account change. Confirm outcome remains visible after pending state clears and no retry changes recipient set/time.
- [ ] Root coordinates CommsBubbles protection and frozen 390px/320px synthetic previews: long names, 0/5 selections, search keyboard, disabled/busy/error, expired request, success and recovery. Native Android/iPhone checks separately cover hardware Back, app foreground/termination, large text, screen readers and network loss after commit. No outgoing real-member message is a test prerequisite.
- [ ] Run focused tests, full app typecheck/lint/diff checks; root runs combined app/DB compatibility/parity and independent review. Fix Critical/Important findings with red/green regressions. Report actual browser versus device/live-backed evidence separately.
- [ ] Hand root implementation/files/hash/results and precise unbuilt boundaries. Root updates PRODUCT/DESIGN/ledger and owns commit/release/hosted activation. Stop before any such action.

## Planning self-review and status

Every requirement maps to Tasks1–4: existing DM policy and canonical body→1/2; exact retry and deletion→1/2/3; lock-time freshness/block ordering→2; pinned-token/account lifetime→3; deliberate audience/preview/source-less recovery→4. Five review-focus cases each have a named regression. Chosen bounds are 1–5 recipients and 30-minute first-commit freshness, with time captured at explicit Send, not user backdating. They are design decisions for root review, not already implemented behaviour.

No E17 feature test, migration or implementation was run or created during this planning task. Only this plan and its spec were written. Root supplies independent design review before authorising a build.

## Root implementation opening

Root reviewed and approved the design on 03/12/2026 under the existing autonomous-build authority. Only Task1 domain/atomic demo modules are opened, with a separate implementer and independent review to follow. Shared providers/navigation and SQL remain reserved. Canonical intent is now pinned to `JSON.stringify([1, sortedNormalizedRecipientIds, utcIsoMillis])`, avoiding delimiter ambiguity in synthetic member identifiers. The public live RPC will still require UUIDs. Preflight relationships and rulings are recorded in this plan's `.superpowers/sdd` ledger. No new migration is assigned yet and no hosted action or real message is authorised.

Task1 review found three Important demo lifetime/atomicity issues. The first fix round changes the demo adapter to own a coherent ordinary ChatData/source-instance/receipt snapshot with getChat, subscribe and React-compatible setChat. Task3 must replace the current demo chat useState with this store, route all ordinary chat updates through setChat and read current contexts from getChat. send takes a fresh context without chat and a session guard; there is no external publication callback. Changes commit before observer notification; a post-commit observer failure retains the receipt as uncertain. Confirmed erasure applies to both senders and recipients. Source deletion/recreation cannot reattach the old receipt. This contract is under scoped re-review; provider/UI/SQL remain unopened.
