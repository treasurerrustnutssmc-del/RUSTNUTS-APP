# V04 durable pending upload implementation

Approved design: `docs/superpowers/specs/2026-12-03-durable-gallery-upload-design.md`. Original dream item V04. Build first, actual release last; stop at 10% remaining. No production actions in these units.

## 1. Freeze the pure contract

Owner: gallery contract author. Exclusive new files `src/domain/galleryUploadJournal.ts` and its tests. Implement strict bounded schema, immutable full-attempt plan before any PUT, path/namespace constraints, corruption/quarantine/dispatch/receipt/discard/erase invariants and typed journal/file/stage ports. Test meaningful malformed/cross-owner/restart cases first. Hand off exact exports and examples before downstream code starts. No existing session/provider/UI edits.

## 2. Implement independent leaf adapters

- Local persistence author: new `src/data/galleryUploadJournal.ts`, `galleryUploadFiles.ts`, platform alternatives and tests/testkits only. Use Expo58 document files, unique generation commits/readback, exact prepared-file retention, single-body hashing/reads, quota and erase barriers. Inject I/O for actual temporary-directory crash tests. Any `media.ts` preparation reuse/refactor must have a separately agreed owner.
- Stable staging author: new `src/data/chat/galleryUploadStage.ts` and tests only. Consume contract/body ports; preserve names and bytes; verify ambiguous uploads through current-owner info/read/body hash; stop on conflicts. No new storage permissions, normal chat helper changes or SQL migration.

These units can run concurrently only after the exported contract is fixed. Follow versioned primary API documentation. Run focused tests/type/lint for owned files and report exact hashes.

## 3. Extend the single existing submission controller

One owner modifies `src/domain/gallerySubmission.ts` and its tests plus dedicated restart testkit. Optional native persistence must preserve existing demo/web behavior and API semantics. Integrate complete local-save barrier before PUT; dispatch before RPC; receipt before cleanup; fresh hydration/explicit resume and immutable saved attempts. No second publisher. Test with the real leaf ports where possible, preserving a synthetic backend across destroyed JS instances.

## 4. Root provider and erasure integration

Root owns `useGallerySessions.ts`, `ChatProvider.tsx`, `LiveChatProvider.tsx`, `DemoChatProvider.tsx`, `chatContext.ts` and necessary account-delete hooks. Reuse current identity lifetime, trusted project namespace and pinned token. Expose hydration/pending/error state without render-time I/O. A pending batch takes precedence over a missing share inbox. Prepared deletion intent retains data on refusal/uncertainty; only confirmed server success seals and triggers tracked erasure. No duplicate auth listener or Home Safe eligibility regression. Add actual-provider delayed-boundary tests, including restart before deletion dispatch and after an uncertain response.

## 5. Root recovery UI

Root owns `addToGallery.tsx`, `photos.tsx`, required shared-files handoff and new bounded recovery component/tests. Show honest preparing/saved/paused/check/confirmed/cleanup states with explicit actions. Do not send on mount. Preserve existing preview/duplicates rules for unsaved forms, consent and album choices. Read craft floor before editing, then critique/audit/polish and phone checks. Report native/device proof separately.

## 6. Review and save the increment

Run affected tests first; combine the full app suite/typecheck/lint/preview only when integrated source is stable. Verify unchanged exact RPC contract with targeted existing SQL cases; do not repeat unrelated sweeps absent a reason. Fresh independent reviewers inspect disk/restart, staging/receipt and provider/UI boundaries. Fix important findings, save a coherent branch checkpoint and update the finite completion ledger. Native/hosted checks feed the final release phase; no store submission or main merge while the dream build is active.

## Prepared next item

G01 private service receipt attachments has a source audit in the ignored handoff folder. Its specification/implementation is not approved by this V04 plan. Keep it separate until its own bounded design is accepted; do not let that audit expand the V04 unit.
