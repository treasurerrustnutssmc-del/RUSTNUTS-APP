# Share into a ride album

2 December 2026. V02 architectural increment, self-approved under Jeff's delegated autonomy and AGENTS. Root reviews this contract before product edits; no hosted changes, deployment, dependencies or native configuration changes are included.

## Experience

Keep the existing native share extension and Share to the club chooser. An incoming batch with usable photos/videos gains a Ride album destination alongside the current chat destinations. That opens the existing Add to the gallery form with the received files, preserving their order and stable file identifiers. Text-only shares remain chat-only. Nothing uploads until the member presses Add.

An incoming batch has no automatically selected album: the member chooses exactly one ride album or Club life for all files. Keep the existing recent album scope, ordinary picker behaviour and direct ride-wall context. Shared words are shown separately with an explicit Use as caption action; text longer than 120 characters requires editing rather than silent truncation. Website permission and consent start off, with the existing consent and editorial approval process unchanged.

Each file has a stable row/label and a preparation or upload error when it fails. Successful files remain staged in the current in-memory attempt. No gallery rows publish until every selected file is ready. Retry retries only unstaged files; removing a failed file creates a new reviewed manifest and requires another Add. During publication or an uncertain response, album/caption/consent/files are locked and the only submission action checks the same immutable request. A confirmation reports the count and opens Photos or the selected album without repeating creation.

Second incoming shares never replace the current chooser, gallery draft or uncertain publication. Keep one active batch and a bounded pending batch; show explicit Keep current / Use new share before the active batch has been submitted. During upload/uncertain publication, retain the pending batch until the active result is settled. Do not silently merge files or inherit the active album. If capacity is reached, say to share the extra batch again. Chat handoff consumes only the active share and retains the current explicit Send behaviour.

## State and permissions

All preparation, album reads, upload steps, RPC calls and completion navigation are bound to the initiating approved non-Family member, app mode and auth generation. Account/approval loss hides private draft content immediately and invalidates late work; it cannot publish as the next account. A retained uncertain request is never converted into a fresh request because authority was temporarily lost. The current server remains final authority.

Album reads surface failures instead of silently trusting fallback labels. Incoming selected albums are re-read before the first upload; an unavailable selection is refused, never silently changed to Club life. Existing gallery permissions and the add_gallery_items ride-existence rule remain intact; the new receipt does not invent chapter restrictions or broaden eligibility. Existing direct ride-wall additions keep their supported historical album behaviour. Before publication, check current identity again; server checks membership, ownership of uploaded paths and ride existence.

## Atomic publication and receipts

Add migration 20271101160000_gallery_submission_receipts.sql. A private receipt is keyed by authenticated member and UUID request id, bound to the exact normalized album/caption/website/consent/file manifest. A new submit_gallery_batch RPC serializes the member/request key, rechecks current membership after any lock wait, then either returns its matching receipt or composes existing add_gallery_items and receipt insertion in the same transaction. Changed payload under a used key is refused. No partial gallery rows or receipt survive validation failure. The same RPC performs exact-payload reconciliation and exposes only the caller's matching outcome; no separate lookup endpoint or private table grant is needed.

The app retains staged upload paths and the immutable request after an uncertain transport response at provider lifetime, so leaving a screen or temporary permission loss cannot forget the request. Retry reconciles/reuses the same payload and id. Definitive refusal does not disprove an earlier uncertain commit. A matching completed receipt may return its original count to the same currently approved member even if the album was later deleted; it never republishes. New submissions still require current source existence. Never delete potentially committed files; cleanup is limited to definitely unsubmitted, unlisted staged paths. Existing storage policy protects already-listed gallery paths. Database receipt durability does not imply a persistent phone upload queue.

The demo uses the same immutable request/receipt semantics and current domain validation. Dedicated demo and SQL cases mirror approved/Family/pending/suspended/anonymous access, missing ride, foreign/missing storage paths, website consent, atomic rollback, exact retry, changed payload, concurrent/duplicate submissions and member isolation. Sequential upload/receipt tests supplement the existing shared action parity suite; root owns integration registration.

## Existing mechanisms and files

- Reuse src/domain/shareIn.ts parsing and src/data/shareIn.tsx native reception, own-copy and measurement. Preserve existing chat payloads and waiting-share rules. Add account-owned batch/inbox state and stable per-file preparation results in small testable modules.
- Reuse src/screens/shareIn.tsx and src/screens/addToGallery.tsx. Extend RootParams narrowly; no new album catalogue or separate uploader screen.
- Reuse src/data/chat/media.ts prepareUpload and existing chat-media storage. Add a focused gallery submission controller/API and narrow LiveChatProvider/DemoChatProvider integration. Keep ordinary chat send unchanged.
- Add domain/controller/API tests and supabase/tests/gallery_submission_test.sql. Root owns combined runs, commits and deployment.

## Limits and verification

Foreground/in-memory scope only: no background transfer, Wi-Fi scheduler, durable local upload queue or process-death recovery promise. Unconsumed signed-out payloads retain existing platform behaviour (iOS App Group storage, Android process lifetime); if unavailable after signing in, ask to share again. Bind the batch to its member only after eligible sign-in.

The installed iOS extension can overwrite same-named originals before JavaScript receives them. Keep the explicit warning; never claim JS can recover them. Incoming videos bypass the library picker's 720p export, so existing MP4/MOV, 60-second and 50-MB limits remain; no new compression promise.

Tests must demonstrate red then green for per-file staging, double taps, uncertain receipt retry, changed request rejection, auth changes during each async boundary, second-share preservation and current album refusal. Root verifies 390px/320px empty/populated/error flows. Web fixtures prove JS state/layout, not native delivery. Real installed iOS/Android builds must exercise Photos sharing, cold/warm start, signed-out sign-in, second shares, repeated filenames, inaccessible content URIs and app backgrounding. Expo 58 receiving remains experimental. No native verification is claimed by local web tests.
