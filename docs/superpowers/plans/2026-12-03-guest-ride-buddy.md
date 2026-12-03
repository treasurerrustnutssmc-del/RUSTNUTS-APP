# Guest ride buddy implementation plan

For implementation workers, follow Superpowers executing-plans or the root's approved task-by-task review workflow. Root reviews the design and coordinates shared-file ownership before implementation.

**Goal.** Let a booked outsider request, recognise and withdraw from a personal welcome at their selected guest meet-up in the app or website.

**Architecture.** Attach an introduction to one live booking's pass and RSVP generation. Derive host, event, meeting point and optional approved media from the existing publication. Use the current member review surface and the existing guest-pass transport.

**Stack.** TypeScript, React Native/Expo 58, PostgreSQL/Supabase, Deno Edge adapters, and the sibling website's plain JavaScript. No new dependency.

**Spec.** [A ride buddy for a booked charity guest](../specs/2026-12-03-guest-ride-buddy-design.md)

## Global constraints

- The pass holder requests for themselves as an adult. A consenting adult host offers the introduction for that specific booking. A current charity organiser confirms. One offered/confirmed booking per host and event.
- Render the current, confirmed assignment only. Use a name-only fallback when the exact approved photo version is absent. Every existing general meet-up and booking/declaration flow must still work independently.
- Use synthetic data and local verification only. Coordinate a migration filename and concurrent work with root at implementation time. Do not reserve a timestamp in this plan. Existing migration files are historical inputs.
- No messages, signup/payment/declaration edits, real assignments, private contact sharing, new membership access, hosted operations or dependencies.

## Review focus

Test the official-start-only visitor in both normal guest flows. They can follow the published event details, book, use their own declaration or contact the club without selecting any meet-up. Only the earlier meet-up slice supports a personal assignment. Avoid promising a named welcome at the start, supervision or riding qualifications.

1. Leave, switch back or edit the RSVP while an old page is trying to create or confirm an introduction. Prior selection consent must stay dead.
2. Two requests race for one host, or one browser retries after its response was lost. A guest must see at most one current welcome, with no stale write affecting its replacement.
3. An image gets signed during cancellation or photo withdrawal. A signed response must pass a second exact assignment/version/path check. Both clients must discard late results.
4. Pass expiry, host account/role change, booking removal or closed event occurs while private state is visible. The next read clears it and a later source restoration cannot bring it back.
5. Older servers or malformed optional fields, a photo failure, or a cancelled/revoked assignment must leave pass, declaration and meet-up controls working.

## 1. Define the state and demo decisions

Files include new `supabase/functions/_shared/guestRideBuddy.ts`, `src/domain/guestRideBuddy.ts`, `src/domain/guestRideBuddy.test.ts` and shared synthetic cases in `supabase/tests/parity.json`. Integrate the optional field with `supabase/functions/_shared/guestEventPass.ts`. Follow the existing parity reader/harness.

- [ ] Add failing domain tests for requested → offered → confirmed → ended, explicit adult opt-in by guest and host, roles, one slot, optional exact photos, stale selection and terminal replay. Include absence of contact, raw tokens and child/booking identities in the projection.
- [ ] Run `node --import tsx --test src/domain/guestRideBuddy.test.ts` and observe the intended assertion/import failure. Implement pure decision/allowlist functions; re-run until green.
- [ ] Use optional `GuestPassState.buddy`. An eligible current selection supplies `selection` (opaque UUID) and `publication`; a scoped request supplies `request` (UUID) and `status` (requested/offered/confirmed/ended). An ended row may supply its generic status without an eligible selection. Closed/removed events expose no assignment details. A confirmed card references the current selected publication and optionally its exact `recognition` UUID. Resolve chosen name, description and dimensions only by joining that reference to the same returned approved card/version. A missing/malformed/contradictory optional field hides just the personal content. Never default to the first host or the latest photo pair.
- [ ] Give each consumer one shared decision fixture for the same transitions and authority cases. Use dedicated tests for its own storage, DB and view behavior.

## 2. Enforce consent and current access in SQL

Files include one new migration in `supabase/migrations/` with a root-allocated name, `supabase/tests/guest_ride_buddy_test.sql`, `supabase/tests/guest_ride_buddy_concurrency_test.sql`, `scripts/test-db.sh` and parity integration. Integrate bounded cleanup with the existing `sweep_guest_meetup_media` entry point or its service-only caller `supabase/functions/purge-files/index.ts` without adding a scheduler.

- [ ] Write failing local SQL tests for ordinary/Family/suspended/deleted member, stranger, wrong host/ride/pass/guessed request, current host, authorised organiser and dual-role member. Include helper bookings and booking removal, removal/recreation of the same RSVP, repeat identical party saves and equivalent-but-distinct, re-approved publications. Exercise old clients that only update the RSVP. Verify direct table privileges are denied and guests cannot call guest service RPCs directly.
- [ ] In the new migration add an RSVP generation with a populated default for existing rows. Renew it transactionally on publication/name/count change, preserve it on identical saves, and terminate the affected request on change/delete. Add `private.guest_ride_buddy_requests` with FK integrity, current-state checks, terminal identity retention and the two partial uniqueness constraints in the spec. Never store extra party/media copies.
- [ ] Expose service-only `request_guest_ride_buddy(ride,token_hash,publication,selection,request,consent)` and `cancel_guest_ride_buddy(ride,token_hash,request)`. Integrate the optional projection in `guest_event_pass_state`. Scope and recheck the matching booking's ride and the live publication; consume neither booking capacity nor a member seat. Exact duplicate requests use their immutable intent; changed inputs with reused UUID are refused. Enforce explicit true at the RPC as well as the UI.
- [ ] Expose authenticated `guest_ride_buddy_review(ride)`, `offer_guest_ride_buddy(ride,request,recognition_or_null,consent)`, `confirm_guest_ride_buddy(ride,request,expected_recognition_or_null)` and `end_guest_ride_buddy(ride,request)`. Keywords here name parameters; use normal `p_` names in SQL. Authorise the actual subject server-side. Limit reads to eligible scoped rows; rejection, rescission and decline are terminal. Confirm accepts exactly the effective photo choice reviewed. If it changed to name-only, refresh and explicitly confirm that version.
- [ ] Implement permanent invalidation on relevant booking/pass/RSVP/publication/host/event/approval transitions. Handle actual ride-call changes even when close and reopen occur within a transaction. Use current checks at read/write time for time cutoffs and expired pass. Do not invalidate an introduction solely because one photo disappears. Retain an explicit choice of the original recognition ID, even when a newer pair becomes available. Test cleanup after expiry plus source deletion with pending/offered/confirmed introductions.
- [ ] Add two-connection tests for concurrent requests/offers for the same slot, cancel versus confirm, switch/leave versus consent, suspend/delete host versus creation, and revoke/delete booking versus read/write. Ensure lock order follows the existing ride-then-host ordering, with affected FK rows locked/rechecked in a consistent order. Show rollback leaves booking, capacity and RSVP untouched, and ensure a competing request can take a legitimately vacated slot. Run `npm run test:db` against fresh **local** databases and confirm the concurrency section actually executed.

## 3. Connect the guest endpoint and adapters

Files include `supabase/functions/_shared/guestPassEndpoint.ts`, `guestEventPass.ts`, `src/data/guestEventPassApi.ts`, `guestEventPassDemo.ts`, `GuestEventPassProvider.tsx` and their focused test files. Add a scoped `src/data/guestRideBuddyDemo.ts` and test if needed to keep the pass demo readable.

- [ ] Test three additions to the existing POST `/guest-pass/` routes. `buddy-request` takes ride/token plus publication, selection, stable request UUID and explicit consent. `buddy-cancel` takes ride/token plus request. `buddy-photo` takes ride/token plus request/publication/recognition/media. Existing limits, hashing, CORS, no-store and generic errors apply. Unrecognised/oversized input and privacy-projection tests fail first, then implement. Mutation success is a receipt-free `{ok:true}` followed by current pass refresh.
- [ ] Add service-only `guest_ride_buddy_media(ride,token_hash,request,publication,recognition,media)` in the new migration. Reuse the existing recognition authoriser through an assignment-bound wrapper for both signing checks. Check the pass's exact confirmed request, current host/booking/selection and consented version before and after signing. In a focused mock test invalidate the assignment in the signing gap and verify no link escapes. General meet-up photos retain their separate authority.
- [ ] Mirror the transitions, slot limit, cleanup/invalidation, publication/selection/version checks and role-filtered member review in demo. Extend the existing provider with guest request/cancel/photo and member review/offer/confirm/end methods. Keep synthetic fixtures explicitly seeded inside tests or local review tools. No automatic volunteering/booking/assignment inside app startup.
- [ ] Run the focused domain, demo, API, endpoint and pass tests with `node --import tsx --test`; run `npm run typecheck`. Verify missing buddy support is optional and old native/site clients can parse current pass responses.

## 4. Build the app guest and organiser flows

Files include `src/screens/guestEventPass.tsx`, `guestMeetupReview.tsx`, `guestHostRecognition.tsx` and focused components/tests for `guestRideBuddy` as needed. Reuse the existing pass read gate, public club contact and recognition image loader.

- [ ] Add failing tests for read generation, visibility/expiry, request retry and account change. Present one contextual personal welcome section on the pass, with unchecked explicit guest consent, guest-selected name and one appropriate action per state. Reuse the same request UUID for an ambiguous retry, re-read first, and disarm that intent when selection/identity changes. The view never predicts assignment.
- [ ] Extend member review with a scoped party list and explicit host consent, optional initially-off exact photo pair choice, and the organiser's separate confirm/end action. Name-only offers and failed optional media must work. Clear review data and disable writes on refresh failure/role change. Bind pending asynchronous responses to actor, current role, ride, publication and request.
- [ ] Use existing photo presentation with a distinct reader/key for buddy context. End/leave and photo changes must clear stale sources. Clear private UI upon blur/background/failure, poll only when visible and refresh on foreground. Schedule local pass/departure cutoffs. Wire inline confirmation and preserve the public club contact link.
- [ ] Verify the normal journey in app demo and local live adapters using synthetic personas. Cover pending, offered, confirmed with/without photos, decline, end, no selected meet-up, error, and photo-only failure. Review at 320px and 390×844, larger type, keyboard/screen reader and target sizes.

## 5. Deliver the sibling website and verify both consumers

Website files under sibling `rustnutssmc` include `app/guest-pass.js`, `app/guest-pass-view.js`, `test/guest-pass.test.js`, `test/guest-pass-view.test.js` and the existing local preview `scripts/preview-guest-pass.mjs`. Only change `charity.html` if the existing mount/styles require it.

- [ ] Add failing strict-reader tests for an absent/invalid optional buddy field, wrong selection/publication/photo/assignment ID, open/closed event override, and unchanged old responses. Add view tests for a guest request, waiting, confirmation, name fallback, cancel, lost response, stale mutation, hide/return and expiry. Public discovery must expose no assignment fields.
- [ ] Implement matching request/cancel/buddy-photo operations on the same in-memory pass. Reuse the existing exact signed-link origin/path validation, safe blob rendering, URL revocation and safe text nodes. Keep private DOM, timers and image sources tied to the current page visibility, public status and pass generation. Poll only a visible open pass. Clear private content on hide and before refresh; suspend actions when current data is unavailable.
- [ ] Run `node --test test/guest-pass.test.js test/guest-pass-view.test.js` then `npm test` in the website. Walk the synthetic website flow at phone and desktop widths with keyboard and enlarged text. Verify no browser storage, URLs, referrers or logs contain credentials/private payloads.
- [ ] Run app `npm test`, local `npm run test:db`, `npm run typecheck`, `npx expo lint`, and both repos' `git diff --check`. Run the normal local Edge adapter/build checks as available. Record which browser/device/OS actually ran the flows, including any unverified native checks. Have the independent reviewer inspect both diffs, high-risk transitions and test results before root integration.
