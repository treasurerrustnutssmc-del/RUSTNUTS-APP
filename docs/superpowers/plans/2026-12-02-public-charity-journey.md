# Public charity journey — slice 1

Root approved this bounded first slice after independent builder review of `docs/superpowers/specs/2026-12-02-charity-guest-journey-design.md`. Execute inline using Superpowers TDD and verification; preserve the existing Impeccable Operate surfaces, approved artwork and mobile components. No nested agents, hosted writes, activation, legal wording, native dependencies or commits.

## Approved scope and contract

Public events require charity website signup publication AND either a public-feed ride or an explicitly website-published app ride. Discovery does not depend on an enabled declaration. The new `guest_charity_events` RPC exposes only title/time/all-day/location/cause/about/helper jobs/capacity/closing and safe status/declaration-readiness fields. No private ride notes, warnings, member records, attendee details or guest-service credentials.

The app and existing web app route share this projection. Add a public site-api guest-event endpoint with links to the same `?charity=<ride ID>` journey. Keep older charity, signup and declaration endpoints/contracts. New guest booking uses a service-role-only wrapper that checks strict publication/status under the ride lock, then delegates existing capacity, helper and duplicate-email rules to `website_signup`. The already-published club email is the fallback contact; do not invent an event organiser contact.

Improve guest entry/escape on Welcome, SignIn, Join and Pending. Reuse GuestCharity/RideParticipation routes; do not change membership state or add routes that collide with Saved work. Show clear no-events, unavailable, failed-load, cancelled/postponed/closed/full and declaration-unavailable states. Support existing rider/passenger/helper choices; booking, payment, declaration and arrival remain distinct.

## Website audit and next consumer slice

`site/index.html` is the app's support-page index. `src/domain/sitePage.ts` and `scripts/build-site-pages.mts` generate support pages into a separate `../rustnutssmc` website checkout, which was absent during this source audit. Root subsequently found the correct repository and cloned its latest main to `C:\Users\trish\RUSTNUTS APP\rustnutssmc`; root owns its instruction audit, branch setup and consumer work. This app repository owns site-api, public signup transactions and the browser-capable GuestCharity route. The shared endpoint and event links are built here; no external `charity.html` page was edited by this worker. The following website consumer patch should render `/guest-charity-events`, use `event_url` for details/return, and preserve existing signup links. Do not run `build:site` as a side effect. Root gates any website deployment.

## Tasks

- [x] Add RED public projection/status/helper, API privacy/link and booking validation tests.
- [x] Implement shared event types, pure demo projection and typed read API; add strict SQL read and booking wrapper in reserved `20271101070000_guest_charity_events.sql`.
- [x] Wire site-api GET/POST routes to the same source; preserve old endpoint behavior and publication boundaries.
- [x] Improve guest discovery/detail/booking and entry escapes, with focus refresh, stale-action safety and recovery.
- [x] Run focused tests, typecheck/lint, isolated SQL privacy/booking tests and old charity/participation/API checks. Root registered the SQL test; independent and phone/web review are queued.

## Verification and handoff

- Observed RED before implementation: missing public projection module, missing new HTTP endpoints (404), helper client validation refusal, missing SQL function, and demo booking erroneously accepting a private ride. Each targeted test passed after its implementation.
- Focused app run: **40/40 passed** across guest projection, strict edge/API/helper booking, demo booking, existing site API, existing declaration API and charity deep links. Multi-day all-day dates subtract the calendar's exclusive end; timed events include the published end time.
- `npm run typecheck`: exit 0. Fresh scoped ESLint on changed guest/public files: exit 0. Full `npx expo lint`: 0 errors, one concurrent unrelated `photos.tsx:127` unnecessary dependency warning. `git diff --check`: clean.
- Synthetic PostgreSQL 17 local test: `guest_charity_events_test.sql` passed on isolated `rustnuts_guest_charity_review` (clean schema through cursor migration plus guest migration). It checks anonymous/pending/member equality, double-publication, guessed private IDs, explicit allowlist, safe cancellation/postponement/closing status, declaration independence, no declaration activation, wrapper grants, shared capacity, helper jobs, duplicate refusal and withdrawal.
- Existing `website_signups_test.sql`, `charity_signups_test.sql` and `ride_participation_test.sql` all passed in separate fresh clones of that schema. Windows `/dev/null` changes exist only in temporary test copies, not source.
- Code craft pass: existing stencil/theme/components and artwork retained; event rows show all date/location/status lines, stacked controls wrap at phone width, empty/error/closed/full states have recovery, private contact details never become help links. Root's browser lane still needs actual demo/live 390×844 screenshots and interaction checks. Independent review and the final combined migration runner remain release gates.

## Shared website consumer contract and rollout order

1. Install the additive guest migration, then deploy the updated existing `site-api` function, then release the app/web client. No fallback to `public_charity_rides` exists in the guest hub; an unavailable new RPC produces an explicit load error.
2. Website consumer: `GET /functions/v1/site-api/guest-charity-events` returns `{ events: [...] }`, each with the allowlisted `PublicGuestEvent` fields and `event_url` targeting the existing `?charity=<ride UUID>` browser journey. Responses are `no-store`; a failed read is a 503, not a false empty programme. The event records remain the existing rides and charity settings.
3. New public form consumers may send the existing signup payload to `POST /functions/v1/site-api/guest-charity-signup`. It calls the strict service-only wrapper; original `/charity-signup`, `/charity-rides` and declaration routes remain compatible. Existing reservations and per-email no-overwrite semantics are preserved.
4. The guest hub links back to the existing canonical club website and published club email. Root's newly cloned `../rustnutssmc` checkout still needs its charity-page consumer patch in a separately assigned slice. No external page, hosted database, form, endpoint or deployment was changed during this work.

## Later slices remain separate

Follow-up proof: root's 320px app check found mixed JSX strings inside Notice were rendered without a Text wrapper. All four affected guest notices now use explicit themed Body (14px, bone, 20px line height); scoped lint and typecheck passed, and root confirmed the helper result is visibly correct. No declaration wording changed. The separately authorised website consumer is now implemented locally in `../rustnutssmc`; see its same-date public-charity-journey plan for 75 passing website tests and synthetic desktop/390/320px browser proof. Both slices remain subject to root's independent review and rollout gates.

Event passes/recovery, guest meet-up publication/RSVP, volunteer buddy consent/photos/assignment, event contact requests and optional notifications require the next scoped contracts. This slice creates or activates none of them and changes no existing declarations.
