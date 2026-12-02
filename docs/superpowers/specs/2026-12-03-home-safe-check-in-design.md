# Voluntary home-safe message

Architectural E17 increment, designed 03/12/2026 under Jeff's autonomous-build instruction and AGENTS self-approval. This is a design only. Root reviews it before implementation; no migration, app code, outgoing message, dependency, deployment or activation is included in this task. G03 and V12 are separate work.

## Job and existing evidence

A member deliberately tells a few chosen people that they are home. The app saves ordinary private messages; it does not decide whether the statement is true or infer anything about people who do not send one.

| Current evidence | Design consequence |
| --- | --- |
| Build ledger E17, `docs/superpowers/plans/2026-12-02-full-dream-build-ledger.md:100`; handover `FUTURE_VISION_IDEAS.md:60` | Voluntary one-time message, chosen recipients, no tracking or overdue inference. Existing live-ride drop-out and arrival check-in are different actions. |
| `src/screens/rides.tsx:462`, `:788`; `src/screens/liveRide.tsx:285`, `:352` | Ride detail already has sharing/live-ride controls; stopping location or dropping out must not send this message or become its prerequisite. |
| `src/screens/members.tsx:474`, `src/screens/chat.tsx:1088`, `:1786` | Member messaging and the current private-chat chooser provide recipient identity, names and row conventions. |
| `src/domain/chat.ts:129`, `:186`, `:312`; `supabase/migrations/20270810000100_family_chat.sql:217` | Reuse approval, direct-message eligibility, both-way blocks and posting-rules policy. Family and Introduced accounts cannot use private chats; this feature does not expand that access. |
| `src/screens/shareIn.tsx:69`, `src/navigation/types.ts:130`, `src/screens/chat.tsx:546` | Existing share composition starts a draft and waits for Send, but provides no operation receipt. Do not overwrite someone's current chat draft or use a shared-text navigation parameter as a send command. |
| `src/data/chat/chatContext.ts:145`, `src/data/chat/LiveChatProvider.tsx:315`, `:342`; `supabase/migrations/20270415000700_voice_notes.sql:19`, `:93` | Ordinary `send` returns void; `send_message` always inserts and has no caller request key. A lost response followed by another call can create another message. Existing transport alone does not satisfy exact retry. |
| `src/data/chat/demoChatActions.ts:102`, `:238` | Demo can reuse real message/open-DM rules and publish one final chat state after an entire batch succeeds. |
| `supabase/migrations/20271101040000_chat_identity_mentions.sql:72`, `:108`; `supabase/functions/send-push/index.ts:1` | Ordinary message inserts already queue normal chat notifications subject to membership, blocks, preferences and the deployment's master switch. Reusing them creates no new alert path. |
| `supabase/migrations/20270870000000_acting_roles.sql:1864` | Account deletion removes ordinary authored messages except existing reported-message retention; home-safe messages follow that policy. New receipt metadata must cascade from `auth.users`, not the retained anonymised member row. |
| `src/data/bikeMaintenanceLive.ts:10`, `:22`; `src/data/chat/galleryTransport.ts:4` | Reuse the demonstrated auth-generation/pinned-token/final-fetch pattern, not a check only before an awaited SDK call. |

These are source findings, not fresh production or device-test results.

## Alternatives and selected boundary

1. Prefill the existing composer: least code, but a lost send response cannot safely be retried with the present contract. This is insufficient for E17 as requested.
2. **Selected:** a small recipient-and-preview screen plus an atomic receipt around existing private-message creation. Normal messages, inbox, unread counts, reporting, removal and notifications remain authoritative.
3. A safety dashboard, group/ride broadcast, background check-in or durable delivery system: unnecessary for the first useful increment and would change audience or safety expectations.

Classify this as architectural because it adds a narrowly scoped transaction/receipt and account-owned controller, although the visible flow is small. Limit one explicit action to **1–5 distinct DM-eligible members**, with nobody preselected. Send one separate DM to each; recipients do not see the other selected recipients. Do not create a group, post to ride/club/chapter/Family chat, invite contacts, use phone numbers or expose the roster on the website. Five is a reviewable product bound, not a server delivery guarantee.

## Message, timestamp and expiry

The exact body is generated identically by demo and SQL:

`I'm home safe.
Checked in at HH:mm on DD/MM/YYYY (Melbourne time).`

There is no free-text note, attachment, mention, ride title, address, GPS, speed, route or emergency contact in this increment. A member can use the ordinary chat afterwards. The timestamp means when the sender pressed Send, not verified arrival or delivery.

The preview displays the proposed current Melbourne time, selected names and the exact message. Pressing **Send home-safe message** captures one current UTC instant (`declaredAt`) and UUID, freezes the actual time in the preview, then dispatches. No editable/backdated time field. The server accepts a previously uncommitted request only when `declaredAt <= clock_timestamp() + 2 minutes` and `clock_timestamp() <= declaredAt + 30 minutes`, rechecked after lock waits immediately before insertion. Exact equality is valid. An older successful receipt resolves regardless of this freshness window. Thirty minutes prevents a delayed, previously unsaved statement being sent much later; it never signifies delivery, arrival, supervision or an emergency deadline.

Use current Sydney/Melbourne daylight-saving date conventions already represented by the app's Melbourne helpers. Do not calculate display dates by UTC substring.

## Audience and permissions

The chooser uses currently visible `ClubData.members`, `directProblem` and current own blocks. Search name/road name; display existing member identity rows, no private phone/rego/emergency fields. Reverse blocks may be unknown to the client; server refusal remains authoritative and must not disclose who blocked whom. There is no preselected ride roster or automatic household/board recipient.

Sending requires a current auth account, current approved non-Family/non-Introduced sender, current eligible targets, no block either way, and accepted posting rules. Opening the screen grants nothing. A target disappearing or becoming ineligible refuses the **entire new batch**; no silently narrowed audience or partial send. Error copy directs the sender to review their selection without naming hidden block relationships. A saved receipt may still be checked by its current eligible owner after a recipient becomes blocked/inaccessible, but returns only the owner's submission result and currently readable message references, never stale names or message bodies.

Normal message edits/removal/reporting remain unchanged. A previously sent message is a historical statement; its receipt is not a permanent current-status badge. Read receipts, push acceptance and normal unread counts never become a home-safe delivery promise.

## Transaction and exact-retry contract

Add `public.send_home_safe(p_request uuid, p_recipients uuid[], p_declared_at timestamptz) returns jsonb`. It is the only new public write RPC. No arbitrary body or author argument. Add `public.home_safe_receipt(p_request uuid) returns jsonb` for owner-only checking; a missing receipt is **unconfirmed**, not proof that no in-flight request can later arrive.

Canonical intent is version 1 + sorted distinct recipient UUIDs + UTC instant normalised to milliseconds. Reject duplicates, nulls, self, zero recipients and more than five. A receipt keyed by `(owner_id, request_id)` stores its canonical SHA-256 fingerprint, original timestamp/count and references to the ordinary message rows; no copied body, member names, ride data or location. Tables are RPC-only with revoked direct grants/RLS. Receipt owner references `auth.users ON DELETE CASCADE`; delivery references use nullable FKs so message/chat removal never deletes the consumed key. Keep the content-free request fingerprint until account deletion; do not expire it and permit resurrection.

Within one database transaction:

1. Validate the intent shape, then lock existing participating auth rows in UUID order (`FOR KEY SHARE`), including the owner. The owner must exist. Serialize the owner/request using a transaction advisory lock and recheck current owner authority after waits. Check an existing receipt before new-recipient access/freshness validation; missing recipient auth rows do not block that historical receipt check. Same canonical intent returns the original result, changed intent under that key refuses.
2. For a new request, require that all participating auth rows exist, then lock sender/recipient member rows in UUID order with a mode protecting approval/status changes. Acquire sender–recipient pair advisory locks in sorted canonical-pair order. Recheck current account/eligibility/block/posting rules and wall-clock freshness after waits.
3. Reuse `open_direct_chat` and `send_message` for each recipient, in sorted order. Insert the receipt and all message references in the same transaction. Any refusal rolls back all new conversations/messages/receipt; deferred normal push inserts also roll back. No custom push insert or service-role client path.
4. A small private pair-lock helper is also used by the existing `set_block` RPC before its insert/delete, with current authority rechecked after waiting. Preserve its public signature/refusal semantics. This makes block-versus-new-home-safe-send ordering testable: a block committed first is observed; a send committed first is an already-sent ordinary message, not something a later block recalls. Existing generic chat sending is not otherwise redesigned.

The final order is auth rows → owner/request lock → member rows → pair locks. Receipt-only checking locks the owner auth row then the same request key and rechecks owner authority. Implementation must verify this order against current account-deletion paths with real concurrent connections; do not assume the draft order proves freedom from deadlock. Never hold member/pair locks before acquiring the participating auth locks in the new sender path. A direct administrative table write is outside the app block RPC's serialization contract; test app-authorised paths explicitly.

New validation words are fixed: “Choose 1 to 5 members.”; “Choose each member only once.”; “This check-in request was already used for different details.”; “This check-in is too old to send. Check your chats before starting again.”; “The check-in time is ahead of the server. Check your phone’s clock.”; and “Your recipients changed. Review who you’re messaging.” for new-batch recipient eligibility failures. Existing sender/posting-rules refusals retain their established words.

Return `{request_id, declared_at, recorded_at, total, items:[{recipient_id, conversation_id, message_id, outcome}]}`, with outcome `saved|removed|unavailable`. IDs become null when their retained source is gone or not currently readable; never reconstruct it. A saved but subsequently edited message still means the original submission was recorded. Missing read receipt returns null. A collision has a dedicated conflict error; exact freshness/eligibility refusal is definitive no-write only for the audited new-request path. Unknown network, timeout or malformed response stays uncertain.

## Screen and operation lifetime

Add one route `HomeSafe: { sourceRideId?: string } | undefined` and one screen, title **I'm home safe**. Me provides a normal member shortcut; Ride detail provides a quiet secondary entry alongside its existing communication/share controls. No new Home feed badge. Source ride is optional navigation context only: no server FK, copied ride title, RSVP requirement or ride-derived audience. Deleting/cancelling/ending the source ride does not prevent receipt recovery. A forged route cannot supply recipients, body, request UUID or author.

Use existing `Screen`, `MemberRow`, `Field`, `Card`, `Notice` and full-width `Button`, Rustnuts tokens/type and native Back. Screen order: short explanation → searchable choices → selected people/count → message preview/time → explicit Send. Accessible checkbox state/name per row; selected state also has text/icon, not only colour. No extra mascot, map, traffic-light safety score or urgency decoration. At 320px, names wrap and the action remains clear of CommsBubbles/keyboard; root coordinates the reserved-control route list.

Copy: **“Send a private message to the people you choose. This doesn't share your location.”** Success: **“Message saved in N private chats. It may not have been read.”** Removed/inaccessible results describe what can be confirmed without claiming the message is still visible. Ordinary chat notification previews may contain the fixed message and timestamp; no separate alert, bypass of preferences or alarm is added.

Provider-owned state keeps one unconfirmed attempt per initiating account/session across screen navigation. On Send, clone recipient IDs and timestamp; lock the payload. Double tap coalesces. **Check request** reads the receipt only; **Retry same request** submits exactly that tuple after a fresh explicit tap. A missing check result says “Not confirmed yet” and keeps the attempt; it never permits an automatic new key. Known refusal clears the attempt and retains a visible explanation so the member can deliberately review/start again. Successful/removed results remain visible after pending state clears.

No sending on mount, focus, reconnect, foreground, ride end, location stop or app close. Refresh can update chooser/current access only. Check/Retry remain reachable from the HomeSafe entry without the source ride. A→B→A, sign-out, access loss or demo/live change invalidates pending dispatch and removes rendered names/drafts; ordinary same-owner profile refresh or same-owner SIGNED_IN does not. Pin the initiating JWT and guard after SDK token awaits at actual fetch, after response, and before UI feedback/navigation. An already-dispatched transaction may finish; never claim cancellation can recall it.

No AsyncStorage/SecureStore/browser persistence, background queue or cross-restart exact retry is promised in this slice. After restart/sign-out, the member checks their existing chats before choosing a new explicit status; a new send is a new timestamped statement. Native interruption tests must make this limitation visible rather than silently retrying. No private attempt enters ClubData, assistant context, analytics or logs.

## Website and release boundary

Private app only. No site-api field/endpoint, public charity pass change, website consumer, calendar feed, public album, member-directory status, organiser dashboard or absence list. No dependencies or native permissions are required by the proposed screen/receipt; use installed Expo58 Crypto for UUIDs. A device build requirement has not been established by this planning work. Existing deployment-wide “no messages to members before finished” and push activation controls remain untouched; tests use synthetic local accounts and inspect queued rows without running a sender.

## Verification and review gate

Plan tests cover actual screen/provider source, installed SDK delayed-token dispatch, demo/SQL parity and real two-session receipt/block/account/freshness races. Root reviews the spec before implementation and assigns the migration timestamp, shared-file ownership and independent review. Native Android/iPhone Back/foreground/keyboard/font/accessibility/network tests and live-backed synthetic phone tests are distinct from browser previews. This document reports no executed feature tests or completed implementation.

Technical references checked 03/12/2026: [Supabase database functions](https://supabase.com/docs/guides/database/functions) for RPC/security-definer conventions; [PostgreSQL17 explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html) for transaction/row/advisory lock behaviour; [Expo58 Crypto](https://docs.expo.dev/versions/v58.0.0/sdk/crypto/) for the existing UUID API. The [Supabase changelog](https://supabase.com/changelog.md) had no relevant new change requiring a dependency update for this design.
