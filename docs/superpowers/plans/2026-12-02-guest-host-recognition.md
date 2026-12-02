# Guest host recognition implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Root owns commits and final combined database-runner registration.

**Goal:** Booked guests can recognise a consenting meet-up host and bike from separately approved private photographs without changing meetup attendance.

**Architecture:** Add immutable recognition versions and private prepared-media rows beside migration 100's publications. A bounded authenticated upload adapter strips JPEG metadata and stores new immutable objects; existing guest/member checks authorise short signed URLs. Reuse the purge queue and existing guest screens/providers.

**Tech Stack:** Expo 58, React Native, installed image picker/manipulator/image, Supabase PostgreSQL and Edge TypeScript; no package changes.

**Spec:** docs/superpowers/specs/2026-12-02-guest-host-recognition-design.md, approved by root after checkpoint cd54cd91fcaed295c686b4c4a9e476d207ea7dd4.

## Global constraints

- Migration reserved: 20271101120000_guest_host_recognition.sql; create through CLI first. Never edit migration 100.
- Recognition requires one portrait, one bike image, 1–120 character description and explicit host consent. A text-only meetup remains valid.
- Private bucket; 2 MiB JPEG maximum, dimensions at most 2048 px; no direct client mutation/read.
- Signed URLs last 60 seconds; cacheControl 0 and expo-image cachePolicy none; no claim of recall of downloaded/cached bytes.
- Abandoned assets: proposed 24 hours; minimal metadata: proposed 30 days after withdrawal/departure and confirmed file deletion. Hosted activation approval remains separate.
- No crop editor, new dependencies, hosted writes, real photographs, messages, fees or changes to guest/member attendance.
- Shared guest/provider/site-api edits are released by root; repeat rides 130 and Saved 140 belong to other lanes.

## Review focus

- A stale or late response after forget/blur/account change must not restore a photo.
- Byte-valid-looking JPEG metadata after an entropy scan must not survive sanitisation.
- A member becoming eligible again must not revive revoked photos.
- Replacing images must not withdraw the parent meetup or RSVP.
- An ambiguous upload retry must not create mutable content under an approved media ID.

## Task 1: bounded JPEG preparation and shared recognition contract

Files: supabase/functions/_shared/guestRecognitionJpeg.ts and guestRecognition.ts; src/domain/guestHostRecognition.ts and tests; src/data/guestRecognitionJpeg.test.ts.

Interfaces: sanitiseRecognitionJpeg(bytes) returns bytes/width/height; recognitionFields projects id/description/portrait/bike; recognitionInputProblem validates pair/description/consent; recognitionCurrent combines parent authority with own consent/approval/revocation.

- [ ] Write failing byte tests: strip APP/COM before and after scans; stuffed entropy and restart markers survive; malformed lengths, truncated frame/scan, dimensions, missing EOI, trailing payload, unsupported modes and >2 MiB reject.
- [ ] Observe red, implement bounded parser with explicitly supported baseline/progressive JPEG frame modes and safe marker traversal, then pass tests.
- [ ] Write failing domain/allowlist tests for required pair/consent/description and pending/withdrawn/current-host rules, implement, pass.

## Task 2: private SQL storage and lifecycle

Files: migration 120, supabase/tests/guest_host_recognition_test.sql; shared parity fixtures narrowly appended once interfaces settle.

Interfaces: prepare_guest_meetup_media(publication,request,kind,digest,width,height,bytes), finish_guest_meetup_media(media,host), propose_guest_meetup_recognition(publication,request,portrait,bike,description,consent), approve_guest_meetup_recognition(publication,recognition), withdraw_guest_meetup_recognition(publication,recognition), guest_meetup_recognition_review(ride), guest_meetup_recognition_media(ride,token_hash,publication,recognition,media), member_guest_meetup_recognition_media(publication,recognition,media), sweep_guest_meetup_media().

- [ ] Create a local clone from integrated138_clean and write permission/lifecycle tests using synthetic fixtures; observe failure before migration.
- [ ] Generate migration with CLI and rename to reserved 120.
- [ ] Implement immutable rows, private bucket and narrowly granted RPCs. Wrap approval/replacement/withdraw under ride-first locks and current-clock authority.
- [ ] Implement per-object cleanup queue; account/parent/host/event/offer invalidation tombstones versions; periodic sweep is invoked by existing purge adapter, without hosted scheduler writes.
- [ ] Prove correct grant boundaries, exact retries, old client text approval cannot approve images, photo replacement preserves RSVP, no auto-revival, cleanup queue and retention; pass local SQL tests.

## Task 3: tested upload, signing and guest contract adapters

Files: supabase/functions/_shared/guestRecognitionEndpoint.ts; supabase/functions/guest-meetup-photo/index.ts; additive guestPassEndpoint.ts/guestEventPass.ts/siteApi.ts/site-api/index.ts/purge-files/index.ts; src/data/guestHostRecognitionApi.ts and tests.

Interfaces: upload prepared bytes with a stable request; authorise member preview using member JWT; guest POST /guest-pass/photo hashes bearer, receives checked private path, signs only guest-meetup-media for 60 seconds. All outputs are allowlisted/no-store.

- [ ] Write failing endpoint tests for bounded streamed body, invalid auth, current ownership, JPEG rejection, lost-response replay, failed finalisation cleanup, fixed bucket/path signing and pass bearer never in URL.
- [ ] Implement injected upload/signing adapters and native/web transport with no logs or persisted URLs, then pass.
- [ ] Keep existing guest pass body bound 8 KiB and existing website endpoints unchanged; run guest/site API regressions and edge bundle guards.

## Task 4: demo and user flows

Files: src/data/guestHostRecognitionDemo.ts; src/screens/guestHostRecognition.tsx; additive GuestEventPassProvider.tsx, guestMeetupReview.tsx, guestEventPass.tsx.

Interfaces: provider recognition review/prepare/propose/approve/withdraw/media; demo mirrors domain/server decisions using session-scoped synthetic/local picked data.

- [ ] Write failing demo/state tests covering separate host/organiser, replacement preserving RSVP, read denial and delayed responses after clear.
- [ ] Implement demo service and pass recognition projection; connect host library selection, contain previews, description and unchecked consent.
- [ ] Add organiser exact-version approval/removal and guest Recognise your host images with explicit text fallback.
- [ ] Clear media on expiry/blur/background/authority loss/forget and ignore late results. Use no disk cache; do not add profile navigation or imply assignment.
- [ ] Run focused tests, typecheck and lint; inspect changed screens at 390×844 and 320 px using synthetic demo/local data.

## Task 5: documentation and review

Files: PRODUCT.md, design spec/plan status, docs/guest-host-recognition-contract.md; no hosted changes.

- [ ] Document shared website contract, cache limitations, staging expiry, proposed retention and deployment/native test requirements.
- [ ] Run full app tests, own SQL tests, typecheck, lint and bundle guards; report named unrelated failures.
- [ ] Request independent review from root with exact file list, requirements and verification evidence; fix important findings test-first.
- [ ] Root owns final integration, combined test-db registration and commit/push. Do not claim real-device or hosted behavior verified locally.

## Review-fix checkpoint — 2 December 2026

Local implementation and the focused review-fix pass are ready for integration. The nine initial findings are addressed: independent storage paths and confirmed-purge handling; actual ride-call invalidation; host suspension serialization; optional photo/sweep isolation; authorization recheck after signing; retryable ambiguous finalization; lost approval tombstones; orphan-object reconciliation; and explicit per-card photo loading. A final demo parity regression also preserves the distinct original approving member IDs and invalidates on their deletion.

Verification: 31 focused tests passed, `npm run typecheck` exited 0, and scoped ESLint on app/shared helpers exited 0. The two Deno entry points retain the established `npm:` imports and are covered by root's Edge guard rather than Node's module resolver. Own local clone `host_recognition_fixes` passed `guest_host_recognition_test.sql` and the durable `guest_host_recognition_concurrency_test.sql`. The unchanged `integrated142_clean` template was never mutated; a separate clone reproduced the concurrency failure before the fix. Root registered the concurrency suite and independently reported a fresh 142-migration build, affected SQL suites, and 1,676 shared SQL cases passing. Root strengthened the separate-photo-approver SQL fixture after review.

Initial re-review cleared the important SQL/Edge/UI repairs; final demo changes are back with the reviewer. Root owns full integration checks, responsive/native verification, final commit and push. No hosted writes, real photographs, messages, package changes or scheduler activation were performed.
