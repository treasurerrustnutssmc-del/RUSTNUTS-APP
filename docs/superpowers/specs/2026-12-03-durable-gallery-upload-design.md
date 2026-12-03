# V04: recover a pending album upload after reopening

3 December 2026. Architectural increment of the existing dream catalogue V04, approved by the implementing agent under Jeff's standing delegation. Build first; actual release remains the final phase. Base source checkpoint: `8247f703f2dda1b2e03c7d0473455eec1c976f35`.

## Outcome and boundary

When a member presses Add on an installed iPhone/Android live app, Rustnuts prepares and saves that exact batch on the phone before any upload. Once the screen confirms the local save, closing the app must not forget the batch, change its album/consent, duplicate its gallery rows, or generate replacement object names. Reopening displays the saved batch and waits for an explicit Resume or Check action.

This increment covers pending Add operations. Unsubmitted picker selections and the earlier share chooser remain unsaved. Web and the resettable demo remain explicitly session-only. It adds no background service, automatic retry, Wi-Fi scheduling, cross-device recovery, remote cancellation endpoint, byte-level progress, new native dependency or persistent demo backend. These exclusions do not become new completion requirements for this increment.

The existing session/controller remains the only submission state machine. Extend it through persistence/preparation/staging ports; do not create a second publishing queue. Existing web/demo behavior and ordinary chat media uploads remain intact.

## Member experience

- Before the local barrier: “Preparing this upload on your phone…” Closing now is not described as safe recovery.
- After the complete prepared plan is committed and reread: “Saved on this phone. Reopen the app to continue.” Uploading remains foreground work.
- Opening Photos exposes one quiet current-owner pending-upload row. Opening Add waits for hydration; an unreadable journal is a visible error with Retry, never an empty queue.
- Recovery shows the original album, caption, selected file count, website choice and per-file result. It does not tick consent, change albums or send anything on mount/focus/network reconnection.
- At Add, retain the displayed album title as bounded local-only plan metadata (up to 512 characters), so a past ride remains identifiable without a network read after restart. It is outside the exact server attempt. Earlier title-free local records stay readable; use the same ride ID's cached title when available and a truthful fallback otherwise.
- “Resume upload” continues an unpublished saved batch. “Check or retry this upload” reconciles a possible publication using the original request; it may complete the already authorised Add if it never committed. Do not describe it as a read-only status query.
- A saved native batch is immutable until its result is known or it is explicitly discarded before publication. Editing an unsaved form stays unchanged. For a missing/changed local file before publication, explain that the member must discard that saved batch and select it again; do not silently reuse its path with replacement bytes.
- Before publication, inline Discard commits its local tombstone first, then cleans owned local copies and attempts guarded cleanup of the exact unlisted remote plan. Keep a retryable cleanup descriptor for unresolved remote outcomes. Do not report remote cleanup as complete merely because an ambiguous object is currently absent.
- After publication may have started, ordinary discard/remote delete is unavailable. Keep the small exact reconciliation record. Optional local-copy removal can be omitted from this first increment; never imply cancellation of an already sent request.
- A confirmed receipt is durably recorded before local media cleanup. Cleanup failure is separate from upload success. The confirmed result stays discoverable until acknowledged, so failed cleanup cannot cause another publish.

Use the existing AddToGallery/Photos routes and Screen/Card/Notice/Button/ConfirmButton components. Keep copy wrapped and actionable, preserve the approved artwork, and check 320/390 widths, enlarged text, keyboard and long captions. A restored incoming share must work without the old in-memory share inbox.

## Bounds and namespace

One unresolved native live batch per trusted project/mode/owner namespace. Preserve the current ten-file, 50 MiB prepared-file and 60-second video limits. Limit prepared batch bodies to 512 MiB and all retained upload files on the device to 1 GiB, counting temporary copies. Keep at least 64 MiB free beyond the next temporary copy. Raw photo admission before preparation is capped at 100 MiB; actual size must be measured before allocating its complete contents. These local limits must have useful errors.

Store under a versioned app-private document directory with hashed namespace and opaque batch/file IDs. Namespace identity derives from the configured canonical project origin, mode and owner, not a rotating publishable key. Validate the same identity inside each record before exposing caption, filenames or previews. No credentials, bearer URLs or arbitrary absolute source paths belong in the journal. Derive all local paths under the current installation root from validated basenames; never execute a deserialized URI as a delete/copy target.

Keep only bounded schema fields: version, scope, IDs, monotonic generation, timestamps, original normalized draft, immutable ordered prepared-file plan, local basenames, measured sizes/dimensions/duration, MIME and SHA-256, exact remote paths, transfer observations, publish/receipt state and cleanup descriptors. Validate unknown fields/versions, counts, ID uniqueness, numeric bounds, role pairs, MIME/extension consistency, namespace, payload consistency and path confinement. Checksums detect corruption; they are not authentication or a new encryption promise.

## Exact identity and local write protocol

The complete immutable `GalleryAttempt`, including request UUID and every ordered main/poster path, must be allocated and persisted with the prepared plan **before the first remote PUT**. Preparation happens once; retain the resulting exact bytes. This is stricter than the old session, which creates its request after staging. Every recoverable revision must carry the same immutable plan fingerprint. No fallback or recovery can generate another request for that batch.

Per-namespace writes are serialized and keep their initiating owner/generation. Save each body to a unique temporary name, validate measured bytes/digest, then promote to a unique final name. A journal snapshot references only verified final local files. Never retain all bodies in RAM at once.

Write each bounded checksummed snapshot to a new temporary file, await completion, reread/validate, move without overwrite to a unique committed generation, then reread/validate that committed file. Keep the previous valid generation until safe compaction. Do not claim that Expo overwrite/move provides a transaction or fsync durability. This contract is process-restart recovery, not hardware/power-loss/backup recovery.

Before publication, commit a separate dispatch state/anchor referencing the immutable attempt, then reread it before calling the RPC. A failed barrier prevents the external action. A possible dispatch without a durably confirmed receipt hydrates conservatively as uncertain. Contradictory, unknown or corrupted committed records/anchors quarantine the batch and block a fresh submission; never silently fall back to an editable pre-dispatch snapshot. Temporary unfinished records alone are not committed operations.

After a valid receipt, commit it before deleting local bodies. Observer exceptions cannot roll back a committed save/result. A stale account may retain a confirmed result only in its own sealed namespace, never publish it to another account's UI.

## Stable Storage staging

Keep normal chat's random `uploadName` unchanged. Gallery's durable plan uses preallocated names under `gallery/<owner>/` with opaque batch/file/role components. No update/upsert permission is added. Each PUT sends the recorded bytes/type/path and `upsert:false`; upload metadata may carry batch/file/role/digest for consistency checks.

A lost reply or duplicate response is not success. With the initiating token and current guard, inspect that exact object. Check size/type and metadata, then read its bounded body and compare SHA-256 when the upload outcome is ambiguous. Existence, 409, URL, ETag or metadata alone does not establish body equality. The current unlisted-owner Storage read policy permits this check. On authoritative absence, retry the same path/body. On permission/network ambiguity, pause. On mismatch, stop; never rename, overwrite or delete the conflicting object.

A successful main file and unfinished poster retain their separate identities. Once publication may have begun, reconcile the original RPC **before any Storage repair or cleanup**. A later removed gallery source or deleted album must not cause bytes to be uploaded again merely to check a receipt. Missing local bodies do not prevent reconciliation of a frozen attempt. The existing exact-request SQL remains authoritative; no migration is proposed.

## Authority and erasure

Reuse the reviewed identity/session lifetime plus the gallery eligibility predicate. Introduced members retain their existing gallery access. Do not reuse Home Safe's private-chat eligibility or add another auth subscription. Guard every async boundary and network/platform dispatch against owner, mode, project, session generation and current eligibility; an A -> signed out -> A sequence cannot revive old work.

Normal sign-out hides private state and pauses work while retaining the original owner's batch. Recovery for a later sign-in is explicit and obtains a new guard. Retiring a namespace stops its in-flight callbacks from creating new local generations or dispatching under a replacement token.

Account deletion has two distinct local states. A **prepared deletion intent** retires active callbacks before the authorised account request, but retains the batch, receipt and files. It is not proof of server deletion. A pre-dispatch crash, definite refusal or uncertain reply must not erase pending state, matching `accountDeletion.ts` and its existing tests. A recovered unconfirmed intent sends nothing and deletes nothing; it requires a new explicit action with fresh current-owner identity/eligibility validation. A definite refusal can release the intent while retaining the original saved batch. An uncertain outcome stays visibly unconfirmed; it cannot be described as cancelled or successful.

Only definitive server success promotes that intent to a **confirmed erase tombstone**, synchronously seals the owner and drains/deletes its journal/media through tracked async device cleanup. A recovered confirmed tombstone suppresses hydration and retries only local removal. If writing the confirmed tombstone/cleanup fails after server success, keep deletion success separate from pending device cleanup and retry through the existing tracked cleanup path. A crash before local confirmation remains unconfirmed, with hidden retained bytes and no automatic upload; do not guess that authentication failure or network failure proves deletion. Late pre-erase callbacks cannot recreate a confirmed-erased namespace, and another account's data is untouched. Ordinary filtered roster disappearance is not deletion authority. No new backend deletion-receipt mechanism is introduced in V04.

## Ports and ownership

Freeze small typed ports in `src/domain/galleryUploadJournal.ts` before implementation fans out:

1. Strict record/plan/result types, encode/decode/validation, normalization and path/namespace rules; no Expo, React, network or filesystem imports.
2. A serialized journal interface for hydrate, commit, receipt/discard/erase barriers, owned cleanup and acknowledgement, with explicit unreadable/quarantined results.
3. A prepared-body/file port that can measure, prepare, retain, hash, read and dispose one owned body at a time.
4. A stable-stage port taking an immutable object plan and current authority, returning a confirmed matching object or a truthful paused/conflict result.

Concrete method names are fixed by the contract author before downstream writers begin; the spec's invariants are not negotiable implementation details. Root owns shared provider, account deletion and UI integration. Separate writers own leaf persistence and staging files after the contract handoff. The existing submission controller has one writer.

## Verification and completion

Tests destroy all JS controllers/hubs and hydrate new ones from serialized bytes while a separate synthetic backend preserves objects/receipts. Use a real Node temporary-directory adapter for generation/file faults; do not call reusing a Map a restart. Write failing tests before implementation.

Required fault cases: partial copy/preparation; torn or failed journal write/move/readback; crash before/after PUT and local result write; main/poster split; duplicate with wrong bytes; network/permission ambiguity; dispatch/receipt-write crash; later source removal; missing files; corrupt/unknown namespace; quota/disk errors; double mounts/taps; signed-out/same-owner-session/source transitions; erasure at every awaited boundary and replacement login. Prove no remote call on hydration and no replacement request/path after ambiguity. Existing exact RPC fixtures and gallery authorization tests stay green.

Mounted provider/UI tests cover hydration errors, restored shares, immutable consent, visible pending state, stale thumbnail clearing and separate cleanup failures. Run affected app tests, typecheck/lint, then one combined app checkpoint and independent review. Actual iOS/Android force-close/offline-reopen/explicit-resume and native file behavior remain documented installed-device gates; browser tests cannot establish them. Report the source increment and each remaining device/hosted gate separately. Do not reopen this increment for excluded background/Wi-Fi features.
