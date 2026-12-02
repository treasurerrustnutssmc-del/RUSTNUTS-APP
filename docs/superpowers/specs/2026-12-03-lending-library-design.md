# Lending library: member items and current loans

G03 architectural increment, drafted 03/12/2026 under AGENTS.md and Jeff's delegated exploration authority. Independent spec review cleared the bounded contract; root subsequently released core/SQL work and, after checkpoint `3a7cb20871088fb8ee4dec72f100c25be6f14049`, provider/UI integration. Migration `20271101190000_lending_library.sql` has been created through the CLI and verified locally. No hosted actions, messages, worker commits or subagents are authorised. Final combined verification and release remain with root.

## Job and evidence

A member can offer one tool, trailer, radio or camping kit, agree to lend it to another member, and see whether it has actually come back. A request, an accepted arrangement, physical handover, a claimed return and an owner-confirmed return must remain different facts.

Existing foundations:

- `src/domain/social/help.ts:14` and `:39`: Tools to lend and Trailer or ute are skill flags, not item inventory. `src/screens/help.tsx:111` already groups Requests and offers and Catch-ups under Help and mechanics.
- `src/domain/social/helpPosts.ts:9`, `:25`, `:98`: specific requests/offers have audience, expiry, owner lifecycle, current-member and bidirectional-block rules. Answered does not mean equipment returned. `PRODUCT.md:126` keeps these posts member-private.
- `src/domain/social/swap.ts:14`: sell/swap/free/wanted are ownership-transfer listings, not loans.
- `src/domain/bus.ts:107` and `supabase/migrations/20261025170000_rusty_bus.sql:35`: bus authority and date-overlap protection are asset-specific. Reuse locking/concurrency lessons without bus entitlements, vehicle records or recovery exceptions.
- `supabase/migrations/20271101110000_help_requests.sql:47` and `:169`: current-source reads and moderation; `:186` deletes Help posts on auth-account removal. Do not reuse that deletion rule for outstanding physical custody.
- `src/domain/access.ts:132` and `src/domain/chat.ts:312`: approved non-Family membership and separate private-chat eligibility. `src/data/social/SocialProvider.tsx:12` shows provider-lifetime submission state above account-keyed live providers.

Considered: adding another borrowing post type (duplicates Help without custody), a full reservation calendar (larger scheduling/availability commitment), and member-owned inventory with one current loan per item (selected). This slice completes a useful current-loan flow. It does not complete all future G03 scheduling/reminder ambitions.

## Scope and non-goals

- One record represents one physical item or indivisible kit, lent as a whole. No quantities or partial returns.
- Member-owned items only. No club-owned inventory, delegated custodians, automatic ownership transfer or board lending authority.
- Immediate requests/reservations with a due date; no future start dates, reservation calendar, extensions or recurring bookings.
- Text only. No photos, attachments, contact-address fields, pickup-location fields, payments, deposits, charges, insurance assessment, suitability/safety certification, damage adjudication, automatic messages, pushes, emails or reminder jobs.
- No arbitrary retention deadlines or background purge. No legal retention claim. Retention/removal is described below.
- No automatic conversion of Help posts or Swap listings. They retain their own meaning and permissions.
- Catalogue is member-only. No website inventory, borrower information or automatic publication. A future public explanation of the app's capability is optional editorial work outside this slice.

## Records and state machine

### Item

`LendingItem`: id, ownerId, category `tools|trailer|radio|camping|other`, title (1–80 code points), description (0–1000), optional suburb/area (0–60), audienceChapterId (own chapter or null for club), state `listed|paused|archived`, revision, createdAt, updatedAt, takenDownAt. Title/description are catalogue text, not current condition observations. No contact fields. The owner explicitly chooses whether to offer a new item; draft/default selection is Paused.

Only the owner creates/edits/pauses/lists/archives. Board/NEC moderation can take an item down, not change its owner, accept a request or confirm custody. An archived or taken-down item cannot be relisted in this slice. Its existing loan settlement remains accessible under the separate rules below.

While there is an active custody slot, item descriptive/category/audience edits are refused; pause/archive remain available. One existing item record must not be renamed into a different physical item while it is borrowed. Editing before acceptance increments item revision: an earlier request then needs withdrawal and a fresh borrower review/request before acceptance.

Availability is derived: Listed + current eligible owner + no takedown + no `reserved|out|return_claimed` loan. Those three states are the **single active custody slot**, protected by a database constraint and item lock. Pausing stops new requests but does not silently cancel a reservation. Archiving or moderation explicitly cancels every unaccepted request and uncollected reservation atomically, preserving their records; it never closes an item already out. The confirmation names these consequences.

### Loan

`Loan`: id, itemId, nullable ownerId and borrowerId, status, dueOn, accepted item revision/terms snapshot, revision, timestamps for each performed transition, borrowerAcknowledgedAt, separately attributed condition observations, and per-participant terminal-history visibility. No historical member-name, phone, address, avatar or email snapshots. Each authenticated actor derives from the server, never from a client-supplied borrower/owner field.

Borrower requests today or any future real Melbourne date as the due date; default seven days. There is no fixed borrowing horizon and no future start-date booking. The due date is frozen on acceptance. After acceptance, changes require cancelling and making a new request before handover; no in-place terms amendment in this slice.

| Current state | Actor and explicit action | Result and availability |
| --- | --- | --- |
| none | Borrower: Request to borrow | `requested`; no reservation. Self-borrow refused. Multiple members may request; at most one open request per borrower/item. |
| requested | Borrower: Withdraw | `withdrawn`; no custody. |
| requested | Owner: Decline | `declined`; no custody. |
| requested | Owner: Accept, including condition note | `reserved`; item becomes unavailable. Recheck source, item revision, due date, both members and blocks/reports under lock. Other requests stay pending; no automatic acceptance later. |
| reserved, not acknowledged | Borrower: Agree to collect | Remains `reserved`; acknowledges this exact accepted due date/terms/condition revision. Owner cannot acknowledge for borrower. |
| reserved | Either participant: Cancel before handover | `cancelled`; reservation released. The other participant sees the recorded outcome. |
| reserved and acknowledged | Owner: Handed over | `out`; records owner's statement that physical handover occurred. No automatic transition from acceptance. |
| out | Borrower: I've returned it, optional return-condition note | `return_claimed`; item stays unavailable. Copy says owner confirmation is outstanding. |
| return_claimed | Borrower: Withdraw my return claim | `out`; clear the claim timestamp/note, keep transition audit fact. |
| out or return_claimed | Owner: Confirm received back, optional condition note | `returned`; a listed/paused item moves to Paused, while archive/takedown remains in force. Owner must explicitly offer an eligible item again. Physical receipt can be confirmed even if the borrower never uses the return button. |

Terminal outcomes are `withdrawn|declined|cancelled|returned`. Requested loans past their due date display Expired and cannot be accepted; they may still be explicitly withdrawn/declined. Reserved/out/return-claimed loans past due display Overdue, never Returned or Available. Owner acceptance and borrower acknowledgement do not represent any app guarantee about condition or suitability.

Owner acceptance condition (0–500), borrower return condition (0–500), and owner receipt condition (0–500) are separate attributed private fields, not editable conversation threads. The accepted condition is immutable; changed conditions require cancellation/re-request before handover. No new free-text field accompanies acknowledgement, withdrawal or cancellation. No automatic conclusion about damage, fault, compensation or who owes money. An owner who has received a damaged item can confirm receipt and keep the item Paused. A contested claim stays `return_claimed`; the app does not decide the dispute or free the item.

## Access, consent and current-source boundaries

All ordinary actors must have an existing auth account and be approved non-Family members, including Legacy under the current app policy. Do not inherit Rusty Bus's Full/Nomad restriction. New content requires posting-rules agreement. Agreement is not required merely to withdraw/cancel/confirm an existing return without new text; adding condition text applies the posting-rules gate.

Before Request to borrow, explain the private record in plain copy: Both of you can keep a loan record. Removing your history clears your view and notes, not the other person's record. Deleting your account removes your account identity from that record. Request, acknowledgement and physical-state actions are explicit taps, never inferred from opening a screen or chat.

Catalogue and new requests use current actor/owner eligibility, own-chapter/club audience, both block directions and report/takedown status. No new request or handover is possible when either party is ineligible, blocked, when the borrower has an open report on the item, or when the source is archived/taken down. Paused items accept no new request or acceptance; a previously reserved, otherwise permitted arrangement can still be handed over. Recheck all this after acquiring database locks, not just at screen load.

Only participants see loan records, participant names and condition observations. Catalogue rows expose coarse availability only: no borrower, due date, condition notes, request count or custody history. Board roles alone grant no loan access. The loan's message/profile button separately calls existing `directProblem`/profile checks; Introduced members gain no new private-chat entitlement and the app sends nothing automatically.

Separate **settlement projection** for an already-existing loan prevents a later block, report, chapter move, item takedown or counterpart membership loss from erasing the physical obligation. It is available only to the still-approved participant and contains the stable item/loan reference, state, due date, own attributed notes and permitted settlement actions. Suppress the other person's profile/contact links, display-name projection, authored condition text and any reported catalogue text when current access is lost; use neutral Other participant/Item no longer listed copy. It does not restore catalogue access or permit new requests, acceptance, acknowledgement or handover. Withdrawal/cancellation before handover and return claim/confirmation after handover remain possible. A suspended/Family/signed-out actor has no access, even to this projection; an approved counterpart may settle without requiring that actor to return to the app.

Reporting follows the existing board content queue through a new `lending_item` kind. Its snapshot contains catalogue content only, never loan names or conditions. Report/takedown moderation is not a lending decision. Existing profile/report channels remain available where permitted; this slice adds no damage-dispute tribunal or ability to contact a blocked member.

## Removal and account erasure

No borrowed-person details are copied into catalogue text, app-wide ClubData, persistent device caches, analytics, logs, assistant context, public endpoints or generic search. Only the bounded lending views load them in memory.

- **Terminal history:** either participant can Remove from my history. Copy explains: This removes your view and your condition notes. The other participant may keep their own record. Clear that actor's authored loan text and visibility; do not pretend the other person's separately held record was erased. Once both participants remove their views, delete the loan payload/terms and retain only each still-existing actor's minimal consumed-request tombstones.
- **Current custody:** do not offer a misleading delete/returned button. Owner may archive the item to stop catalogue use, but out/return-claimed custody remains unresolved. Account deletion remains available through the existing app flow and is never blocked by an outstanding loan.
- **Auth-account deletion:** an additive auth.users-delete handler must scrub the deleted participant's FK, derived identity access, authored loan text and request receipts immediately. No name/contact snapshot survives. Close requested/reserved loans involving them as cancelled with generic Account no longer available reason. Remove their owned items from catalogue permanently; scrub deleted-owner catalogue text/area and terms they authored from surviving counterpart records, using Item no longer listed. Do not change an out/return-claimed loan into returned.
- **Borrower erased while item out:** surviving owner retains their own item description and minimal anonymous custody state, due date and own authored observation. They can later confirm actual receipt; the item then stays Paused until explicitly relisted. No deleted borrower name, profile or contact link is available.
- **Owner erased while item out:** item can never re-enter the catalogue. Surviving borrower can record a return claim and can explicitly Remove my unresolved record with copy saying return remains unconfirmed. This removes their own participation/view/text; it is not owner confirmation. If neither participant exists or retains a view, remove the payload/anonymous orphan item. No availability claim follows.
- Survivor-authored observations are their own private property record, not a snapshot of the erased account's profile. Do not add contact-address fields or claim automated semantic redaction of arbitrary text. UI asks for equipment condition only, not names or contact details. The independent spec review must assess this boundary; no legal entitlement or statutory retention period is asserted.

There are no automatic 30/90-day deletion windows, cron jobs, exports or archival notifications. Future retention changes require a separately reviewed product decision.

## Transaction, retries and concurrency

Dedicated RPC-only item/loan/receipt tables with RLS enabled and direct grants revoked. Use an empty definer search path. Confirm auth.users existence plus current member authority, and recheck after waits. New request/transition commands carry a random request UUID, canonical input fingerprint and expected item/loan revisions. Receipt ownership is the authenticated actor.

Item owner and loan participant references are nullable auth.users foreign keys with deletion handled by the additive erasure trigger and SET NULL, not merely references to the surviving anonymised members row. Receipts have an auth.users actor foreign key with cascade. The account-removal handler locks and scrubs affected items/loans before their actor references are lost, so authored fields can be identified reliably. Items with no surviving participant record can be deleted; an erased owner's item retained only for settlement uses a generic title and empty catalogue text. Receipts deliberately retain only the actor/key, operation, digest and minimal outcome references: no application timestamp or extra audit metadata is needed for exact reconciliation. Item and loan transition timestamps remain on their own records. This keeps retry storage minimal rather than creating another history.

Receipt success stores only minimal result ids/revisions/state and a server-computed canonical fingerprint, never raw notes or a second JSON payload copy. Exact completed retry returns the original minimal outcome without repeating the transition; changed payload under that actor/key is refused. Read the current projection separately. A now-hidden/removed result returns only Already handled/Removed; it never restores its previous text. A later refusal does not prove a previously uncertain write failed.

Provider-owned immutable attempts survive navigation, role loss and restoration. While uncertain, lock changes and offer Check this action; reuse the same id/payload. Account/mode generations guard reads, picker-free forms, all asynchronous continuations and final navigation. Use pinned initiating auth plus a guard immediately before actual fetch, covering the SDK's own awaits. Stale role loss/restoration cannot revive an old task. Replacing an unchanged member object does not invalidate a valid task.

After deliberate record erasure, matching receipts become consumed tombstones: actor, random request id, operation and removed marker only; clear result refs and fingerprint. They prevent that key recreating erased content, disclose no other party/item/note, and disappear on actor account deletion. Erasure must cover original create keys and later action keys linked to the removed record for that actor. No counterparty's original text is retained just to support retries.

Lock ordering for commands: actor/request serialization, then item row, then loan row(s) in stable id order. Enforce one active custody row per item in the database as well as in validation. Acceptance, cancellation, handover, return confirmation, archive/takedown and account-erasure paths must coordinate on that item; authorization/source/revision is rechecked after any wait. Read-only screens never become a source of truth for availability.

## Phone experience and integration

Operate mode, extending the existing DESIGN.md world. Add Borrow gear to Help and mechanics; no new root tab. Item list filters Available/My items; a separate My borrowing entry shows own requests/current/terminal records. Item detail shows description and truthful status with Request to borrow. Owner requests and each loan detail lead with status, next responsible actor and one primary action. Use 48px controls, wrapping titles, explicit dates, inline errors and ConfirmButton for cancellation/archive/removal. No full-page dashboard, scores, safety badge or approval-looking green all-clear.

Forms use existing Screen/Card/Field/Choices/Date typing and club stencil/body conventions. Empty, loading, read error/retry, stale revision, unavailable source, denied contact, blocked settlement, uncertain write, expired request, overdue custody and erased-counterpart states must each have concrete copy. Freshness gates immediately hide stale pages on current authority/audience/block/report changes; retry reads cannot restore obsolete snapshots.

Expected code boundaries: new `src/domain/lending.ts`; focused API/demo/live modules under `src/data/lending/`; a lending provider above account-keyed screen/provider branches; `src/screens/lending.tsx` plus a small UI controller; minimal Help/navigation/ReportBox integration. Reuse existing primitive/date/permission functions; do not enlarge full historical ClubData. Migration 190 and dedicated SQL/concurrency tests belong to a later approved implementation task.

## Acceptance and implementation gate

Independent spec review must confirm the custody/condition acknowledgement, settlement redaction, survivor-record versus personal-erasure copy and tombstone contracts before implementation. These are product choices, not legal policy claims.

Acceptance includes: no self/unsolicited borrowing; actual borrower consent; exact terms acknowledgement; owner-only handover/receipt; claim never frees an item; overdue never frees it; one physical item/kit cannot have two active loans; cancellation cannot undo recorded handover; archive/report/block/membership/erasure preserve truthful settlement without catalogue revival; hidden conditions/profile data never leak; terminal removal does not recreate via retry; actual simultaneous acceptance, cancel/handover, handover/erasure and return/archive races; lost-response retries; post-await SDK auth races; matching demo/SQL cases; 390×844 and 320px demo/live layouts. No native feature, dependency, website code or hosted action is required.
