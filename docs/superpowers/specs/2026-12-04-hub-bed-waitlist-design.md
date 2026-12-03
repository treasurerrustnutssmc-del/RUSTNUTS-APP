# E04a: hub group-bed waiting list

4 December 2026. Architectural extension of the existing event hub under Jeff's standing build authority. **Root-approved design, implemented on the candidate branch with independent unit reviews and recorded local checks.** Integration, canonical CI and final release gates are tracked in `../plans/2026-12-04-hub-bed-waitlist-verification.md`. This is E04a only. E04b, shared member/public charity bike-place waiting lists, remains a separately counted outstanding increment. Completing this document or E04a does not close the whole E04 catalogue item.

## Member outcome and boundaries

An eligible member whose whole group-bed party does not fit can voluntarily join an organiser-managed waiting list. A current ride manager can explicitly book the displayed exact request when it fits. The member may withdraw the waiting request. Their existing group, own-accommodation, camping or day-trip registration stays intact until a successful promotion replaces it.

The list is ordered by join time, then request UUID. It reserves no beds, guarantees no FIFO allocation or numerical queue position, and does not block ordinary registrations. Promotion is for the whole requested party, never a partial allocation. There are no timed offers, payments, email, automatic promotion, new scheduler, room allocation, guest credentials or charity/website changes. Joining and promotion do not set Going, assign crew, accept declarations or change other ride commitments.

Existing group-bed capacity remains null/unlimited or an integer from 1 to 500. A requested group registration consumes one bed, or two with a pillion. Own accommodation, camping and day trips consume zero group beds. Reuse existing trimmed sharing/notes limits: 80 and 200 Unicode characters respectively. No new dependency or native package is needed.

## Existing integration and authority

`src/domain/hubs.ts`, `src/data/planningActions.ts`, `src/data/planningLive.ts` and the Hub screen in `src/screens/ridePlanning.tsx` remain the ordinary booking path. The SQL lineage begins at `20270410000000_ride_planning_extras.sql`; existing `save_hub`, `register_hub` and `withdraw_hub` serialize through the ride row. Preserve their public signatures, defaults, validation/error order, ordinary return meanings, accommodation choices and existing booked records, including ordinary withdrawal after the hub closing day. Extract the existing target-aware canonical registration write for promotion and the legacy wrapper; do not create a second capacity counter or impersonate the target through a substituted JWT.

Joining requires the current authenticated, approved non-Family member and the existing hub participation rules. A members-only hub additionally requires FNG, Full or Nomad. Promotion requires current `private.manages_ride` authority, including established acting/duty expiry; Charity Committee alone grants no new hub authority. The target must still be eligible at commit. Use the same rules in the domain/demo; `signedInProblem` alone is insufficient because it does not exclude Family.

Only the owner reads their own request. Only current ride managers read the paged waiting list or perform fresh promotion. The exact minimal operation-receipt replay described below requires the original authenticated, unerased actor, without granting current queue access. Existing chapter-board visibility of some booked registrations does not independently grant queue access. Queue records and notes stay outside bulk `ClubData`, roster caches, exports and public projections.

After eligibility loss, an authenticated owner may retrieve only their own minimal terminal acknowledgement, with registration and capacity omitted. This narrow acknowledgement does not retain access to hub details, old notes or manager pages. Confirmed account erasure removes the owner's waitlist records and receipts entirely. A missing or anonymised member row is not proof of confirmed erasure; use the existing explicit lifetime/erasure contract.

Physical membership deletion closes and strips any remaining waiting request before the DELETE statement returns. Use statement-end cleanup after existing foreign-key actions, so a member who authored a ride does not hold a request while its cascade waits for that ride. A booking cascade for an already-missing member still rotates registration generation but leaves pending-request closure to this cleanup. Preserve any terminal parent, event or deadline reason committed first. Same-transaction acknowledgement after DELETE remains minimal, re-creating membership cannot revive the request, and actual auth erasure retains no receipts or resurrected generation. Source eligibility updates still serialize on affected child rows before a fresh eligibility read; do not add blocking ancestor locks.

## Join, booking baseline and event generation

Join accepts the exact desired group registration and explicit consent. It is permitted only when capacity is finite, the requested bed count is greater than the owner's currently booked group-bed count, and the complete replacement does not fit: `other booked group beds + requested beds > limit`. Existing own/camping/day registrations count as zero. A group booking of one may wait for a two-person replacement without giving up its one booked bed. A reduction or notes-only change uses ordinary registration.

For a fresh, well-formed join, check current eligibility/open event and both expected generations before deciding queue/capacity outcomes. An owner with another active request receives `not_joined / already_waiting` for a new key; this takes precedence even if space is now available or unlimited. Otherwise a fitting/unlimited or non-increasing request returns `not_joined / use_booking`; do not silently book. These accepted join decisions consume the request key, so repeating them later cannot turn into a new waiting request. An exact retry of a stored request compares its immutable fingerprint and returns its current state; it never creates another row. Input/authentication failures do not create a receipt.

Every join binds two server-issued opaque UUIDs:

- **Registration generation:** an internal `(ride, member)` ledger rotates on every committed insert, update or delete of `hub_registrations`, including the legacy RPCs, same-value updates and server-side writes. Backfill rows already present when migrating. Retain the last token after withdrawal or deletion; null means no registration history has ever existed for that pair. A register-then-delete cycle must never compare equal to an old null baseline.
- **Event generation:** an internal per-ride token issued with the hub and rotated on actual material schedule change, cancellation/call-off/postponement, or hub removal/recreation. A changed proposed date while postponed is material; a reason-only edit is not. Retain the token across removal where needed to distinguish recreation. Capacity-only changes do not rotate it. This prevents a join first delivered after a schedule change from attaching old consent to the revised event, even when no waiting row existed at the time of the change.

`expectedRegistration` is explicitly UUID or null; omitted/undefined is invalid. `expectedEvent` is a UUID. Both are part of the immutable join fingerprint. A changed baseline or event returns `changed` and requires a fresh deliberate join with a new key; no automatic retargeting. Compare opaque tokens, not timestamps, row equality or a filtered client snapshot.

Changing desired details requires withdrawing and deliberately rejoining with a new key and join time. No edit-in-place or automatic replacement operation is added. Preserve the immutable submitted tuple across uncertain outcomes, refresh and navigation within the same app/account lifetime. This increment does not promise persistence across app termination.

## Terminal lifecycle

The request states are `waiting`, `promoted`, `withdrawn`, `closed` and `not_joined`; a lookup can additionally return `absent`. A new waiting row starts at version 1. Its one terminal transition increments to version 2. A `not_joined` decision is terminal at version 1. Nothing returns to `waiting`.

Close pending requests on these actual transitions, clearing their free-text payload:

| Change | Closed reason and behavior |
| --- | --- |
| Any canonical registration mutation for the owner/ride | `registration_changed`; keep the newly edited booking |
| `starts_at`, `ends_at` or `all_day` changes; cancellation; ride call becomes off or postponed; proposed postponed date changes | `event_changed`; returning to the previous date/on state cannot revive it; reason-only edits do not rotate/close |
| Owner loses approval, becomes Family or no longer meets members-only eligibility | `ineligible`; later approval does not revive it |
| Hub or ride removed | `parent_removed`; close waiting rows before dependent booking deletions, so `registration_changed` cannot win this cascade; retain only acknowledgement/fingerprint |
| Existing registration closing day or ride answer cutoff passes | `registrations_closed`; reconcile under the same locks on reads/actions, with current time checked after waits |

Use `private.ride_answers_close` and Melbourne closing-day semantics, including the all-day first-day boundary. Reconcile the **OLD** deadline before a settings/source transition extends or clears it, including an elapsed closing day followed by capacity increase with no intervening read. The demo does this on every synchronous source transition. Reopening cannot carry an expired waiting request forward. Parent removal takes precedence for still-waiting rows before its booking-delete cascade; already-terminal reasons are never rewritten.

No scheduler is needed: current-state reads and fresh mutations treat an elapsed request as closed even before a cleanup write has happened; exact minimal operation replay performs no reconciliation. Use post-wait `clock_timestamp()`, not transaction-start time. A currently off, postponed or cancelled event refuses fresh joins and promotion until reopened; ordinary booking retains its existing behavior. Title, descriptive notes and capacity changes alone do not close an otherwise-current request. Tightening `members_only` closes only affected targets. Lowering beds below existing occupancy never evicts anyone; raising beds or removing the cap never automatically promotes. Explicit promotion can use newly available or unlimited capacity after all other checks.

Terminal requests retain opaque IDs, owner binding, canonical intent fingerprint, version, state/reason and outcome times, not old sharing/notes. The fingerprint includes owner, ride, both expected generations, pillion, canonical sharing/notes and consent=true, using a fixed versioned encoding and SHA-256 shared by demo and SQL. Changed input under an old key is rejected even after payload clearing or parent removal. Account erasure clears these owner records and operation receipts bound to either the erased actor or erased request owner; no tombstone or generation is repopulated by later cascade triggers. Cover both actual self-deletion and direct `auth.users` deletion, whose existing auth/position lock order differs.

## Concrete public contract

New modules use the `hubBedWaitlist` / `HubBedWaitlist` names. Live ride/member IDs and all new request/operation/generation IDs are strict canonical UUID strings. Demo ride/member IDs remain exact opaque identifiers from the authoritative source, including seeded `r-4` and `m-crank`; do not rename them or accept arbitrary absent source IDs. Live DTO parsers enforce UUIDs; the demo validates source membership directly and does not route its existing IDs through live network parsers. Times are ISO timestamps, versions are positive bounded integers, and booleans are actual booleans. Strict parsers reject unknown keys, malformed discriminants and mismatched ride/request IDs. They do not coerce invalid values into an empty or successful result. Return projected JSON through authenticated RPCs; no direct client table writes or new Edge endpoint.

```ts
type HubBedWaitlistJoin = {
  requestId: string; expectedEvent: string; expectedRegistration: string | null;
  pillion: boolean; shareWith: string; notes: string; consent: true;
};
type HubBedWaitlistBaseline = {
  generation: string | null;
  booking: { staying: 'group' | 'own' | 'camping' | 'day';
    pillion: boolean; shareWith: string; notes: string } | null;
};
type HubBedWaitlistCapacity = { beds: number | null; taken: number };
type HubBedWaitlistRequest =
  | { state: 'absent'; id: string | null }
  | { state: 'waiting'; id: string; rideId: string; version: number;
      joinedAt: string; expectedEvent: string; expectedRegistration: string | null;
      pillion: boolean; shareWith: string; notes: string }
  | { state: 'promoted'; id: string; rideId: string; version: number;
      decidedAt: string; registrationGeneration: string }
  | { state: 'withdrawn'; id: string; rideId: string; version: number; decidedAt: string }
  | { state: 'closed'; id: string; rideId: string; version: number; decidedAt: string;
      reason: 'registration_changed' | 'event_changed' | 'ineligible' |
        'parent_removed' | 'registrations_closed' }
  | { state: 'not_joined'; id: string; rideId: string; version: number; decidedAt: string;
      reason: 'use_booking' | 'already_waiting' };
type HubBedWaitlistOwn = {
  rideId: string; eventGeneration: string | null;
  registration: HubBedWaitlistBaseline | null; capacity: HubBedWaitlistCapacity | null;
  request: HubBedWaitlistRequest;
};
type HubBedWaitlistCursor = { joinedAt: string; requestId: string };
type HubBedWaitlistPage = {
  rideId: string; capacity: HubBedWaitlistCapacity;
  items: { request: Extract<HubBedWaitlistRequest, { state: 'waiting' }>;
    member: { id: string; name: string }; registration: HubBedWaitlistBaseline }[];
  next: HubBedWaitlistCursor | null;
};
type HubBedWaitlistAction = { operationId: string; requestId: string; expectedVersion: number };
type HubBedWaitlistReceipt = {
  operationId: string; requestId: string; rideId: string; kind: 'withdraw' | 'promote';
  outcome: 'withdrawn' | 'promoted' | 'closed' | 'capacity_unavailable';
  requestVersion: number; registrationGeneration: string | null;
};
type HubBedWaitlistOperation = HubBedWaitlistReceipt | { state: 'absent'; operationId: string };
```

The `booking` is the current active registration, not a withdrawn historical row. A retained generation with `booking:null` is valid. For an eligible current hub, own state includes current event, registration and capacity even with no request. After access loss or parent removal it includes only an owned terminal request and null context fields. Without a requested ID, choose the active request, otherwise the most recent terminal decision; without either return `absent/id:null`. An explicit unknown owned lookup returns `absent/id:<requested UUID>`. Absence does not prove a dispatched join cannot arrive later.

Freeze these six RPCs and map camelCase JSON to the types above:

| RPC | Arguments | Result |
| --- | --- | --- |
| `hub_bed_waitlist_state` | `p_ride uuid, p_request uuid default null` | `HubBedWaitlistOwn` |
| `join_hub_bed_waitlist` | `p_ride uuid, p_intent jsonb` (`HubBedWaitlistJoin`) | `HubBedWaitlistRequest` |
| `withdraw_hub_bed_waitlist` | `p_ride uuid, p_action jsonb` (`HubBedWaitlistAction`) | `HubBedWaitlistReceipt` |
| `hub_bed_waitlist_review` | `p_ride uuid, p_after jsonb default null` (`HubBedWaitlistCursor`), `p_limit integer default 25` | `HubBedWaitlistPage` |
| `promote_hub_bed_waitlist` | `p_ride uuid, p_action jsonb` (`HubBedWaitlistAction`) | `HubBedWaitlistReceipt` |
| `hub_bed_waitlist_operation` | `p_ride uuid, p_operation uuid` | `HubBedWaitlistOperation` |

Pages contain waiting rows only, ordered ascending by `(joinedAt, requestId)`, with limit 1–50 and default 25. Cursor fields are both present or both absent; the ride argument scopes every query. Empty is a successful empty page, distinct from failure or unavailable. No total/position guarantee is returned.

Use errors `HUB_WAITLIST_INVALID` (`22023`), `HUB_WAITLIST_UNAVAILABLE` (`42501`), `HUB_WAITLIST_CHANGED` (`40001`) and `HUB_WAITLIST_CONFLICT` (`22023`) as fixed SQL messages and client codes `invalid`, `unavailable`, `changed`, `conflict`. Unknown backend/transport errors remain failures. Client-only `account_changed` and `unsupported` are separate; missing backend support leaves ordinary booking usable and never synthesizes a joined result.

An operation ID is scoped to its initiating actor and binds ride, request, kind and displayed request version. First authenticate the unerased initiating actor and look up their exact receipt. Before any new authority check or reconciliation, an exact check/replay returns that immutable minimal receipt, including after role loss or parent removal; it performs no writes and exposes no current queue, registration details or notes. Same-actor changed tuple reuse conflicts. Operation lookup hides another actor's key as `absent`. Receipts cannot survive erasure of their actor or request owner.

With no receipt, a fresh action must pass full current authority and generation/version checks. Distinguish these outcomes:

| Fresh action sees | Result |
| --- | --- |
| Displayed waiting v1 is still current; promotion's whole party fits | Promote, or withdraw without a capacity requirement, once and store its v2 receipt |
| Exact v1 row is still waiting after locks, but its deadline has elapsed | This action owns closure: commit `closed/registrations_closed` v2 and a `closed` receipt; do not throw an error that rolls it back |
| Request is already terminal at the fresh locked read, or displayed version differs | `changed`, no receipt and no new state transition |
| Still-waiting exact promotion cannot fit now | Store `capacity_unavailable` at waiting v1; keep the request waiting |
| Held-position NOWAIT collision or fresh-transaction day guard fails | `changed`, abort with no write or receipt |

A `capacity_unavailable` receipt is irreversible for that operation key, even after more beds appear; a fresh deliberate attempt after refresh uses a new operation ID. A closed/withdrawn receipt has null `registrationGeneration`; promoted has its committed UUID, and capacity-unavailable has null. Checking an absent operation is not proof an in-flight command cannot commit; Retry keeps the same tuple. Fresh `changed` requires reading current status before another claim. Exact receipt replay and current booking truth remain separate.

## Atomic promotion and compatibility locks

Keep small private tables for event generations, registration generations, request/terminal records and operation receipts. A partial unique constraint enforces one `waiting` row per owner/ride. Owner bindings must follow actual `auth.users` erasure, since existing account deletion retains an anonymised `members` row. Public DTOs expose neither internal fingerprints nor database-only ownership/receipt fields.

All capacity-changing writers, including old `register_hub`/`withdraw_hub`, hub settings and promotion, retain shared ride `FOR NO KEY UPDATE` serialization. Supported server-side direct occupancy writes and their fixtures also take that ride lock before changing bookings. Triggers still rotate generation on every physical booking mutation. After the minimal replay fast path, fresh waitlist work follows this order:

1. Participating actor/target `auth.users` rows in stable ID order, `FOR KEY SHARE`.
2. Fresh manager paths: `LOCK TABLE private.held_positions IN SHARE MODE NOWAIT`. Convert contention `55P03` into `HUB_WAITLIST_CHANGED/40001` and abort with no write or receipt; refresh permits deliberate retry of the same tuple. Do not replace this with a blocking SHARE lock: self-deletion and direct auth deletion take auth/positions in different orders.
3. The ride `FOR NO KEY UPDATE`, then current member rows in stable ID order.
4. The existing canonical target `hub_registrations` row before request/operation children. A raw update/delete already owns its booking row when its AFTER trigger closes a request; promotion must not hold that request while waiting on the booking. The ride lock serializes absent-row creation.
5. Generation/request/operation child rows in a consistent order; reread the exact target, tokens and current authority after all waits. Never lock a request before its ride or existing booking.

An initial non-locking request lookup may discover the target. Registration/eligibility/cascade triggers must not acquire ancestor auth/ride locks in reverse order. Parent-removal closure runs before dependent booking deletion, and erased owners are never reinserted into generation ledgers. Retain the legacy wrappers' validation/default/error behavior while sharing the target-aware writer.

For fresh manager work, compare the Melbourne date of post-wait `clock_timestamp()` with transaction-start `private.club_date()` before using held/duty authority to decide. If the date rolled over, abort as `changed` without receipt and reevaluate in a fresh transaction; these existing views use the transaction date. Recheck deadlines with that post-wait clock as well. Verify actual overlapping sessions for both deletion paths, acting-role revocation, day rollover, raw booking edit/delete and last-bed contention; a catalogue lock assertion is not sufficient.

Within one promotion transaction: verify exact operation/request, current event and baseline tokens, current actor/target eligibility and post-wait time; compute actual booked beds excluding the target's existing group allocation; refuse if the complete desired row does not fit; mark the request promoted; write the exact canonical registration; capture its newly rotated generation; store receipt and enqueue notification. Marking this request terminal before the registration trigger runs prevents its own successful write being misclassified as a baseline edit. Rollback reverses all of these changes together. No capacity or external I/O occurs outside this transaction's decision.

An exact promotion retry after a later booking edit/withdrawal returns the original receipt/generation, without rewriting the newer booking. The current own-state registration is read separately; the UI must not describe an old receipt as proof the booking still exists. A withdrawal/promotion race has one terminal winner. A manager may promote their own valid waiting request using exactly the same path; this grants no capacity preference.

## Notification, demo and client lifetime

Successful promotion inserts at most one ordinary ride-change push into the existing `private.push_outbox`, using `hub-bed-promotion:<request UUID>` as the dedupe key, the existing `ride_changes` preference and launch/master switch. Data is `{kind:'ride', rideId}` and follows current RideDetail routing to the Hub. Use generic copy: “Group beds booked” / “Your waiting-list request was booked. Open the ride to check your registration.” No sharing notes or other party details enter the push. No new delivery worker, preference or email is added. Local tests never send messages to real members. Outbox acknowledgement is not delivery confirmation. Other terminal changes are visible in refreshed own status; this increment adds no separate closure push.

The demo has one source-owned store and starts with no waiting requests. It uses actual current canonical hub registrations, source members, roles, clock and capacity. Reuse `DemoGuestPassSource` for authoritative unfiltered data and `DemoHomeSafeLifetime`/`LiveHomeSafeLifetime` for identity and explicit erasure. Family presentation filtering cannot destroy stored requests or stand in for erasure. Actual eligibility loss does close waiting requests.

Freeze the demo port as `createHubBedWaitlistDemoStore({read, commit, now, newId, sha256})`, with `read(): ClubData`, `commit(next: ClubData, rideId: string, memberId: string): void`, `now(): string`, `newId(): string` producing UUIDs, and `sha256(canonical: string): Promise<string>` producing lowercase SHA-256 hex. Inject the installed Expo SHA-256 function in the app and a deterministic digest in tests. Finish async hashing before the final synchronous identity/authority/source recheck and commit. The store exposes `forActor(ownerId: string, current: () => boolean): HubBedWaitlistApi`; resolve this actor from authoritative data, never infer the caller from the target or a global display persona. Exact replay uses the identity guard; fresh actions additionally recheck eligibility/manager authority.

Root supplies `commitHubRegistration(next, rideId, memberId)`. Ordinary actions first evaluate `planning.registerHub`/`planning.withdrawHub` against `fresh(true)`; only success reaches this bridge. It rotates via the same store's `registrationChanged(rideId, memberId)` exactly once before `setData(next)` publishes. Promotion uses this bridge with its explicit target after marking its own request promoted. Defer observer callbacks until new source and ledger are both visible. No snapshot-diff rotation. The store exposes synchronous `sourceChanged(): void`, `accountErased(memberId): void` and `subscribe(listener): () => void`; subscribe once to accepted source publications and existing `homeSafe.onErase`. Compare previous/current source at every publication, including the OLD deadline before reopening. No await occurs between final validation and canonical commit.

Root adds the minimal **shared session identity** observer at the existing auth subscription/storage boundary. Observe JWT `session_id` together with user ID; ordinary token refresh for the same session preserves identity, while a replacement login for the same user invalidates it before dispatch/adoption. Unknown/malformed session identity cannot authorize a fresh waitlist dispatch. Expose an identity-only capture for this journal/replay path: an approval/status change must not masquerade as a new login and erase an uncertain command. Preserve other features' participation-sensitive guards. Reuse existing lifetime/storage guards and subscription; do not create a feature-specific auth listener. JWT decoding here distinguishes local session lifetimes, not server authorization.

The observer also exposes `matches(ownerId, sessionId): boolean` without returning its stored identity. After token lookup the provider compares the returned token's session ID with the observed session as well as checking the initiating capture. A proposed replacement login may precede persistence, so an unchanged actor ID and a newly captured guard alone cannot authorise dispatch with an older stored token.

Mount `HubBedWaitlistProvider` under the mode-keyed ClubProvider and above navigation. In addition to `api`, `revision` and identity `capture()`, expose an account/session/source-scoped in-memory `pending` journal. A command is `{kind:'join', rideId, intent}` or `{kind:'withdraw'|'promote', rideId, action}`. `pending.get(rideId, kind, requestId?)` retrieves the exact captured command; `remember(command)` records it immediately before dispatch and refuses changed replacement; `settle(command)` removes only that exact tuple after a definitive result/refusal. Allow at most one outstanding join per actor/ride; withdraw/promote also key by target request. An absent check or transport failure retains it. Preserve it across Hub unmount/remount, blur and same-session refresh; clear on confirmed erasure, true account/session replacement or source end. There is no durable restart recovery.

For withdraw/promote, an explicit request ID selects that target; omitting it returns the earliest matching pending command in insertion order. This makes recovery reachable after navigation or role loss removes the target row from view. The journal still retains separate target requests. The UI serialises new work of the same kind on a ride while its earlier outcome is uncertain.

Capture initiating identity, source/session generation, ride and immutable command before work; check before token lookup, after it, at pinned-token dispatch and before adopting the result. Eligibility/role loss blocks fresh actions and clears visible manager notes/action buttons, while the same authenticated actor can explicitly check/replay a prior minimal receipt. Blur/background clears visible private content and stale read results but not the journal. Returning needs a current read. Event/registration changes invalidate old actionable content immediately. Identical-authority refresh preserves draft/consent and the pending tuple; refresh never retargets a retry or allocates a new key.

## Hub presentation and acceptance

This is an Operate surface within the existing Hub screen, using current Screen/Card/input/inline-confirm controls, theme, approved artwork and stencil/body hierarchy. Ordinary booking and the current registration stay first. Only an insufficient finite group choice with positive additional beds offers **Join bed waiting list**, a summary of the exact party/details and any retained booking. Consent starts unchecked:

> An organiser may book these exact group-bed details for me when they fit. Joining does not reserve beds or guarantee queue priority.

Derive joinability from the newest own-state capacity/baseline and the exact parent Hub draft, not stale bulk counts. Reset explicit consent when canonical desired details or consent generations change; preserve it on identical refresh. Keep an uncertain submitted tuple independently from the current editor. Waiting displays requested beds, joined date, retained booking and “Waiting — no beds reserved”, with inline Withdraw confirmation. `not_joined/use_booking` directs the member to ordinary booking; `closed` explains the reason and requires fresh intent. After successful promotion refresh canonical club registrations/counts and show the current saved booking separately from any dirty draft. A historical promotion receipt must never repopulate that editor or claim the old booking is current. Uncertain commands show Check and Retry same request, including after Hub remount; a changed form cannot be submitted under the pending key.

Under existing Run it, managers see a separate paged **Bed waiting list**, current booked capacity and exact member/party/details. An inline **Book 1 bed / Book 2 beds** confirmation binds the displayed request/version. No skip/rank editor, bulk promotion, queue export or forced eviction is added. Capacity or authority failures refresh the current state and leave a truthful result. Loaded pages must remain reachable without pretending the current page is the full list.

One mounted `HubBedWaitlist` owns member and manager request state. An optional render child receives its manager panel, allowing HubScreen to retain Who's coming and the existing Run it/share/edit layout without duplicating network state. Ordinary editor and child content remain mounted across queue refresh, error and privacy transitions.

For the integrated editor, share one feature-local own-state hook between HubEditor and the inner waitlist component. Its newest authoritative booking, including explicit absence, drives the saved summary and pristine editor while preserving a dirty draft. A stale bulk registration list cannot override that result; identify counts that are still awaiting refresh rather than treating a resolved void refresh as proof. The standalone component retains its simple wrapper. On blur/background, preserve ordinary control instances inside a hidden, accessibility-excluded surface and invalidate private waitlist reads and confirmations. Pending recovery and blocking are scoped by command kind, so a manager's uncertain promotion cannot disable their unrelated personal withdrawal.

Booked counts, `signup_counts`, `hubListText`, sharing/export and Do this again continue to use booked registrations only. Copying a ride copies no requests, generations, operation receipts or pushes. Missing backend/failed queue reads do not disable ordinary hub controls.

Acceptance requires test-first pure/DTO, actual demo/provider, SQL and multi-session cases for last-bed competition, whole-party replacement, legacy mutation/ABA, exact and altered retries, terminal replay after later booking withdrawal, event/eligibility/account changes, post-lock expiry and push dedupe. Mounted tests use the actual editor/provider boundaries for unchanged refresh, delayed token and A→B→A transitions. Root owns shared integration, full checks, independent review and 320/390 preview inspection; installed-device and hosted release proof remain separate gates. No E04a completion claim is made before those checks, and E04b remains open.
