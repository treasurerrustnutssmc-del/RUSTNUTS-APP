# Ride day sheet validation

## Scope

New rideDaySheet-prefixed domain, data and screen files only. No migration, dependency, service-export changes, database access or production reads. Root owns route/entry integration, product/design notes, independent review and release. This worker has not committed or released anything.

## Tests and checks

- TDD red observed for missing domain/source/controller/screen modules; generated-time regression separately failed with the older preview time, then passed after explicit export/text creation updates the stamp.
- Focused Node/tsx suite: 28 tests covering strict projection, missing/cancelled/postponed sections, zero recorded distance, Melbourne dates, HTML escaping, bounded malformed records, complete counted snapshots, permission loss, source change, session/token binding, delayed A→B→A, native/browser artifact cleanup, actual handoff phase, explicit text fallback and creation timestamps.
- Actual transpiled live adapter tests exercise minimal queries, exact counts/ranges and Authorization headers. Actual transpiled screen tests exercise preview-only opening, explicit selectable text, Family/loading refusal, live account ABA, synchronous demo persona ABA, and background cancellation. Demo adapter checks current in-memory projection, unknown timestamps, duplicates, missing linked route and access/loading failures.
- Scoped ESLint on all new TypeScript/TSX files: clean.
- Scoped TypeScript program rooted in the 9 new production files, with their actual imported dependencies and repository compiler options: zero diagnostics. No whole-app test/typecheck/export run in this worker.
- SDK 58 documentation checked before platform wrapper work: https://docs.expo.dev/versions/v58.0.0/sdk/print/, https://docs.expo.dev/versions/v58.0.0/sdk/sharing/, https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/. Existing installed Print, Sharing and File APIs/factories reused.

## Impeccable code pass

⚠️ DEGRADED: single-context source assessment; root explicitly reserved independent review and 390×844 demo/live inspection and prohibited child agents in this worker. No claim of completed visual/browser/device verification.

Operate/read surface preserves the existing Screen, H2, Body, Small, Notice and Button primitives and the approved logo/font in print assets. Clear hierarchy: current ride, static-copy limit, deliberate PDF/text actions, instructions, then individual source timestamps. No decorative cards, maps, invented branding, fixed text heights or compressed touch targets. Loading, refusal, empty source sections, errors and export return are explicit. Text remains selectable only after its deliberate fresh-access check. Long source text wraps; arrays are bounded and complete. PDF uses legible black-on-white A4 output and escaping, without external media requests.

Questions skipped: bounded choices were authorized, and root owns final review and screen inspection.

## Practical limits

Creation needs a current connection in live mode; the resulting external copy is for later offline reading. The app does not store an offline preview, guarantee destination saving, revoke external copies, provide offline navigation or certify attendance. Generated timestamps record the explicit PDF/text creation time, while source edit/sync timestamps remain separate. A pair of complete counted reads detects observed changes, not an atomic database transaction; ride instructions can still change after the final read and handoff. The sheet says to check again before leaving. Missing demo edit timestamps are labelled unavailable, never invented.

Root follow-up: fresh independent review is closed with no remaining findings. Its Minor Unicode boundary issue was fixed after a failing regression; final29 scoped tests pass. Root's combined app suite passes5,458 tests with one skip, whole types/lint/export pass. Actual390/320px demo preview, explicit text and Family account-switch clearing were inspected with measured viewport dimensions. Native PDF/share, production-backed behavior and real-phone checks remain open. Prepared release lane remains held. The freeze manifest has been refreshed after the reviewed Unicode fix and this evidence update.
