# Guest event passes and approved meet-ups plan

2 December 2026. Architectural spec: `docs/superpowers/specs/2026-12-02-guest-event-pass-design.md`. Root approved the architecture and released shared integration after checkpoint bee559d. No hosted writes, messages, commits or deployment by this lane.

## Deliverable

An event-scoped guest capability, atomic booking and approved meet-up contract integrated with guest, host and organiser screens. Reuse existing booking, charity authority and member ride-in offers. Keep legacy website booking responses unchanged. Buddy assignment and photographs remain a separate increment.

## Steps

- [x] Write credential/storage tests and observe red. Implement injected secure randomness, canonical payload fingerprint, credential-only storage and no weak or browser-persistent fallback.
- [x] Write domain/demo publication, party-size and expiry tests. Reuse existing authority, public event and ride-in rules; append shared demo/SQL fixtures.
- [x] Create migration through `npx supabase@3.5.0 migration new guest_event_passes`, rename to `20271101100000_guest_event_passes.sql`; observe SQL permission tests fail before implementing.
- [x] Implement private pass/publication/guest-RSVP tables, atomic idempotent booking wrapper, explicit state projection, host proposal/organiser approval/withdraw/revoke and desired-state RSVP.
- [x] Add injectable HTTP/RPC adapters and fixed versioned endpoints. Test POST-only capabilities, raw request-body bounds, allowed origins, no-store responses and error/response allowlists. Preserve legacy `{ok:true}` booking endpoint.
- [x] After checkpoint release, connect native/web ports, app provider, navigation, guest pass and member review screens. Root installed SDK58 Crypto/SecureStore and owns package/lock/config.
- [x] Run dedicated local SQL and all shared parity decisions. Independent SQL reviewer also exercised concurrent replay, competing final capacity, token collision rollback and expiry/departure across row-lock waits.
- [x] Retain concurrency probes in the dedicated SQL test and rerun affected legacy booking/ride-in SQL tests.
- [x] Complete independent client/edge/UI review and fix Important findings.
- [ ] Root's rebuilt phone checks, final whole-app/database checks and native device verification.

## Ownership and boundaries

Namespaced guest files in domain/data/screens, shared edge contract/handler, migration 100 and `guest_event_passes_test.sql`. Coordinated additive integration in App, Club context/demo booking receipt, navigation, guestCharity, rideInTogether and site-api. Root owns dependency/config edits, database runner registration, full checks, phone review and all commits. Website consumer is a separate worker's checkout.

New bookings and passes commit together. Identical retries recover one reference without extra places; changed or colliding retries reveal nothing. Host consent and organiser approval are separate authenticated actions over an immutable version. Only a guest's own state and approved public fields are returned. No membership, member-roster access, private contact export, declaration acceptance or notifications.

## Verification recorded 02/12/2026

- **20 focused app tests passed.** Replay/storage checks cover save before send, unchanged request/token after network failure, changed payload refusal, native-safe keys, delayed read/write after forget, an event-only discovery index, device-session provider lifetime and stale reads across failed mutations.
- Dedicated synthetic SQL test passed on `guest_pass_review`: grants, exact replay, wrong capability/event, payload collision, pass-insert rollback, cancellation/withdrawal, current host approval/ownership, party bounds, revocation, null-end expiry and actual-clock expiry.
- Eight shared guest approval cases appended without reformatting existing fixtures. **1,660 shared demo/SQL cases passed** on isolated clean clone `guest_pass_parity` through migrations 100/110.
- Independent SQL review found cancellation returning the public event object and a lock-wait clock issue. The cancellation regression was red then green; cancelled/postponed details are suppressed and expiry/departure authorization uses wall clock. Reviewer independently retested both lock-wait cases and confirmed no RSVP was created.
- All **13 edge single-file bundle guards passed** after namespacing the guest endpoint UUID constant. Existing site API regression tests also passed.
- Reusable two-session `dblink` tests now run from `guest_event_passes_test.sql`: concurrent identical requests yield one receipt/reservation/pass; competing final capacity admits one booking; expiry/departure during a ride-lock wait refuses the RSVP. Fresh run passed. Legacy `website_signups_test.sql` and `ride_in_together_test.sql` also passed in separate clones.
- Independent client/edge/UI review is clean after two Important fixes. A failed forget/join cannot accept a deferred earlier read; member review immediately drops other-host rows after organiser-role loss and clears failed/late party-list reads. The reviewer reproduced and retested actual screen behavior, plus **55 focused/compatibility checks**.
- Root's first phone run found the guest provider nested inside the viewer-keyed Saved session, which erased demo approvals on persona change. Added a red/green integration guard and moved the device pass provider directly under ClubProvider. It now outlives account-scoped providers while retaining the app-mode boundary. Root is rebuilding the preview for the final guest journey.
- Global typecheck, scoped guest lint and diff check passed after fixes; root reports combined lint passing. Root owns final full checks/screenshots. Real native SecureStore/restart checks remain pending.

## Phone review recipe

No guest meet-up is automatically seeded or published. In demo Board/Rusty, open Ride for Kids (`r-6`) and Ride in together. Create a future public meet-up before the displayed ride start. Open Welcome event guests, enter a chosen public name/guidance and submit for approval; explicitly approve the exact card as the organiser. A host who is also an organiser still takes both actions. To test separate people, Spanner may host and Rusty approves.

Without resetting demo mode/session, switch to the guest charity hub, book with a new synthetic email (seed Sam/Kim already have bookings), and open the event pass. Choose a display name and party size, join, change or leave. Withdraw as host/organiser and refresh the guest pass: no old meeting place/contact remains. A full web reload intentionally loses session-only passes. Native Remember persists only credential metadata and an event-ID index, never booking names/contact details; real device verification follows the new binary.

## Remaining boundary

Root's final frozen phone walkthrough passed host offer/explicit approval, public rider+passenger booking, pass discovery, two-person guest join, host's chosen-name/count list, withdrawal hiding details, Leave and Forget. Combined verification: 4,328 app tests passed, one skipped; full typecheck/lint/export green; all 138 fresh local migrations and 1,660 shared SQL cases passed. Root also reran the final dblink concurrency regressions. See `2026-12-02-third-batch-verification.md` for exact limits.

Passes do not record declarations, payment or arrival. Existing reservations without a pass, buddy assignment and buddy/bike photographs remain separate slices. Crypto/SecureStore are new native modules and likely require a new binary. No hosted migration, edge deployment, message, paid service, native build or store submission was performed here.
