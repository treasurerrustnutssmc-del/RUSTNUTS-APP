# Guest meet-up host recognition photos

2 December 2026. **Architectural extension approved by root after checkpoint cd54cd91fcaed295c686b4c4a9e476d207ea7dd4; implementation under independent review.** This is the next bounded delivery slice of the charity guest journey, not completion of one-to-one buddy assignment. Local implementation uses synthetic fixtures only; hosted deployment and activation remain separate.

## Outcome and authority

A booked outsider can recognise the member who has volunteered to welcome their selected group: a deliberately chosen name, portrait, bike photograph and short bike description sit on the existing organiser-approved guest meet-up card. The host chooses exactly what to share. No member profile, private chat photo, garage record, bike registration, address, stored phone, emergency details or live location is copied automatically.

Jeff authorised routine design and implementation decisions in AGENTS.md, subject to veto. Root requested a design-first handoff and holds shared guest-pass files until its current review checkpoint. This document proposes the implementation; root must release that hold before code. Real host selection/consent, event publication, hosted deployment and money remain outside this work. Preserve the approved Rusty artwork and current PRODUCT.md/DESIGN.md identity.

## Verified starting point

- Migration 100, guest pass domain/API/provider and GuestMeetupReviewScreen already implement immutable, explicitly host-consented guest publications, exact-version organiser approval, pass-scoped booking and separate meet-up attendance. Guest information is projected through an explicit response allowlist.
- The current member host is the volunteer for this slice. No organiser nominates somebody else's photos, and no roster inference establishes willingness.
- guest_meetup_current/open already suppress a withdrawn or changed offer, host approval/ownership loss, unpublished/cancelled/postponed event and a departed meet-up. The new recognition service must use those same checks rather than a stored approved flag alone.
- expo 58, expo-image-picker, expo-image-manipulator, expo-file-system and expo-image are installed. src/data/chat/media.ts already picks images and prepares resized JPEG bytes. Its existing 2048 px preparation is reusable; its picker is multi-select and should be wrapped or given a narrowly scoped single-photo option for this form.
- Website photos already use private Storage plus service-issued links, but their publication, editor rules, reuse of private chat photos and public website feed are wrong for this audience. Do not place recognition images in site-media, chat-media or public_site_photos.
- private.storage_purge and purge-files already provide queued deletion with retries. Extend that mechanism; do not invent a second storage cleanup service.
- Website and app can consume the same site-api guest service. A separate website checkout owns its rendering, so a shared API contract is part of this slice and a verified website consumer remains an explicit integration dependency.

## Approaches and chosen recommendation

1. **Private recognition extension on the existing publication — recommended.** A separately versioned photo/description card has explicit host consent and organiser approval. It inherits the current parent publication's authority. Removing or replacing photos does not cancel attendance or rewrite already-approved text. Existing text-only meet-ups continue to work.
2. **Put photos into every new base publication version.** This is superficially smaller, but the existing replacement withdraws the old publication and leaves its guest RSVPs unavailable. Changing a photograph should not make a guest choose their meet-up again. Rejected for that disruption.
3. **Build the full buddy assignment service now.** This would need volunteer availability/capacity, guest requests, organiser assignment/reassignment and limited contact requests. It fulfils the later buddy slice, but it is a different workflow and should not be disguised as this increment.

For delivery, prefer **private Storage + 60-second signed URLs + cacheControl 0 + current permission check before issuance + client clearing**. A new streaming gateway/media-ticket subsystem is not justified by the present need. Supabase documents that signed-token expiry and cached-byte expiry are different; the feature does not promise instant recall. If a future requirement genuinely needs authorisation on every image request, reassess the gateway then.

## End-to-end flow

### Host

1. Use Ride in together and Welcome event guests as today. Choose the public host name/guidance and submit the text meet-up. No photo is required to keep that existing flow useful.
2. On the host's current guest meet-up card, choose **Add photos so guests can find you**. Add one portrait and one bike photo from the library, each through a single-photo control. Camera capture can be supported through the installed picker only if the current permission configuration already supports it; it is not required for this first slice.
3. Show the local preview at useful size, with **Replace photo** and **Remove photo** controls and a short **Bike description** field (1–120 trimmed characters, for example colour and model, never prefilled from the private bike record). In this slice a recognition card has both images; text-only meet-ups remain a valid fallback.
4. Explain beside the preview: **Use photos of yourself and the bike you will bring. Keep number plates, home addresses and other people out of view.** Root ruled that this slice uses library selection, replacement and contain previews, with no new crop editor. A replacement is always available. No automated facial recognition, age inference or OCR is added.
5. Explicit unchecked consent: **I choose to share these photos and this bike description with people booked for this event so they can recognise me at this meet-up.** Submit only after consent; the authenticated server action records the host and consent time against the exact immutable photo IDs and description. Preview copy makes clear the audience is all booked guests viewing this approved meet-up, not the public website and not just one assigned guest.
6. **Send photos for organiser approval** creates a new immutable recognition version. A retry with the same request ID and identical content returns the same version. Changed content requires a new ID. Replacing an approved recognition version immediately hides the old photos and awaits approval; the text meet-up and attendance stay intact.
7. **Remove my guest photos** withdraws the recognition card, clears visible URLs, and queues both files for deletion. It does not cancel the meet-up, booking or RSVP. New photo consent/approval is required to share again.

### Organiser

See pending text and recognition versions together in the existing review card. View the exact sanitised images guests will receive, the selected description and the existing place/name/departure. An unreadable/failed image blocks photo approval and offers retry; text-only approval is still separately available.

**Approve these details and photos** is one explicit atomic action over the base publication ID and exact recognition version ID, checking both remain current. If text was already approved, **Approve these photos** approves only that exact recognition version. Old clients approving text can never approve photos implicitly. No generic metadata edit can set consent or approval. A host who is an organiser still makes the explicit consent and approval actions.

Reject/replacement uses a short operational status rather than a messaging system. An organiser may **Remove guest photos** when consent, image suitability or host availability changes. Do not add pushes, emails or private contact in this slice.

### Guest

The existing approved meet-up card keeps the place and departure as its primary information. **Recognise your host** shows the selected name, portrait, bike image and text description below. The app requests media only for currently visible cards, after a fresh event-pass read, and handles each photo failure without hiding the meet-up or changing attendance.

All booked event-pass holders may view this deliberately approved host recognition card while the meet-up remains available. This is explicitly different from a later assigned buddy card, whose audience is the assigned guest/guardian only.

There is no member-profile navigation, gallery browser, image download/share button, registration field or one-to-one assignment claim. Names and description remain readable without photographs. Empty or unavailable media says **Photos are unavailable. Look for [chosen name] and follow the meeting guidance.** A failure of the overall pass/current-authority check clears the entire sensitive card as the existing pass flow does.

Current migration 100 hides meet-up details at departure. This slice inherits that cutoff; it does not create an all-day assigned buddy card. That limitation must be visible in the product description.

## Data and immutability

Use one new **private** Storage bucket, proposed name guest-meetup-media, with JPEG-only declared MIME and a 2 MiB per-file limit. Storage object names are fresh opaque IDs, not member IDs, names, ride titles or original filenames. Objects never use upsert. No anonymous/public read or authenticated direct replace/delete policy is granted.

Proposed private tables (final names may follow existing conventions):

- guest_meetup_media: immutable ID/request ID, owner member, event, parent publication, role (portrait or bike), random object path, sanitised content digest, byte length/dimensions, created time, ready time, revoked time and optional attached recognition ID. Files are scoped to one host, event and parent publication and cannot be borrowed by another member/event.
- guest_meetup_recognition: immutable ID, parent publication, host, portrait media ID, bike media ID, chosen bike description, host-consented time, exact-version approved-by/time and withdrawn time. At most one current version per publication; both photos are mandatory for this optional recognition card. The chosen host name remains the immutable parent publication's already-consented name.
- Direct table grants are denied to anon/authenticated; expose narrow checked RPCs. Service access is narrowly limited to preparation, link authorisation and cleanup, following migration 100's explicit grants/revokes and empty search_path pattern.

All proposal/approval/withdraw operations take the existing ride lock before checking current state. Idempotency compares every immutable field, including both photo IDs and description. Reusing a request ID with another host, event, publication, photo, role or description fails generically.

The current parent publication check is necessary but not sufficient: recognition must be consented, separately approved, not withdrawn/revoked, have both ready immutable assets and match the current host. Old text approval remains backward compatible and cannot publish a pending recognition version.

## Upload and validation

Reuse existing local JPEG resizing, but do not treat client MIME, dimensions, EXIF settings or a consent boolean as a server security boundary.

Recommended minimal server preparation is one small authenticated Edge adapter using existing Supabase auth and Storage. The client sends a bounded prepared JPEG and nonsecret IDs. The adapter verifies the member JWT, checks current ownership through a member-scoped RPC, validates the actual bounded bytes, strips metadata, derives dimensions and a digest, stores a **new** immutable private object, then finalises its checked media row. It never accepts a caller-supplied bucket/path. No new native dependency or paid image service is needed.

Use a small reviewed JPEG segment parser for validation/metadata removal, with tests for truncated/oversized segments, EXIF/XMP/IPTC/comments/embedded thumbnails, trailing data and malformed streams. Discard APP metadata and comments, accept only the explicitly tested JPEG modes produced by the installed native/web preparation, and bound decoded dimensions before approval. Do not claim a MIME check alone removes GPS. If a robust bounded parser cannot cover actual Expo outputs, stop this implementation step for root review of a pinned server-side decoder; do not silently ship unverified stripping or add a native library.

The server sets cacheControl to 0 on every upload. Files remain unreadable to guests until finalisation, consent and approval all succeed. Preparing a photo does not approve it or change the text meet-up. Failed preparation/proposal best-effort deletes unbound files and reliably queues remaining objects for cleanup. An ambiguous upload response retains the request ID/content digest; retry cannot silently overwrite another object. If state cannot be confirmed, show a retry error rather than create a new consent version.

This adapter is a new handler on the existing infrastructure, not a gateway on every image read. Use a separate bounded upload body reader; do not enlarge the existing guest-pass 8 KiB request limit.

## Read and shared website contract

Add an explicit optional recognition summary to the allowlisted GuestMeetup projection: recognition version ID, bike description and two opaque media IDs/roles/dimensions. No Storage path, owner member ID, original filename or private profile field is added to guest JSON.

A new fixed POST guest-pass/photo action takes the existing event pass bearer in its request body plus publication, recognition and media ID. It hashes the bearer as existing endpoints do. A service-only SQL authorisation RPC checks:

- correct event, live unrevoked/unexpired pass and still-present booking;
- current published event and current approved base meet-up;
- current approved immutable recognition version and the exact attached media;
- current host ownership/approval and future departure.

Only then may the Edge adapter issue a 60-second private Storage URL, returning URL plus explicit expiresAt. A guessed media ID, another event's valid pass, removed booking, stale version or withdrawn photo fails with a generic unavailable response. The edge signs only a path returned by that checked RPC, from this exact bucket; it never signs a client path.

Member review requests use an authenticated member-scoped authorisation RPC and the same short-link helper. Only the current host or current charity organisers may read pending media. Role loss is rechecked before issuing each link; a previously loaded review row grants nothing.

Guest pass bearers never appear in URLs. The returned image URL is itself a short-lived image-only capability; do not log it, persist it, send it to analytics or include it in external navigation. JSON success/error responses remain no-store with the existing CORS/method/error allowlists. The website consumes the same contract and must apply the same clearing, expiry and no-persistence rules.

No hosted website work is implied. Supply synthetic contract fixtures and a short consumer integration note so the separate website worker can wire and verify its own card.

## Revocation, retention and cache limits

- Withdrawal/replacement, parent withdrawal, host loss, offer cancellation/ownership change, event cancellation/postponement/unpublication, account deletion and departure prevent **new URL issuance** using current server state. The app clears recognition state, signed links and in-flight responses on these changes, on failed refresh, screen blur/background, forget, event/session change and expiry.
- Use expo-image with cachePolicy none and a version-aware recyclingKey. Do not prefetch, save to device, persist links/media in AsyncStorage/SecureStore, reuse global photo caches or write a service-worker cache entry. Website uses no-store image fetching/no offline caching and drops object URLs if it uses them. The UI removes displayed images at the returned link expiry unless fresh authorisation succeeds.
- A signed URL cannot revoke bytes that a recipient already copied. Supabase documents independent CDN/browser caching and that cached signed URL responses can outlive token expiry. cacheControl 0 and avoiding app disk caches minimise this, but the feature must **not** state a universal 60-second recall guarantee. Object deletion is additionally queued; CDN invalidation can take time.
- Withdrawal/replacement immediately tombstones the recognition version and queues both objects through private.storage_purge. Revocation affects images only; existing booking, declaration and finance retention is unchanged.
- Authorisation loss permanently revokes attached recognition instead of allowing photos to revive automatically if a host regains a role. Add focused cleanup hooks for parent/host/offer/event invalidation and account deletion, with a periodic eligibility sweep as backstop. Preserve ride-first lock ordering and test those hooks for races/deadlocks.
- Abandoned prepared assets expire after 24 hours. At departure (the current parent visibility cutoff), queue the attached images on the next existing cleanup run. Extend the existing purge job's sweep rather than introduce a separate scheduler. The existing ten-minute worker is the proposed execution cadence, not a claim it is currently configured on the hosted project.
- Retain only minimal consent/approval/withdrawal metadata for 30 days after withdrawal/departure, then remove the recognition/media metadata after file deletion has been confirmed. This is a **proposed operational default**, not a legal retention statement. Root may adjust before implementation; activation of real-data retention remains Jeff's decision. Queue failures remain inspectable and retryable; never mark deletion complete while objects remain.
- No real assets are needed for testing. Use clearly synthetic fixture images and labels; do not invent member photographs or use the prohibited club group photograph.

## UI design and accessibility

Mode: **Operate**. Preserve ink/steel/bone/red, existing typography, buttons and cards from DESIGN.md. Place/time remains the card's top answer; recognition adds useful photographic evidence without a full-width hero or decorative avatar system. On a 390 px phone, use a substantial portrait followed by the wider bike image, with labelled controls under each; at 320 px or large text stack all content without horizontal scrolling. A compact two-column preview is acceptable only when both subjects remain recognisable.

Use contain for final approved previews unless the host explicitly saved a crop. Never silently cut off a face/bike to make a decorative square. Image labels read “Portrait chosen by [name]” and “Bike photo chosen by [name]”; description is real text. Screen-reader focus follows name, photo, description and action. Maintain existing 48 px button treatment, readable 13 px minimum help text, high contrast and inline errors. Removal uses ConfirmButton; no Alert/modal confirmation. Busy controls prevent duplicate submissions and preserve the draft on recoverable errors.

Before UI editing load Impeccable craft-floor. After implementation perform one combined critique/audit/polish pass on 390×844 and 320 px, demo and local live fixture build, then one confirmation pass for found defects. Native camera/library, JPEG orientation and expo-image cache behavior require actual Android/iOS device checks; a browser screenshot cannot claim those passed.

## Test plan and acceptance

Test-first, synthetic local data only:

1. Domain/demo/SQL parity: host ownership, current approved membership, organiser authority, Family/stranger denial, unchanged parent text approval, consent required, exact immutable media/version, atomic approval, idempotent replay and changed replay refusal.
2. Storage/prepare: disallow direct public reads and client overwrite/delete; cross-host/event/publication attachment refusal; actual JPEG bounds/metadata stripping; invalid content; failed upload/finalisation cleanup; retry after lost response without orphan/overwrite.
3. Guest reads: wrong bearer/event, reference-only access, removed booking, revoked/expired pass, pending/withdrawn/stale recognition, wrong photo role/ID, host loss and departure all fail. Allowlist never adds member/profile/bike-rego/contact/location/private path data.
4. Lifecycle: removal preserves text meet-up and guest RSVP; replacement hides old photos pending approval; parent replacement invalidates linked recognition; revocation/account deletion and automatic expiry queue deletion; no auto-revival after authority returns; cleanup retries and confirmed-deletion metadata retention.
5. Concurrency: approval versus replacement/withdrawal; preparation versus host loss; URL authorisation versus pass revocation/parent cancellation; actual-clock departure/expiry after waiting for the ride lock. Assertions distinguish a link already issued from an unauthorised new issuance.
6. Client/edge: bounded upload and unchanged 8 KiB pass body; GET/POST/CORS rules; no bearer or signed-link logging/persistence; allowlisted errors; failure clears old state; late upload/image/signing response cannot repopulate a forgotten/changed session; 60-second expiry and no disk cache settings.
7. UI: outsider opens booked meetup, sees meaningful name/portrait/bike/description, can still join/leave when image loading fails; organiser sees exact images; removal leaves attendance; long names, larger text, screen-reader labels, 320/390 px, permission denial, picker cancellation and retry.
8. Regression and review: existing guest pass, booking/capacity, ride-in, site-api/photo feed and storage purge tests; npm test, local npm run test:db, npm run typecheck, Expo lint, edge bundling guards and independent review before root commits/integrates.

Success for this slice is **recognisable consenting meet-up hosts with private, approved photo access and honest cleanup behavior**. Do not report buddy assignment, guardian contact requests, availability/capacity, guest recovery, event pushes or the entire charity journey complete.

## Integration hold and next plan

Do not edit guest-pass 100, Help 110, shared provider/navigation/API files or reserve migration 120 until root confirms the checkpoint and file ownership. After approval, invoke Superpowers writing-plans and record a concrete task/ownership map. Generate a migration with the CLI and apply the root-approved sequence; do not rewrite migration 100.

Likely new isolated files: guestMeetupRecognition domain/demo/API/media helpers and tests, bounded Edge preparation/authorisation helpers, recognition SQL tests and website consumer contract note. Coordinated edits: guest pass allowlist/provider, guestEventPass/guestMeetupReview screens, site-api injected signing capability, purge integration, parity fixture/test runner, PRODUCT.md and the journey status text. No new package is expected; any server decoder requirement returns to root as a specific implementation choice.

## Documentation checked on 02/12/2026

- [Expo SDK 58 ImagePicker](https://docs.expo.dev/versions/v58.0.0/sdk/imagepicker/) — library/camera support, platform limits, EXIF option and known iOS crop issue.
- [Expo SDK 58 ImageManipulator](https://docs.expo.dev/versions/v58.0.0/sdk/imagemanipulator/) — existing render/save/resize APIs.
- [Expo SDK 58 Image](https://docs.expo.dev/versions/v58.0.0/sdk/image/) — native disk caches ignore response cache headers; explicit cachePolicy none is necessary.
- [Supabase Smart CDN](https://supabase.com/docs/guides/storage/cdn/smart-cdn) — signed-token expiry is distinct from cache lifetime; object deletion invalidation is not instantaneous.
