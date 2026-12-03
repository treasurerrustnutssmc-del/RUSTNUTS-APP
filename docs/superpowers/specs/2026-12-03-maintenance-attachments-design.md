# G01: private service receipt attachments

3 December 2026. Architectural extension of the existing private service journal, approved by the implementing agent under Jeff's standing delegation. Original catalogue G01, separate from V04 upload recovery. Build and verify on the current feature branch; actual production release remains the final phase.

## Member outcome

An owner can attach a photo or PDF receipt to an already saved service entry, view it privately, deliberately hand a copy to another app, and remove it without removing the service record or cost. The existing journal remains useful when attachment upload fails. This increment does not add payments, OCR, automatic cost extraction, a shared document store, document editing, public links or durable/background transfers.

Use a Receipts action on the saved history row, including archived/read-only history. A dedicated screen identifies the bike and work entry, says “Only you”, and shows filename, type and size. Photos are private in-app previews. A PDF uses an explicit “Open or save PDF copy” OS/browser handoff, with clear copy/deletion meaning. Never auto-open a PDF or claim share-sheet dismissal proves a saved copy. Remove uses inline confirmation. Entry/book deletion copy includes its receipts.

The service-history PDF keeps its current contents: receipt files, names and links are excluded even with recorded costs included. The attachment screen may share one chosen receipt separately; no combined PDF or archive export is added.

## Limits and formats

Up to three attachments per saved entry, including pending upload reservations, selected/uploaded one at a time. Each final body must be nonempty and at most 10 MiB (10,485,760 bytes); enforce measured bytes on both client and server. Files are `image/jpeg` or `application/pdf` only. Display these limits before selection.

Photos use the installed picker/camera and image manipulator, normalized once to JPEG at a maximum 4096-pixel longest side with preserved aspect ratio and 0.85 quality, subject to the final cap. Bound actual source dimensions/size before preparation. Confirm small-print legibility with synthetic receipt samples; native-device verification remains explicit. Backend photo validation must bound dimensions/structure and strip metadata, using an existing suitable JPEG implementation where possible without changing Buddy/gallery behavior.

PDFs retain original bytes. Inspect bounded actual size and required PDF structure markers; extension/MIME alone is insufficient. Do not describe format checks as PDF sanitization. No embedded PDF engine or new native dependency. Filename is a bounded display label (120 Unicode characters, no controls/path components); object paths use opaque IDs, never the filename.

## Existing authority and naming

Reuse the private journal's owner/session and retained-history rules, including Family. The entry/book determines owner; a caller cannot choose one. Approved owners with a current unarchived owned bike/book can add. Present owners who lose approval or archive the bike retain their established read/remove access. Board, mechanic, household and project roles gain no access. A replacement same-named bike cannot adopt the archived book.

`bike_maintenance_receipts` and `MaintenanceReceipt` already mean mutation acknowledgements. Use **maintenance attachments** for this feature: `maintenanceAttachments` domain/data modules, `bike_maintenance_attachments` manifest and a private `maintenance-attachments` bucket. Keep attachment metadata/bytes outside shared ClubData, roster caches and logs. Owner-facing list DTOs include IDs, display name, MIME, size, creation time and current book/entry revisions; never persistent bucket paths or bearer URLs.

## Mutation and backend lifecycle

Freeze a small separate attachment API before parallel implementation: list a known book/entry; upload an exact request; check its exact state; read one known attachment into a disposable object; remove an exact attachment with expected entry revision. Request states distinguish pending, saved, removed and absent. Absence is not proof that a previously dispatched request cannot still arrive.

Use a dedicated authenticated Edge endpoint for bounded raw binary upload/read, with small validated metadata, and owner-scoped metadata RPCs. Reuse the journal's pinned-token transport principles. Do not multiply a 10 MiB file into base64 JSON or hold a DB transaction over Storage I/O. Reads check current manifest/owner before and after Storage access, send `Cache-Control: no-store`, and return bytes, not a reusable link. Presentation/handoff owns a disposable local file or object URL.

Upload sequence: validate/canonicalize bounded bytes and server-computed digest; reserve exact owner/request/entry/revision under the existing journal lock order and count reservations; write immutable storage object; recheck current parent/owner/revision; finalize once. Exact retries return the same outcome without a second revision increment. Changed bytes/metadata under an old request key are refused. Both add and remove increment entry and book revisions through the same compare-and-set ordering as existing journal changes. Parent deletion/archive/revision changes during Storage work cannot publish afterward.

Retain minimal request acknowledgement/tombstone data sufficient to prevent removed attachments or erased parent content reappearing on late retry. Removing an attachment/entry/book clears its file metadata/references and queues exact objects through the existing purge worker. Account erasure removes its attachment request data too. Cascade triggers must enqueue paths before losing the manifest. There is no new scheduler.

The lifecycle includes stale/abandoned reservations and late Storage completion. A scoped reconciliation sweep using opaque paths must discover an object that arrives after cancellation/deletion and after an earlier purge already ran. Keep failed cleanup retryable. Adding the bucket without this cleanup path is incomplete. Do not depend on auth-row cascade alone to remove Storage bytes.

## Client/demo lifecycle

Keep prepared bytes and immutable pending intent in the owning app/account lifetime only. This feature does not promise restart recovery. Prepare a photo once; uncertain retry keeps the same ID, bytes, filename, parent revision and digest. Navigation and same-owner refresh must not silently make a new request. Check reads the exact result; a late uncertain request cannot be retargeted to another entry.

Capture owner, source mode, session generation, book, entry and revisions before selection/read/upload, and recheck after every await and immediately before network or platform handoff. Account/session/source replacement hides private content and invalidates callbacks before token lookup can use a replacement account. An A -> B -> A transition cannot revive an old operation. Confirmed erasure invalidates even while a stale roster row remains. Filtered Family presentation is not erasure authority.

Blur/background hides private previews and stops stale reads. Deliberate picker/share handoff has an explicit phase, hides underlying content and revalidates on return; it must not report success merely because the app resumed. Dispose transient files/object URLs on cancel, failure, completion and invalidation. Startup cleanup is confined to this feature's generated temporary prefix; do not scan/delete unrelated files.

Demo attachments are synthetic and empty at startup, associated with the canonical private journal. Reuse its subscriptions and serialized entry revision/lifecycle seam. Preserve read-only archived behavior, and invalidate metadata/bytes immediately on confirmed entry/book/account erasure. Demo/live share the same rule scenarios.

## Ownership and verification

Pure contract first: `src/domain/maintenanceAttachments.ts` and tests, plus separate strict DTO parser types in `src/data/maintenanceAttachmentsApi.ts`. No existing journal, costs or shared auth changes by this author. Freeze exact endpoint/DTO names and empty/error meanings before the backend/provider units begin.

Backend owner later receives one new numbered migration, attachment Edge/shared modules and focused SQL/endpoint tests. Root owns shared purge-worker registration, config and parity catalogue. Provider author owns new attachment demo/state/provider/file transport modules. Root owns any canonical journal seam, App/provider wrappers, routes and shared history-row changes. UI starts only after the provider interface freezes. No concurrent edits to a shared file.

Test first: real bounded JPEG/PDF fixtures and cap boundaries; owner/Family/board/archived/unapproved rules; three/four simultaneous reservations; exact versus altered retry; entry edit/remove versus finalize; account deletion and purge before paused upload completion; object cleanup failures; mounted delayed token/picker/read/upload/download and same-owner session replacement; original service export exclusion with costs off/on. Use actual provider and injected platform boundaries, not a mock that removes the authority being tested.

Run focused rules/DTO/controller/UI/SQL/parity, types and lint, then combined checks at stable integration and independent review. Impeccable phone/layout critique and native legibility/picker/handoff checks are separate proof. Hosted migration/Edge deployment, source-matched native builds and stores stay in the final release phase. Finishing receipt attachments does not silently expand this G01 increment to automatic reminders.
