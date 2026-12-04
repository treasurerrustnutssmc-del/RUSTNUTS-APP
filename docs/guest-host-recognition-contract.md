# Guest host recognition: shared consumer contract

This local implementation is “Recognise your host”, not one-to-one buddy assignment. No photographs are seeded or exposed automatically.

## Publication and approval

A current member host offers a guest meet-up through the existing flow. They may then choose a portrait, bike photograph and 1–120 character bike description, explicitly consent to sharing with booked event guests and submit the pair. A charity organiser reviews the actual images and approves the exact recognition version. Existing text approval never approves images. Photo replacement hides the old pair pending approval; removal does not alter the meet-up RSVP.

The UI uses library selection/replacement and contain previews. It never prepopulates from member profiles, bikes, registrations or private chat. Guests get no member-profile navigation.

## Guest website/app API

The existing POST /site-api/guest-pass/state response can include optional meetups[].recognition:

~~~json
{
  "id": "recognition-uuid",
  "description": "Chosen bike description",
  "portrait": { "id": "photo-uuid", "width": 800, "height": 1000 },
  "bike": { "id": "photo-uuid", "width": 1200, "height": 800 }
}
~~~

POST /site-api/guest-pass/photo with JSON ride, token, publication, recognition and media. The event pass token remains in the POST body, never a URL. Success returns { ok: true, photo: { url, expiresAt } }. The service checks the current pass/booking/event/host/publication/recognition/photo before signing from the private guest-meetup-media bucket, then rechecks the same scope and exact path after signing before returning it. Member previews have the same second check. Image links are 60 seconds. Guest errors are generic; responses are no-store and use existing site-api CORS/method rules.

A website consumer should display the chosen host name and description as text with the portrait and bike image. Clear links, image sources and pending responses on refresh failure, event/pass change, forget, page hide and expiry. Do not persist links/images in localStorage, service workers or offline caches. Revocation prevents a fresh authorised link; previously downloaded/cached bytes and screenshots cannot be recalled. Token expiry and CDN/browser caching are separate, so do not promise universal 60-second recall.

Each app card starts with “Show host and bike photos”; untouched cards do not request private links, including during periodic pass refreshes. The app uses expo-image cachePolicy none, version-aware recycling keys, focus/background clearing and an explicit image expiry timer. Photo failure does not affect meetup joining/leaving or the organiser's existing text approval and attendee controls. The current parent meet-up departure cutoff still applies.

## Member preparation and review

Authenticated POST /guest-meetup-photo:
- upload: publication, request (stable UUID), kind (portrait or bike), image (base64 prepared JPEG).
- read: publication, recognition, media.

The adapter verifies the member JWT, bounds the streamed request, strips JPEG APP/comment metadata, validates headers/dimensions and stores immutable objects with cacheControl 0, upsert false. Only the verified subject can prepare for their current publication. Maximum 2 MiB and 2048 px per dimension. The parser validates the segment envelope; it is not a full entropy decoder. A malformed/unreadable image cannot pass the organiser UI's “both images loaded” approval gate. No new package or paid service is required.

Preparation retries use the same request/content and stored path. New reservations allocate an unrelated random path, so an old purge cannot delete a later upload even if a request ID is reused after metadata retention. A completed replay returns the same media ID; a conflicting request is refused. A concurrent upload collision is accepted only after comparing the exact sanitised content digest. Only the recognised SQL finalisation refusal queues abandonment; network/5xx/ambiguous responses remain retryable and are covered by expiry cleanup.

The authenticated RPCs propose_guest_meetup_recognition, approve_guest_meetup_recognition, withdraw_guest_meetup_recognition and guest_meetup_recognition_review use immutable IDs. Approval also explicitly approves the matching parent text inside the same ride-locked transaction. Ordinary hosts cannot approve themselves unless they separately hold charity organiser authority.

## Cleanup and activation

Migration 120 adds private media/recognition tables and a private bucket with no client Storage policies. Current eligibility loss permanently tombstones recognition and queues files through existing storage_purge. Actual ride-call transitions and loss of a prior text/photo approval also tombstone the affected photo version. Preparation and proposal share a host lock with membership updates, so suspension cannot miss an uncommitted new row. Demo source changes invalidate photos even without a guest reading them during the interruption.

The purge-files adapter calls sweep_guest_meetup_media before its existing queue loop; a failed optional sweep is reported separately while the existing account purge queue still drains. The sweep reconciles actual objects in this exclusive bucket against authoritative reservations, including uploads arriving after all parent records and a previous purge are gone. Retention does not redundantly queue an already confirmed absent file. No hosted cron job was created or changed.

Operational defaults in source:
- unbound preparation expires after 24 hours;
- departure/withdrawal/host loss closes new access and queues deletion;
- minimal recognition metadata expires after 30 days and only after Storage deletion confirmation;
- the existing purge worker has bounded retries and failures remain inspectable.

These defaults, bucket/schema changes and both affected Edge deployments need the normal hosted activation approval. No live schedule, member data, message, build or deployment was changed here.

## Verification and remaining work

Local synthetic permission tests cover host/organiser/Family/stranger boundaries, exact retries, old text approval, pair requirements, wrong capability, null/foreign photo IDs, preservation of RSVP, permanent revocation after host/event/offer loss, private Storage denial, abandoned objects, late uploads and confirmed-deletion retention. Eight shared demo/SQL parity cases cover recognition approval.

Focused app tests cover metadata/truncation/entropy markers, response allowlists, endpoint request bounds, current signing, upload failure/replay, late results and image expiry. Root reported its pre-review combined 142-migration build, affected SQL suites and 1,676 shared SQL cases passing, with all 14 Edge bundle guards.

The review-fix pass adds deferred-signing revoke/path-mismatch checks, ambiguous finish recovery, isolated optional failures, hidden-card request gating, and demo loss/restoration checks: 31 focused tests, TypeScript checking and scoped app/shared-helper lint passed. Demo regressions use separate original text/photo approvers and prove that deletion, restoration and text reapproval cannot revive the old photo version. The durable guest_host_recognition_concurrency_test.sql reproduces the preparation race against the original schema and passes both preparation and proposal against the fixed schema. Root separately reported the final 142-migration fresh schema, affected SQL suites including this concurrency test, and 1,676 shared SQL cases passing. Initial re-review cleared the important SQL/Edge/UI fixes; the final demo approver delta is submitted for re-review. Combined application and visual release verification remains root-owned.

Independent final re-review and root combined checks are complete: 4,425 tests passed, one skipped, full typecheck/lint/export passed, and all 142 fresh migrations with affected suites and 1,676 shared SQL cases passed. Root's 390/320px demo journey verified selection, consent, both-image approval gating, booked outsider viewing/joining, withdrawal preserving RSVP and replacement hiding pending approval. See the fourth-batch verification record. Outstanding release checks include actual Android/iOS image-library/orientation/cache behavior, canonical Linux CI, and implementation/verification in the separately owned website checkout. No hosted behavior or native device pass is claimed.

## Phone review recipe

In demo, keep one session. Choose a synthetic member host's future Ride for Kids meet-up; offer it to guests. On that publication select two clearly labelled fixture JPEGs, enter a bike description, tick consent and submit. As an organiser, load both images and approve the exact version. Book as a new synthetic outsider and view the event pass: the images and description appear on the approved meetup. Join, then remove photos as host/organiser: the guest RSVP remains while fresh images disappear. Replace photos and check they wait for a new approval. Check image failure, background/return, 60-second expiry, larger text and 320/390 px widths. Never use actual member photographs for this local check.
