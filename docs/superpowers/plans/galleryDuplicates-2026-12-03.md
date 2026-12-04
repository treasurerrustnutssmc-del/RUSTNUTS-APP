# Gallery duplicate hints Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for this assigned bounded lane. Parent owns integration/review; do not spawn agents.

**Goal:** Warn about possible duplicates in the current selected batch while retaining every file for the member's explicit decision.

**Architecture:** Pure grouping rules consume selected GalleryFiles and ephemeral fingerprints. A guarded inspector reads a bounded serial batch through a platform adapter. A presentational notice leaves session ownership and Add gating with the existing screen.

**Tech Stack:** TypeScript, React Native existing primitives, installed Expo FileSystem SDK58.

**Spec:** `docs/superpowers/specs/galleryDuplicates-2026-12-03-design.md`.

## Global Constraints

- New galleryDuplicate* files only in this lane; no shared screen, provider, submission, SQL, dependency, commit or release changes.
- At most ten selected files, 20 MiB per file, 80 MiB total; local absolute file URI hashing only, no download/copy/upload/logging.
- Keep all selected files unchanged; source-only and content evidence remain distinct. No metadata similarity hints.
- Guard each asynchronous boundary. No uncertain-attempt or access unlock.

## Review Focus

- Burst photos with identical metadata must not produce content claims.
- Byte/count caps apply to actual file sizes and failed hash attempts.
- Selection, account and focus invalidation must prevent late reports/acknowledgements.
- Unsupported/unreadable sources remain selected and are not fetched.
- Acknowledging all files leaves the publish decision and immutable uncertain request untouched.

## Task 1 — Rule and bounded inspector

Create `src/domain/galleryDuplicates.ts`, `src/domain/galleryDuplicates.test.ts`, `src/data/galleryDuplicateInspector.ts`, `src/data/galleryDuplicateInspector.test.ts`.

- [x] Write tests for pair evidence, metadata false positives, kind/content differences, source-only fallback, selection identity and preservation.
- [x] Observe assertion failures with empty initial implementations.
- [x] Implement minimal pure grouping and a serial guarded inspector; no session mutations.
- [x] Run the two targeted test files.

## Task 2 — Native adapter and notice

Create `src/data/galleryDuplicateNativeReader.ts`, `src/data/galleryDuplicateNativeReader.test.ts`, `src/data/galleryDuplicateReader.ts`, `src/data/galleryDuplicateReader.web.ts`, `src/ui/galleryDuplicateNotice.tsx`.

- [x] Write/read failing tests for local URI allowlist, actual byte limits, changed date/size, unknown metadata, errors and stale async guards.
- [x] Implement adapter with `info()` and streaming `digest('SHA-256')`; no content buffers or network methods.
- [x] Build wrapping notice from existing primitives, no new removal or publishing action.
- [x] Run targeted tests, typecheck and scoped lint; hand exact contract to root for integration and phone review.

## Task 3 — Review controller and hook (parent-requested scope refinement)

Create `src/data/galleryDuplicateReview.ts`, `src/data/galleryDuplicateReview.test.ts` and `src/screens/galleryDuplicateReview.ts`.

- [x] Observe failing tests for exact-selection acknowledgement, stale/cancelled checks, failed/unsupported reads and timeout fallback.
- [x] Implement `createGalleryDuplicateReview(reader, timeoutMs = 8000)` and `useGalleryDuplicateReview(session, enabled)` without session mutation.
- [x] Verify cancelled/replaced/account-stale results never restore publication permission. Keep-all remains tied to the exact selected files.
- [x] Add a red/green regression proving native hashes cannot overlap across cancelled selections, and a queued stale read performs no I/O.

## Execution ledger

- Read AGENTS, product/gallery context, design tokens, Superpowers and Impeccable craft floor. Read-only design barrier cleared by parent before test/source edits.
- Parent owns combined full suite, database checks, UI journey, independent review and release gating; this lane runs targeted checks only as assigned.
- 03/12/2026: domain/inspector initial run failed eight expected assertions; minimal implementations passed all eleven. Native initial run failed four expected assertions; all seven passed after implementation. Review controller initial run failed five expected assertions; all six passed. Native serialization regression failed by opening a second file too soon, then passed after serialization.
- Final targeted run: 25/25 tests pass. Scoped eslint over all twelve source/test files passes. Full `npm run typecheck` found only the concurrent `src/screens/history.tsx:256` ListRow `icon` prop error; parent was notified, and this lane did not modify that file.
- Source craft pass: existing tokens, wrapping labels, standard secondary button with 48pt target, no raw URIs/hashes/errors, no bespoke removal control, no modal and no new brand art. Root owns the actual phone render critique/audit/polish, so that visual review is not claimed here.
