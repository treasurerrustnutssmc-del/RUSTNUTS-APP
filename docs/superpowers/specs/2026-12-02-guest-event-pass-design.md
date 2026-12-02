# Guest event pass and approved meet-ups

2 December 2026. Architectural slice of the approved charity guest journey. Root approved the approach after source audit and released shared integration at checkpoint bee559d. No hosted operation, membership account, email, push, payment or event activation is included.

## Source audit and choices

- `20271101070000_guest_charity_events.sql` already separates public event discovery from declaration readiness. Its strict `guest_charity_signup` takes the ride row lock and delegates to `website_signup`.
- The current `website_signup` in `20270790000000_chatgpt_audit_fixes.sql` locks the ride, checks publication/closing/form input, takes its existing advisory lock, refuses duplicate event/email records, applies its spam limits and shared member/website capacity calculation, then inserts one reservation. It returns the reservation UUID; the HTTP contract deliberately returns only `{ok:true}`. A new atomic wrapper can reuse this transaction without changing old clients.
- `20271101010000_ride_in_together.sql` stores private member offers and attendance. All offer/join/cancel writes lock the ride first. Cancellation is a timestamp; offers are not edited in place by existing APIs. None of these rows are public merely because their place is described as public.
- `rideParticipationApi.ts` uses the existing Expo native/browser UUID source for a minimal declaration receipt. Its receipt powers and AsyncStorage behavior are separate from this feature. It is not a 256-bit event pass and will not be repurposed.
- Expo 58 Crypto documents `getRandomBytesAsync` as native random bytes; synchronous `getRandomBytes` has a development `Math.random` fallback and is excluded. SecureStore is native-only and supports `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. At design time no direct Crypto/SecureStore dependency was installed. Root installed Expo 58 Crypto ~58.0.9 and SecureStore ~58.0.3 after checkpoint bee559d, with native plugin configuration owned by root.

Choose a separate capability over membership login, email matching or a copied booking snapshot. A pass represents one newly booked party at one event. Passengers can accompany that party at its selected meet-up and retain their existing separate declaration flow. Issuing a new pass for a self-reported already-included person, buddy media and assignments are subsequent contracts; do not imply they are implemented by this slice.

## Credentials and lifecycle

The client obtains 48 cryptographically random bytes through an injected asynchronous port: 32 bytes become a 64-character lowercase hex bearer token, and a separate 16 bytes form the UUIDv4 request ID. No `Math.random`, date-based value or weaker UUID-as-secret fallback is allowed. The request ID and public reservation reference are not credentials.

The token is sent only in a POST body to fixed versioned endpoint paths, never in a URL, analytics, console, exception or user-visible reference. The edge adapter computes SHA-256 over the token's UTF-8 hex representation and sends only that 64-character digest to service-only SQL functions. SQL never accepts the plaintext bearer. Idempotent replay compares both stored SHA-256 digests with fixed-length byte work without early exit. State/RSVP capability discovery uses the unique digest index; it does not claim constant-time SQL index lookup. Errors never distinguish another person's request, booking or token.

Passes expire at the scheduled event end (or end of its first local day if no end is supplied) plus seven days, fixed at creation. Cancellation or publication withdrawal suppresses event and meet-up detail immediately; the pass may still show a minimal closure status until expiry. A charity organiser can revoke a pass by its nonsecret reference. Revocation/expiry prevents all guest reads and writes. Postponing beyond that fixed expiry requires organiser-assisted replacement in a later recovery workflow; no silent indefinite renewal is introduced. This access lifetime is not a new deletion/retention policy for existing booking records.

Memory/session storage is the default. Optional native Remember requires an injected secure persistent store, explicitly chosen by the guest. Persist only version, event ID, request ID, bearer, payload fingerprint and expiry/reference metadata, never booking names, email, phone, guest names, notes, declarations or emergency details. Use asynchronous SecureStore with `WHEN_UNLOCKED_THIS_DEVICE_ONLY` after the install/review gate; no biometric prompt is required. Web has no secure persistent-store fallback and does not write the bearer to localStorage, sessionStorage or IndexedDB. A separate secure index contains event IDs only, so withdrawn events remain discoverable after a native restart without retaining titles or booking details. Forget removes the local capability and its index entry, not the reservation. A reference or matching email cannot recover it; the published club contact is the fallback.

Before the first booking request the client binds its credential to a fingerprint of the canonical booking payload. A lost response keeps the same token/request/payload. A changed draft cannot silently become a retry. On restart, a remembered pending credential first checks its own pass; no booking form data is restored. If the original request did not commit, re-entered input must match the stored fingerprint before retry. Do not replace an ambiguous request with a new secret or claim a reservation succeeded locally.

## Atomic booking contract

New service-only `book_guest_event_pass(p_ride uuid, p_request uuid, p_token_hash text, p_signup jsonb) returns jsonb`:

1. Validate credential/request syntax; canonicalize only the existing allowed signup fields with the same trim, lowercased email and empty/null semantics. Store SHA-256 of canonical JSON, not a duplicate private payload.
2. Take the ride row lock, then examine any existing request. Only identical event, token digest and payload digest may return its existing non-identifying reference. A colliding request with any changed component returns the same generic refusal and no booking data. An already completed identical retry does not book another place and can return its receipt even if new bookings have since closed; current pass read rules still control detail.
3. With no completed request, call the strict `guest_charity_signup` inside this transaction. Then insert the pass with the returned signup ID. Any pass conflict or failure rolls back the reservation. Existing capacity/advisory-lock/duplicate-email rules are retained.
4. Return a receipt containing reference, event ID and expiry, never the bearer or private signup fields. Read current state separately.

`private.guest_event_passes`: request UUID primary key, event FK, unique signup FK (`ON DELETE SET NULL`), unique token digest, canonical payload digest, random non-identifying reference, created/expiry/revoked timestamps. Direct table privileges are revoked even from service_role; only narrowly granted definer RPCs reach it. No member FK or member creation.

Old `/charity-signup` and `/guest-charity-signup`, `website_signup` and `guest_charity_signup` stay unchanged. Website worker confirmed its current consumer expects `{ok:true}` and will not invent recovery. Proposed later edge paths: POST `/guest-pass/book`, `/guest-pass/state`, `/guest-pass/meetup`; all no-store, allowlisted responses, bounded bodies, existing allowed origins and error handling. New standalone adapter/contract can be built now; live route registration waits for root.

## Host consent and organiser approval

`private.guest_meetup_publications` is an immutable version linked to an existing `ride_in_offers` row. It records proposal UUID, event/offer/current host, explicitly supplied public host name/place/departure/contact text, host-consent time, exact-version organiser approval and withdrawal. No member profile/contact lookup supplies public fields.

- Only the current approved host may propose, using their own current uncancelled offer for the published charity event. Public place/departure are explicit reviewed values and must match that offer's current place/departure; host name/contact are separately chosen text. Text is bounded and trimmed. Host consent is created by this authenticated action, never accepted from a metadata boolean.
- Proposal retries with the same UUID and identical fields return that version. Reuse with changed fields or owner fails. A replacement proposal withdraws the old publication under the ride lock and awaits approval; no edited public details appear without review.
- Only existing `runsCharity` authority approves the exact immutable proposal ID after checking current offer, host identity/approval, host consent, event publication and departure. Generic metadata writes cannot self-grant approval. A host who also holds organiser authority must still perform both explicit actions; no automatic approval.
- Host or current charity organiser may withdraw. Offer cancellation, ownership change, host approval loss, a called-off/postponed ride, departure or publication withdrawal independently make it unjoinable/unlisted. Approval records do not override these current conditions.
- New authenticated RPCs: `propose_guest_meetup(p_ride,p_offer,p_request,p_host_name,p_place,p_departs_at,p_contact_text)`, `approve_guest_meetup(p_ride,p_publication)`, `withdraw_guest_meetup(p_ride,p_publication)`, `guest_meetup_review(p_ride)` and `guest_meetup_attendees(p_ride,p_publication)`. Review data is only the host's own proposals or the charity organisers' event proposals. Attendees are only a selected guest display name and party count for the current host/organiser.

## Guest state and meet-up RSVP

Service-only `guest_event_pass_state(p_ride,p_token_hash)` validates the capability and returns only its current reference/expiry, booking summary, event status, approved meet-up choices and its own selected meet-up. No booking name/email/phone/notes/guest names, child identities, declarations, payments, emergency details, member IDs, private ride notes, call reasons or member attendance are returned.

Booking summary is counts/choice only: reserved or removed, rider/passenger/additional-guest counts and configured helper job. The party contains the booking person plus passenger and additional guests: `1 + pillion + guests`, including a helper booker even though helper-only signups do not consume a bike place. No meet-up action changes ride capacity or creates another booking.

`set_guest_meetup_joined(p_ride,p_token_hash,p_publication,p_joined,p_display_name,p_people)` is a desired-state operation under the same ride lock. Each pass has at most one selected publication. Joining requires a live booking, valid pass, currently approved/public future meet-up and a trimmed guest-selected display name; people must be 1 through that booking's party size. Selecting another approved point replaces only this pass's own selection. Repeat identical joins/leaves are safe. Leaving removes only the matching own selection and remains possible when that meet-up has been withdrawn. Rejoining a cancelled point cannot revive it.

No other guest's attendance is ever in the guest response. If an event or publication is withdrawn, old host/place/contact details are suppressed rather than copied from a previous response; the guest receives only a closure state. The public club contact remains the fallback outside the private projection. The guest client discards stale state on a failed refresh and ignores late responses after forget/change of event.

## Tests and boundaries

Test first: 256-bit source length/no weak fallback; no token in URLs; restricted stored keys; safe pending restart/fingerprint; duplicate/changed retries; wrong capability/event/reference; revoked/expired passes; collision and pass-insert rollback; one booking under identical concurrent submissions; capacity under competing new bookings; cancellation/withdrawal races under the ride lock; host/organiser/ordinary/Family/stranger authority; pending vs approved exact version; host-role/ownership loss; one RSVP per pass; party bounds; privacy allowlists and no member-RSVP changes.

Use synthetic local PostgreSQL 17.12 databases. Dedicated transaction-wrapped permission tests plus a local-only psql concurrency harness; shared JSON decision cases drive demo and SQL assertions while shared parity integration is held. Root registers the final test entry and coordinates complete migration/full-suite/phone review. Root released the integration hold at bee559d. The app provider, native/web ports, new guest pass and member review screens, navigation and versioned site-api endpoints are now connected in working source; deployment remains separate.

Native installation will likely require a fresh binary because Crypto and SecureStore are new direct native dependencies; root groups them with the existing native batch. No binary build or store submission is requested by this implementation slice.

## Documentation checked

- [Expo 58 Crypto](https://docs.expo.dev/versions/v58.0.0/sdk/crypto/)
- [Expo 58 SecureStore](https://docs.expo.dev/versions/v58.0.0/sdk/securestore/)
- [Supabase database functions](https://supabase.com/docs/guides/database/functions)
- [PostgreSQL 17 row locks](https://www.postgresql.org/docs/17/explicit-locking.html)
- [PostgreSQL 17 SHA-256 binary functions](https://www.postgresql.org/docs/17/functions-binarystring.html)
